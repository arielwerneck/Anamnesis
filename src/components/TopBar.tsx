import { useState } from "react";
import {
  Brain,
  FolderOpen,
  Monitor,
  OctagonAlert,
  PauseCircle,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  HarnessStateSnapshot,
  ModelOption,
  PermissionMode,
  ThinkingLevel,
} from "@shared/protocol";

interface TopBarProps {
  connected: boolean;
  state: HarnessStateSnapshot;
  onChangeWorkspace: (dir: string) => Promise<void>;
  onSelectModel: (provider: string, modelId: string) => void;
  onSelectExecutor: (model: string | null) => void;
  onChangeThinking: (level: ThinkingLevel) => void;
  onTogglePlanMode: (enabled: boolean) => void;
  onChangePermissionMode: (mode: PermissionMode) => void;
  onToggleComputerUse: (enabled: boolean) => void;
  onAbortAll: () => void;
  onOpenSettings: () => void;
}

const PERMISSION_LABELS: Record<PermissionMode, string> = {
  ask: "Perguntar ao alterar",
  workspace_auto: "Automático na pasta",
  strict: "Rigoroso",
  autonomous: "Autônomo Total",
};

export function TopBar({
  connected,
  state,
  onChangeWorkspace,
  onSelectModel,
  onSelectExecutor,
  onChangeThinking,
  onTogglePlanMode,
  onChangePermissionMode,
  onToggleComputerUse,
  onAbortAll,
  onOpenSettings,
}: TopBarProps) {
  const [editingWs, setEditingWs] = useState(false);
  const [wsInput, setWsInput] = useState(state.workspaceDir);
  const [wsError, setWsError] = useState<string | null>(null);
  const [savingWs, setSavingWs] = useState(false);
  const [browsingWs, setBrowsingWs] = useState(false);

  const handleBrowseWorkspace = async () => {
    setWsError(null);
    setBrowsingWs(true);
    try {
      const res = await fetch("/api/workspace/browse", { method: "POST" });
      const data = (await res.json()) as { cancelled?: boolean; workspaceDir?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Não foi possível abrir o seletor de pastas.");
      if (!data.cancelled && data.workspaceDir) {
        setWsInput(data.workspaceDir);
        setEditingWs(false);
      }
    } catch (err) {
      setWsError(err instanceof Error ? err.message : "Erro ao selecionar pasta.");
    } finally {
      setBrowsingWs(false);
    }
  };

  const groupedModels = state.availableModels.reduce<Record<string, ModelOption[]>>((acc, m) => {
    if (!acc[m.provider]) acc[m.provider] = [];
    acc[m.provider].push(m);
    return acc;
  }, {});

  const currentModelValue = state.activeModel
    ? `${state.activeModel.provider}::${state.activeModel.id}`
    : "";

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setWsError(null);
    setSavingWs(true);
    try {
      await onChangeWorkspace(wsInput);
      setEditingWs(false);
    } catch (err) {
      setWsError(err instanceof Error ? err.message : "Diretório inválido");
    } finally {
      setSavingWs(false);
    }
  };

  const folderBase = state.workspaceDir.split(/[\\/]/).filter(Boolean).pop() || state.workspaceDir;

  return (
    <header className="relative z-20 flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-divider bg-panel px-4 py-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-2 pr-1">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-sky-500/40 bg-sky-500/15 text-sky-300">
            <TerminalSquare className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-[#f2f2f2]">Pi Studio</span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
              connected
                ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/25"
                : "bg-rose-500/10 text-rose-300 border border-rose-500/25"
            }`}
            title={connected ? "WebSocket conectado" : "Reconectando..."}
          >
            {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {connected ? "Online" : "Offline"}
          </span>
        </div>

        <div className="h-5 w-px bg-[#333333]" />

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setWsInput(state.workspaceDir);
              setWsError(null);
              setEditingWs((v) => !v);
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#3a3a3a] bg-[#272727] px-2.5 text-xs font-medium text-[#dedede] transition-colors hover:border-[#505050] hover:bg-surface-hover"
            title={state.workspaceDir}
          >
            <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
            <span className="max-w-[120px] truncate">{folderBase}</span>
          </button>

          {editingWs && (
            <form
              onSubmit={handleSaveWorkspace}
              className="fixed left-3 top-12 z-50 w-[440px] max-w-[calc(100vw-24px)] rounded-lg border border-[#494949] bg-[#232323] p-3 shadow-xl"
            >
              <label htmlFor="workspace-path" className="mb-1.5 block text-xs font-medium text-[#d1d1d1]">
                Pasta de trabalho
              </label>
              <input
                type="text"
                id="workspace-path"
                value={wsInput}
                onChange={(e) => setWsInput(e.target.value)}
                className="w-full rounded-md border border-[#414141] bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground focus:border-sky-500 focus:outline-none"
                placeholder="C:\caminho\para\seu\projeto"
                autoFocus
              />
              {wsError && <p className="mt-1.5 text-xs text-rose-400">{wsError}</p>}
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={browsingWs || savingWs}
                  onClick={() => void handleBrowseWorkspace()}
                  className="inline-flex items-center gap-1.5 rounded border border-[#414141] bg-[#2b2b2b] px-2.5 py-1 text-xs font-medium text-[#dedede] hover:bg-[#383838] disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                  {browsingWs ? "Abrindo..." : "Procurar Pasta..."}
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingWs(false)}
                    className="rounded px-2.5 py-1 text-xs text-[#b6b6b6] hover:bg-surface-hover"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingWs || browsingWs}
                    className="rounded bg-sky-600 px-3 py-1 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    {savingWs ? "Aplicando..." : "Aplicar"}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <select
            aria-label="Modelo LLM ativo"
            title={state.activeModel ? `${state.activeModel.provider}/${state.activeModel.id}` : "Modelo principal"}
            value={currentModelValue}
            onChange={(e) => {
              const val = e.target.value;
              const idx = val.indexOf("::");
              if (idx > 0) {
                onSelectModel(val.slice(0, idx), val.slice(idx + 2));
              }
            }}
            className="h-7 max-w-[175px] rounded-md border border-[#3a3a3a] bg-[#272727] px-2.5 text-xs font-medium text-foreground focus:border-sky-500 focus:outline-none"
          >
            {state.availableModels.length === 0 ? (
              <option value="">Nenhum modelo configurado</option>
            ) : (
              Object.entries(groupedModels).map(([provider, models]) => (
                <optgroup key={provider} label={provider.toUpperCase()}>
                  {models.map((m) => (
                    <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                      {m.id}
                    </option>
                  ))}
                </optgroup>
              ))
            )}
          </select>

          <select
            aria-label="Modelo executor"
            disabled={state.isStreaming}
            title={state.executorModel ? `Executor: ${state.executorModel}. Os arquivos do plano são enviados a esse provedor.` : "Escolha o executor. Os arquivos do plano são enviados ao provedor selecionado."}
            value={state.executorModel ?? ""}
            onChange={(e) => onSelectExecutor(e.target.value || null)}
            className="h-7 max-w-[170px] rounded-md border border-[#3a3a3a] bg-[#272727] px-2.5 text-xs font-medium text-foreground focus:border-sky-500 focus:outline-none disabled:opacity-50"
          >
            <option value="">Executor: desativado</option>
            {state.executorModel && !state.availableModels.some(m => `${m.provider}/${m.id}` === state.executorModel) && <option value={state.executorModel}>Executor indisponível: {state.executorModel}</option>}
            {Object.entries(groupedModels).map(([provider, models]) => (
              <optgroup key={provider} label={provider.toUpperCase()}>
                {models.map(m => <option key={`${m.provider}/${m.id}`} value={`${m.provider}/${m.id}`}>Executor: {m.id}</option>)}
              </optgroup>
            ))}
          </select>

          <div
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#3a3a3a] bg-[#272727] px-2"
            title="Nível de raciocínio (Thinking)"
          >
            <Brain className="h-3.5 w-3.5 text-[#ababab]" />
            <select
              aria-label="Nível de raciocínio"
              value={state.thinkingLevel}
              onChange={(e) => onChangeThinking(e.target.value as ThinkingLevel)}
              className="bg-transparent text-xs font-medium text-[#dedede] focus:outline-none"
            >
              <option value="off" className="bg-[#232323]">Thinking: Off</option>
              <option value="low" className="bg-[#232323]">Thinking: Baixo</option>
              <option value="medium" className="bg-[#232323]">Thinking: Médio</option>
              <option value="high" className="bg-[#232323]">Thinking: Alto</option>
            </select>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onTogglePlanMode(!state.planMode)}
          aria-pressed={state.planMode}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
            state.planMode
              ? "border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20"
              : "border-[#3a3a3a] bg-[#272727] text-[#c3c3c3] hover:border-[#505050] hover:bg-surface-hover"
          }`}
          title="Alternar Modo Planejamento (somente leitura)"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {state.planMode ? "Plan Mode: Ativo" : "Plan Mode"}
        </button>

        <div className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#3a3a3a] bg-[#272727] px-2">
          {state.permissionMode === "autonomous" ? (
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Shield className="h-3.5 w-3.5 text-sky-400" />
          )}
          <select
            aria-label="Política de Permissões"
            value={state.permissionMode}
            onChange={(e) => onChangePermissionMode(e.target.value as PermissionMode)}
            className="max-w-[140px] bg-transparent text-xs font-medium text-[#dedede] focus:outline-none"
          >
            {(Object.keys(PERMISSION_LABELS) as PermissionMode[]).map((mode) => (
              <option key={mode} value={mode} className="bg-[#232323]">
                {PERMISSION_LABELS[mode]}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => onToggleComputerUse(!state.computerUseEnabled)}
          aria-pressed={state.computerUseEnabled}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
            state.computerUseEnabled
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
              : "border-[#3c3c3c] bg-[#272727] text-[#b6b6b6] hover:bg-surface-hover"
          }`}
          title="Ativar ou pausar ações mutantes de Computer Use no Windows"
        >
          {state.computerUseEnabled ? (
            <Monitor className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <PauseCircle className="h-3.5 w-3.5 text-[#b6b6b6]" />
          )}
          {state.computerUseEnabled ? "CUA: Ativo" : "CUA: Pausado"}
        </button>

        <button
          type="button"
          onClick={onAbortAll}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-600/20 px-2.5 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-600/35"
          title="Kill Switch: interromper agente, cancelar subagentes e pausar Computer Use"
        >
          <OctagonAlert className="h-3.5 w-3.5" />
          Parar Tudo
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#3a3a3a] bg-[#272727] px-2.5 text-xs font-medium text-[#dedede] transition-colors hover:border-[#505050] hover:bg-surface-hover"
          title="Configurar Provedores de LLM e Servidores MCP"
        >
          <Settings className="h-3.5 w-3.5" />
          <span className="sr-only">Configurações</span>
        </button>
      </div>
    </header>
  );
}
