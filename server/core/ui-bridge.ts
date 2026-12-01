import crypto from "node:crypto";
import type { ExtensionUIDialogOptions, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { PendingUIRequest, ServerEvent } from "../../shared/protocol.js";
import type { HarnessBridge } from "../extensions/shared-state.js";

interface PendingEntry<T> {
  request: PendingUIRequest;
  resolve: (value: T) => void;
  cleanup: () => void;
}

export class PendingDialogRegistry {
  private pending = new Map<string, PendingEntry<unknown>>();
  private activeRequest: PendingUIRequest | null = null;

  getActive(): PendingUIRequest | null {
    return this.activeRequest;
  }

  enqueue<T>(
    request: PendingUIRequest,
    defaultValue: T,
    opts: ExtensionUIDialogOptions | undefined,
    emit: (event: ServerEvent) => void,
    mapResponse: (res: { confirmed?: boolean; value?: string; cancelled?: boolean }) => T,
  ): Promise<T> {
    if (opts?.signal?.aborted) {
      return Promise.resolve(defaultValue);
    }

    return new Promise<T>((resolve) => {
      let timer: NodeJS.Timeout | undefined;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        opts?.signal?.removeEventListener("abort", onAbort);
        this.pending.delete(request.id);
        if (this.activeRequest?.id === request.id) {
          this.activeRequest = this.pending.values().next().value?.request ?? null;
          emit({ type: "ui:dialog_cleared", id: request.id });
          if (this.activeRequest) emit({ type: "ui:dialog_request", request: this.activeRequest });
        }
      };

      const onAbort = () => {
        cleanup();
        resolve(defaultValue);
      };

      opts?.signal?.addEventListener("abort", onAbort, { once: true });

      if (opts?.timeout && opts.timeout > 0) {
        timer = setTimeout(() => {
          cleanup();
          resolve(defaultValue);
        }, opts.timeout);
      }

      this.pending.set(request.id, {
        request,
        resolve: (rawRes) => {
          cleanup();
          resolve(mapResponse(rawRes as { confirmed?: boolean; value?: string; cancelled?: boolean }));
        },
        cleanup,
      });

      if (!this.activeRequest) {
        this.activeRequest = request;
        emit({ type: "ui:dialog_request", request });
      }
    });
  }

  respond(id: string, payload: { confirmed?: boolean; value?: string; cancelled?: boolean }): boolean {
    const entry = this.pending.get(id);
    if (!entry || this.activeRequest?.id !== id) return false;
    entry.resolve(payload);
    return true;
  }

  cancelAll(): void {
    for (const entry of Array.from(this.pending.values())) {
      entry.resolve({ cancelled: true, confirmed: false });
    }
  }
}

export function createWebExtensionUIContext(
  bridge: HarnessBridge,
  registry: PendingDialogRegistry,
  emit: (event: ServerEvent) => void,
  statusBadges: Record<string, string>,
): ExtensionUIContext {
  const noop = () => {};

  return {
    select: (title, options, opts) => {
      const meta = bridge.consumePendingDialogContext();
      const request: PendingUIRequest = {
        id: crypto.randomUUID(),
        method: "select",
        title,
        options,
        toolName: meta?.toolName,
        toolArgs: meta?.toolArgs,
        riskLevel: meta?.riskLevel,
      };
      return registry.enqueue<string | undefined>(
        request,
        undefined,
        opts,
        emit,
        (r) => (r.cancelled ? undefined : r.value),
      );
    },

    confirm: (title, message, opts) => {
      const meta = bridge.consumePendingDialogContext();
      const request: PendingUIRequest = {
        id: crypto.randomUUID(),
        method: "confirm",
        title,
        message,
        toolName: meta?.toolName,
        toolArgs: meta?.toolArgs,
        riskLevel: meta?.riskLevel,
      };
      return registry.enqueue<boolean>(
        request,
        false,
        opts,
        emit,
        (r) => (r.cancelled ? false : Boolean(r.confirmed)),
      );
    },

    input: (title, placeholder, opts) => {
      const meta = bridge.consumePendingDialogContext();
      const request: PendingUIRequest = {
        id: crypto.randomUUID(),
        method: "input",
        title,
        placeholder,
        toolName: meta?.toolName,
        toolArgs: meta?.toolArgs,
        riskLevel: meta?.riskLevel,
      };
      return registry.enqueue<string | undefined>(
        request,
        undefined,
        opts,
        emit,
        (r) => (r.cancelled ? undefined : r.value),
      );
    },

    editor: (title, prefill) => {
      const request: PendingUIRequest = {
        id: crypto.randomUUID(),
        method: "editor",
        title,
        prefill,
      };
      return registry.enqueue<string | undefined>(
        request,
        undefined,
        undefined,
        emit,
        (r) => (r.cancelled ? undefined : r.value),
      );
    },

    notify: (message, type = "info") => {
      emit({ type: "ui:notify", level: type, message });
    },

    onTerminalInput: () => noop,

    setStatus: (key, text) => {
      if (text === undefined) {
        delete statusBadges[key];
      } else {
        statusBadges[key] = text;
      }
      emit({ type: "ui:status", key, text });
    },

    setWorkingMessage: noop,
    setWorkingVisible: noop,
    setWorkingIndicator: noop,
    setHiddenThinkingLabel: noop,
    setWidget: noop,
    setFooter: noop,
    setHeader: noop,
    setTitle: noop,
    custom: async () => undefined as never,
    pasteToEditor: noop,
    setEditorText: noop,
    getEditorText: () => "",
    addAutocompleteProvider: noop,
    setEditorComponent: noop,
    getEditorComponent: () => undefined,
    theme: {} as ExtensionUIContext["theme"],
    getAllThemes: () => [],
    getTheme: () => undefined,
    setTheme: () => ({ success: false, error: "GUI mode uses web theme" }),
    getToolsExpanded: () => false,
    setToolsExpanded: noop,
  };
}
