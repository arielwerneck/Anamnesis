import { useState } from "react";
import {
  AlertTriangle,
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
  Scissors,
  Search,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import type {
  CacheRebuildReason,
  HarnessStateSnapshot,
  SkillRecord,
  TodoItem,
  ToolCatalogItem,
} from "@shared/protocol";

const REBUILD_REASON_LABELS: Record<CacheRebuildReason, string> = {
  initial: "Cache inicial",
  compaction: "Compactação",
  batch_prune: "Poda em lote",
  model_change: "Troca de modelo",
  thinking_change: "Troca de Thinking",
  unexpected_prefix_miss: "Miss inesperado",
};

type SidebarTab = "sessions" | "todos" | "memory" | "tools";

interface LeftSidebarProps {
  state: HarnessStateSnapshot;
  skills: SkillRecord[];
  memory: { global: string; project: string; globalPath: string; projectPath: string } | null;
  onNewSession: () => void;
  onSwitchSession: (path: string) => void;
  onCompactSession: () => void;
  onPruneObservations: () => void;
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
  return <Circle className="h-3.5 w-3.5 shrink-0 text-muted" />;
}

export function LeftSidebar({
  state,
  skills,
  memory,
  onNewSession,
  onSwitchSession,
  onCompactSession,
  onPruneObservations,
  onOpenMemoryModal,
}: LeftSidebarProps) {
  const [collapsed, setCollapsed] = useState(() => typeof window !== "undefined" && window.innerWidth < 1024);
  const [tab, setTab] = useState<SidebarTab>("sessions");
  const [toolFilter, setToolFilter] = useState("");

  if (collapsed) {
    return (
      <aside className="flex w-11 shrink-0 flex-col items-center gap-2 border-r border-divider bg-panel py-2.5">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="rounded p-1.5 text-secondary hover:bg-surface-hover hover:text-foreground"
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
          className={`rounded p-1.5 ${tab === "sessions" ? "bg-sky-500/15 text-sky-300" : "text-muted hover:bg-surface-hover"}`}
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
          className={`rounded p-1.5 ${tab === "todos" ? "bg-sky-500/15 text-sky-300" : "text-muted hover:bg-surface-hover"}`}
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
          className={`rounded p-1.5 ${tab === "memory" ? "bg-sky-500/15 text-sky-300" : "text-muted hover:bg-surface-hover"}`}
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
          className={`rounded p-1.5 ${tab === "tools" ? "bg-sky-500/15 text-sky-300" : "text-muted hover:bg-surface-hover"}`}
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
    <aside className="flex w-60 xl:w-64 shrink-0 flex-col border-r border-divider bg-panel">
      <div className="flex items-center justify-between border-b border-divider px-2.5 py-2">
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
                    : "text-muted hover:bg-elevated hover:text-foreground"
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
          className="ml-1 rounded p-1.5 text-muted hover:bg-elevated hover:text-foreground"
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
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-strong bg-surface-hover px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              Nova Sessão
            </button>

            <div className="rounded-md border border-divider bg-canvas p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-secondary">Janela de Contexto</span>
                <span className="tabular-nums font-mono text-foreground">
                  {state.contextUsage.tokens !== null
                    ? `${Math.round(state.contextUsage.tokens / 1000)}k`
                    : "—"}{" "}
                  / {state.contextUsage.contextWindow ? `${Math.round(state.contextUsage.contextWindow / 1000)}k` : "—"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                <div
                  className={`h-full transition-all ${
                    pct > 80 ? "bg-rose-500" : pct > 55 ? "bg-amber-400" : "bg-sky-400"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="tabular-nums text-[11px] text-muted">
                  {state.contextUsage.percent !== null ? `${state.contextUsage.percent.toFixed(1)}% usado` : "Pronto"}
                </span>
                <button
                  type="button"
                  onClick={onCompactSession}
                  disabled={state.isStreaming}
                  className="inline-flex items-center gap-1 rounded border border-divider bg-elevated px-2 py-0.5 text-[11px] font-medium text-secondary hover:bg-surface-hover disabled:opacity-50"
                >
                  <Minimize2 className="h-3 w-3" />
                  Compactar
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-divider pt-2">
                <span className="tabular-nums text-[10px] text-muted">
                  Mascaradas: {state.contextUsage.observationMasking?.maskedEntries ?? 0} · Elegíveis:{" "}
                  {state.contextUsage.observationMasking?.prunableEntries ?? 0}
                </span>
                <button
                  type="button"
                  onClick={onPruneObservations}
                  disabled={state.isStreaming || !(state.contextUsage.observationMasking?.prunableEntries)}
                  title="Mascara em lote toolResults antigos via context_edit (>80k chars ou ≥3 screenshots), preservando os 6 resultados recentes"
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-divider bg-elevated px-2 py-0.5 text-[10px] font-medium text-secondary hover:bg-surface-hover disabled:opacity-50"
                >
                  <Scissors className="h-3 w-3" />
                  Podar antigas
                </button>
              </div>
            </div>

            <details className="rounded-md border border-divider bg-canvas px-2.5 py-2 text-xs text-secondary">
              <summary className="flex cursor-pointer items-center justify-between gap-2 font-medium text-foreground">
                <span>Uso de tokens da sessão</span>
                {state.tokenUsage.requests > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                      state.tokenUsage.unexpectedCacheBreaks > 0
                        ? "bg-amber-500/15 text-amber-200"
                        : (state.tokenUsage.cacheHitPercent ?? 0) >= 70
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-elevated text-secondary"
                    }`}
                  >
                    {state.tokenUsage.unexpectedCacheBreaks > 0 && <AlertTriangle className="h-3 w-3" />}
                    {state.tokenUsage.cacheHitPercent === null
                      ? `${state.tokenUsage.requests} req`
                      : `${state.tokenUsage.cacheHitPercent.toFixed(0)}% cache`}
                  </span>
                )}
              </summary>
              <div className="mt-2 space-y-1.5 tabular-nums" aria-live="polite">
                {state.tokenUsage.requests === 0 ? (
                  <p className="leading-relaxed text-secondary">Os dados aparecerão após uma resposta com métricas de uso.</p>
                ) : (
                  <>
                    <div className="flex justify-between gap-3"><span>Requisições</span><span>{state.tokenUsage.requests.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Entrada sem cache</span><span>{state.tokenUsage.input.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Leitura de cache</span><span>{state.tokenUsage.cacheRead.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Gravação em cache</span><span>{state.tokenUsage.cacheWrite.toLocaleString("pt-BR")}</span></div>
                    {state.tokenUsage.cacheWrite1h !== null && <div className="flex justify-between gap-3"><span>Gravação de 1 h</span><span>{state.tokenUsage.cacheWrite1h.toLocaleString("pt-BR")}</span></div>}
                    <div className="flex justify-between gap-3"><span>Saída</span><span>{state.tokenUsage.output.toLocaleString("pt-BR")}</span></div>
                    <div className="flex justify-between gap-3"><span>Leitura em cache</span><span>{state.tokenUsage.cacheHitPercent === null ? "—" : `${state.tokenUsage.cacheHitPercent.toFixed(1)}%`}</span></div>

                    {state.tokenUsage.unexpectedCacheBreaks > 0 && (
                      <div className="mt-1.5 flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] leading-snug text-amber-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Quebra silenciosa de cache detectada ({state.tokenUsage.unexpectedCacheBreaks}x): provável expiração de TTL (&gt;5 min ocioso) ou mutação de prefixo.
                        </span>
                      </div>
                    )}

                    {state.tokenUsage.recentRequests.length > 0 && (
                      <div className="mt-2 border-t border-divider pt-2">
                        <div className="mb-1 text-[11px] font-medium text-foreground">Últimas requisições</div>
                        <div className="space-y-1">
                          {state.tokenUsage.recentRequests.map((req) => (
                            <div
                              key={`${req.index}-${req.kind}`}
                              className="flex flex-wrap items-center justify-between gap-1 rounded border border-divider bg-panel px-1.5 py-1 text-[10px]"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-foreground">#{req.index}</span>
                                <span className="text-secondary">
                                  {req.cacheHitPercent === null ? "—" : `${req.cacheHitPercent.toFixed(0)}%`}
                                </span>
                                {req.rebuildReason && (
                                  <span
                                    className={`rounded px-1 py-0.5 font-medium ${
                                      req.rebuildReason === "unexpected_prefix_miss"
                                        ? "bg-amber-500/15 text-amber-200"
                                        : req.rebuildReason === "initial"
                                          ? "bg-sky-500/15 text-sky-300"
                                          : "bg-elevated text-secondary"
                                    }`}
                                  >
                                    {REBUILD_REASON_LABELS[req.rebuildReason]}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-muted">
                                R:{req.cacheRead.toLocaleString("pt-BR")} · W:{req.cacheWrite.toLocaleString("pt-BR")}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="pt-1 leading-relaxed text-secondary">Dados informados pelo SDK para a sessão principal. Subagentes não estão incluídos; o provedor pode não informar cache.</p>
                  </>
                )}
              </div>
            </details>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-secondary">Histórico do Workspace</h3>
              {state.sessions.length === 0 ? (
                <p className="rounded-md border border-dashed border-divider p-3 text-xs text-muted">
                  Sessão atual ainda sem histórico salvo em disco. Envie uma mensagem para gravar automaticamente.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {state.sessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSwitchSession(s.path)}
                      className={`w-full rounded-md px-2.5 py-2 text-left transition-colors ${
                        s.isActive
                          ? "bg-surface-hover text-foreground"
                          : "bg-transparent text-secondary hover:bg-surface-hover"
                      }`}
                    >
                      <div className="truncate text-xs font-medium">{s.name}</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-muted tabular-nums">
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
              <h3 className="text-xs font-semibold text-secondary">Plano & Tarefas</h3>
              <span className="tabular-nums text-[11px] text-muted">
                {completedTodos}/{state.todos.length}
              </span>
            </div>

            {state.planMode && (
              <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                Modo Planejamento ativo: somente ferramentas de leitura e planejamento estão liberadas.
              </div>
            )}

            {state.todos.length === 0 ? (
              <div className="rounded-md border border-dashed border-divider p-3 text-xs leading-relaxed text-muted">
                Nenhuma tarefa ativa ainda. Quando o agente executar fluxos multi-etapas com{" "}
                <code className="font-mono text-secondary">todo_write</code>, o progresso aparecerá aqui em tempo real.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {state.todos.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-md border border-divider bg-panel p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <TodoStatusIcon status={t.status} />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-xs font-medium ${
                            t.status === "completed" ? "text-muted line-through" : "text-foreground"
                          }`}
                        >
                          {t.title}
                        </div>
                        {t.notes && <p className="mt-1 text-[11px] text-muted">{t.notes}</p>}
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
            <div className="rounded-md border border-divider bg-panel p-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">Memória Persistente</h3>
                <button
                  type="button"
                  onClick={() => onOpenMemoryModal("memory")}
                  className="rounded bg-sky-600/20 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-600/30"
                >
                  Editar
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                Projeto:{" "}
                <span className="tabular-nums text-foreground">
                  {memory?.project.trim() ? `${memory.project.trim().split("\n").length} linha(s)` : "vazia"}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                Global:{" "}
                <span className="tabular-nums text-foreground">
                  {memory?.global.trim() ? `${memory.global.trim().split("\n").length} linha(s)` : "vazia"}
                </span>
              </p>
              <p className="mt-2 rounded border border-divider bg-canvas px-2 py-1 text-[10px] leading-relaxed text-muted">
                Snapshot congelado no início da sessão (cache-safe); edições entram via{" "}
                <code className="font-mono text-secondary">&lt;system-reminder&gt;</code>.
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-secondary">Skills ({skills.length})</h3>
                <button
                  type="button"
                  onClick={() => onOpenMemoryModal("skills")}
                  className="inline-flex items-center gap-1 rounded bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-surface-hover"
                >
                  <Sparkles className="h-3 w-3 text-sky-400" />
                  Gerenciar
                </button>
              </div>

              {skills.length === 0 ? (
                <div className="rounded-md border border-dashed border-divider p-3 text-xs leading-relaxed text-muted">
                  Nenhuma skill cadastrada. Crie procedimentos reutilizáveis (SKILL.md) pelo botão Gerenciar ou peça à LLM via{" "}
                  <code className="font-mono text-secondary">save_skill</code>.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {skills.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => onOpenMemoryModal("skills")}
                      className="w-full rounded-md border border-divider bg-panel p-2.5 text-left hover:border-strong"
                    >
                      <div className="font-mono text-xs font-medium text-sky-300">{s.name}</div>
                      {s.description && <p className="mt-1 line-clamp-2 text-[11px] text-muted">{s.description}</p>}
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
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" />
              <input
                type="text"
                value={toolFilter}
                onChange={(e) => setToolFilter(e.target.value)}
                placeholder="Filtrar ferramentas..."
                className="w-full rounded-md border border-divider bg-canvas py-1.5 pl-8 pr-2.5 text-xs text-foreground placeholder-muted focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-md border border-divider bg-canvas px-2.5 py-1.5 text-[11px] text-secondary">
              <span>Anti-loop ativo (janela de 12 leituras · ciclos A↔B)</span>
              <span className="shrink-0 font-mono text-foreground tabular-nums">
                {state.tools.filter((t) => t.active).length}/{state.tools.length}
              </span>
            </div>

            <div className="flex flex-col gap-3">
              {Object.entries(groupedTools).map(([group, list]) => (
                <div key={group}>
                  <h4 className="mb-1.5 text-[11px] font-semibold text-secondary">{group}</h4>
                  <div className="flex flex-col gap-1">
                    {list.map((t) => (
                      <div
                        key={t.name}
                        className="rounded border border-divider bg-panel px-2 py-1.5"
                        title={t.description}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-[11px] font-medium text-foreground">{t.name}</span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              t.active
                                ? "bg-emerald-500/10 text-emerald-300"
                                : "bg-surface-hover text-muted"
                            }`}
                          >
                            {t.active ? "Ativa" : "Inativa"}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{t.description}</p>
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
