import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createClaudeToolsExtension, getMemoryPaths } from "./extensions/claude-tools.js";
import { createPlanAndPermissionsExtension } from "./extensions/plan-and-permissions.js";
import { createPlannedExecutorExtension } from "./extensions/planned-executor.js";
import { collectTokenUsage } from "./core/token-usage.js";
import { ConfigStore } from "./core/config-store.js";
import {
  analyzeAndPlanObservationMasking,
  BATCH_CLEAR_AT_LEAST_CHARS,
  MASK_PREFIX,
  PROTECT_RECENT_TOOL_RESULTS,
} from "./extensions/observation-masking.js";
import { canonicalJson, createTokenEconomyExtension, detectReadOnlyLoop } from "./extensions/token-economy.js";

const u = collectTokenUsage([
  {type:"message", message:{role:"assistant", usage:{input:100,output:20,cacheRead:80,cacheWrite:20,cacheWrite1h:10}}},
  {type:"message", message:{role:"user", usage:{input:999}}},
  {type:"compaction",usage:{input:30,output:5,cacheRead:20,cacheWrite:0}},
  {type:"message", message:{role:"assistant",usage:{input:0,output:0,cacheRead:0,cacheWrite:0}}},
]);
assert.deepEqual(u,{
  requests:2,
  input:130,
  output:25,
  cacheRead:100,
  cacheWrite:20,
  cacheWrite1h:10,
  cacheHitPercent:40,
  unexpectedCacheBreaks:0,
  lastRebuildReason:"initial",
  recentRequests:[
    {index:1,kind:"assistant",input:100,output:20,cacheRead:80,cacheWrite:20,cacheHitPercent:40,rebuildReason:"initial"},
    {index:2,kind:"compaction",input:30,output:5,cacheRead:20,cacheWrite:0,cacheHitPercent:40},
  ],
});
assert.equal(collectTokenUsage([]).cacheHitPercent,null);
assert.equal(collectTokenUsage([]).unexpectedCacheBreaks,0);

const diag = collectTokenUsage([
  {type:"message", message:{role:"assistant", provider:"anthropic", model:"claude-sonnet", usage:{input:500,output:100,cacheRead:0,cacheWrite:12000}}},
  {type:"message", message:{role:"assistant", provider:"anthropic", model:"claude-sonnet", usage:{input:200,output:80,cacheRead:12500,cacheWrite:400}}},
  {type:"model_change"},
  {type:"message", message:{role:"assistant", provider:"anthropic", model:"claude-opus", usage:{input:300,output:90,cacheRead:0,cacheWrite:13000}}},
  {type:"thinking_level_change"},
  {type:"message", message:{role:"assistant", provider:"anthropic", model:"claude-opus", usage:{input:300,output:90,cacheRead:0,cacheWrite:13200}}},
  {type:"context_edit"},
  {type:"message", message:{role:"assistant", provider:"anthropic", model:"claude-opus", usage:{input:250,output:70,cacheRead:4000,cacheWrite:9000}}},
  {type:"message", message:{role:"assistant", provider:"anthropic", model:"claude-opus", usage:{input:400,output:60,cacheRead:0,cacheWrite:13500}}},
]);
assert.equal(diag.unexpectedCacheBreaks, 1);
assert.equal(diag.lastRebuildReason, "unexpected_prefix_miss");
assert.deepEqual(
  diag.recentRequests.map((r) => r.rebuildReason ?? "hit"),
  ["initial", "hit", "model_change", "thinking_change", "batch_prune", "unexpected_prefix_miss"],
);
assert.equal(canonicalJson({b:2,a:{z:4,y:3}}), canonicalJson({a:{y:3,z:4},b:2}));
const root = await fs.mkdtemp(path.join(os.tmpdir(),"pi-token-economy-"));
try {
  const handlers: Record<string, (...args: any[]) => Promise<any>> = {};
  createTokenEconomyExtension(root)({on:(name:string,fn:any)=>{handlers[name]=fn;}} as any);
  await handlers.before_agent_start();
  for (let i=0;i<3;i++) assert.equal(await handlers.tool_call({toolName:"grep",input:{a:1,b:2}}),undefined);
  const block=await handlers.tool_call({toolName:"grep",input:{b:2,a:1}});
  assert.equal(block.block,true); assert.equal(block.terminate,true);
  await handlers.before_agent_start();
  assert.equal(await handlers.tool_call({toolName:"grep",input:{a:1,b:2}}),undefined);
  for(let i=0;i<6;i++) assert.equal(await handlers.tool_call({toolName:"pc_wait",input:{ms:1000}}),undefined);
  for(let i=0;i<6;i++) assert.equal(await handlers.tool_call({toolName:"write",input:{path:"a"}}),undefined);

  // Sliding-window alternating A<->B cycle detection and reset on mutating tool
  await handlers.before_agent_start();
  for (let i = 0; i < 2; i++) {
    assert.equal(await handlers.tool_call({ toolName: "read", input: { path: "src/a.ts" } }), undefined);
    assert.equal(await handlers.tool_call({ toolName: "grep", input: { pattern: "foo" } }), undefined);
  }
  assert.equal(await handlers.tool_call({ toolName: "read", input: { path: "src/a.ts" } }), undefined);
  const alternatingBlock = await handlers.tool_call({ toolName: "grep", input: { pattern: "foo" } });
  assert.equal(alternatingBlock.block, true);
  assert.equal(alternatingBlock.terminate, true);

  // Mutating tool resets read loop history
  await handlers.before_agent_start();
  assert.equal(await handlers.tool_call({ toolName: "read", input: { path: "a" } }), undefined);
  assert.equal(await handlers.tool_call({ toolName: "grep", input: { q: "x" } }), undefined);
  assert.equal(await handlers.tool_call({ toolName: "read", input: { path: "a" } }), undefined);
  assert.equal(await handlers.tool_call({ toolName: "write", input: { path: "a", content: "updated" } }), undefined);
  assert.equal(await handlers.tool_call({ toolName: "grep", input: { q: "x" } }), undefined);
  assert.equal(await handlers.tool_call({ toolName: "read", input: { path: "a" } }), undefined);

  assert.equal(detectReadOnlyLoop(["a", "b", "c", "a", "b", "c", "a", "b", "c"])?.kind, "periodic");
  assert.equal(detectReadOnlyLoop(["a", "b", "a", "c", "a", "d", "a", "e", "a"])?.kind, "frequency");
  const original = "INICIO"+"x".repeat(26000)+"FIM";
  const result=await handlers.tool_result({toolName:"powershell",content:[{type:"text",text:original}]});
  assert(result.content[0].text.startsWith("INICIO")); assert(result.content[0].text.endsWith("FIM"));
  const saved=await fs.readdir(path.join(root,"tool-output")); assert.equal(saved.length,1);
  assert.equal(await fs.readFile(path.join(root,"tool-output",saved[0]),"utf8"),original);
  assert.equal(await handlers.tool_result({toolName:"powershell",content:[{type:"text",text:original}],structuredContent:{data:true}}),undefined);
  assert.equal(await handlers.tool_result({toolName:"write",content:[{type:"text",text:original}]}),undefined);
  const planHandlers: Record<string, (...args: any[]) => Promise<any>> = {};
  const bridge = Object.assign(new EventEmitter(), { planMode: false, permissionMode: "autonomous", computerUseEnabled: true, savedToolsBeforePlan: null, sessionAllowedTools: new Set<string>() });
  createPlanAndPermissionsExtension(bridge as any)({
    on: (name:string,fn:any) => { planHandlers[name] = fn; },
    registerTool: () => {}, registerCommand: () => {},
    setActiveTools: () => { throw Error("Plan Mode não deve alterar a lista de ferramentas"); },
  } as any);
  await planHandlers.session_start({}, {sessionManager:{getBranch:()=>[]}});
  bridge.emit("request:plan_mode", true);
  assert.equal(bridge.planMode, true);
  const denied = await planHandlers.tool_call({toolName:"write",input:{path:"teste.txt",content:"x"}}, {});
  assert.equal(denied.block, true);
  assert.equal(await planHandlers.tool_call({toolName:"read",input:{path:"teste.txt"}}, {}), undefined);
  bridge.emit("request:plan_mode", false);
  assert.equal(bridge.planMode, false);
  assert.equal(await planHandlers.tool_call({toolName:"write",input:{path:"teste.txt",content:"x"}}, {}), undefined);
  const store = new ConfigStore(path.join(root, "mcp-data"), path.join(root, "mcp-agent"), root);
  await store.update({
    mcpServers: [
      { name: "playwright", enabled: true, command: "npx.cmd", args: ["-y", "@playwright/mcp"] },
      { name: "legacy-direct", enabled: true, exposure: "direct", url: "http://localhost:9000/mcp" },
    ],
  });
  const mcpRaw = JSON.parse(await fs.readFile(store.mcpPath, "utf8"));
  assert.equal(mcpRaw.mcpServers.playwright.exposure, "deferred");
  assert.equal(mcpRaw.mcpServers["legacy-direct"].exposure, "direct");

  // Verify byte-stable systemPromptOptions.sections across mid-session state transitions
  const prefixBridge = Object.assign(new EventEmitter(), {
    workspaceDir: root,
    dataDir: path.join(root, "prefix-data"),
    planMode: false,
    permissionMode: "autonomous",
    computerUseEnabled: true,
    savedToolsBeforePlan: null,
    sessionAllowedTools: new Set<string>(),
  });
  const memPaths = getMemoryPaths(prefixBridge as any);
  await fs.mkdir(path.dirname(memPaths.globalPath), { recursive: true });
  await fs.mkdir(path.dirname(memPaths.projectPath), { recursive: true });
  await fs.writeFile(memPaths.projectPath, "Regra inicial congelada\n", "utf8");

  const prefixHandlers: Record<string, Array<(...args: any[]) => Promise<any>>> = {};
  const collectApi = {
    on: (name: string, fn: any) => { (prefixHandlers[name] ??= []).push(fn); },
    registerTool: () => {},
    registerCommand: () => {},
    appendEntry: () => {},
  };
  let executorSpec: string | null = null;
  createClaudeToolsExtension(prefixBridge as any)(collectApi as any);
  createPlanAndPermissionsExtension(prefixBridge as any)(collectApi as any);
  createPlannedExecutorExtension(prefixBridge as any, () => ({ modelRuntime: {} as any, executorModel: executorSpec }))(collectApi as any);

  for (const h of prefixHandlers.session_start ?? []) await h({}, { sessionManager: { getBranch: () => [] } });
  const runBeforeTurn = async (sections: Record<string, string>) => {
    const msgs: any[] = [];
    for (const h of prefixHandlers.before_agent_start ?? []) {
      const res = await h({ systemPromptOptions: { sections } }, {});
      if (res?.message) msgs.push(res.message);
    }
    return msgs;
  };

  const baseSections: Record<string, string> = {};
  const turn1Msgs = await runBeforeTurn(baseSections);
  const frozenSnapshot = JSON.stringify(baseSections);
  assert.equal(turn1Msgs.length, 0);

  prefixBridge.planMode = true;
  executorSpec = "openai/gpt-4o-mini";
  await fs.writeFile(memPaths.projectPath, "Regra inicial congelada\nRegra adicionada no turno 2\n", "utf8");
  const turn2Sections: Record<string, string> = { ...baseSections };
  const turn2Msgs = await runBeforeTurn(turn2Sections);
  assert.equal(JSON.stringify(turn2Sections), frozenSnapshot, "sections must stay byte-identical across turns");
  assert.equal(turn2Msgs.length, 3);
  assert(turn2Msgs.every((m) => m.customType === "system-reminder" && m.display === false && String(m.content).includes("<system-reminder>")));

  prefixBridge.planMode = false;
  executorSpec = null;
  const turn3Sections: Record<string, string> = { ...baseSections };
  const turn3Msgs = await runBeforeTurn(turn3Sections);
  assert.equal(JSON.stringify(turn3Sections), frozenSnapshot);
  assert.equal(turn3Msgs.length, 2);

  // Batch observation masking with hysteresis (protects newest 6 toolResults)
  const makeToolEntry = (id: string, chars: number, withImage = false) => ({
    sourceEntry: { id, type: "message" },
    messages: [
      {
        role: "toolResult",
        toolName: withImage ? "pc_screenshot" : "read",
        content: [
          { type: "text", text: "linha\n".repeat(Math.ceil(chars / 6)).slice(0, chars) },
          ...(withImage ? [{ type: "image", data: "AAAA", mimeType: "image/jpeg" }] : []),
        ],
      },
    ],
  });

  // Below hysteresis threshold (2 * 10k chars + 6 recent = 20k prunable < 80k)
  const smallProjected = [
    makeToolEntry("e1", 10_000),
    makeToolEntry("e2", 10_000),
    ...Array.from({ length: PROTECT_RECENT_TOOL_RESULTS }, (_, i) => makeToolEntry(`r${i}`, 25_000)),
  ];
  const below = analyzeAndPlanObservationMasking(smallProjected, []);
  assert.equal(below.stats.prunableEntries, 2);
  assert.equal(below.drafts.length, 0, "must not prune every turn below batch threshold");

  // Above char threshold (>= 80k chars across old entries)
  const largeProjected = [
    makeToolEntry("e1", 45_000),
    makeToolEntry("e2", Math.max(40_000, BATCH_CLEAR_AT_LEAST_CHARS - 40_000)),
    ...Array.from({ length: PROTECT_RECENT_TOOL_RESULTS }, (_, i) => makeToolEntry(`r${i}`, 25_000)),
  ];
  const batchText = analyzeAndPlanObservationMasking(largeProjected, []);
  assert.deepEqual(batchText.drafts.map((d) => d.targetId), ["e1", "e2"]);
  assert(batchText.drafts[0].replacement.content[0].text.startsWith(MASK_PREFIX));

  // Once applied via context_edit entries on the branch, re-running produces 0 drafts
  const afterEdit = analyzeAndPlanObservationMasking(
    largeProjected,
    batchText.drafts.map((d) => ({ type: "context_edit", targetId: d.targetId })),
  );
  assert.equal(afterEdit.stats.maskedEntries, 2);
  assert.equal(afterEdit.stats.prunableEntries, 0);
  assert.equal(afterEdit.drafts.length, 0);

  // Above image threshold (>= 3 old screenshots)
  const imageProjected = [
    makeToolEntry("img1", 200, true),
    makeToolEntry("img2", 200, true),
    makeToolEntry("img3", 200, true),
    ...Array.from({ length: PROTECT_RECENT_TOOL_RESULTS }, (_, i) => makeToolEntry(`ri${i}`, 200, true)),
  ];
  const batchImg = analyzeAndPlanObservationMasking(imageProjected, []);
  assert.deepEqual(batchImg.drafts.map((d) => d.targetId), ["img1", "img2", "img3"]);

  console.log("[PASS] Métricas, repetição, saídas longas e proteção do Plan Mode com ferramentas estáveis");
} finally { await fs.rm(root,{recursive:true,force:true}); }
