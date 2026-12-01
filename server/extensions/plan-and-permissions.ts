import path from "node:path";
import { type ExtensionAPI, type ExtensionFactory, isToolCallEventType } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { TodoItem } from "../../shared/protocol.js";
import type { HarnessBridge } from "./shared-state.js";

const PLAN_READ_ONLY_TOOLS = [
  "read",
  "grep",
  "find",
  "ls",
  "web_fetch",
  "web_search",
  "memory_read",
  "list_skills",
  "pc_screenshot",
  "pc_list_windows",
  "todo_write",
  "exit_plan_mode",
];

const READ_ONLY_TOOL_SET = new Set([
  ...PLAN_READ_ONLY_TOOLS,
  "enter_plan_mode",
]);

const MUTATING_CUA_TOOLS = new Set([
  "pc_click",
  "pc_type",
  "pc_hotkey",
  "pc_scroll",
  "pc_drag",
  "pc_launch_app",
  "pc_focus_window",
]);

export const DESTRUCTIVE_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\brm\s+-rf\s+(\/|~|\*|\.\.)(\s|$)/i, label: "rm -rf em diretório crítico" },
  { pattern: /Remove-Item\b[^\n]*-Recurse[^\n]*([A-Za-z]:\\(\s|$|"|')|\\(\s|$))/i, label: "Remove-Item recursivo na raiz" },
  { pattern: /\b(format|diskpart|bcdedit)\b/i, label: "utilitário destrutivo de disco/boot" },
  { pattern: /\b(shutdown|Restart-Computer|Stop-Computer)\b/i, label: "desligamento/reinício do sistema" },
  { pattern: /\breg\s+delete\s+HKLM\b/i, label: "exclusão no registro HKLM" },
  { pattern: /\bcipher\s+\/w:/i, label: "limpeza destrutiva de disco" },
];

function isInsideWorkspace(workspaceDir: string, rawTarget: string): boolean {
  if (!rawTarget) return false;
  const base = path.resolve(workspaceDir);
  const resolved = path.resolve(base, rawTarget);
  const rel = path.relative(base, resolved);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function getRiskLevel(toolName: string): "low" | "medium" | "high" {
  if (toolName === "powershell" || toolName === "bash" || toolName === "pc_launch_app") return "high";
  if (MUTATING_CUA_TOOLS.has(toolName) || toolName === "write" || toolName === "edit") return "medium";
  return "low";
}

function summarizeToolArgs(toolName: string, input: Record<string, unknown>): string {
  if (toolName === "powershell" || toolName === "bash") {
    return String(input.command ?? "").slice(0, 220);
  }
  if (toolName === "write" || toolName === "edit") {
    return `Arquivo: ${String(input.path ?? "")}`;
  }
  return JSON.stringify(input).slice(0, 220);
}

export function createPlanAndPermissionsExtension(
  bridge: HarnessBridge,
  onToolsChanged?: () => void,
): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    const activatePlanMode = (enabled: boolean) => {
      if (enabled === bridge.planMode) return;
      // Keep provider tool declarations stable for prompt caching. The tool_call
      // guard below remains the authoritative server-side restriction.
      bridge.planMode = enabled;
      bridge.savedToolsBeforePlan = null;
      bridge.emit("config:updated", { planMode: bridge.planMode });
      onToolsChanged?.();
    };

    const onRequestPlanMode = (enabled: boolean) => {
      activatePlanMode(enabled);
    };

    let wasPlanModeLastTurn = false;

    pi.on("session_start", async (_event, ctx) => {
      wasPlanModeLastTurn = false;
      bridge.on("request:plan_mode", onRequestPlanMode);
      const entries = ctx.sessionManager.getBranch();
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i];
        if (entry.type === "custom" && entry.customType === "todo_state") {
          const data = entry.data as { todos?: TodoItem[] } | undefined;
          if (data?.todos) {
            bridge.setTodos(data.todos);
            break;
          }
        }
      }
    });

    pi.on("session_shutdown", async () => {
      bridge.off("request:plan_mode", onRequestPlanMode);
    });

    pi.on("before_agent_start", async () => {
      // Inject dynamic Plan Mode transitions at the message tail so the leading
      // system prompt remains byte-identical across turns (preserves prefix cache).
      if (bridge.planMode) {
        wasPlanModeLastTurn = true;
        return {
          message: {
            customType: "system-reminder",
            content: [
              "<system-reminder>",
              "MODO PLANEJAMENTO ATIVO (SOMENTE LEITURA).",
              "Você está em modo de análise e planejamento. Ferramentas de escrita, shell e automação destrutiva estão bloqueadas.",
              "Investigue o projeto ou a tela com ferramentas de leitura, organize os passos usando todo_write e, quando estiver pronto para executar, chame exit_plan_mode com um resumo claro do plano para aprovação do usuário.",
              "</system-reminder>",
            ].join("\n"),
            display: false,
          },
        };
      }
      if (wasPlanModeLastTurn) {
        wasPlanModeLastTurn = false;
        return {
          message: {
            customType: "system-reminder",
            content: "<system-reminder>\nModo Planejamento encerrado: ferramentas de execução liberadas nesta sessão.\n</system-reminder>",
            display: false,
          },
        };
      }
      return undefined;
    });

    pi.registerTool({
      name: "todo_write",
      label: "Atualizar Lista de Tarefas",
      description: "Cria ou atualiza a checklist estruturada de tarefas da sessão exibida no painel Plano & Tarefas da GUI.",
      promptSnippet: "Create or update the live checklist of tasks shown in the Anamnesis Plan & Tasks sidebar",
      parameters: Type.Object({
        todos: Type.Array(
          Type.Object({
            id: Type.String({ description: "Identificador curto único (ex.: t1)." }),
            title: Type.String({ description: "Descrição concisa da tarefa." }),
            status: Type.Union([
              Type.Literal("pending"),
              Type.Literal("in_progress"),
              Type.Literal("completed"),
              Type.Literal("blocked"),
            ]),
            notes: Type.Optional(Type.String()),
          }),
        ),
      }),
      async execute(_toolCallId, params) {
        bridge.setTodos(params.todos);
        pi.appendEntry("todo_state", { todos: params.todos });
        const done = params.todos.filter((t) => t.status === "completed").length;
        return {
          content: [
            {
              type: "text",
              text: `Lista de tarefas atualizada (${done}/${params.todos.length} concluídas).`,
            },
          ],
          details: { todos: params.todos },
        };
      },
    });

    pi.registerTool({
      name: "enter_plan_mode",
      label: "Entrar em Modo Planejamento",
      description: "Ativa o modo planejamento (somente leitura) para investigar o problema antes de aplicar alterações.",
      promptSnippet: "Switch to read-only Plan Mode before making risky or multi-step changes",
      parameters: Type.Object({
        reason: Type.Optional(Type.String({ description: "Motivo de entrar no modo planejamento." })),
      }),
      async execute(_toolCallId, params) {
        activatePlanMode(true);
        return {
          content: [
            {
              type: "text",
              text: `Modo Planejamento ativado${params.reason ? `: ${params.reason}` : ""}. Apenas ferramentas de leitura e pc_screenshot/todo_write estão disponíveis até aprovação via exit_plan_mode.`,
            },
          ],
          details: { planMode: true },
        };
      },
    });

    pi.registerTool({
      name: "exit_plan_mode",
      label: "Solicitar Aprovação do Plano",
      description:
        "Apresenta o plano estruturado ao usuário na GUI e solicita confirmação para sair do Modo Planejamento e liberar as ferramentas de execução.",
      promptSnippet: "Present the completed plan to the user for approval and exit Plan Mode",
      parameters: Type.Object({
        planSummary: Type.String({ description: "Resumo claro das etapas, arquivos afetados e riscos do plano." }),
      }),
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        if (!bridge.planMode) {
          return {
            content: [{ type: "text", text: "O Modo Planejamento já estava desativado." }],
            details: { approved: true },
          };
        }

        bridge.setPendingDialogContext({
          toolName: "exit_plan_mode",
          toolArgs: { planSummary: params.planSummary },
          riskLevel: "low",
        });

        let approved = false;
        try {
          approved = await ctx.ui.confirm("Aprovar Plano de Execução?", params.planSummary);
        } finally {
          bridge.setPendingDialogContext(null);
        }

        if (!approved) {
          return {
            content: [
              {
                type: "text",
                text: "O usuário NÃO aprovou a saída do Modo Planejamento. Ajuste o plano conforme necessário.",
              },
            ],
            details: { approved: false },
          };
        }

        activatePlanMode(false);
        return {
          content: [
            {
              type: "text",
              text: "Plano aprovado! Modo Planejamento encerrado e ferramentas de execução restauradas.",
            },
          ],
          details: { approved: true },
        };
      },
    });

    pi.registerCommand("plan", {
      description: "Alterna o Modo Planejamento (somente leitura)",
      handler: async (_args, ctx) => {
        activatePlanMode(!bridge.planMode);
        ctx.ui.notify(
          bridge.planMode ? "Modo Planejamento ativado (somente leitura)." : "Modo Planejamento desativado.",
          "info",
        );
      },
    });

    pi.on("tool_call", async (event, ctx) => {
      // 1) Guardião do Modo Planejamento
      if (bridge.planMode && !READ_ONLY_TOOL_SET.has(event.toolName)) {
        return {
          block: true,
          reason:
            "Modo Planejamento ativo (somente leitura). Chame exit_plan_mode com o resumo do plano para pedir aprovação ao usuário.",
        };
      }

      // 2) Guardião fixo contra comandos catastróficos
      if (isToolCallEventType("powershell", event) || isToolCallEventType("bash", event)) {
        const cmd = String(event.input.command ?? "");
        for (const rule of DESTRUCTIVE_PATTERNS) {
          if (rule.pattern.test(cmd)) {
            return {
              block: true,
              reason: `Comando bloqueado pela proteção fixa de segurança (${rule.label}).`,
            };
          }
        }
      }

      // 3) Ferramentas somente leitura passam sem prompt
      if (READ_ONLY_TOOL_SET.has(event.toolName)) {
        return undefined;
      }

      // 4) Kill switch do Computer Use
      if (MUTATING_CUA_TOOLS.has(event.toolName) && !bridge.computerUseEnabled) {
        return {
          block: true,
          reason: "Computer Use está pausado pelo usuário (Kill Switch ativo).",
        };
      }

      const mode = bridge.permissionMode;
      if (mode === "autonomous") {
        return undefined;
      }

      if (mode === "workspace_auto") {
        if (isToolCallEventType("write", event) || isToolCallEventType("edit", event)) {
          if (isInsideWorkspace(bridge.workspaceDir, String(event.input.path ?? ""))) {
            return undefined;
          }
        }
        if (
          event.toolName === "memory_write" ||
          event.toolName === "memory_delete" ||
          event.toolName === "save_skill" ||
          event.toolName === "spawn_subagent" ||
          event.toolName === "run_subagents_parallel"
        ) {
          return undefined;
        }
      }

      if (mode !== "strict" && bridge.sessionAllowedTools.has(event.toolName)) {
        return undefined;
      }

      if (!ctx.hasUI) {
        return {
          block: true,
          reason: `Permissão negada automaticamente para "${event.toolName}" (sem UI interativa).`,
        };
      }

      const options =
        mode === "strict"
          ? ["Permitir uma vez", "Bloquear"]
          : ["Permitir uma vez", "Permitir esta ferramenta nesta sessão", "Bloquear"];

      const inputRecord = event.input as Record<string, unknown>;
      bridge.setPendingDialogContext({
        toolName: event.toolName,
        toolArgs: inputRecord,
        riskLevel: getRiskLevel(event.toolName),
      });

      let choice: string | undefined;
      try {
        choice = await ctx.ui.select(
          `Autorizar ferramenta: ${event.toolName}`,
          options,
        );
      } finally {
        bridge.setPendingDialogContext(null);
      }

      if (choice === "Permitir uma vez") {
        return undefined;
      }
      if (choice === "Permitir esta ferramenta nesta sessão") {
        bridge.sessionAllowedTools.add(event.toolName);
        return undefined;
      }

      return {
        block: true,
        reason: `Ação "${event.toolName}" (${summarizeToolArgs(event.toolName, inputRecord)}) recusada pelo usuário.`,
      };
    });
  };
}
