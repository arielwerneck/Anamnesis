import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  ImagePlus,
  Loader2,
  Monitor,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  User,
  Wrench,
  X,
} from "lucide-react";
import type {
  ChatAssistantItem,
  ChatItem,
  HarnessStateSnapshot,
  PendingUIRequest,
  ToolCallItem,
} from "@shared/protocol";

interface ChatWorkspaceProps {
  state: HarnessStateSnapshot;
  onSendPrompt: (
    text: string,
    images?: Array<{ data: string; mimeType: string }>,
    streamingBehavior?: "steer" | "followUp",
  ) => void;
  onAbortCurrent: () => void;
  onRespondUI: (id: string, payload: { confirmed?: boolean; value?: string; cancelled?: boolean }) => void;
  onOpenSettings: () => void;
  onTogglePlanMode: (enabled: boolean) => void;
  onCaptureScreen: () => void;
}

function ToolCallCard({ tool }: { tool: ToolCallItem }) {
  const [expanded, setExpanded] = useState(tool.status === "error" || Boolean(tool.images?.length));
  const [zoomImg, setZoomImg] = useState<string | null>(null);

  const durationSec =
    tool.endedAt && tool.startedAt ? `${((tool.endedAt - tool.startedAt) / 1000).toFixed(2)}s` : null;

  return (
    <div className="rounded-md border border-[#232D3F] bg-[#0D121B]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[#141C2A]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#7D90AA]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#7D90AA]" />
          )}
          {tool.name.startsWith("pc_") ? (
            <Monitor className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          ) : tool.name.includes("subagent") ? (
            <Bot className="h-3.5 w-3.5 shrink-0 text-violet-400" />
          ) : (
            <Wrench className="h-3.5 w-3.5 shrink-0 text-[#8EA1BB]" />
          )}
          <span className="truncate font-mono text-xs font-medium text-[#E6EDF3]">{tool.name}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {durationSec && <span className="tabular-nums font-mono text-[11px] text-[#7D90AA]">{durationSec}</span>}
          {tool.status === "running" && (
            <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              Executando
            </span>
          )}
          {tool.status === "success" && (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
              <Check className="h-3 w-3" />
              OK
            </span>
          )}
          {tool.status === "error" && (
            <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
              <AlertTriangle className="h-3 w-3" />
              Erro
            </span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-[#1E2737] p-2.5 text-xs">
          {Object.keys(tool.args).length > 0 && (
            <div className="mb-2">
              <div className="mb-1 text-[11px] font-medium text-[#8EA1BB]">Parâmetros</div>
              <pre className="max-h-40 overflow-auto rounded border border-[#1E2737] bg-[#080B10] p-2 font-mono text-[11px] text-[#B8C6D8]">
                {JSON.stringify(tool.args, null, 2)}
              </pre>
            </div>
          )}

          {tool.outputText && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-[#8EA1BB]">Resultado</div>
              <pre
                className={`max-h-56 overflow-auto whitespace-pre-wrap rounded border p-2 font-mono text-[11px] ${
                  tool.isError
                    ? "border-rose-500/30 bg-rose-950/20 text-rose-200"
                    : "border-[#1E2737] bg-[#080B10] text-[#D6E0EC]"
                }`}
              >
                {tool.outputText}
              </pre>
            </div>
          )}

          {tool.images && tool.images.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {tool.images.map((img, i) => {
                const src = `data:${img.mimeType};base64,${img.data}`;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setZoomImg(src)}
                    className="overflow-hidden rounded border border-[#2B374C] hover:border-sky-400"
                    title="Ampliar imagem"
                  >
                    <img src={src} alt={`Captura ${i + 1}`} className="max-h-40 w-auto object-contain" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {zoomImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          onClick={() => setZoomImg(null)}
        >
          <img src={zoomImg} alt="Captura ampliada" className="max-h-full max-w-full rounded border border-[#324056]" />
        </div>
      )}
    </div>
  );
}

function AssistantMessageBlock({ item }: { item: ChatAssistantItem }) {
  const [showThinking, setShowThinking] = useState(false);

  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#263144] bg-[#141C29] text-sky-300">
        <Cpu className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex items-center gap-2 text-xs text-[#8EA1BB]">
          <span className="font-semibold text-[#E6EDF3]">Pi Agent</span>
          {item.modelLabel && <span className="font-mono text-[11px] text-[#7D90AA]">{item.modelLabel}</span>}
          {item.isStreaming && (
            <span className="inline-flex items-center gap-1 text-[11px] text-sky-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              Gerando...
            </span>
          )}
        </div>

        {item.thinking && (
          <div className="rounded-md border border-[#222B3A] bg-[#0E131D]">
            <button
              type="button"
              onClick={() => setShowThinking((v) => !v)}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs font-medium text-[#9FB0C7] hover:bg-[#151C2A]"
            >
              <Brain className="h-3.5 w-3.5 text-sky-400" />
              <span>Raciocínio do modelo</span>
              {showThinking ? <ChevronDown className="ml-auto h-3.5 w-3.5" /> : <ChevronRight className="ml-auto h-3.5 w-3.5" />}
            </button>
            {showThinking && (
              <div className="border-t border-[#1E2737] px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[#9FB0C7]">
                {item.thinking}
              </div>
            )}
          </div>
        )}

        {item.toolCalls.length > 0 && (
          <div className="space-y-1.5">
            {item.toolCalls.map((tc) => (
              <ToolCallCard key={tc.id} tool={tc} />
            ))}
          </div>
        )}

        {item.text && (
          <div className="markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.text}</ReactMarkdown>
          </div>
        )}

        {item.errorMessage && (
          <div className="rounded-md border border-rose-500/35 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
            {item.errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}

function PendingDialogCard({
  dialog,
  onRespond,
}: {
  dialog: PendingUIRequest;
  onRespond: (id: string, payload: { confirmed?: boolean; value?: string; cancelled?: boolean }) => void;
}) {
  const [textVal, setTextVal] = useState(dialog.prefill ?? "");

  return (
    <div className="mx-4 mb-3 rounded-lg border border-amber-500/45 bg-[#151A24] p-3.5 shadow-lg">
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-[#F0F6FC]">{dialog.title}</h4>
            {dialog.toolName && (
              <span className="rounded border border-[#2D394F] bg-[#0B0E14] px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                {dialog.toolName}
              </span>
            )}
            {dialog.riskLevel && (
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                  dialog.riskLevel === "high"
                    ? "bg-rose-500/20 text-rose-300"
                    : dialog.riskLevel === "medium"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-sky-500/20 text-sky-200"
                }`}
              >
                Risco {dialog.riskLevel}
              </span>
            )}
          </div>

          {dialog.message && (
            <div className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded border border-[#242F42] bg-[#0B0E14] p-2.5 text-xs text-[#DCE6F2]">
              {dialog.message}
            </div>
          )}

          {dialog.toolArgs && !dialog.message && (
            <pre className="mt-2 max-h-36 overflow-auto rounded border border-[#242F42] bg-[#0B0E14] p-2 font-mono text-[11px] text-[#B8C6D8]">
              {JSON.stringify(dialog.toolArgs, null, 2)}
            </pre>
          )}

          {dialog.method === "confirm" && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onRespond(dialog.id, { confirmed: true })}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Aprovar e Continuar
              </button>
              <button
                type="button"
                onClick={() => onRespond(dialog.id, { confirmed: false, cancelled: true })}
                className="rounded-md border border-[#324056] bg-[#1B2433] px-3 py-1.5 text-xs font-medium text-[#D6E0EC] hover:bg-[#243044]"
              >
                Recusar
              </button>
            </div>
          )}

          {dialog.method === "select" && (
            <div className="mt-3 flex flex-wrap gap-2">
              {(dialog.options ?? []).map((opt) => {
                const isReject = opt.toLowerCase().includes("bloquear");
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onRespond(dialog.id, { value: opt })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      isReject
                        ? "border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                        : "border border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}

          {(dialog.method === "input" || dialog.method === "editor") && (
            <div className="mt-3 space-y-2">
              <textarea
                rows={dialog.method === "editor" ? 4 : 2}
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                placeholder={dialog.placeholder || "Digite sua resposta..."}
                className="w-full rounded-md border border-[#2B374C] bg-[#0B0E14] p-2 text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onRespond(dialog.id, { value: textVal })}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                >
                  Enviar Resposta
                </button>
                <button
                  type="button"
                  onClick={() => onRespond(dialog.id, { cancelled: true })}
                  className="rounded-md border border-[#324056] bg-[#1B2433] px-3 py-1.5 text-xs text-[#D6E0EC]"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ChatWorkspace({
  state,
  onSendPrompt,
  onAbortCurrent,
  onRespondUI,
  onOpenSettings,
  onTogglePlanMode,
  onCaptureScreen,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState("");
  const [streamingBehavior, setStreamingBehavior] = useState<"steer" | "followUp">("followUp");
  const [attachments, setAttachments] = useState<Array<{ data: string; mimeType: string; name: string }>>([]);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = feedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.chatItems, state.pendingDialog]);

  const handleAttachFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? "");
        const comma = result.indexOf(",");
        if (comma > 0) {
          setAttachments((prev) => [
            ...prev,
            { data: result.slice(comma + 1), mimeType: file.type, name: file.name },
          ]);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const submit = () => {
    if (!input.trim() && attachments.length === 0) return;
    const imgs = attachments.map(({ data, mimeType }) => ({ data, mimeType }));
    onSendPrompt(input, imgs.length ? imgs : undefined, state.isStreaming ? streamingBehavior : undefined);
    setInput("");
    setAttachments([]);
  };

  const renderItem = (item: ChatItem) => {
    if (item.role === "user") {
      return (
        <div key={item.id} className="flex gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#2B374C] bg-[#182131] text-[#D6E0EC]">
            <User className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-xs font-semibold text-[#C8D4E3]">Você</div>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#F0F6FC]">{item.text}</div>
            {item.images && item.images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {item.images.map((img, i) => (
                  <img
                    key={i}
                    src={`data:${img.mimeType};base64,${img.data}`}
                    alt="Anexo"
                    className="max-h-36 rounded border border-[#2B374C]"
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (item.role === "assistant") {
      return <AssistantMessageBlock key={item.id} item={item} />;
    }

    return (
      <div
        key={item.id}
        className={`rounded-md border px-3 py-2 text-xs ${
          item.level === "error"
            ? "border-rose-500/35 bg-rose-950/25 text-rose-200"
            : item.level === "warning"
              ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
              : "border-[#263144] bg-[#121824] text-[#C8D4E3]"
        }`}
      >
        <div className="font-semibold">{item.title}</div>
        <div className="mt-0.5 text-[11px] opacity-90">{item.text}</div>
      </div>
    );
  };

  const hasModel = state.availableModels.length > 0 && state.activeModel !== null;

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0B0E14]">
      <div ref={feedRef} className="flex-1 overflow-y-auto px-5 py-5">
        <div className="mx-auto flex max-w-4xl flex-col gap-5">
          {!hasModel && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3">
              <div>
                <div className="text-xs font-semibold text-amber-200">
                  Configure um provedor de LLM para iniciar
                </div>
                <p className="mt-0.5 text-xs text-amber-100/80">
                  Conecte Anthropic, OpenAI, Google Gemini, OpenRouter ou detecte modelos locais do Ollama / LM Studio.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#0B0E14] hover:bg-amber-400"
              >
                Configurar Provedores
              </button>
            </div>
          )}

          {state.chatItems.length === 0 ? (
            <div className="mt-6 rounded-lg border border-[#222B3A] bg-[#10151F] p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F0F6FC]">
                <Terminal className="h-4 w-4 text-sky-400" />
                Pi Studio — Harness Autônomo sobre Pi SDK
              </div>
              <p className="mt-2 max-w-[70ch] text-xs leading-relaxed text-[#9FB0C7]">
                Workspace atual: <span className="font-mono text-[#D6E0EC]">{state.workspaceDir}</span>. Você pode
                delegar tarefas de programação, orquestrar múltiplos subagentes em paralelo, usar Plan Mode somente
                leitura e operar aplicativos Windows com Set-of-Marks.
              </p>

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {[
                  {
                    title: "Inspecionar e operar a tela do Windows",
                    prompt: "Capture a tela atual com pc_screenshot, liste os elementos visíveis e descreva o que está aberto.",
                  },
                  {
                    title: "Analisar workspace com Multi-Agent",
                    prompt: "Use run_subagents_parallel para analisar a arquitetura do projeto e revisar possíveis melhorias em paralelo.",
                  },
                  {
                    title: "Planejar antes de editar (Plan Mode)",
                    prompt: "Entre em Plan Mode, mapeie os arquivos principais do workspace e monte uma checklist com todo_write.",
                  },
                  {
                    title: "Pesquisar na web e salvar Skill",
                    prompt: "Pesquise na web boas práticas sobre o tema solicitado e salve um resumo reutilizável na memória do projeto.",
                  },
                ].map((ex) => (
                  <button
                    key={ex.title}
                    type="button"
                    onClick={() => setInput(ex.prompt)}
                    className="rounded-md border border-[#242F42] bg-[#141B28] p-3 text-left transition-colors hover:border-sky-500/40 hover:bg-[#192233]"
                  >
                    <div className="text-xs font-medium text-[#E6EDF3]">{ex.title}</div>
                    <div className="mt-1 line-clamp-2 text-[11px] text-[#8EA1BB]">{ex.prompt}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            state.chatItems.map(renderItem)
          )}
        </div>
      </div>

      {state.pendingDialog && <PendingDialogCard dialog={state.pendingDialog} onRespond={onRespondUI} />}

      <div className="border-t border-[#222B3A] bg-[#10151F] px-4 py-3">
        <div className="mx-auto max-w-4xl">
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {attachments.map((att, idx) => (
                <div
                  key={idx}
                  className="relative flex items-center gap-1.5 rounded border border-[#2B374C] bg-[#151C28] p-1 pr-2"
                >
                  <img
                    src={`data:${att.mimeType};base64,${att.data}`}
                    alt={att.name}
                    className="h-8 w-8 rounded object-cover"
                  />
                  <span className="max-w-[120px] truncate text-[11px] text-[#C8D4E3]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-0.5 text-[#8EA1BB] hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-lg border border-[#283347] bg-[#0B0E14] focus-within:border-sky-500/60">
            <textarea
              rows={3}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={
                state.planMode
                  ? "Plan Mode ativo: descreva o que deseja analisar e planejar..."
                  : "Descreva a tarefa para o agente (Shift+Enter para quebra de linha)..."
              }
              className="w-full resize-none bg-transparent px-3.5 pt-3 text-sm text-[#E6EDF3] placeholder-[#6E809A] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1A2230] px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleAttachFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#9FB0C7] hover:bg-[#161E2C] hover:text-[#E6EDF3]"
                  title="Anexar imagem"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Imagem
                </button>
                <button
                  type="button"
                  onClick={onCaptureScreen}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#9FB0C7] hover:bg-[#161E2C] hover:text-[#E6EDF3]"
                >
                  <Monitor className="h-3.5 w-3.5 text-sky-400" />
                  Capturar Tela
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePlanMode(!state.planMode)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                    state.planMode
                      ? "bg-amber-500/15 text-amber-200"
                      : "text-[#9FB0C7] hover:bg-[#161E2C] hover:text-[#E6EDF3]"
                  }`}
                >
                  {state.planMode ? "Sair do Plan Mode" : "Usar Plan Mode"}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {state.isStreaming && (
                  <>
                    <select
                      value={streamingBehavior}
                      onChange={(e) => setStreamingBehavior(e.target.value as "steer" | "followUp")}
                      className="h-7 rounded border border-[#283347] bg-[#141B27] px-2 text-[11px] text-[#C8D4E3] focus:outline-none"
                    >
                      <option value="followUp">Enfileirar (Follow-up)</option>
                      <option value="steer">Direcionar turno (Steer)</option>
                    </select>
                    <button
                      type="button"
                      onClick={onAbortCurrent}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Parar
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={submit}
                  disabled={!input.trim() && attachments.length === 0}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-sky-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Send className="h-3.5 w-3.5" />
                  {state.isStreaming ? "Enfileirar" : "Enviar"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
