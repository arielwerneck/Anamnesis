import { useState } from "react";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Square,
  Wrench,
  XCircle,
} from "lucide-react";
import type { SubagentState } from "@shared/protocol";

interface SubagentsPanelProps {
  subagents: SubagentState[];
  onAbortSubagent: (id: string) => void;
}

const ROLE_LABELS: Record<SubagentState["role"], string> = {
  researcher: "Pesquisador",
  coder: "Programador",
  reviewer: "Revisor",
  computer_operator: "Operador PC",
  general: "Geral",
};

function SubagentCard({
  agent,
  onAbort,
}: {
  agent: SubagentState;
  onAbort: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(agent.status === "running");
  const elapsedSec = (((agent.endedAt ?? Date.now()) - agent.startedAt) / 1000).toFixed(1);

  return (
    <div className="rounded-md border border-divider bg-panel p-3">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
          ) : (
            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-foreground">{agent.name}</span>
              <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                {ROLE_LABELS[agent.role]}
              </span>
              {agent.status === "queued" && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                  <Clock className="h-3 w-3" />
                  Aguardando cache
                </span>
              )}
              {agent.status === "running" && (
                <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Em execução
                </span>
              )}
              {agent.status === "completed" && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Concluído
                </span>
              )}
              {(agent.status === "error" || agent.status === "aborted") && (
                <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
                  <XCircle className="h-3 w-3" />
                  {agent.status === "aborted" ? "Cancelado" : "Erro"}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-muted tabular-nums">
              <span className="truncate">{agent.model}</span>
              <span>·</span>
              <span>{elapsedSec}s</span>
              <span>·</span>
              <span>{agent.toolCalls.length} tools</span>
            </div>
          </div>
        </button>

        {agent.status === "running" && (
          <button
            type="button"
            onClick={() => onAbort(agent.id)}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] font-medium text-rose-200 hover:bg-rose-500/25"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Cancelar
          </button>
        )}
      </div>

      <p className="mt-2 line-clamp-2 text-[11px] text-secondary">{agent.task}</p>
      {agent.status === "queued" && agent.warmupNote && (
        <p className="mt-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
          {agent.warmupNote}
        </p>
      )}

      {expanded && (
        <div className="mt-2.5 space-y-2 border-t border-divider pt-2.5">
          {agent.toolCalls.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {agent.toolCalls.map((tc) => (
                <span
                  key={tc.id}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                    tc.status === "running"
                      ? "border-sky-500/35 bg-sky-500/10 text-sky-200"
                      : tc.status === "error"
                        ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                        : "border-divider bg-canvas text-secondary"
                  }`}
                >
                  <Wrench className="h-2.5 w-2.5" />
                  {tc.name}
                </span>
              ))}
            </div>
          )}

          {(agent.resultSummary || agent.streamText) && (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded border border-divider bg-canvas p-2 font-mono text-[11px] text-foreground">
              {agent.resultSummary || agent.streamText}
            </pre>
          )}

          {agent.error && (
            <div className="rounded border border-rose-500/30 bg-rose-950/20 p-2 text-[11px] text-rose-200">
              {agent.error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SubagentsPanel({ subagents, onAbortSubagent }: SubagentsPanelProps) {
  return (
    <div className="flex h-full flex-col overflow-y-auto p-3">
      {subagents.length === 0 ? (
        <div className="space-y-2.5 rounded-md border border-dashed border-divider p-4 text-xs leading-relaxed text-muted">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Bot className="h-4 w-4 text-sky-400" />
            Orquestração Multi-Agent
          </div>
          <p>
            Nenhum subagente foi disparado nesta sessão. Quando o agente principal delegar tarefas via{" "}
            <code className="font-mono text-secondary">spawn_subagent</code> ou{" "}
            <code className="font-mono text-secondary">run_subagents_parallel</code>, cada worker aparecerá aqui com
            progresso ao vivo e controle individual.
          </p>
          <p className="rounded border border-divider bg-canvas px-2.5 py-2 text-[11px] text-secondary">
            Aquecimento de cache em lote: quando subagentes paralelos compartilham modelo e papel, o líder aquece o
            prefixo primeiro e os irmãos entram logo em seguida lendo o cache quente.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {subagents.map((sa) => (
            <SubagentCard key={sa.id} agent={sa} onAbort={onAbortSubagent} />
          ))}
        </div>
      )}
    </div>
  );
}
