import { useState } from "react";
import { CheckCircle2, Cloud, Cpu, Plus, RefreshCw, Server, Trash2, X } from "lucide-react";
import type { LocalModelDefinition, McpServerSetting, ProviderSettings } from "@shared/protocol";

interface SettingsModalProps {
  settings: ProviderSettings;
  onClose: () => void;
  onSave: (payload: {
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

export function SettingsModal({ settings, onClose, onSave, onDiscoverLocal }: SettingsModalProps) {
  const [tab, setTab] = useState<"cloud" | "local" | "mcp">("cloud");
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

  const [discovering, setDiscovering] = useState<"ollama" | "lmstudio" | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleDiscover = async (provider: "ollama" | "lmstudio") => {
    setDiscovering(provider);
    setFeedback(null);
    try {
      const base = provider === "ollama" ? ollamaUrl : lmstudioUrl;
      const found = await onDiscoverLocal(provider, base);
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
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSave({
        apiKeys: keyInputs,
        clearKeys,
        ollamaBaseUrl: ollamaUrl,
        lmstudioBaseUrl: lmstudioUrl,
        customBaseUrl: customUrl,
        customModels,
        mcpServers,
      });
      onClose();
    } catch (err) {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Erro ao salvar configurações." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#2D3A4F] bg-[#10151F] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#222B3A] px-4 py-3">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">Configurações do Harness — Provedores & MCP</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#8EA1BB] hover:bg-[#1A2333] hover:text-[#F0F6FC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-[#222B3A] bg-[#0D121B] px-4">
          <button
            type="button"
            onClick={() => setTab("cloud")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "cloud" ? "border-sky-400 text-[#F0F6FC]" : "border-transparent text-[#8EA1BB]"
            }`}
          >
            <Cloud className="h-3.5 w-3.5" />
            APIs em Nuvem
          </button>
          <button
            type="button"
            onClick={() => setTab("local")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "local" ? "border-sky-400 text-[#F0F6FC]" : "border-transparent text-[#8EA1BB]"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Modelos Locais (Ollama / LM Studio)
          </button>
          <button
            type="button"
            onClick={() => setTab("mcp")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "mcp" ? "border-sky-400 text-[#F0F6FC]" : "border-transparent text-[#8EA1BB]"
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            Servidores MCP ({mcpServers.length})
          </button>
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

          {tab === "cloud" && (
            <div className="space-y-3">
              {CLOUD_LIST.map((p) => {
                const status = settings.providers.find((s) => s.id === p.id);
                const markedClear = clearKeys.includes(p.id);
                return (
                  <div key={p.id} className="rounded-md border border-[#222B3A] bg-[#141B27] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E6EDF3]">{p.label}</span>
                      {status?.configured && !markedClear ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Configurada ({status.source === "env" ? "Env" : status.maskedKey}) · {status.modelsCount} modelos
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#7D90AA]">Não configurada</span>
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
                        className="flex-1 rounded-md border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3] placeholder-[#657792] focus:border-sky-500 focus:outline-none"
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
                <div className="rounded-md border border-[#222B3A] bg-[#141B27] p-3">
                  <div className="mb-1.5 text-xs font-semibold text-[#E6EDF3]">Ollama (Local)</div>
                  <input
                    type="text"
                    value={ollamaUrl}
                    onChange={(e) => setOllamaUrl(e.target.value)}
                    className="w-full rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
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

                <div className="rounded-md border border-[#222B3A] bg-[#141B27] p-3">
                  <div className="mb-1.5 text-xs font-semibold text-[#E6EDF3]">LM Studio (Local)</div>
                  <input
                    type="text"
                    value={lmstudioUrl}
                    onChange={(e) => setLmstudioUrl(e.target.value)}
                    className="w-full rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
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

              <div className="rounded-md border border-[#222B3A] bg-[#141B27] p-3">
                <div className="mb-2 text-xs font-semibold text-[#E6EDF3]">Endpoint OpenAI-Compatible Custom</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="http://localhost:8000/v1"
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                  />
                  <input
                    type="password"
                    value={keyInputs.custom ?? ""}
                    onChange={(e) => setKeyInputs((prev) => ({ ...prev, custom: e.target.value }))}
                    placeholder={settings.customApiKeyConfigured ? "Chave configurada" : "API Key (opcional)"}
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                  />
                </div>
              </div>

              <div className="rounded-md border border-[#222B3A] bg-[#141B27] p-3">
                <div className="mb-2 text-xs font-semibold text-[#E6EDF3]">Adicionar Modelo Manualmente</div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={newModelProvider}
                    onChange={(e) => setNewModelProvider(e.target.value as "ollama" | "lmstudio" | "custom")}
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2 py-1.5 text-xs text-[#E6EDF3]"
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
                    className="flex-1 rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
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
                <div className="mt-2 flex gap-4 text-xs text-[#B8C6D8]">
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
                  <div className="text-xs font-semibold text-[#C8D4E3]">Modelos Locais/Custom Registrados ({customModels.length})</div>
                  {customModels.map((m) => (
                    <div
                      key={`${m.provider}/${m.id}`}
                      className="flex items-center justify-between rounded border border-[#222B3A] bg-[#121824] px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-mono text-[#E6EDF3]">
                        {m.provider}/{m.id}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomModels((prev) => prev.filter((x) => !(x.provider === m.provider && x.id === m.id)))
                        }
                        className="rounded p-1 text-[#8EA1BB] hover:text-rose-300"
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
              <div className="rounded-md border border-[#222B3A] bg-[#141B27] p-3 space-y-2">
                <div className="text-xs font-semibold text-[#E6EDF3]">Registrar Servidor MCP (stdio ou HTTP)</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newMcpName}
                    onChange={(e) => setNewMcpName(e.target.value)}
                    placeholder="Nome (ex.: playwright)"
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                  />
                  <input
                    type="text"
                    value={newMcpCommand}
                    onChange={(e) => setNewMcpCommand(e.target.value)}
                    placeholder="Comando stdio (ex.: npx.cmd)"
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                  />
                  <input
                    type="text"
                    value={newMcpArgs}
                    onChange={(e) => setNewMcpArgs(e.target.value)}
                    placeholder="Argumentos (ex.: -y @playwright/mcp)"
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                  />
                  <input
                    type="text"
                    value={newMcpUrl}
                    onChange={(e) => setNewMcpUrl(e.target.value)}
                    placeholder="Ou URL HTTP/SSE"
                    className="rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddMcp}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar MCP Server
                </button>
              </div>

              {mcpServers.map((srv) => (
                <div
                  key={srv.name}
                  className="flex items-center justify-between rounded border border-[#222B3A] bg-[#141B27] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-mono font-semibold text-[#E6EDF3]">{srv.name}</div>
                    <div className="font-mono text-[11px] text-[#8EA1BB]">
                      {srv.command ? `${srv.command} ${(srv.args ?? []).join(" ")}` : srv.url}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setMcpServers((prev) =>
                          prev.map((s) => (s.name === srv.name ? { ...s, enabled: !s.enabled } : s)),
                        )
                      }
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        srv.enabled ? "bg-emerald-500/15 text-emerald-300" : "bg-[#1C2536] text-[#8EA1BB]"
                      }`}
                    >
                      {srv.enabled ? "Ativo" : "Inativo"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMcpServers((prev) => prev.filter((s) => s.name !== srv.name))}
                      className="rounded p-1 text-[#8EA1BB] hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#222B3A] bg-[#0D121B] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#2B374C] bg-[#151C28] px-3 py-1.5 text-xs font-medium text-[#C8D4E3] hover:bg-[#1C2536]"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-md bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {saving ? "Salvando..." : "Salvar Configurações"}
          </button>
        </div>
      </div>
    </div>
  );
}
