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
  ) => boolean;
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
    <div className="rounded-md border border-divider bg-canvas">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-elevated"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted" />
          )}
          {tool.name.startsWith("pc_") ? (
            <Monitor className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          ) : tool.name.includes("subagent") ? (
            <Bot className="h-3.5 w-3.5 shrink-0 text-violet-400" />
          ) : (
            <Wrench className="h-3.5 w-3.5 shrink-0 text-muted" />
          )}
          <span className="truncate font-mono text-xs font-medium text-foreground">{tool.name}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {durationSec && <span className="tabular-nums font-mono text-[11px] text-muted">{durationSec}</span>}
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
        <div className="border-t border-divider p-2.5 text-xs">
          {Object.keys(tool.args).length > 0 && (
            <div className="mb-2">
              <div className="mb-1 text-[11px] font-medium text-muted">Parâmetros</div>
              <pre className="max-h-40 overflow-auto rounded border border-divider bg-canvas p-2 font-mono text-[11px] text-secondary">
                {JSON.stringify(tool.args, null, 2)}
              </pre>
            </div>
          )}

          {tool.outputText && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-muted">Resultado</div>
              <pre
                className={`max-h-56 overflow-auto whitespace-pre-wrap rounded border p-2 font-mono text-[11px] ${
                  tool.isError
                    ? "border-rose-500/30 bg-rose-950/20 text-rose-200"
                    : "border-divider bg-canvas text-foreground"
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
                    className="overflow-hidden rounded border border-strong hover:border-sky-400"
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
          <img src={zoomImg} alt="Captura ampliada" className="max-h-full max-w-full rounded border border-strong" />
        </div>
      )}
    </div>
  );
}

function AssistantMessageBlock({ item }: { item: ChatAssistantItem }) {
  const [showThinking, setShowThinking] = useState(false);

  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-hover text-foreground">
        <Cpu className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="font-semibold text-foreground">Pi Agent</span>
          {item.modelLabel && <span className="font-mono text-[11px] text-muted">{item.modelLabel}</span>}
          {item.isStreaming && (
            <span className="inline-flex items-center gap-1 text-[11px] text-sky-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              Gerando...
            </span>
          )}
        </div>

        {item.thinking && (
          <div className="rounded-md border border-divider bg-canvas">
            <button
              type="button"
              onClick={() => setShowThinking((v) => !v)}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs font-medium text-secondary hover:bg-elevated"
            >
              <Brain className="h-3.5 w-3.5 text-sky-400" />
              <span>Raciocínio do modelo</span>
              {showThinking ? <ChevronDown className="ml-auto h-3.5 w-3.5" /> : <ChevronRight className="ml-auto h-3.5 w-3.5" />}
            </button>
            {showThinking && (
              <div className="border-t border-divider px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-secondary">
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
    <div className="mx-4 mb-3 rounded-lg border border-amber-500/45 bg-panel p-3.5 shadow-lg">
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-foreground">{dialog.title}</h4>
            {dialog.toolName && (
              <span className="rounded border border-strong bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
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
            <div className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded border border-divider bg-canvas p-2.5 text-xs text-foreground">
              {dialog.message}
            </div>
          )}

          {dialog.toolArgs && !dialog.message && (
            <pre className="mt-2 max-h-36 overflow-auto rounded border border-divider bg-canvas p-2 font-mono text-[11px] text-secondary">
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
                className="rounded-md border border-strong bg-surface-hover px-3 py-1.5 text-xs font-medium text-foreground hover:bg-[#243044]"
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
                className="w-full rounded-md border border-strong bg-canvas p-2 text-xs text-foreground focus:border-sky-500 focus:outline-none"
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
                  className="rounded-md border border-strong bg-surface-hover px-3 py-1.5 text-xs text-foreground"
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
      el.scrollTop = state.chatItems.length > 0 || state.pendingDialog ? el.scrollHeight : 0;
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
    if (!hasModel && !state.isStreaming) { onOpenSettings(); return; }
    const imgs = attachments.map(({ data, mimeType }) => ({ data, mimeType }));
    if (!onSendPrompt(input, imgs.length ? imgs : undefined, state.isStreaming ? streamingBehavior : undefined)) return;
    setInput("");
    setAttachments([]);
  };

  const renderItem = (item: ChatItem) => {
    if (item.role === "user") {
      return (
        <div key={item.id} className="flex gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-strong bg-elevated text-foreground">
            <User className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-xs font-semibold text-secondary">Você</div>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{item.text}</div>
            {item.images && item.images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {item.images.map((img, i) => (
                  <img
                    key={i}
                    src={`data:${img.mimeType};base64,${img.data}`}
                    alt="Anexo"
                    className="max-h-36 rounded border border-strong"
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
              : "border-divider bg-panel text-secondary"
        }`}
      >
        <div className="font-semibold">{item.title}</div>
        <div className="mt-0.5 text-[11px] opacity-90">{item.text}</div>
      </div>
    );
  };

  const hasModel = state.availableModels.some(model => model.id === state.activeModel?.id && model.provider === state.activeModel.provider);

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-divider px-6">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <span className="font-medium text-foreground">Conversa</span>
          <span className="text-muted">/</span>
          <span className="truncate text-muted">{state.sessionName}</span>
        </div>
        <span className="ml-4 hidden shrink-0 text-[11px] text-muted sm:block">{state.planMode ? "Planejamento" : "Área de trabalho"}</span>
      </div>
      <div ref={feedRef} className="flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div className={`mx-auto flex max-w-3xl flex-col gap-6 ${state.chatItems.length === 0 ? "min-h-full justify-[safe_center]" : ""}`}>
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
                className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#191919] hover:bg-amber-400"
              >
                Configurar Provedores
              </button>
            </div>
          )}

          {state.chatItems.length === 0 ? (
            <div className="chat-welcome mx-auto w-full max-w-xl py-6">
              <div className="chat-welcome-icon mb-5 flex h-10 w-10 items-center justify-center rounded-xl border border-strong bg-elevated text-secondary">
                <Terminal className="h-5 w-5" />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">O que vamos fazer?</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted">Converse sobre seu projeto, planeje uma mudança ou peça ajuda para executar uma tarefa.</p>
              <div className="chat-welcome-workspace mt-5 flex items-center gap-2 text-xs text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>Área de trabalho</span>
                <span className="max-w-[65%] truncate font-mono text-foreground" title={state.workspaceDir}>{state.workspaceDir.split(/[\\/]/).filter(Boolean).pop() || state.workspaceDir}</span>
              </div>
              <div className="chat-welcome-actions mt-5 border-t border-divider">
                {[
                  { title: "Entender o projeto", description: "Explore a estrutura e os arquivos principais", prompt: "Analise a estrutura do projeto e explique seus arquivos e componentes principais." },
                  { title: "Planejar uma mudança", description: "Organize os próximos passos antes de editar", prompt: "Entre em Plan Mode, mapeie os arquivos principais do workspace e monte uma checklist com todo_write." },
                  { title: "Analisar em paralelo", description: "Divida a investigação entre agentes", prompt: "Use run_subagents_parallel para analisar a arquitetura do projeto e revisar possíveis melhorias em paralelo." },
                  { title: "Pesquisar na web", description: "Reúna referências e salve o resumo como skill", prompt: "Pesquise na web boas práticas sobre o tema solicitado e salve um resumo reutilizável na memória do projeto." },
                  { title: "Inspecionar a tela", description: "Veja a área de trabalho e os controles disponíveis", prompt: "Capture a tela atual com pc_screenshot, liste os elementos visíveis e descreva o que está aberto." },
                ].map((ex) => (
                  <button key={ex.title} type="button" onClick={() => setInput(ex.prompt)} className="group flex w-full items-center justify-between gap-4 border-b border-divider py-2.5 text-left transition-colors hover:bg-panel">
                    <span className="min-w-0"><span className="block text-xs font-medium text-foreground">{ex.title}</span><span className="mt-1 block text-[11px] text-muted">{ex.description}</span></span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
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

      <div className="bg-canvas px-5 pb-5 pt-2 sm:px-8">
        <div className="mx-auto max-w-3xl">
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {attachments.map((att, idx) => (
                <div
                  key={idx}
                  className="relative flex items-center gap-1.5 rounded border border-strong bg-elevated p-1 pr-2"
                >
                  <img
                    src={`data:${att.mimeType};base64,${att.data}`}
                    alt={att.name}
                    className="h-8 w-8 rounded object-cover"
                  />
                  <span className="max-w-[120px] truncate text-[11px] text-secondary">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-0.5 text-muted hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-strong bg-panel shadow-[0_8px_24px_rgba(0,0,0,0.12)] focus-within:border-[#7296b9]">
            <textarea
              rows={3}
              aria-label="Mensagem para o agente"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={
                state.planMode
                  ? "Plan Mode ativo: descreva o que deseja analisar e planejar..."
                  : "Descreva a tarefa para o agente (Shift+Enter para quebra de linha)..."
              }
              className="w-full resize-none bg-transparent px-3.5 pt-3 text-sm text-foreground placeholder-muted focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2 pt-1">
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
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-secondary hover:bg-elevated hover:text-foreground"
                  title="Anexar imagem"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Imagem
                </button>
                <button
                  type="button"
                  onClick={onCaptureScreen}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-secondary hover:bg-elevated hover:text-foreground"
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
                      : "text-secondary hover:bg-elevated hover:text-foreground"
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
                      className="h-7 rounded border border-divider bg-elevated px-2 text-[11px] text-secondary focus:outline-none"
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
                  {state.isStreaming ? (streamingBehavior === "steer" ? "Direcionar" : "Enfileirar") : "Enviar"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
