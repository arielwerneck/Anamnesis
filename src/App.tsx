import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { ChatWorkspace } from "./components/ChatWorkspace";
import { LeftSidebar } from "./components/LeftSidebar";
import { MemorySkillModal } from "./components/MemorySkillModal";
import { type InspectorTab, RightInspector } from "./components/RightInspector";
import { SettingsModal } from "./components/SettingsModal";
import { TopBar } from "./components/TopBar";
import { useHarness } from "./hooks/useHarness";

import { useAppearance } from "./hooks/useAppearance";
import type { Appearance } from "@shared/appearance";

export function App() {
  const {
    connected,
    state,
    toasts,
    dismissToast,
    skills,
    memory,
    sendPrompt,
    abortCurrent,
    abortAll,
    abortSubagent,
    respondUI,
    setPlanMode,
    setPermissionMode,
    setComputerUseEnabled,
    setModel,
    setExecutorModel,
    setThinkingLevel,
    captureScreen,
    listWindows,
    focusWindow,
    clickElement,
    newSession,
    switchSession,
    compactSession,
    pruneObservations,
    setWorkspace,
    saveProviders,
    discoverLocalModels,
    saveMemory,
    saveSkill,
  } = useHarness();

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("computer");
  const [inspectorCollapsed, setInspectorCollapsed] = useState(() => window.innerWidth < 1280);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryModalTab, setMemoryModalTab] = useState<"memory" | "skills" | null>(null);

  const [preview, setPreview] = useState<Appearance | null>(null);
  const fontError = useAppearance(preview ?? state?.providerSettings.appearance);

  if (!state) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-canvas text-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
        <div className="text-sm font-medium">Conectando ao Anamnesis Harness...</div>
        <div className="text-xs text-muted">
          Aguardando conexão com o servidor local em {window.location.host}.
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas text-foreground">
      <TopBar
        connected={connected}
        state={state}
        onChangeWorkspace={setWorkspace}
        onSelectModel={setModel}
        onSelectExecutor={setExecutorModel}
        onChangeThinking={setThinkingLevel}
        onNewSession={newSession}
        onTogglePlanMode={setPlanMode}
        onChangePermissionMode={setPermissionMode}
        onToggleComputerUse={setComputerUseEnabled}
        onAbortAll={abortAll}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar
          state={state}
          skills={skills}
          memory={memory}
          onNewSession={newSession}
          onSwitchSession={switchSession}
          onCompactSession={compactSession}
          onPruneObservations={pruneObservations}
          onOpenMemoryModal={(tab) => setMemoryModalTab(tab)}
        />

        <ChatWorkspace
          state={state}
          onSendPrompt={sendPrompt}
          onAbortCurrent={abortCurrent}
          onRespondUI={respondUI}
          onOpenSettings={() => setSettingsOpen(true)}
          onTogglePlanMode={setPlanMode}
          onCaptureScreen={() => {
            setInspectorTab("computer");
            setInspectorCollapsed(false);
            captureScreen();
          }}
        />

        <RightInspector
          state={state}
          activeTab={inspectorTab}
          collapsed={inspectorCollapsed}
          onCollapseChange={setInspectorCollapsed}
          onChangeTab={setInspectorTab}
          onCapture={() => captureScreen()}
          onListWindows={listWindows}
          onFocusWindow={focusWindow}
          onClickElement={(id) => clickElement(id, "left")}
          onToggleCua={setComputerUseEnabled}
          onAbortSubagent={abortSubagent}
        />
      </main>

      {settingsOpen && (
        <SettingsModal
          settings={state.providerSettings}
          onPreview={setPreview}
          fontError={fontError}
          onClose={() => { setPreview(null); setSettingsOpen(false); }}
          onSave={saveProviders}
          onDiscoverLocal={discoverLocalModels}
        />
      )}

      {memoryModalTab && (
        <MemorySkillModal
          initialTab={memoryModalTab}
          memory={memory}
          skills={skills}
          onClose={() => setMemoryModalTab(null)}
          onSaveMemory={saveMemory}
          onSaveSkill={saveSkill}
        />
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs shadow-lg ${
                t.level === "error"
                  ? "border-rose-500/45 bg-panel text-rose-200"
                  : t.level === "warning"
                    ? "border-amber-500/45 bg-panel text-amber-200"
                    : "border-strong bg-elevated text-foreground"
              }`}
            >
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="rounded p-0.5 opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
