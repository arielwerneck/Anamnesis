import { Bot, FileDiff, Monitor, PanelRightClose, PanelRightOpen } from "lucide-react";
import type { HarnessStateSnapshot } from "@shared/protocol";
import { ComputerUsePanel } from "./ComputerUsePanel";
import { FilesDiffPanel } from "./FilesDiffPanel";
import { SubagentsPanel } from "./SubagentsPanel";

export type InspectorTab = "computer" | "subagents" | "files";

interface RightInspectorProps {
  state: HarnessStateSnapshot;
  activeTab: InspectorTab;
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  onChangeTab: (tab: InspectorTab) => void;
  onCapture: () => void;
  onListWindows: () => void;
  onFocusWindow: (opts: { handle?: string; titleContains?: string }) => void;
  onClickElement: (elementId: number) => void;
  onToggleCua: (enabled: boolean) => void;
  onAbortSubagent: (id: string) => void;
}

export function RightInspector({
  state,
  activeTab,
  collapsed,
  onCollapseChange,
  onChangeTab,
  onCapture,
  onListWindows,
  onFocusWindow,
  onClickElement,
  onToggleCua,
  onAbortSubagent,
}: RightInspectorProps) {
  const runningSubagents = state.subagents.filter((s) => s.status === "running").length;

  if (collapsed) {
    return (
      <aside className="flex w-11 shrink-0 flex-col items-center gap-2 border-l border-divider bg-panel py-2.5">
        <button
          type="button"
          onClick={() => onCollapseChange(false)}
          className="rounded p-1.5 text-[#b6b6b6] hover:bg-surface-hover hover:text-foreground"
          title="Expandir inspetor"
        >
          <PanelRightOpen className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            onChangeTab("computer");
            onCollapseChange(false);
          }}
          className={`rounded p-1.5 ${activeTab === "computer" ? "bg-sky-500/15 text-sky-300" : "text-[#ababab] hover:bg-surface-hover"}`}
          title="Controle do PC"
        >
          <Monitor className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            onChangeTab("subagents");
            onCollapseChange(false);
          }}
          className={`rounded p-1.5 ${activeTab === "subagents" ? "bg-sky-500/15 text-sky-300" : "text-[#ababab] hover:bg-surface-hover"}`}
          title="Multi-Agentes"
        >
          <Bot className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            onChangeTab("files");
            onCollapseChange(false);
          }}
          className={`rounded p-1.5 ${activeTab === "files" ? "bg-sky-500/15 text-sky-300" : "text-[#ababab] hover:bg-surface-hover"}`}
          title="Arquivos & Diffs"
        >
          <FileDiff className="h-4 w-4" />
        </button>
      </aside>
    );
  }

  return (
    <aside className="flex w-[320px] max-w-[40vw] xl:w-[360px] shrink-0 flex-col border-l border-divider bg-panel">
      <div className="flex items-center justify-between border-b border-divider px-2.5 py-2">
        <div className="flex flex-1 gap-1">
          <button
            type="button"
            onClick={() => onChangeTab("computer")}
            aria-label="Controle do PC"
            className={`flex flex-1 items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
              activeTab === "computer"
                ? "bg-sky-500/15 text-sky-300"
                : "text-[#ababab] hover:bg-[#292929] hover:text-[#e4e4e4]"
            }`}
          >
            <Monitor className="h-3.5 w-3.5" />
            <span>Controle</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab("subagents")}
            aria-label="Multi-Agentes"
            className={`flex flex-1 items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
              activeTab === "subagents"
                ? "bg-sky-500/15 text-sky-300"
                : "text-[#ababab] hover:bg-[#292929] hover:text-[#e4e4e4]"
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Agentes</span>
            {state.subagents.length > 0 && (
              <span
                className={`tabular-nums rounded px-1.5 py-0.5 text-[10px] ${
                  runningSubagents > 0
                    ? "bg-sky-500/25 text-sky-200"
                    : "bg-[#303030] text-[#b6b6b6]"
                }`}
              >
                {state.subagents.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeTab("files")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
              activeTab === "files"
                ? "bg-sky-500/15 text-sky-300"
                : "text-[#ababab] hover:bg-[#292929] hover:text-[#e4e4e4]"
            }`}
          >
            <FileDiff className="h-3.5 w-3.5" />
            Arquivos
            {state.modifiedFiles.length > 0 && (
              <span className="tabular-nums rounded bg-[#303030] px-1.5 py-0.5 text-[10px] text-[#b6b6b6]">
                {state.modifiedFiles.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onCollapseChange(true)}
          className="ml-1 rounded p-1.5 text-[#ababab] hover:bg-[#292929] hover:text-foreground"
          title="Recolher inspetor"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {activeTab === "computer" && (
          <ComputerUsePanel
            state={state}
            onCapture={onCapture}
            onListWindows={onListWindows}
            onFocusWindow={onFocusWindow}
            onClickElement={onClickElement}
            onToggleCua={onToggleCua}
          />
        )}
        {activeTab === "subagents" && (
          <SubagentsPanel subagents={state.subagents} onAbortSubagent={onAbortSubagent} />
        )}
        {activeTab === "files" && (
          <FilesDiffPanel key={JSON.stringify([state.workspaceDir, state.sessionId])} workspaceDir={state.workspaceDir} modifiedFiles={state.modifiedFiles} />
        )}
      </div>
    </aside>
  );
}
