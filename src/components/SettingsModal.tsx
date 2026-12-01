import { defaultAppearance, fonts, type Appearance } from "@shared/appearance";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Cloud, Cpu, Plus, RefreshCw, Server, Trash2, X } from "lucide-react";
import type { LocalModelDefinition, McpExposureMode, McpServerSetting, ProviderSettings } from "@shared/protocol";

interface SettingsModalProps {
  settings: ProviderSettings;
  onPreview: (draft: Appearance) => void;
  fontError: boolean;
  onClose: () => void;
  onSave: (payload: {
    appearance?: Appearance;
    apiKeys?: Record<string, string>;
    clearKeys?: string[];
    ollamaBaseUrl?: string;
    lmstudioBaseUrl?: string;
    customBaseUrl?: string;
    customModels?: LocalModelDefinition[];
    mcpServers?: McpServerSetting[];
  }) => Promise<void>;
  onDiscoverLocal: (provider: "ollama" | "lmstudio", baseUrl?: string) => Promise<LocalModelDefinition[]>;
}

const CLOUD_LIST: Array<{ id: "anthropic" | "openai" | "google" | "openrouter"; label: string; placeholder: string }> = [
  { id: "anthropic", label: "Anthropic (Claude)", placeholder: "sk-ant-..." },
  { id: "openai", label: "OpenAI (GPT)", placeholder: "sk-..." },
  { id: "google", label: "Google Gemini", placeholder: "AIza..." },
  { id: "openrouter", label: "OpenRouter", placeholder: "sk-or-v1-..." },
];

export function SettingsModal({ settings, onPreview, fontError, onClose, onSave, onDiscoverLocal }: SettingsModalProps) {
  const [tab, setTab] = useState<"cloud" | "local" | "mcp" | "appearance">("cloud");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const [appearance, setAppearance] = useState(settings.appearance ?? defaultAppearance);
  function preview(next: Appearance) {
    setAppearance(next);
    onPreview(next);
  }
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [clearKeys, setClearKeys] = useState<string[]>([]);
  const [ollamaUrl, setOllamaUrl] = useState(settings.ollamaBaseUrl);
  const [lmstudioUrl, setLmstudioUrl] = useState(settings.lmstudioBaseUrl);
  const [customUrl, setCustomUrl] = useState(settings.customBaseUrl);
  const [customModels, setCustomModels] = useState<LocalModelDefinition[]>(settings.customModels);
  const [mcpServers, setMcpServers] = useState<McpServerSetting[]>(settings.mcpServers);

  const [newModelId, setNewModelId] = useState("");
  const [newModelProvider, setNewModelProvider] = useState<"ollama" | "lmstudio" | "custom">("ollama");
  const [newModelReasoning, setNewModelReasoning] = useState(false);
  const [newModelImages, setNewModelImages] = useState(false);

  const [newMcpName, setNewMcpName] = useState("");
  const [newMcpCommand, setNewMcpCommand] = useState("");
  const [newMcpArgs, setNewMcpArgs] = useState("");
  const [newMcpUrl, setNewMcpUrl] = useState("");
  const [newMcpExposure, setNewMcpExposure] = useState<McpExposureMode>("deferred");

  const [discovering, setDiscovering] = useState<"ollama" | "lmstudio" | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleDiscover = async (provider: "ollama" | "lmstudio") => {
    setDiscovering(provider);
    setFeedback(null);
    try {
      const base = provider === "ollama" ? ollamaUrl : lmstudioUrl;
      const found = await onDiscoverLocal(provider, base);
      const normalized = base.trim().replace(/\/+$/, "").replace(/\/v1$/i, "") + "/v1";
      (provider === "ollama" ? setOllamaUrl : setLmstudioUrl)(normalized);
      setCustomModels((prev) => [...prev.filter((m) => m.provider !== provider), ...found]);
      setFeedback({ kind: "ok", text: `${found.length} modelo(s) carregado(s) de ${provider}.` });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : `Não foi possível conectar em ${provider}.`,
      });
    } finally {
      setDiscovering(null);
    }
  };

  const handleAddModel = () => {
    const id = newModelId.trim();
    if (!id) return;
    setCustomModels((prev) => [
      ...prev.filter((m) => !(m.provider === newModelProvider && m.id === id)),
      {
        id,
        name: `${id} (${newModelProvider})`,
        provider: newModelProvider,
        reasoning: newModelReasoning,
        supportsImages: newModelImages,
        contextWindow: 32768,
        maxTokens: 8192,
      },
    ]);
    setNewModelId("");
  };

  const handleAddMcp = () => {
    const name = newMcpName.trim();
    if (!name || (!newMcpCommand.trim() && !newMcpUrl.trim())) return;
    const next: McpServerSetting = {
      name,
      enabled: true,
      exposure: newMcpExposure,
      ...(newMcpCommand.trim()
        ? {
            command: newMcpCommand.trim(),
            args: newMcpArgs
              .split(" ")
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : { url: newMcpUrl.trim() }),
    };
    setMcpServers((prev) => [...prev.filter((s) => s.name !== name), next]);
    setNewMcpName("");
    setNewMcpCommand("");
    setNewMcpArgs("");
    setNewMcpUrl("");
    setNewMcpExposure("deferred");
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSave({
        appearance,
        apiKeys: keyInputs,
        clearKeys,
        ollamaBaseUrl: ollamaUrl,
        lmstudioBaseUrl: lmstudioUrl,
        customBaseUrl: customUrl,
        customModels,
        ...(mcpServers !== settings.mcpServers ? { mcpServers } : {}),
      });
      onClose();
    } catch (err) {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Erro ao salvar configurações." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog ref={dialog} aria-labelledby="settings-title" onCancel={(e) => { e.preventDefault(); if (!saving) onClose(); }} className="m-auto w-[calc(100%_-_2rem)] max-w-2xl bg-transparent text-foreground backdrop:bg-black/75">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-strong bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-divider px-4 py-3">
          <h2 id="settings-title" className="text-sm font-semibold text-foreground">Configurações</h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar"
            className="rounded p-1 text-muted hover:bg-surface-hover hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap border-b border-divider bg-canvas px-4">
          <button
            type="button"
            onClick={() => setTab("cloud")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "cloud" ? "border-sky-400 text-foreground" : "border-transparent text-muted"
            }`}
          >
            <Cloud className="h-3.5 w-3.5" />
            APIs em Nuvem
          </button>
          <button
            type="button"
            onClick={() => setTab("local")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "local" ? "border-sky-400 text-foreground" : "border-transparent text-muted"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Modelos locais
          </button>
          <button
            type="button"
            onClick={() => setTab("mcp")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "mcp" ? "border-sky-400 text-foreground" : "border-transparent text-muted"
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            MCP ({mcpServers.length})
          </button>
          <button type="button" onClick={() => setTab("appearance")} className={`border-b-2 px-3 py-2.5 text-xs font-medium ${tab === "appearance" ? "border-sky-400 text-foreground" : "border-transparent text-muted"}`}>Aparência</button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {feedback && (
            <div
              className={`rounded-md border px-3 py-2 text-xs ${
                feedback.kind === "ok"
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-500/35 bg-rose-950/30 text-rose-200"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {tab === "appearance" && <div className="grid gap-4 text-sm">
            {([["background", "Cor de fundo"], ["accent", "Cor de destaque"]] as const).map(([key, label]) =>
              <label key={key} className="flex items-center justify-between">{label}
                <input type="color" value={appearance[key]} onChange={e => preview({ ...appearance, [key]: e.target.value })} />
              </label>)}
            <label className="grid gap-1">Fonte da interface
              <select className="rounded border bg-canvas p-2" value={appearance.font} onChange={e => preview({ ...appearance, font: e.target.value as Appearance["font"] })}>
                {fonts.map(font => <option key={font}>{font}</option>)}
              </select>
            </label>
            <p className="text-xs text-muted" role="status">{fontError ? "Fonte indisponível. Usando a fonte do sistema." : "Fontes alternativas são carregadas pelo Google Fonts."}</p>
            <label className="grid gap-1">Tamanho da interface · {appearance.size} px
              <input type="range" min="14" max="20" value={appearance.size} onChange={e => preview({ ...appearance, size: Number(e.target.value) })} />
            </label>
            <button type="button" className="justify-self-start rounded border px-3 py-2" onClick={() => preview(defaultAppearance)}>Restaurar aparência padrão</button>
          </div>}
          {tab === "cloud" && (
            <div className="space-y-3">
              {CLOUD_LIST.map((p) => {
                const status = settings.providers.find((s) => s.id === p.id);
                const markedClear = clearKeys.includes(p.id);
                return (
                  <div key={p.id} className="rounded-md border border-divider bg-elevated p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">{p.label}</span>
                      {status?.configured && !markedClear ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Configurada ({status.source === "env" ? "Env" : status.maskedKey}) · {status.modelsCount} modelos
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted">Sem chave de API</span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={keyInputs[p.id] ?? ""}
                        onChange={(e) => {
                          setClearKeys((prev) => prev.filter((x) => x !== p.id));
                          setKeyInputs((prev) => ({ ...prev, [p.id]: e.target.value }));
                        }}
                        placeholder={status?.configured ? "Informar nova chave para substituir..." : p.placeholder}
                        className="min-w-0 flex-1 rounded-md border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground placeholder-muted focus:border-sky-500 focus:outline-none"
                      />
                      {status?.configured && status.source === "config" && !markedClear && (
                        <button
                          type="button"
                          onClick={() => setClearKeys((prev) => [...prev, p.id])}
                          className="rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-500/20"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "local" && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-divider bg-elevated p-3">
                  <div className="mb-1.5 text-xs font-semibold text-foreground">Ollama (Local)</div>
                  <input
                    type="text"
                    value={ollamaUrl}
                    onChange={(e) => setOllamaUrl(e.target.value)}
                    className="w-full rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDiscover("ollama")}
                    disabled={discovering !== null}
                    className="mt-2 inline-flex items-center gap-1.5 rounded bg-sky-600/20 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-600/30 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${discovering === "ollama" ? "animate-spin" : ""}`} />
                    Detectar Modelos Ollama
                  </button>
                </div>

                <div className="rounded-md border border-divider bg-elevated p-3">
                  <div className="mb-1.5 text-xs font-semibold text-foreground">LM Studio (Local)</div>
                  <input
                    type="text"
                    value={lmstudioUrl}
                    onChange={(e) => setLmstudioUrl(e.target.value)}
                    className="w-full rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDiscover("lmstudio")}
                    disabled={discovering !== null}
                    className="mt-2 inline-flex items-center gap-1.5 rounded bg-sky-600/20 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-600/30 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${discovering === "lmstudio" ? "animate-spin" : ""}`} />
                    Detectar Modelos LM Studio
                  </button>
                </div>
              </div>

              <div className="rounded-md border border-divider bg-elevated p-3">
                <div className="mb-2 text-xs font-semibold text-foreground">Endpoint OpenAI-Compatible Custom</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="http://localhost:8000/v1"
                    className="rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <input
                    type="password"
                    value={keyInputs.custom ?? ""}
                    onChange={(e) => setKeyInputs((prev) => ({ ...prev, custom: e.target.value }))}
                    placeholder={settings.customApiKeyConfigured ? "Chave configurada" : "API Key (opcional)"}
                    className="rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                </div>
              </div>

              <div className="rounded-md border border-divider bg-elevated p-3">
                <div className="mb-2 text-xs font-semibold text-foreground">Adicionar Modelo Manualmente</div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={newModelProvider}
                    onChange={(e) => setNewModelProvider(e.target.value as "ollama" | "lmstudio" | "custom")}
                    className="rounded border border-divider bg-canvas px-2 py-1.5 text-xs text-foreground"
                  >
                    <option value="ollama">ollama</option>
                    <option value="lmstudio">lmstudio</option>
                    <option value="custom">custom</option>
                  </select>
                  <input
                    type="text"
                    value={newModelId}
                    onChange={(e) => setNewModelId(e.target.value)}
                    placeholder="ex.: qwen2.5-coder:14b"
                    className="flex-1 rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <button
                    type="button"
                    onClick={handleAddModel}
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar
                  </button>
                </div>
                <div className="mt-2 flex gap-4 text-xs text-secondary">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={newModelReasoning}
                      onChange={(e) => setNewModelReasoning(e.target.checked)}
                    />
                    Suporta Thinking/Reasoning
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={newModelImages}
                      onChange={(e) => setNewModelImages(e.target.checked)}
                    />
                    Suporta Visão (Imagens/Screenshot)
                  </label>
                </div>
              </div>

              {customModels.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-secondary">Modelos Locais/Custom Registrados ({customModels.length})</div>
                  {customModels.map((m) => (
                    <div
                      key={`${m.provider}/${m.id}`}
                      className="flex items-center justify-between rounded border border-divider bg-panel px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-mono text-foreground">
                        {m.provider}/{m.id}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomModels((prev) => prev.filter((x) => !(x.provider === m.provider && x.id === m.id)))
                        }
                        className="rounded p-1 text-muted hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "mcp" && (
            <div className="space-y-3">
              <div className="rounded-md border border-divider bg-elevated p-3 space-y-2.5">
                <div className="text-xs font-semibold text-foreground">Registrar Servidor MCP (stdio ou HTTP)</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newMcpName}
                    onChange={(e) => setNewMcpName(e.target.value)}
                    placeholder="Nome (ex.: playwright)"
                    className="rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <input
                    type="text"
                    value={newMcpCommand}
                    onChange={(e) => setNewMcpCommand(e.target.value)}
                    placeholder="Comando stdio (ex.: npx.cmd)"
                    className="rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <input
                    type="text"
                    value={newMcpArgs}
                    onChange={(e) => setNewMcpArgs(e.target.value)}
                    placeholder="Argumentos (ex.: -y @playwright/mcp)"
                    className="rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                  <input
                    type="text"
                    value={newMcpUrl}
                    onChange={(e) => setNewMcpUrl(e.target.value)}
                    placeholder="Ou URL HTTP/SSE"
                    className="rounded border border-divider bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-secondary">
                    <span>Exposição</span>
                    <select
                      aria-label="Modo de exposição MCP"
                      value={newMcpExposure}
                      onChange={(e) => setNewMcpExposure(e.target.value as McpExposureMode)}
                      className="rounded border border-divider bg-canvas px-2 py-1 text-xs text-foreground"
                    >
                      <option value="deferred">Diferido via Tool Search (preserva cache)</option>
                      <option value="direct">Direto no topo do prompt</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddMcp}
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar MCP Server
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-muted">
                  O modo diferido mantém esquemas MCP fora da lista fixa de ferramentas e carrega apenas o necessário sob demanda via <code className="font-mono text-secondary">tool_search</code>.
                </p>
              </div>

              {mcpServers.map((srv) => {
                const exposure: McpExposureMode = srv.exposure === "direct" ? "direct" : "deferred";
                return (
                  <div
                    key={srv.name}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-divider bg-elevated px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">{srv.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            exposure === "deferred"
                              ? "bg-sky-500/15 text-sky-300"
                              : "bg-amber-500/15 text-amber-200"
                          }`}
                        >
                          {exposure === "deferred" ? "Tool Search" : "Direto"}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[11px] text-muted">
                        {srv.command ? `${srv.command} ${(srv.args ?? []).join(" ")}` : srv.url}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Exposição MCP de ${srv.name}`}
                        value={exposure}
                        onChange={(e) => {
                          const nextExposure = e.target.value as McpExposureMode;
                          setMcpServers((prev) =>
                            prev.map((s) => (s.name === srv.name ? { ...s, exposure: nextExposure } : s)),
                          );
                        }}
                        className="rounded border border-divider bg-canvas px-2 py-0.5 text-[11px] text-foreground"
                      >
                        <option value="deferred">Tool Search</option>
                        <option value="direct">Direto</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setMcpServers((prev) =>
                            prev.map((s) => (s.name === srv.name ? { ...s, enabled: !s.enabled } : s)),
                          )
                        }
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          srv.enabled ? "bg-emerald-500/15 text-emerald-300" : "bg-surface-hover text-muted"
                        }`}
                      >
                        {srv.enabled ? "Ativo" : "Inativo"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMcpServers((prev) => prev.filter((s) => s.name !== srv.name))}
                        className="rounded p-1 text-muted hover:text-rose-300"
                        title={`Remover ${srv.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-divider bg-canvas px-4 py-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-md border border-strong bg-elevated px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || discovering !== null}
            className="rounded-md bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {saving ? "Salvando..." : "Salvar Configurações"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
