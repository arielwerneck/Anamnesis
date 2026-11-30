import { useState } from "react";
import {
  Activity,
  AppWindow,
  Camera,
  CheckCircle2,
  Crosshair,
  Eye,
  EyeOff,
  Info,
  Layers,
  Loader2,
  MousePointerClick,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type { HarnessStateSnapshot, UIElementInfo } from "@shared/protocol";

interface ComputerUsePanelProps {
  state: HarnessStateSnapshot;
  onCapture: () => void;
  onListWindows: () => void;
  onFocusWindow: (opts: { handle?: string; titleContains?: string }) => void;
  onClickElement: (elementId: number) => void;
  onToggleCua: (enabled: boolean) => void;
}

export function ComputerUsePanel({
  state,
  onCapture,
  onListWindows,
  onFocusWindow,
  onClickElement,
  onToggleCua,
}: ComputerUsePanelProps) {
  const [subTab, setSubTab] = useState<"elements" | "windows" | "actions">("elements");
  const [showSomBoxes, setShowSomBoxes] = useState(true);
  const [selectedElement, setSelectedElement] = useState<UIElementInfo | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [capturing, setCapturing] = useState(false);

  const snap = state.latestSnapshot;

  const handleCapture = () => {
    setCapturing(true);
    onCapture();
    window.setTimeout(() => setCapturing(false), 900);
  };

  const filteredElements = (snap?.elements ?? []).filter((el) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return (
      el.tag.toLowerCase().includes(q) ||
      el.name.toLowerCase().includes(q) ||
      el.controlType.toLowerCase().includes(q) ||
      el.automationId.toLowerCase().includes(q)
    );
  });

  const hoveredElement = snap?.elements.find((e) => e.id === hoveredId) ?? null;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222B3A] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCapture}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-500"
          >
            {capturing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
            Capturar Tela
          </button>
          <button
            type="button"
            onClick={onListWindows}
            className="inline-flex items-center gap-1 rounded-md border border-[#263144] bg-[#151C28] px-2 py-1 text-xs text-[#C8D4E3] hover:bg-[#1C2536]"
          >
            <RefreshCw className="h-3 w-3" />
            Janelas
          </button>
          <button
            type="button"
            onClick={() => setShowSomBoxes((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${
              showSomBoxes
                ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                : "border-[#263144] bg-[#151C28] text-[#9FB0C7]"
            }`}
            title="Alternar sobreposição interativa Set-of-Marks"
          >
            {showSomBoxes ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            Caixas SoM
          </button>
        </div>

        <button
          type="button"
          onClick={() => onToggleCua(!state.computerUseEnabled)}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
            state.computerUseEnabled
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
              : "border-rose-500/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
          }`}
        >
          {state.computerUseEnabled ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
          {state.computerUseEnabled ? "Pausar CUA" : "Ativar CUA"}
        </button>
      </div>

      <div className="border-b border-[#222B3A] bg-[#080B10] p-2.5">
        {!snap ? (
          <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-[#263144] bg-[#0E131C] px-4 text-center">
            <Crosshair className="h-5 w-5 text-sky-400" />
            <div className="text-xs font-medium text-[#D6E0EC]">Viewport do Desktop Windows</div>
            <p className="max-w-xs text-[11px] text-[#7D90AA]">
              Clique em <strong className="text-[#C8D4E3]">Capturar Tela</strong> ou peça ao agente para usar{" "}
              <code className="font-mono text-sky-300">pc_screenshot</code> para ver a tela e os elementos UI Automation.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {snap.desktopUnavailable && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <div>
                  <span className="font-semibold">Sessão sem superfície gráfica direta:</span>{" "}
                  {snap.warning ||
                    "Inicie o Pi Studio diretamente na sua sessão interativa do Windows (start-pi-studio.bat) para capturar janelas reais."}
                </div>
              </div>
            )}

            <div className="relative overflow-hidden rounded border border-[#242E40] bg-black">
              <img
                src={`data:image/jpeg;base64,${showSomBoxes ? snap.annotatedBase64 : snap.imageBase64}`}
                alt="Captura do Desktop Windows"
                className="block h-auto w-full select-none"
              />
              {showSomBoxes &&
                !snap.desktopUnavailable &&
                snap.screenWidth > 0 &&
                snap.screenHeight > 0 &&
                snap.elements.map((el) => {
                  const leftPct = (el.bounds.x / snap.screenWidth) * 100;
                  const topPct = (el.bounds.y / snap.screenHeight) * 100;
                  const widthPct = (el.bounds.width / snap.screenWidth) * 100;
                  const heightPct = (el.bounds.height / snap.screenHeight) * 100;
                  const isSelected = selectedElement?.id === el.id;
                  const isHover = hoveredId === el.id;
                  return (
                    <button
                      key={el.id}
                      type="button"
                      onMouseEnter={() => setHoveredId(el.id)}
                      onMouseLeave={() => setHoveredId((prev) => (prev === el.id ? null : prev))}
                      onClick={() => setSelectedElement(el)}
                      style={{
                        left: `${Math.max(0, leftPct)}%`,
                        top: `${Math.max(0, topPct)}%`,
                        width: `${Math.min(100, Math.max(0.5, widthPct))}%`,
                        height: `${Math.min(100, Math.max(0.5, heightPct))}%`,
                      }}
                      title={`${el.tag} [${el.controlType}] ${el.name || el.automationId} (${el.center.x}, ${el.center.y})`}
                      className={`absolute transition-colors ${
                        isSelected
                          ? "border-2 border-amber-400 bg-amber-400/20"
                          : isHover
                            ? "border border-sky-300 bg-sky-400/20"
                            : "border border-transparent hover:border-sky-400/70"
                      }`}
                    />
                  );
                })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8EA1BB]">
              <span className="truncate font-mono">
                {snap.activeWindow || "Desktop"} ({snap.screenWidth}x{snap.screenHeight})
              </span>
              <span className="tabular-nums font-mono">{snap.elements.length} elementos UIA</span>
            </div>

            {(hoveredElement || selectedElement) && (
              <div className="flex items-center justify-between gap-2 rounded border border-[#263144] bg-[#111722] px-2.5 py-1.5 text-[11px]">
                <div className="min-w-0 truncate">
                  <span className="font-mono font-semibold text-sky-300">
                    {(hoveredElement ?? selectedElement)!.tag}
                  </span>{" "}
                  <span className="text-[#8EA1BB]">[{(hoveredElement ?? selectedElement)!.controlType}]</span>{" "}
                  <span className="text-[#E6EDF3]">
                    {(hoveredElement ?? selectedElement)!.name ||
                      (hoveredElement ?? selectedElement)!.automationId ||
                      "(sem rótulo)"}
                  </span>{" "}
                  <span className="tabular-nums font-mono text-[#7D90AA]">
                    @ ({(hoveredElement ?? selectedElement)!.center.x}, {(hoveredElement ?? selectedElement)!.center.y})
                  </span>
                </div>
                {selectedElement && (
                  <button
                    type="button"
                    disabled={!state.computerUseEnabled}
                    onClick={() => onClickElement(selectedElement.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-sky-500 disabled:opacity-45"
                  >
                    <MousePointerClick className="h-3 w-3" />
                    Clicar {selectedElement.tag}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex border-b border-[#222B3A] bg-[#10151F] px-2">
        {(
          [
            { id: "elements", label: `Elementos (${snap?.elements.length ?? 0})`, icon: Layers },
            { id: "windows", label: `Janelas (${state.windows.length})`, icon: AppWindow },
            { id: "actions", label: `Ações (${state.cuaHistory.length})`, icon: Activity },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? "border-sky-400 text-[#F0F6FC]"
                  : "border-transparent text-[#8EA1BB] hover:text-[#DCE6F2]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {subTab === "elements" && (
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#70829C]" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Buscar elemento UIA (#N, nome, tipo)..."
                className="w-full rounded-md border border-[#263144] bg-[#0B0E14] py-1.5 pl-8 pr-2.5 text-xs text-[#E6EDF3] placeholder-[#70829C] focus:border-sky-500 focus:outline-none"
              />
            </div>

            {filteredElements.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#263144] p-3 text-xs text-[#7D90AA]">
                Nenhum elemento UIA para exibir. Capture a tela em uma sessão interativa para mapear controles nativos.
              </p>
            ) : (
              <div className="space-y-1">
                {filteredElements.map((el) => (
                  <div
                    key={el.id}
                    onMouseEnter={() => setHoveredId(el.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => setSelectedElement(el)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-xs ${
                      selectedElement?.id === el.id
                        ? "border-amber-500/45 bg-amber-500/10"
                        : "border-[#222B3A] bg-[#131926] hover:border-[#324056]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-sky-300">{el.tag}</span>
                        <span className="rounded bg-[#1B2433] px-1.5 py-0.5 text-[10px] text-[#9FB0C7]">
                          {el.controlType}
                        </span>
                        <span className="truncate font-medium text-[#E6EDF3]">
                          {el.name || el.automationId || "(sem rótulo)"}
                        </span>
                      </div>
                      <div className="mt-0.5 tabular-nums font-mono text-[10px] text-[#7D90AA]">
                        centro ({el.center.x}, {el.center.y}) · {el.bounds.width}x{el.bounds.height}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!state.computerUseEnabled}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClickElement(el.id);
                      }}
                      className="shrink-0 rounded border border-[#2B374C] bg-[#172030] px-2 py-1 text-[10px] font-medium text-[#DCE6F2] hover:bg-[#202C42] disabled:opacity-45"
                    >
                      Clicar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === "windows" && (
          <div className="space-y-1.5">
            {state.windows.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#263144] p-3 text-xs text-[#7D90AA]">
                Nenhuma janela listada. Clique em <strong className="text-[#C8D4E3]">Janelas</strong> para consultar as
                janelas visíveis do Windows.
              </p>
            ) : (
              state.windows.map((w) => (
                <div
                  key={w.handle}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#222B3A] bg-[#131926] px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {w.isForeground && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          Ativa
                        </span>
                      )}
                      <span className="truncate text-xs font-medium text-[#E6EDF3]">{w.title}</span>
                    </div>
                    <div className="mt-0.5 tabular-nums font-mono text-[10px] text-[#7D90AA]">
                      {w.processName} · PID {w.pid} · {w.bounds.width}x{w.bounds.height}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!state.computerUseEnabled}
                    onClick={() => onFocusWindow({ handle: w.handle })}
                    className="shrink-0 rounded border border-[#2B374C] bg-[#172030] px-2 py-1 text-[11px] font-medium text-[#DCE6F2] hover:bg-[#202C42] disabled:opacity-45"
                  >
                    Focar
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === "actions" && (
          <div className="space-y-1.5">
            {state.cuaHistory.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#263144] p-3 text-xs text-[#7D90AA]">
                Nenhuma ação de Computer Use registrada nesta sessão ainda.
              </p>
            ) : (
              state.cuaHistory.map((act) => (
                <div key={act.id} className="rounded-md border border-[#222B3A] bg-[#131926] px-2.5 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {act.status === "running" && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />}
                      {act.status === "success" && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                      {act.status === "error" && <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />}
                      {act.status === "blocked" && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      <span className="font-mono text-[11px] font-semibold text-[#E6EDF3]">{act.tool}</span>
                    </div>
                    <span className="tabular-nums font-mono text-[10px] text-[#7D90AA]">
                      {act.durationMs}ms
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#B8C6D8]">{act.summary}</div>
                  {act.error && <div className="mt-1 text-[11px] text-rose-300">{act.error}</div>}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
