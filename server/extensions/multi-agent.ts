import crypto from "node:crypto";
import type { Model } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  DefaultResourceLoader,
  type ExtensionFactory,
  type ExtensionUIContext,
  type ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { SubagentRole, SubagentState } from "../../shared/protocol.js";
import type { WindowsComputerDriver } from "../computer-use/windows-driver.js";
import { createClaudeToolsExtension } from "./claude-tools.js";
import { createComputerUseExtension } from "./computer-use.js";
import { DESTRUCTIVE_PATTERNS } from "./plan-and-permissions.js";
import { createTokenEconomyExtension } from "./token-economy.js";
import type { HarnessBridge } from "./shared-state.js";

export interface MultiAgentRuntimeContext {
  modelRuntime: ModelRuntime;
  defaultModel: Model<any> | undefined;
  cwd: string;
  agentDir: string;
  driver: WindowsComputerDriver;
}

const ROLE_DESCRIPTIONS: Record<SubagentRole, string> = {
  researcher:
    "Você é um subagente PESQUISADOR especialista. Explore arquivos, código e referências web em modo somente leitura e devolva um relatório objetivo com caminhos de arquivo e evidências.",
  coder:
    "Você é um subagente PROGRAMADOR especialista. Implemente mudanças precisas de código, respeite os padrões do projeto e valide com comandos quando necessário.",
  reviewer:
    "Você é um subagente REVISOR DE CÓDIGO rigoroso. Audite bugs, casos extremos, tipos, segurança e aderência a requisitos, relatando achados concretos.",
  computer_operator:
    "Você é um subagente OPERADOR DE DESKTOP WINDOWS. Use pc_screenshot com Set-of-Marks antes de agir e execute a tarefa de GUI com cuidado e precisão.",
  general:
    "Você é um subagente AUTÔNOMO de propósito geral. Execute a sub-tarefa delegada de forma completa e retorne um resumo claro do que foi feito e verificado.",
};

const ROLE_TOOLS: Record<SubagentRole, string[]> = {
  researcher: ["read", "grep", "find", "ls", "web_fetch", "web_search", "memory_read", "list_skills"],
  reviewer: ["read", "grep", "find", "ls", "powershell", "memory_read"],
  coder: ["read", "write", "edit", "grep", "find", "ls", "powershell", "web_fetch", "memory_read"],
  computer_operator: [
    "pc_screenshot",
    "pc_list_windows",
    "pc_focus_window",
    "pc_click",
    "pc_type",
    "pc_hotkey",
    "pc_scroll",
    "pc_drag",
    "pc_launch_app",
    "pc_wait",
    "read",
  ],
  general: [
    "read",
    "write",
    "edit",
    "grep",
    "find",
    "ls",
    "powershell",
    "web_fetch",
    "web_search",
    "memory_read",
    "pc_screenshot",
    "pc_list_windows",
  ],
};

// Subagents do not have an interactive approval UI. Fail closed for operations
// that need approval; approving the parent tool is not approval for future writes.
const SUBAGENT_READ_ONLY = new Set([
  "read", "grep", "find", "ls", "web_fetch", "web_search", "memory_read", "list_skills",
  "pc_screenshot", "pc_list_windows",
]);
export function subagentToolBlockReason(
  role: SubagentRole, tool: string, input: Record<string, unknown>,
  policy: { planMode: boolean; permissionMode: string; computerUseEnabled: boolean },
): string | undefined {
  if (!ROLE_TOOLS[role].includes(tool)) return `Ferramenta não permitida para o papel ${role}.`;
  if (policy.planMode && !SUBAGENT_READ_ONLY.has(tool)) return "Modo Planejamento permite apenas leitura.";
  if (tool.startsWith("pc_") && !SUBAGENT_READ_ONLY.has(tool) && !policy.computerUseEnabled) {
    return "Computer Use está pausado pelo usuário.";
  }
  if (tool === "powershell" || tool === "bash") {
    const command = String(input.command ?? "");
    if (DESTRUCTIVE_PATTERNS.some((rule) => rule.pattern.test(command))) return "Comando destrutivo bloqueado pela política de segurança.";
  }
  if (!SUBAGENT_READ_ONLY.has(tool) && policy.permissionMode !== "autonomous") {
    return "Subagentes não podem solicitar aprovação interativa; execute esta ação na sessão principal.";
  }
  return undefined;
}

function createHeadlessSubagentUIContext(): ExtensionUIContext {
  const noop = () => {};
  return {
    select: async (_title, options) => options[0],
    confirm: async () => false,
    input: async () => undefined,
    editor: async () => undefined,
    notify: noop,
    onTerminalInput: () => noop,
    setStatus: noop,
    setWorkingMessage: noop,
    setWorkingVisible: noop,
    setWorkingIndicator: noop,
    setHiddenThinkingLabel: noop,
    setWidget: noop,
    setFooter: noop,
    setHeader: noop,
    setTitle: noop,
    custom: async () => undefined as never,
    pasteToEditor: noop,
    setEditorText: noop,
    getEditorText: () => "",
    addAutocompleteProvider: noop,
    setEditorComponent: noop,
    getEditorComponent: () => undefined,
    theme: {} as ExtensionUIContext["theme"],
    getAllThemes: () => [],
    getTheme: () => undefined,
    setTheme: () => ({ success: false, error: "Headless subagent" }),
    getToolsExpanded: () => false,
    setToolsExpanded: noop,
  };
}

function resolveSubagentModel(
  runtimeCtx: MultiAgentRuntimeContext,
  spec?: string,
): Model<any> | undefined {
  if (!spec || !spec.trim()) {
    return runtimeCtx.defaultModel;
  }
  const slash = spec.indexOf("/");
  if (slash > 0) {
    const provider = spec.slice(0, slash).trim();
    const modelId = spec.slice(slash + 1).trim();
    const found = runtimeCtx.modelRuntime.getModel(provider, modelId);
    if (found && runtimeCtx.modelRuntime.hasConfiguredAuth(provider)) {
      return found;
    }
  }
  const available = runtimeCtx.modelRuntime.getAvailableSnapshot();
  const byId = available.find((m) => m.id === spec.trim() || `${m.provider}/${m.id}` === spec.trim());
  return byId ?? runtimeCtx.defaultModel;
}

const DEFAULT_WARMUP_TIMEOUT_MS = 4500;

export async function runTasksWithPrefixWarmup<TInput, TResult>(
  tasks: readonly TInput[],
  getGroupKey: (task: TInput) => string,
  runTask: (
    task: TInput,
    index: number,
    hooks: { onWarmupReady: () => void; waitedForLeader: boolean },
  ) => Promise<TResult>,
  opts?: {
    warmupTimeoutMs?: number;
    onQueuedFollower?: (task: TInput, index: number, leaderIndex: number) => void;
    signal?: AbortSignal;
  },
): Promise<PromiseSettledResult<TResult>[]> {
  const results: PromiseSettledResult<TResult>[] = new Array(tasks.length);
  const groups = new Map<string, number[]>();
  for (let i = 0; i < tasks.length; i++) {
    const key = getGroupKey(tasks[i]);
    const bucket = groups.get(key);
    if (bucket) bucket.push(i);
    else groups.set(key, [i]);
  }

  const timeoutMs = opts?.warmupTimeoutMs ?? DEFAULT_WARMUP_TIMEOUT_MS;
  const groupPromises = Array.from(groups.values()).map(async (indices) => {
    if (indices.length === 1) {
      const idx = indices[0];
      try {
        results[idx] = {
          status: "fulfilled",
          value: await runTask(tasks[idx], idx, { onWarmupReady: () => {}, waitedForLeader: false }),
        };
      } catch (reason) {
        results[idx] = { status: "rejected", reason };
      }
      return;
    }

    const leaderIdx = indices[0];
    const followerIndices = indices.slice(1);
    for (const fIdx of followerIndices) {
      opts?.onQueuedFollower?.(tasks[fIdx], fIdx, leaderIdx);
    }

    let resolved = false;
    let resolveWarmup!: () => void;
    const warmupPromise = new Promise<void>((resolve) => {
      resolveWarmup = () => {
        if (!resolved) {
          resolved = true;
          resolve();
        }
      };
    });

    const timer = setTimeout(resolveWarmup, timeoutMs);
    const onAbort = () => resolveWarmup();
    if (opts?.signal?.aborted) resolveWarmup();
    else opts?.signal?.addEventListener("abort", onAbort, { once: true });

    const leaderPromise = runTask(tasks[leaderIdx], leaderIdx, {
      onWarmupReady: resolveWarmup,
      waitedForLeader: false,
    }).then(
      (value) => {
        results[leaderIdx] = { status: "fulfilled", value };
      },
      (reason) => {
        results[leaderIdx] = { status: "rejected", reason };
      },
    );
    leaderPromise.finally(resolveWarmup);

    try {
      await warmupPromise;
    } finally {
      clearTimeout(timer);
      opts?.signal?.removeEventListener("abort", onAbort);
    }

    await Promise.all([
      leaderPromise,
      ...followerIndices.map((fIdx) =>
        runTask(tasks[fIdx], fIdx, { onWarmupReady: () => {}, waitedForLeader: true }).then(
          (value) => {
            results[fIdx] = { status: "fulfilled", value };
          },
          (reason) => {
            results[fIdx] = { status: "rejected", reason };
          },
        ),
      ),
    ]);
  });

  await Promise.all(groupPromises);
  return results;
}

async function runSingleSubagent(
  bridge: HarnessBridge,
  runtimeCtx: MultiAgentRuntimeContext,
  params: {
    id?: string;
    name: string;
    role: SubagentRole;
    task: string;
    model?: string;
    thinkingLevel?: "off" | "low" | "medium" | "high";
  },
  parentSignal?: AbortSignal,
  onWarmupReady?: () => void,
): Promise<SubagentState> {
  const id = params.id ?? crypto.randomUUID();
  const model = resolveSubagentModel(runtimeCtx, params.model);
  if (!model) {
    onWarmupReady?.();
    throw new Error("Nenhum modelo com credencial configurada disponível para executar o subagente.");
  }

  let warmupNotified = false;
  const markWarmupReady = () => {
    if (!warmupNotified) {
      warmupNotified = true;
      onWarmupReady?.();
    }
  };

  const state: SubagentState = {
    id,
    name: params.name,
    role: params.role,
    task: params.task,
    model: `${model.provider}/${model.id}`,
    status: "running",
    startedAt: Date.now(),
    streamText: "",
    toolCalls: [],
  };
  bridge.upsertSubagent({ ...state });

  const abortController = new AbortController();
  bridge.subagentAbortControllers.set(id, abortController);
  const onParentAbort = () => abortController.abort(new Error("Sessão principal abortada."));
  if (parentSignal?.aborted) abortController.abort(new Error("Sessão principal abortada."));
  else parentSignal?.addEventListener("abort", onParentAbort, { once: true });

  let lastEmit = 0;
  const emitThrottled = (force = false) => {
    const now = Date.now();
    if (force || now - lastEmit >= 75) {
      lastEmit = now;
      bridge.upsertSubagent({
        ...state,
        toolCalls: state.toolCalls.map((t) => ({ ...t })),
      });
    }
  };

  let sessionDispose: (() => Promise<void>) | null = null;
  let unsubscribe: (() => void) | null = null;

  try {
    const roleExtension: ExtensionFactory = (subPi) => {
      subPi.on("before_agent_start", async (event) => {
        // Keep the system prompt identical across same-role siblings so they
        // share the provider prefix cache; pass instance identity in the task message.
        event.systemPromptOptions.sections["anamnesis_subagent_role"] = [
          ROLE_DESCRIPTIONS[params.role],
          `Seu papel na equipe é ${params.role}.`,
          "Não tente criar outros subagentes. Foque exclusivamente na tarefa delegada.",
        ].join("\n");
      });

      subPi.on("tool_call", async (event) => {
        const reason = subagentToolBlockReason(params.role, event.toolName, event.input as Record<string, unknown>, {
          planMode: bridge.planMode,
          permissionMode: bridge.permissionMode,
          computerUseEnabled: bridge.computerUseEnabled,
        });
        return reason ? { block: true, reason } : undefined;
      });
    };

    const settingsManager = SettingsManager.inMemory({
      compaction: { enabled: true },
      retry: { enabled: true, maxRetries: 2 },
    });

    const resourceLoader = new DefaultResourceLoader({
      cwd: runtimeCtx.cwd,
      agentDir: runtimeCtx.agentDir,
      settingsManager,
      noExtensions: true,
      noPromptTemplates: true,
      noThemes: true,
      extensionFactories: [
        roleExtension,
        createComputerUseExtension(bridge, runtimeCtx.driver),
        createClaudeToolsExtension(bridge),
        createTokenEconomyExtension(bridge.dataDir),
      ],
    });
    await resourceLoader.reload();

    const { session } = await createAgentSession({
      cwd: runtimeCtx.cwd,
      agentDir: runtimeCtx.agentDir,
      modelRuntime: runtimeCtx.modelRuntime,
      model,
      thinkingLevel: params.thinkingLevel ?? "low",
      tools: ROLE_TOOLS[params.role],
      resourceLoader,
      sessionManager: SessionManager.inMemory(runtimeCtx.cwd),
      settingsManager,
    });

    sessionDispose = async () => session.dispose();

    await session.bindExtensions({
      uiContext: createHeadlessSubagentUIContext(),
      mode: "rpc",
      abortHandler: () => {
        void session.abort();
      },
    });

    const onAbortSignal = () => {
      void session.abort();
    };
    abortController.signal.addEventListener("abort", onAbortSignal, { once: true });

    unsubscribe = session.subscribe((event) => {
      if (event.type === "message_start" && event.message.role === "assistant") {
        markWarmupReady();
      } else if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
        markWarmupReady();
        state.streamText += event.assistantMessageEvent.delta;
        emitThrottled(false);
      } else if (event.type === "tool_execution_start") {
        markWarmupReady();
        state.toolCalls.push({
          id: event.toolCallId,
          name: event.toolName,
          status: "running",
          startedAt: Date.now(),
        });
        emitThrottled(true);
      } else if (event.type === "tool_execution_end") {
        const tc = state.toolCalls.find((t) => t.id === event.toolCallId);
        if (tc) {
          tc.status = event.isError ? "error" : "success";
          tc.endedAt = Date.now();
        }
        emitThrottled(true);
      }
    });

    if (abortController.signal.aborted) {
      throw new Error("Subagente abortado antes de iniciar.");
    }

    const promptTask = `Identificador na equipe: "${params.name}" (papel: ${params.role}).\n\n${params.task}`;
    await session.prompt(promptTask, { expandPromptTemplates: false });
    const finalText = session.getLastAssistantText() || state.streamText || "(sem resposta textual)";

    state.status = abortController.signal.aborted ? "aborted" : "completed";
    state.endedAt = Date.now();
    state.resultSummary = finalText;
    emitThrottled(true);
    return state;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    state.status = abortController.signal.aborted ? "aborted" : "error";
    state.endedAt = Date.now();
    state.error = message;
    emitThrottled(true);
    return state;
  } finally {
    markWarmupReady();
    parentSignal?.removeEventListener("abort", onParentAbort);
    bridge.subagentAbortControllers.delete(id);
    unsubscribe?.();
    if (sessionDispose) {
      await sessionDispose().catch(() => undefined);
    }
  }
}

export function createMultiAgentExtension(
  bridge: HarnessBridge,
  getRuntimeContext: () => MultiAgentRuntimeContext,
): ExtensionFactory {
  return (pi) => {
    const RoleSchema = Type.Union([
      Type.Literal("researcher"),
      Type.Literal("coder"),
      Type.Literal("reviewer"),
      Type.Literal("computer_operator"),
      Type.Literal("general"),
    ]);

    pi.registerTool({
      name: "spawn_subagent",
      label: "Executar Subagente",
      description:
        "Cria e executa um subagente isolado com papel especializado (researcher, coder, reviewer, computer_operator ou general) e retorna o resultado final.",
      promptSnippet: "Delegate an isolated subtask to a specialized subagent (researcher, coder, reviewer, computer_operator, general)",
      promptGuidelines: [
        "Use spawn_subagent or run_subagents_parallel when a task benefits from isolated context or parallel exploration/review.",
      ],
      parameters: Type.Object({
        name: Type.String({ description: "Nome curto do subagente (ex.: auditor-seguranca)." }),
        role: RoleSchema,
        task: Type.String({ description: "Instrução completa e autocontida do que o subagente deve fazer." }),
        model: Type.Optional(Type.String({ description: "Opcional: modelo específico no formato provider/modelId." })),
        thinkingLevel: Type.Optional(
          Type.Union([Type.Literal("off"), Type.Literal("low"), Type.Literal("medium"), Type.Literal("high")]),
        ),
      }),
      async execute(_toolCallId, params, signal) {
        const res = await runSingleSubagent(bridge, getRuntimeContext(), params, signal);
        if (res.status === "error" || res.status === "aborted") {
          return {
            content: [
              {
                type: "text",
                text: `Subagente "${res.name}" (${res.role}) terminou com status ${res.status}: ${res.error || "cancelado"}`,
              },
            ],
            isError: true,
            details: res,
          };
        }
        return {
          content: [
            {
              type: "text",
              text: `[Subagente "${res.name}" | ${res.role} | ${res.model} | ${((res.endedAt! - res.startedAt) / 1000).toFixed(1)}s]\n\n${res.resultSummary}`,
            },
          ],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "run_subagents_parallel",
      label: "Executar Subagentes em Paralelo",
      description:
        "Dispara de 1 a 5 subagentes especializados em paralelo (Promise.allSettled) para pesquisa, implementação ou revisão simultânea.",
      promptSnippet: "Run up to 5 specialized subagents in parallel and aggregate their results",
      parameters: Type.Object({
        tasks: Type.Array(
          Type.Object({
            name: Type.String(),
            role: RoleSchema,
            task: Type.String(),
            model: Type.Optional(Type.String()),
          }),
          { minItems: 1, maxItems: 5 },
        ),
      }),
      async execute(_toolCallId, params, signal) {
        const ctx = getRuntimeContext();
        const taskIds = params.tasks.map(() => crypto.randomUUID());
        const settled = await runTasksWithPrefixWarmup(
          params.tasks,
          (t) => {
            const m = resolveSubagentModel(ctx, t.model);
            const modelKey = m ? `${m.provider}/${m.id}` : "unresolved";
            return `${modelKey}::${t.role}`;
          },
          (t, index, hooks) =>
            runSingleSubagent(bridge, ctx, { ...t, id: taskIds[index] }, signal, hooks.onWarmupReady),
          {
            warmupTimeoutMs: DEFAULT_WARMUP_TIMEOUT_MS,
            signal,
            onQueuedFollower: (t, index, leaderIndex) => {
              const m = resolveSubagentModel(ctx, t.model);
              bridge.upsertSubagent({
                id: taskIds[index],
                name: t.name,
                role: t.role,
                task: t.task,
                model: m ? `${m.provider}/${m.id}` : t.model || "default",
                status: "queued",
                warmupNote: `Aguardando aquecimento de cache de "${params.tasks[leaderIndex].name}"`,
                startedAt: Date.now(),
                streamText: "",
                toolCalls: [],
              });
            },
          },
        );

        const sections: string[] = [];
        const summaries: SubagentState[] = [];
        for (let i = 0; i < settled.length; i++) {
          const item = settled[i];
          if (item.status === "fulfilled") {
            const r = item.value;
            summaries.push(r);
            const dur = r.endedAt ? ((r.endedAt - r.startedAt) / 1000).toFixed(1) : "?";
            sections.push(
              `### Subagente ${i + 1}: ${r.name} (${r.role}) — ${r.status.toUpperCase()} (${dur}s)\n${
                r.status === "completed" ? r.resultSummary : `Erro: ${r.error}`
              }`,
            );
          } else {
            sections.push(`### Subagente ${i + 1}: ${params.tasks[i].name} — FALHA\n${String(item.reason)}`);
          }
        }

        return {
          content: [{ type: "text", text: sections.join("\n\n---\n\n") }],
          details: { count: summaries.length, subagents: summaries },
        };
      },
    });
  };
}
