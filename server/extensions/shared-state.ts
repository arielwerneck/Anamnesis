import { EventEmitter } from "node:events";
import type {
  ComputerActionRecord,
  ComputerSnapshot,
  DesktopWindowInfo,
  ModifiedFileRecord,
  PermissionMode,
  SubagentState,
  TodoItem,
} from "../../shared/protocol.js";

export interface PendingDialogContext {
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  riskLevel?: "low" | "medium" | "high";
}

export class HarnessBridge extends EventEmitter {
  workspaceDir: string;
  readonly dataDir: string;

  permissionMode: PermissionMode = "workspace_auto";
  sessionAllowedTools = new Set<string>();
  computerUseEnabled = true;
  planMode = false;
  savedToolsBeforePlan: string[] | null = null;

  todos: TodoItem[] = [];
  subagents = new Map<string, SubagentState>();
  subagentAbortControllers = new Map<string, AbortController>();
  cuaHistory: ComputerActionRecord[] = [];
  latestSnapshot: ComputerSnapshot | null = null;
  windows: DesktopWindowInfo[] = [];
  modifiedFiles: ModifiedFileRecord[] = [];

  private pendingDialogMeta: PendingDialogContext | null = null;

  constructor(workspaceDir: string, dataDir: string) {
    super();
    this.setMaxListeners(50);
    this.workspaceDir = workspaceDir;
    this.dataDir = dataDir;
  }

  setPendingDialogContext(meta: PendingDialogContext | null): void {
    this.pendingDialogMeta = meta;
  }

  consumePendingDialogContext(): PendingDialogContext | null {
    const meta = this.pendingDialogMeta;
    this.pendingDialogMeta = null;
    return meta;
  }

  setTodos(todos: TodoItem[]): void {
    this.todos = todos;
    this.emit("todos:updated", todos);
  }

  upsertSubagent(state: SubagentState): void {
    this.subagents.set(state.id, state);
    this.emit("subagent:updated", state);
  }

  abortSubagent(id: string): boolean {
    const ctrl = this.subagentAbortControllers.get(id);
    if (!ctrl) return false;
    ctrl.abort(new Error("Subagente cancelado pelo usuário."));
    return true;
  }

  abortAllSubagents(): void {
    for (const ctrl of this.subagentAbortControllers.values()) {
      ctrl.abort(new Error("Execução interrompida pelo usuário (Kill Switch)."));
    }
  }

  setLatestSnapshot(snapshot: ComputerSnapshot): void {
    this.latestSnapshot = snapshot;
    this.emit("cua:snapshot", snapshot);
  }

  setWindows(windows: DesktopWindowInfo[]): void {
    this.windows = windows;
    this.emit("cua:windows", windows);
  }

  recordCuaAction(action: ComputerActionRecord): void {
    const idx = this.cuaHistory.findIndex((a) => a.id === action.id);
    if (idx >= 0) {
      this.cuaHistory[idx] = action;
    } else {
      this.cuaHistory.unshift(action);
      if (this.cuaHistory.length > 100) {
        this.cuaHistory.length = 100;
      }
    }
    this.emit("cua:action", action);
  }

  recordModifiedFile(file: ModifiedFileRecord): void {
    const existingIdx = this.modifiedFiles.findIndex((f) => f.path === file.path);
    if (existingIdx >= 0) {
      this.modifiedFiles.splice(existingIdx, 1);
    }
    this.modifiedFiles.unshift(file);
    if (this.modifiedFiles.length > 100) {
      this.modifiedFiles.length = 100;
    }
    this.emit("file:modified", file);
  }

  resetSessionRuntime(): void {
    this.abortAllSubagents();
    this.sessionAllowedTools.clear();
    this.todos = [];
    this.subagents.clear();
    this.modifiedFiles = [];
    this.planMode = false;
    this.savedToolsBeforePlan = null;
  }
}
