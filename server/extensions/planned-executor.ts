import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Type } from "typebox";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { HarnessBridge } from "./shared-state.js";

type Step = { path: string; spec: string; kind: "mechanical" | "judgment" };
type Plan = { goal: string; invariants: string[]; steps: Step[]; checks: string[] };
type Snapshot = { path: string; absolute: string; content: string; hash: string };
type Proposal = { path: string; edits: { oldText: string; newText: string }[] };
const hash = (s: string) => crypto.createHash("sha256").update(s, "utf8").digest("hex");

/** Existing regular files only; reject symlinks, hard links, and path escapes. */
export async function snapshotPlannedFiles(root: string, steps: Step[]): Promise<Snapshot[]> {
  const base = await fs.realpath(root);
  if (!steps.length || steps.length > 6) throw new Error("Informe de 1 a 6 passos mecânicos.");
  const seen = new Set<string>();
  const snapshots: Snapshot[] = [];
  for (const step of steps) {
    if (step.kind !== "mechanical") throw new Error("Passos de julgamento devem ser executados pelo planejador.");
    if (!step.spec.trim() || !step.path.trim() || path.isAbsolute(step.path) || /^[A-Za-z]:/.test(step.path)) throw new Error("Use caminhos relativos e especifique cada alteração.");
    const relative = step.path.replace(/\\/g, "/");
    if (relative.split("/").some(part => !part || part === "." || part === "..")) throw new Error("Caminho inválido ou fora do workspace.");
    const absolute = path.resolve(base, relative);
    const rel = path.relative(base, absolute);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Caminho fora do workspace.");
    const key = process.platform === "win32" ? absolute.toLowerCase() : absolute;
    if (seen.has(key)) throw new Error("Agrupe todas as alterações do mesmo arquivo em um passo.");
    seen.add(key);
    let current = base;
    for (const part of rel.split(path.sep)) {
      current = path.join(current, part);
      const info = await fs.lstat(current);
      if (info.isSymbolicLink()) throw new Error("Links simbólicos não são permitidos nos arquivos delegados.");
    }
    const stat = await fs.stat(absolute);
    if (!stat.isFile() || stat.nlink > 1 || stat.size > 64000) throw new Error(`Arquivo não suportado: ${relative}. Use arquivo regular de até 64 KB, sem hard links.`);
    const bytes = await fs.readFile(absolute);
    if (bytes.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf]))) throw new Error(`Arquivo com BOM não suportado: ${relative}.`);
    if (bytes.includes(0)) throw new Error(`Arquivo binário não suportado: ${relative}.`);
    const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    snapshots.push({ path: relative, absolute, content, hash: hash(content) });
  }
  return snapshots;
}

export function validateProposal(text: string, snapshots: Snapshot[]): Proposal[] {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let parsed: unknown;
  try { parsed = JSON.parse(trimmed); } catch { throw new Error("Executor retornou JSON inválido; nenhum arquivo foi alterado."); }
  const edits = (parsed as { files?: unknown })?.files;
  if (!Array.isArray(edits) || !edits.length || edits.length !== snapshots.length) throw new Error("Proposta sem alterações válidas; encaminhe ao planejador.");
  const seen = new Set<string>();
  return edits.map((item: unknown) => {
    if (!item || typeof item !== "object") throw new Error("Proposta de edição inválida.");
    const { path: file, edits: operations } = item as { path?: unknown; edits?: unknown };
    if (typeof file !== "string") throw new Error("Caminho ausente na proposta.");
    const snap = snapshots.find(x => x.path === file);
    if (!snap || seen.has(file) || !Array.isArray(operations) || !operations.length || operations.length > 20) throw new Error("Proposta fora do escopo ou duplicada.");
    seen.add(file);
    const normalized = operations.map((op: unknown) => {
      if (!op || typeof op !== "object") throw new Error("Operação inválida.");
      const { oldText, newText } = op as { oldText?: unknown; newText?: unknown };
      if (typeof oldText !== "string" || !oldText || typeof newText !== "string" || oldText === newText || oldText.length + newText.length > 50000) throw new Error("Substituição inválida ou vazia.");
      const first = snap.content.indexOf(oldText);
      if (first < 0 || snap.content.indexOf(oldText, first + 1) >= 0) throw new Error(`Âncora ausente ou ambígua em ${file}.`);
      return { oldText, newText };
    });
    // The SDK applies a batch atomically; reject overlapping anchors before any write.
    const ranges = normalized.map(o => ({start:snap.content.indexOf(o.oldText),end:snap.content.indexOf(o.oldText)+o.oldText.length})).sort((a,b)=>a.start-b.start);
    if (ranges.some((r,i) => i > 0 && r.start < ranges[i-1].end)) throw new Error(`Edições sobrepostas em ${file}.`);
    return { path: file, edits: normalized };
  });
}

export interface PlanRunDeps {
  root: string;
  propose: (prompt: string, signal?: AbortSignal) => Promise<string>;
  tool: (name: string, args: unknown, signal?: AbortSignal) => Promise<{isError: boolean; result: {content: readonly {type:string;text?:string}[]; details?: unknown}}>;
  signal?: AbortSignal;
}
export async function executeMechanicalPlan(plan: Plan, deps: PlanRunDeps): Promise<{ok:boolean; report:string}> {
  if (!plan.goal.trim() || !plan.checks.length || plan.checks.length > 4 || plan.checks.some(x => !x.trim() || x.length > 1000)) throw new Error("Informe o objetivo e de 1 a 4 verificações executáveis.");
  const snapshots = await snapshotPlannedFiles(deps.root, plan.steps);
  if (snapshots.reduce((n,s) => n+s.content.length, 0) > 120000) throw new Error("Arquivos excedem o limite de contexto do executor.");
  deps.signal?.throwIfAborted();
  const prompt = JSON.stringify({goal:plan.goal,invariants:plan.invariants,steps:plan.steps,files:snapshots.map(({path,content})=>({path,content}))});
  const result = await deps.propose(prompt, deps.signal);
  deps.signal?.throwIfAborted();
  const proposed = validateProposal(result, snapshots);
  // Re-read the entire scope before applying any edit; the SDK's edit tool also
  // requires each oldText to match exactly when the user approves the operation.
  const current = await snapshotPlannedFiles(deps.root, plan.steps);
  if (current.some((s,i) => s.hash !== snapshots[i].hash)) throw new Error("Um arquivo mudou durante o planejamento. Nenhuma edição foi aplicada; refaça o plano.");
  const report: string[] = [];
  for (const file of proposed) {
    deps.signal?.throwIfAborted();
    const latest = await snapshotPlannedFiles(deps.root, plan.steps.filter(s=>s.path.replace(/\\/g,"/") === file.path));
    if (latest[0].hash !== snapshots.find(s=>s.path===file.path)!.hash) return {ok:false,report:`Arquivos já editados: ${report.join("\n") || "nenhum"}. ${file.path} mudou; pare e peça revisão ao planejador.`};
    const outcome = await deps.tool("edit", {path:file.path, edits:file.edits}, deps.signal);
    const text = outcome.result.content.filter(x=>x.type==="text").map(x=>x.text ?? "").join("\n").slice(0,6000);
    if (outcome.isError) return {ok:false,report:`Edição de ${file.path} falhou ou foi bloqueada: ${text}\nAlterações anteriores: ${report.join("\n") || "nenhuma"}. Não foram executadas verificações.`};
    const details = outcome.result.details as { diff?: unknown; patch?: unknown } | undefined;
    const diff = typeof details?.patch === "string" ? details.patch : typeof details?.diff === "string" ? details.diff : "";
    const boundedDiff = diff.length > 12000 ? `${diff.slice(0,8000)}\n[...diff reduzido...]\n${diff.slice(-4000)}` : diff;
    report.push(`Arquivo ${file.path}: ${text || "editado"}${boundedDiff ? `\nDiff:\n${boundedDiff}` : "\nDiff indisponível; inspecione o arquivo diretamente."}`);
  }
  let changed = false;
  for (const snap of snapshots) {
    const currentContent = await fs.readFile(snap.absolute,"utf8");
    if (hash(currentContent)!==snap.hash) changed=true;
  }
  if (!changed) return {ok:false,report:"Gate falhou: nenhuma alteração foi detectada."};
  for (const command of plan.checks) {
    deps.signal?.throwIfAborted();
    const outcome = await deps.tool("powershell", {command,timeout:120}, deps.signal);
    const text = outcome.result.content.filter(x=>x.type==="text").map(x=>x.text ?? "").join("\n");
    const excerpt = text.length > 8000 ? `${text.slice(0,5000)}\n[...saída reduzida...]\n${text.slice(-3000)}` : text;
    report.push(`Verificação: ${command}\n${outcome.isError ? "FALHOU OU BLOQUEADA" : "PASSOU"}\n${excerpt}`);
    if (outcome.isError) return {ok:false,report:`Gate falhou. Encaminhe ao planejador para análise; não afirme conclusão.\n${report.join("\n\n")}`};
  }
  return {ok:true,report:`Gate executado. O planejador deve revisar o diff e as verificações antes de afirmar conclusão.\n${report.join("\n\n")}`};
}

export function createPlannedExecutorExtension(bridge: HarnessBridge, getRuntime: () => { modelRuntime: ModelRuntime; executorModel: string | null }): ExtensionFactory {
  return pi => {
    let lastAnnouncedExecutor: string | null = null;

    pi.on("session_start", async () => {
      lastAnnouncedExecutor = null;
    });

    pi.on("before_agent_start", async () => {
      const executor = getRuntime().executorModel ?? null;
      if (executor === lastAnnouncedExecutor) {
        return undefined;
      }
      lastAnnouncedExecutor = executor;
      const content = executor
        ? `<system-reminder>\nO usuário selecionou ${executor} como executor para planos mecânicos. Use execute_mechanical_plan quando a delegação for apropriada; preserve o julgamento, inspecione o diff e os resultados e escale falhas para a sessão principal. Arquivos declarados serão enviados ao provedor do executor.\n</system-reminder>`
        : "<system-reminder>\nModelo executor mecânico desativado pelo usuário.\n</system-reminder>";
      return {
        message: {
          customType: "system-reminder",
          content,
          display: false,
        },
      };
    });
    pi.registerTool({
      name:"execute_mechanical_plan", label:"Executar plano com modelo executor",
      description:"Delega edições mecânicas em até seis arquivos existentes ao modelo executor escolhido pelo usuário. Aplica substituições por edit e roda verificações por PowerShell, respeitando as permissões da sessão principal. O planejador deve revisar o resultado.",
      promptSnippet:"Delegate an explicit mechanical plan to the user-selected executor and run acceptance checks",
      promptGuidelines:["Use execute_mechanical_plan only when the user has selected an executor and the task benefits from delegation. Keep judgment, architecture and security decisions with the primary model; review every change and check after the tool returns. Never claim success if the gate fails."],
      parameters:Type.Object({goal:Type.String({minLength:1}),invariants:Type.Array(Type.String(),{maxItems:12}),steps:Type.Array(Type.Object({path:Type.String(),spec:Type.String(),kind:Type.Union([Type.Literal("mechanical"),Type.Literal("judgment")])}),{minItems:1,maxItems:6}),checks:Type.Array(Type.String(),{minItems:1,maxItems:4})}),
      async execute(_id,plan,signal,_update,ctx) {
        const {modelRuntime,executorModel}=getRuntime();
        if (!executorModel) throw new Error("Selecione um modelo executor na barra superior antes de delegar.");
        const split=executorModel.indexOf("/");
        const model=split>0 ? modelRuntime.getModel(executorModel.slice(0,split),executorModel.slice(split+1)) : undefined;
        if (!model || !modelRuntime.hasConfiguredAuth(model.provider)) throw new Error("Modelo executor indisponível ou sem autenticação. Selecione outro modelo.");
        let executorUsage: { input: number; output: number; cacheRead: number; cacheWrite: number } | undefined;
        const result=await executeMechanicalPlan(plan,{
          root:bridge.workspaceDir,signal,
          propose:async (prompt,localSignal)=>{
            const timeout=AbortSignal.timeout(120000);
            const requestSignal=localSignal ? AbortSignal.any([localSignal,timeout]) : timeout;
            const msg=await modelRuntime.completeSimple(model,{systemPrompt:'Você é um executor de edições mecânicas. Não tome decisões de arquitetura. Responda somente JSON no formato {"files":[{"path":"...","edits":[{"oldText":"...","newText":"..."}]}]}. Use somente os caminhos e texto exato fornecidos. Cada oldText deve existir exatamente uma vez. Se houver ambiguidade retorne {"files":[]}.',messages:[{role:"user",content:prompt,timestamp:Date.now()}]}, {maxTokens:4096,reasoning:"low",signal:requestSignal});
            executorUsage = msg.usage ? { input: msg.usage.input, output: msg.usage.output, cacheRead: msg.usage.cacheRead, cacheWrite: msg.usage.cacheWrite } : undefined;
            if(msg.stopReason==="error" || msg.stopReason==="aborted" || msg.stopReason==="length") throw new Error(`Executor não concluiu a proposta: ${msg.errorMessage || msg.stopReason}`);
            return msg.content.filter(x=>x.type==="text").map(x=>x.text).join("");
          },
          tool:(name,args,localSignal)=>ctx.executeTool(name,args,{signal:localSignal}),
        });
        const usageReport = executorUsage ? `\n\nUso do executor (SDK): entrada ${executorUsage.input}, saída ${executorUsage.output}, leitura em cache ${executorUsage.cacheRead}, gravação em cache ${executorUsage.cacheWrite}.` : "";
        return {content:[{type:"text",text:result.report + usageReport}],isError:!result.ok,details:{executorModel,gatePassed:result.ok,executorUsage}};
      },
    });
  };
}
