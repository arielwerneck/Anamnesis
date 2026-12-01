import { useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Layers,
  ListChecks,
  MessageSquarePlus,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import type { HarnessStateSnapshot, SkillRecord, TodoItem, ToolCatalogItem } from "@shared/protocol";

type SidebarTab = "sessions" | "todos" | "memory" | "tools";

interface LeftSidebarProps {
  state: HarnessStateSnapshot;
  skills: SkillRecord[];
  memory: { global: string; project: string; globalPath: string; projectPath: string } | null;
  onNewSession: () => void;
  onSwitchSession: (path: string) => void;
  onCompactSession: () => void;
  onOpenMemoryModal: (tab: "memory" | "skills") => void;
}

const CATEGORY_LABELS: Record<ToolCatalogItem["category"], string> = {
  core: "Código & Shell",
  computer: "Controle do PC (Windows)",
  multiagent: "Multi-Agentes",
  plan: "Planejamento & Tarefas",
  claude: "Web, Memória & Skills",
  mcp: "MCP Externo",
  other: "Outras",
};

function TodoStatusIcon({ status }: { status: TodoItem["status"] }) {
  if (status === "completed") return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  if (status === "in_progress") return <Clock className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  if (status === "blocked") return <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />;
  return <Circle className="h-3.5 w-3.5 shrink-0 text-[#60738F]" />;
}

export function LeftSidebar({
  state,
  skills,
  memory,
  onNewSession,
  onSwitchSession,
  onCompactSession,
  onOpenMemoryModal,
}: LeftSidebarProps) {
  const [collapsed, setCollapsed] = useState(() => typeof window !== "undefined" && window.innerWidth < 1024);
  const [tab, setTab] = useState<SidebarTab>("sessions");
  const [toolFilter, setToolFilter] = useState("");

  if (collapsed) {
    return (
      <aside className="flex w-11 shrink-0 flex-col items-center gap-2 border-r border-[#222B3A] bg-[#10151F] py-2.5">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="rounded p-1.5 text-[#9FB0C7] hover:bg-[#1B2433] hover:text-[#E6EDF3]"
          title="Expandir painel lateral"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("sessions");
            setCollapsed(false);
          }}
          className={`rounded p-1.5 ${tab === "sessions" ? "bg-sky-500/15 text-sky-300" : "text-[#8EA1BB] hover:bg-[#1B2433]"}`}
          title="Sessões"
        >
          <Layers className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("todos");
            setCollapsed(false);
          }}
          className={`rounded p-1.5 ${tab === "todos" ? "bg-sky-500/15 text-sky-300" : "text-[#8EA1BB] hover:bg-[#1B2433]"}`}
          title="Plano & Tarefas"
        >
          <ListChecks className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("memory");
            setCollapsed(false);
          }}
          className={`rounded p-1.5 ${tab === "memory" ? "bg-sky-500/15 text-sky-300" : "text-[#8EA1BB] hover:bg-[#1B2433]"}`}
          title="Memória & Skills"
        >
          <BookOpen className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("tools");
            setCollapsed(false);
          }}
          className={`rounded p-1.5 ${tab === "tools" ? "bg-sky-500/15 text-sky-300" : "text-[#8EA1BB] hover:bg-[#1B2433]"}`}
          title="Ferramentas"
        >
          <Wrench className="h-4 w-4" />
        </button>
      </aside>
    );
  }

  const pct = state.contextUsage.percent ?? 0;
  const completedTodos = state.todos.filter((t) => t.status === "completed").length;

  const filteredTools = state.tools.filter(
    (t) =>
      !toolFilter.trim() ||
      t.name.toLowerCase().includes(toolFilter.toLowerCase()) ||
      t.description.toLowerCase().includes(toolFilter.toLowerCase()),
  );

  const groupedTools = filteredTools.reduce<Record<string, ToolCatalogItem[]>>((acc, t) => {
    const label = CATEGORY_LABELS[t.category] || "Outras";
    if (!acc[label]) acc[label] = [];
    acc[label].push(t);
    return acc;
  }, {});

  return (
    <aside className="flex w-60 xl:w-72 shrink-0 flex-col border-r border-[#222B3A] bg-[#10151F]">
      <div className="flex items-center justify-between border-b border-[#222B3A] px-2.5 py-2">
        <div className="grid flex-1 grid-cols-4 gap-1">
          {(
            [
              { id: "sessions", label: "Sessões", icon: Layers },
              { id: "todos", label: `Tarefas${state.todos.length ? ` (${state.todos.length})` : ""}`, icon: ListChecks },
              { id: "memory", label: "Memória", icon: BookOpen },
              { id: "tools", label: "Tools", icon: Wrench },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded py-1 text-[10px] font-medium transition-colors ${
                  active
                    ? "bg-sky-500/15 text-sky-300"
                    : "text-[#8EA1BB] hover:bg-[#18202E] hover:text-[#DCE6F2]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="truncate max-w-full px-0.5">{item.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="ml-1 rounded p-1.5 text-[#8EA1BB] hover:bg-[#18202E] hover:text-[#E6EDF3]"
          title="Recolher barra lateral"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {tab === "sessions" && (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={onNewSession}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-sky-500/35 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/25"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              Nova Sessão
            </button>

            <div className="rounded-md border border-[#222B3A] bg-[#0B0E14] p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-[#9FB0C7]">Janela de Contexto</span>
                <span className="tabular-nums font-mono text-[#D6E0EC]">
                  {state.contextUsage.tokens !== null
                    ? `${Math.round(state.contextUsage.tokens / 1000)}k`
                    : "—"}{" "}
                  / {state.contextUsage.contextWindow ? `${Math.round(state.contextUsage.contextWindow / 1000)}k` : "—"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1B2433]">
                <div
                  className={`h-full transition-all ${
                    pct > 80 ? "bg-rose-500" : pct > 55 ? "bg-amber-400" : "bg-sky-400"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="tabular-nums text-[11px] text-[#7D90AA]">
                  {state.contextUsage.percent !== null ? `${state.contextUsage.percent.toFixed(1)}% usado` : "Pronto"}
                </span>
                <button
                  type="button"
                  onClick={onCompactSession}
                  disabled={state.isStreaming}
                  className="inline-flex items-center gap-1 rounded border border-[#263144] bg-[#151C28] px-2 py-0.5 text-[11px] font-medium text-[#C8D4E3] hover:bg-[#1D2638] disabled:opacity-50"
                >
                  <Minimize2 className="h-3 w-3" />
                  Compactar
                </button>
              </div>
            </div>

            <details className="rounded-md border border-[#222B3A] bg-[#0B0E14] px-2.5 py-2 text-xs text-[#B8C6D8]">
              <summary className="cursor-pointer font-medium text-[#D6E0EC]">Uso de tokens da sessão</summary>
              <div className="mt-2 space-y-1.5 tabular-nums" aria-live="polite">
                {state.tokenUsage.requests === 0 ? (
                  <p className="leading-relaxed text-[#9FB0C7]">Os dados aparecerão após uma resposta com métricas de uso.</p>
                ) : (
                  <>
                    <div className="flex justify-between gap-3"><span>Requisições</span><span>{state.tokenUsage.requests.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Entrada sem cache</span><span>{state.tokenUsage.input.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Leitura de cache</span><span>{state.tokenUsage.cacheRead.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Gravação em cache</span><span>{state.tokenUsage.cacheWrite.toLocaleString("pt-BR")}</span></div>
                    {state.tokenUsage.cacheWrite1h !== null && <div className="flex justify-between gap-3"><span>Gravação de 1 h</span><span>{state.tokenUsage.cacheWrite1h.toLocaleString("pt-BR")}</span></div>}
                    <div className="flex justify-between gap-3"><span>Saída</span><span>{state.tokenUsage.output.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Leitura em cache</span><span>{state.tokenUsage.cacheHitPercent === null ? "—" : `${state.tokenUsage.cacheHitPercent.toFixed(1)}%`}</span></div>
                    <p className="pt-1 leading-relaxed text-[#9FB0C7]">Dados informados pelo SDK para a sessão principal. Subagentes não estão incluídos; o provedor pode não informar cache.</p>
                  </>
                )}
              </div>
            </details>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-[#C8D4E3]">Histórico do Workspace</h3>
              {state.sessions.length === 0 ? (
                <p className="rounded-md border border-dashed border-[#263144] p-3 text-xs text-[#7D90AA]">
                  Sessão atual ainda sem histórico salvo em disco. Envie uma mensagem para gravar automaticamente.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {state.sessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSwitchSession(s.path)}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        s.isActive
                          ? "border-sky-500/45 bg-sky-500/10 text-[#F0F6FC]"
                          : "border-[#222B3A] bg-[#131926] text-[#B8C6D8] hover:border-[#324056] hover:bg-[#182030]"
                      }`}
                    >
                      <div className="truncate text-xs font-medium">{s.name}</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[#7D90AA] tabular-nums">
                        <span>{s.messageCount} msgs</span>
                        <span>{new Date(s.updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "todos" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#C8D4E3]">Plano & Tarefas</h3>
              <span className="tabular-nums text-[11px] text-[#8EA1BB]">
                {completedTodos}/{state.todos.length}
              </span>
            </div>

            {state.planMode && (
              <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                Modo Planejamento ativo: somente ferramentas de leitura e planejamento estão liberadas.
              </div>
            )}

            {state.todos.length === 0 ? (
              <div className="rounded-md border border-dashed border-[#263144] p-3 text-xs leading-relaxed text-[#7D90AA]">
                Nenhuma tarefa ativa ainda. Quando o agente executar fluxos multi-etapas com{" "}
                <code className="font-mono text-[#B5C6DC]">todo_write</code>, o progresso aparecerá aqui em tempo real.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {state.todos.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-md border border-[#222B3A] bg-[#131926] p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <TodoStatusIcon status={t.status} />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-xs font-medium ${
                            t.status === "completed" ? "text-[#7D90AA] line-through" : "text-[#E6EDF3]"
                          }`}
                        >
                          {t.title}
                        </div>
                        {t.notes && <p className="mt-1 text-[11px] text-[#8EA1BB]">{t.notes}</p>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "memory" && (
          <div className="flex flex-col gap-3">
            <div className="rounded-md border border-[#222B3A] bg-[#131926] p-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#E6EDF3]">Memória Persistente</h3>
                <button
                  type="button"
                  onClick={() => onOpenMemoryModal("memory")}
                  className="rounded bg-sky-600/20 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-600/30"
                >
                  Editar
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#8EA1BB]">
                Projeto:{" "}
                <span className="tabular-nums text-[#DCE6F2]">
                  {memory?.project.trim() ? `${memory.project.trim().split("\n").length} linha(s)` : "vazia"}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#8EA1BB]">
                Global:{" "}
                <span className="tabular-nums text-[#DCE6F2]">
                  {memory?.global.trim() ? `${memory.global.trim().split("\n").length} linha(s)` : "vazia"}
                </span>
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#C8D4E3]">Skills ({skills.length})</h3>
                <button
                  type="button"
                  onClick={() => onOpenMemoryModal("skills")}
                  className="inline-flex items-center gap-1 rounded bg-[#1A2333] px-2 py-0.5 text-[11px] font-medium text-[#D6E0EC] hover:bg-[#232F44]"
                >
                  <Sparkles className="h-3 w-3 text-sky-400" />
                  Gerenciar
                </button>
              </div>

              {skills.length === 0 ? (
                <div className="rounded-md border border-dashed border-[#263144] p-3 text-xs leading-relaxed text-[#7D90AA]">
                  Nenhuma skill cadastrada. Crie procedimentos reutilizáveis (SKILL.md) pelo botão Gerenciar ou peça à LLM via{" "}
                  <code className="font-mono text-[#B5C6DC]">save_skill</code>.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {skills.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => onOpenMemoryModal("skills")}
                      className="w-full rounded-md border border-[#222B3A] bg-[#131926] p-2.5 text-left hover:border-[#324056]"
                    >
                      <div className="font-mono text-xs font-medium text-sky-300">{s.name}</div>
                      {s.description && <p className="mt-1 line-clamp-2 text-[11px] text-[#8EA1BB]">{s.description}</p>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "tools" && (
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#70829C]" />
              <input
                type="text"
                value={toolFilter}
                onChange={(e) => setToolFilter(e.target.value)}
                placeholder="Filtrar ferramentas..."
                className="w-full rounded-md border border-[#263144] bg-[#0B0E14] py-1.5 pl-8 pr-2.5 text-xs text-[#E6EDF3] placeholder-[#70829C] focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-3">
              {Object.entries(groupedTools).map(([group, list]) => (
                <div key={group}>
                  <h4 className="mb-1.5 text-[11px] font-semibold text-[#9FB0C7]">{group}</h4>
                  <div className="flex flex-col gap-1">
                    {list.map((t) => (
                      <div
                        key={t.name}
                        className="rounded border border-[#222B3A] bg-[#131926] px-2 py-1.5"
                        title={t.description}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-[11px] font-medium text-[#E6EDF3]">{t.name}</span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              t.active
                                ? "bg-emerald-500/10 text-emerald-300"
                                : "bg-[#1C2536] text-[#7D90AA]"
                            }`}
                          >
                            {t.active ? "Ativa" : "Inativa"}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[#7D90AA]">{t.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
