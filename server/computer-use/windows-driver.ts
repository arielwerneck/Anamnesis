import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import type {
  ComputerSnapshot,
  DesktopWindowInfo,
  Point2D,
  UIElementInfo,
} from "../../shared/protocol.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = path.join(__dirname, "worker.ps1");

interface WorkerResponse<T = unknown> {
  id: string;
  ok: boolean;
  data?: T;
  error?: string;
}

export class WindowsComputerDriver {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<
    string,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  private queue: Promise<void> = Promise.resolve();
  private enabled = true;
  private latestSnapshot: ComputerSnapshot | null = null;
  private stderrTail: string[] = [];

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getLatestSnapshot(): ComputerSnapshot | null {
    return this.latestSnapshot;
  }

  private ensureEnabled(actionName: string): void {
    if (!this.enabled) {
      throw new Error(
        `Computer Use está pausado pelo usuário (Kill Switch ativo). Ação "${actionName}" bloqueada.`,
      );
    }
  }

  private ensureWorker(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }

    this.stderrTail = [];
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", WORKER_SCRIPT],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const parsed = JSON.parse(trimmed) as WorkerResponse;
        const entry = this.pending.get(parsed.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(parsed.id);
        if (parsed.ok) {
          entry.resolve(parsed.data);
        } else {
          entry.reject(new Error(parsed.error || "Erro desconhecido no worker Computer Use"));
        }
      } catch {
        // Ignore non-JSON diagnostic lines
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        this.stderrTail.push(text);
        if (this.stderrTail.length > 20) this.stderrTail.shift();
      }
    });

    child.on("exit", (code) => {
      const detail = this.stderrTail.join(" | ");
      const err = new Error(
        `Worker PowerShell de Computer Use encerrou (código ${code ?? "null"})${detail ? `: ${detail}` : ""}`,
      );
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(err);
        this.pending.delete(id);
      }
      if (this.proc === child) {
        this.proc = null;
      }
    });

    this.proc = child;
    return child;
  }

  private sendCommand<T>(
    cmd: string,
    payload: Record<string, unknown> = {},
    timeoutMs = 20_000,
  ): Promise<T> {
    const run = async (): Promise<T> => {
      const proc = this.ensureWorker();
      const id = crypto.randomUUID();
      const requestLine = JSON.stringify({ id, cmd, ...payload }) + "\n";

      return await new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Timeout (${timeoutMs}ms) ao executar comando CUA "${cmd}"`));
        }, timeoutMs);

        this.pending.set(id, {
          resolve: (val) => resolve(val as T),
          reject,
          timer,
        });

        proc.stdin.write(requestLine, "utf8", (writeErr) => {
          if (writeErr) {
            clearTimeout(timer);
            this.pending.delete(id);
            reject(writeErr);
          }
        });
      });
    };

    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async ping(): Promise<{ status: string }> {
    return this.sendCommand("ping", {}, 25_000);
  }

  async getDesktopInfo(): Promise<{ desktopName: string; screenWidth: number; screenHeight: number }> {
    return this.sendCommand("desktop_info", {}, 15_000);
  }

  async listWindows(): Promise<DesktopWindowInfo[]> {
    const raw = await this.sendCommand<DesktopWindowInfo[] | DesktopWindowInfo>("list_windows");
    return Array.isArray(raw) ? raw : raw ? [raw] : [];
  }

  async focusWindow(options: {
    handle?: string;
    titleContains?: string;
    maximize?: boolean;
  }): Promise<{ focused: boolean; handle: string; title: string; processName: string }> {
    this.ensureEnabled("focus_window");
    return this.sendCommand("focus_window", options);
  }

  async screenshot(options: {
    includeUiTree?: boolean;
    maxElements?: number;
    maxWidth?: number;
    windowTitle?: string;
  } = {}): Promise<ComputerSnapshot> {
    const raw = await this.sendCommand<ComputerSnapshot>(
      "screenshot",
      {
        includeUiTree: options.includeUiTree ?? true,
        maxElements: options.maxElements ?? 45,
        maxWidth: options.maxWidth ?? 1280,
        windowTitle: options.windowTitle,
      },
      25_000,
    );
    const snapshot: ComputerSnapshot = {
      ...raw,
      elements: Array.isArray(raw.elements) ? raw.elements : raw.elements ? [raw.elements] : [],
    };
    this.latestSnapshot = snapshot;
    return snapshot;
  }

  resolveElement(elementId: number): UIElementInfo {
    if (!this.latestSnapshot) {
      throw new Error(
        "Nenhum snapshot recente em cache. Execute pc_screenshot antes de interagir por elementId.",
      );
    }
    const found = this.latestSnapshot.elements.find((el) => el.id === elementId);
    if (!found) {
      throw new Error(
        `Elemento #${elementId} não encontrado no último snapshot (existem ${this.latestSnapshot.elements.length} elementos).`,
      );
    }
    return found;
  }

  async click(options: {
    x?: number;
    y?: number;
    elementId?: number;
    button?: "left" | "right" | "double" | "middle";
  }): Promise<{ x: number; y: number; button: string; element?: UIElementInfo }> {
    this.ensureEnabled("click");
    let targetX = options.x;
    let targetY = options.y;
    let resolvedEl: UIElementInfo | undefined;

    if (typeof options.elementId === "number") {
      resolvedEl = this.resolveElement(options.elementId);
      targetX = resolvedEl.center.x;
      targetY = resolvedEl.center.y;
    }

    if (typeof targetX !== "number" || typeof targetY !== "number") {
      throw new Error("Informe elementId ou coordenadas (x, y) válidas para clicar.");
    }

    const button = options.button ?? "left";
    await this.sendCommand("click", { x: Math.round(targetX), y: Math.round(targetY), button });
    return {
      x: Math.round(targetX),
      y: Math.round(targetY),
      button,
      element: resolvedEl,
    };
  }

  async typeText(options: {
    text: string;
    pressEnter?: boolean;
    elementId?: number;
    x?: number;
    y?: number;
  }): Promise<{ typed: boolean; length: number; targetPoint?: Point2D }> {
    this.ensureEnabled("type");
    let targetPoint: Point2D | undefined;
    if (
      typeof options.elementId === "number" ||
      (typeof options.x === "number" && typeof options.y === "number")
    ) {
      const clicked = await this.click({
        elementId: options.elementId,
        x: options.x,
        y: options.y,
        button: "left",
      });
      targetPoint = { x: clicked.x, y: clicked.y };
      await new Promise((r) => setTimeout(r, 80));
    }

    const res = await this.sendCommand<{ typed: boolean; length: number }>("type", {
      text: options.text,
      pressEnter: Boolean(options.pressEnter),
    });
    return { ...res, targetPoint };
  }

  async hotkey(keys: string[]): Promise<{ sent: boolean; keys: string[] }> {
    this.ensureEnabled("hotkey");
    return this.sendCommand("hotkey", { keys });
  }

  async scroll(options: {
    x?: number;
    y?: number;
    elementId?: number;
    direction?: "up" | "down";
    amount?: number;
  }): Promise<{ scrolled: boolean; delta: number; targetPoint?: Point2D }> {
    this.ensureEnabled("scroll");
    let targetX = options.x;
    let targetY = options.y;
    if (typeof options.elementId === "number") {
      const el = this.resolveElement(options.elementId);
      targetX = el.center.x;
      targetY = el.center.y;
    }
    const ticks = Math.max(1, Math.min(20, options.amount ?? 3));
    const sign = options.direction === "up" ? 1 : -1;
    const delta = sign * ticks * 120;
    const res = await this.sendCommand<{ scrolled: boolean; delta: number }>("scroll", {
      x: typeof targetX === "number" ? Math.round(targetX) : undefined,
      y: typeof targetY === "number" ? Math.round(targetY) : undefined,
      delta,
    });
    return {
      ...res,
      targetPoint:
        typeof targetX === "number" && typeof targetY === "number"
          ? { x: Math.round(targetX), y: Math.round(targetY) }
          : undefined,
    };
  }

  async drag(options: {
    fromX?: number;
    fromY?: number;
    fromElementId?: number;
    toX?: number;
    toY?: number;
    toElementId?: number;
    steps?: number;
  }): Promise<{ dragged: boolean; from: Point2D; to: Point2D }> {
    this.ensureEnabled("drag");
    const fromPoint: Point2D =
      typeof options.fromElementId === "number"
        ? this.resolveElement(options.fromElementId).center
        : { x: options.fromX ?? Number.NaN, y: options.fromY ?? Number.NaN };
    const toPoint: Point2D =
      typeof options.toElementId === "number"
        ? this.resolveElement(options.toElementId).center
        : { x: options.toX ?? Number.NaN, y: options.toY ?? Number.NaN };

    if (
      Number.isNaN(fromPoint.x) ||
      Number.isNaN(fromPoint.y) ||
      Number.isNaN(toPoint.x) ||
      Number.isNaN(toPoint.y)
    ) {
      throw new Error("Informe origem (fromElementId ou fromX/fromY) e destino (toElementId ou toX/toY).");
    }

    await this.sendCommand("drag", {
      fromX: Math.round(fromPoint.x),
      fromY: Math.round(fromPoint.y),
      toX: Math.round(toPoint.x),
      toY: Math.round(toPoint.y),
      steps: options.steps ?? 18,
    });
    return { dragged: true, from: fromPoint, to: toPoint };
  }

  async launchApp(target: string, args?: string): Promise<{ launched: boolean; target: string; pid: number }> {
    this.ensureEnabled("launch_app");
    return this.sendCommand("launch_app", { target, args: args ?? "" });
  }

  dispose(): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("WindowsComputerDriver encerrado."));
      this.pending.delete(id);
    }
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}
