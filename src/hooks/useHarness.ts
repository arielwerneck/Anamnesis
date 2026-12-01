import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatAssistantItem,
  ChatItem,
  ClientMessage,
  DesktopWindowInfo,
  HarnessStateSnapshot,
  LocalModelDefinition,
  McpServerSetting,
  PermissionMode,
  ServerEvent,
  SkillRecord,
  ThinkingLevel,
} from "@shared/protocol";

export interface ToastNotice {
  id: string;
  level: "info" | "warning" | "error";
  message: string;
}

export function useHarness() {
  const [connected, setConnected] = useState(false);
  const [state, setState] = useState<HarnessStateSnapshot | null>(null);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [memory, setMemory] = useState<{
    global: string;
    project: string;
    globalPath: string;
    projectPath: string;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((level: ToastNotice["level"], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, level, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshMemoryAndSkills = useCallback(async () => {
    try {
      const [memRes, skillsRes] = await Promise.all([fetch("/api/memory"), fetch("/api/skills")]);
      if (memRes.ok) {
        setMemory(await memRes.json());
      }
      if (skillsRes.ok) {
        const data = (await skillsRes.json()) as { skills: SkillRecord[] };
        setSkills(data.skills ?? []);
      }
    } catch {
      // ignore initial offline error
    }
  }, []);

  const applyServerEvent = useCallback(
    (ev: ServerEvent) => {
      if (ev.type === "state:init") {
        setState(ev.state);
        return;
      }
      if (ev.type === "ui:notify") {
        pushToast(ev.level, ev.message);
        return;
      }

      setState((prev) => {
        if (!prev) return prev;

        switch (ev.type) {
          case "chat:sync":
            return { ...prev, chatItems: ev.chatItems, isStreaming: ev.isStreaming };

          case "chat:user_added":
            return { ...prev, chatItems: [...prev.chatItems, ev.item] };

          case "chat:assistant_start":
            return { ...prev, chatItems: [...prev.chatItems, ev.item] };

          case "chat:text_delta":
            return {
              ...prev,
              chatItems: prev.chatItems.map((item) =>
                item.id === ev.messageId && item.role === "assistant"
                  ? { ...item, text: item.text + ev.delta }
                  : item,
              ),
            };

          case "chat:thinking_delta":
            return {
              ...prev,
              chatItems: prev.chatItems.map((item) =>
                item.id === ev.messageId && item.role === "assistant"
                  ? { ...item, thinking: item.thinking + ev.delta }
                  : item,
              ),
            };

          case "chat:tool_start":
            return {
              ...prev,
              chatItems: prev.chatItems.map((item) =>
                item.id === ev.messageId && item.role === "assistant"
                  ? { ...item, toolCalls: [...item.toolCalls, ev.toolCall] }
                  : item,
              ),
            };

          case "chat:tool_update":
            return {
              ...prev,
              chatItems: prev.chatItems.map((item) => {
                if (item.id !== ev.messageId || item.role !== "assistant") return item;
                return {
                  ...item,
                  toolCalls: item.toolCalls.map((tc) =>
                    tc.id === ev.toolCallId ? { ...tc, outputText: ev.outputText } : tc,
                  ),
                };
              }),
            };

          case "chat:tool_end":
            return {
              ...prev,
              chatItems: prev.chatItems.map((item) => {
                if (item.id !== ev.messageId || item.role !== "assistant") return item;
                return {
                  ...item,
                  toolCalls: item.toolCalls.map((tc) =>
                    tc.id === ev.toolCallId
                      ? {
                          ...tc,
                          outputText: ev.outputText,
                          images: ev.images,
                          isError: ev.isError,
                          status: ev.isError ? "error" : "success",
                          endedAt: ev.endedAt,
                        }
                      : tc,
                  ),
                };
              }),
            };

          case "chat:assistant_end":
            return {
              ...prev,
              chatItems: prev.chatItems.map((item): ChatItem => {
                if (item.id !== ev.messageId || item.role !== "assistant") return item;
                const updated: ChatAssistantItem = {
                  ...item,
                  isStreaming: false,
                  errorMessage: ev.errorMessage ?? item.errorMessage,
                };
                return updated;
              }),
            };

          case "chat:system_message":
            return { ...prev, chatItems: [...prev.chatItems, ev.item] };

          case "session:streaming":
            return { ...prev, isStreaming: ev.isStreaming };

          case "session:context_usage":
            return { ...prev, contextUsage: ev.usage };

          case "session:token_usage":
            return { ...prev, tokenUsage: ev.usage };

          case "session:list":
            return { ...prev, sessions: ev.sessions, sessionId: ev.activeSessionId };

          case "tools:updated":
            return { ...prev, tools: ev.tools, planMode: ev.planMode };

          case "settings:updated":
            return {
              ...prev,
              providerSettings: ev.providerSettings,
              availableModels: ev.availableModels,
              activeModel: ev.activeModel,
            };

          case "config:updated":
            return {
              ...prev,
              workspaceDir: ev.workspaceDir ?? prev.workspaceDir,
              permissionMode: ev.permissionMode ?? prev.permissionMode,
              computerUseEnabled: ev.computerUseEnabled ?? prev.computerUseEnabled,
              thinkingLevel: ev.thinkingLevel ?? prev.thinkingLevel,
              executorModel: ev.executorModel !== undefined ? ev.executorModel : prev.executorModel,
              planMode: ev.planMode ?? prev.planMode,
            };

          case "todos:updated":
            return { ...prev, todos: ev.todos };

          case "subagent:updated": {
            const exists = prev.subagents.some((s) => s.id === ev.subagent.id);
            const next = exists
              ? prev.subagents.map((s) => (s.id === ev.subagent.id ? ev.subagent : s))
              : [ev.subagent, ...prev.subagents];
            return { ...prev, subagents: next };
          }

          case "cua:snapshot":
            return { ...prev, latestSnapshot: ev.snapshot };

          case "cua:windows":
            return { ...prev, windows: ev.windows };

          case "cua:action": {
            const exists = prev.cuaHistory.some((a) => a.id === ev.action.id);
            const next = exists
              ? prev.cuaHistory.map((a) => (a.id === ev.action.id ? ev.action : a))
              : [ev.action, ...prev.cuaHistory].slice(0, 100);
            return { ...prev, cuaHistory: next };
          }

          case "file:modified": {
            const rest = prev.modifiedFiles.filter((f) => f.path !== ev.file.path);
            return { ...prev, modifiedFiles: [ev.file, ...rest].slice(0, 100) };
          }

          case "ui:dialog_request":
            return { ...prev, pendingDialog: ev.request };

          case "ui:dialog_cleared":
            return prev.pendingDialog?.id === ev.id ? { ...prev, pendingDialog: null } : prev;

          case "ui:status": {
            const nextBadges = { ...prev.statusBadges };
            if (ev.text === undefined) delete nextBadges[ev.key];
            else nextBadges[ev.key] = ev.text;
            return { ...prev, statusBadges: nextBadges };
          }

          default:
            return prev;
        }
      });
    },
    [pushToast],
  );

  useEffect(() => {
    let active = true;

    const connect = async () => {
      if (!active) return;
      try {
        const response = await fetch("/api/session", { method: "POST", headers: { "X-Anamnesis": "1" } });
        if (!response.ok) throw new Error("Falha ao iniciar sessão local");
      } catch {
        if (active) reconnectTimerRef.current = window.setTimeout(() => void connect(), 1800);
        return;
      }
      if (!active) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        setConnected(true);
        void refreshMemoryAndSkills();
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as ServerEvent;
          applyServerEvent(parsed);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        reconnectTimerRef.current = window.setTimeout(() => void connect(), 1800);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    void connect();

    return () => {
      active = false;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [applyServerEvent, refreshMemoryAndSkills]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    pushToast("warning", "Sem conexão. Aguarde a reconexão e tente novamente.");
    return false;
  }, [pushToast]);

  const setWorkspace = useCallback(
    async (workspaceDir: string) => {
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceDir }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || "Erro ao alterar workspace");
      }
      await refreshMemoryAndSkills();
      pushToast("info", `Workspace alterado para ${workspaceDir}`);
    },
    [pushToast, refreshMemoryAndSkills],
  );

  const saveProviders = useCallback(
    async (payload: {
      apiKeys?: Record<string, string>;
      clearKeys?: string[];
      ollamaBaseUrl?: string;
      lmstudioBaseUrl?: string;
      customBaseUrl?: string;
      customModels?: LocalModelDefinition[];
      mcpServers?: McpServerSetting[];
    }) => {
      const res = await fetch("/api/settings/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao salvar provedores");
      pushToast("info", "Configurações de provedores atualizadas.");
    },
    [pushToast],
  );

  const discoverLocalModels = useCallback(
    async (provider: "ollama" | "lmstudio", baseUrl?: string) => {
      const res = await fetch("/api/settings/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, baseUrl, previewOnly: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Falha ao consultar ${provider}`);
      pushToast("info", `${data.models?.length ?? 0} modelo(s) detectado(s) em ${provider}.`);
      return data.models as LocalModelDefinition[];
    },
    [pushToast],
  );

  const saveMemory = useCallback(
    async (scope: "global" | "project", content: string) => {
      const res = await fetch("/api/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, content }),
      });
      if (!res.ok) throw new Error("Falha ao salvar memória.");
      await refreshMemoryAndSkills();
      pushToast("info", "Memória atualizada.");
    },
    [pushToast, refreshMemoryAndSkills],
  );

  const saveSkill = useCallback(
    async (name: string, description: string, content: string) => {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description, content }),
      });
      if (!res.ok) throw new Error("Falha ao salvar skill.");
      await refreshMemoryAndSkills();
      pushToast("info", `Skill "${name}" salva.`);
    },
    [pushToast, refreshMemoryAndSkills],
  );

  const captureScreenRest = useCallback(async () => {
    const res = await fetch("/api/cua/capture", { method: "POST" });
    if (!res.ok) {
      const err = (await res.json()) as { error?: string };
      throw new Error(err.error || "Erro ao capturar tela.");
    }
    return res.json();
  }, []);

  const listWindowsRest = useCallback(async () => {
    const res = await fetch("/api/cua/windows");
    if (!res.ok) throw new Error("Erro ao listar janelas.");
    const data = (await res.json()) as { windows: DesktopWindowInfo[] };
    setState((prev) => (prev ? { ...prev, windows: data.windows } : prev));
    return data.windows;
  }, []);

  return {
    connected,
    state,
    toasts,
    dismissToast,
    pushToast,
    skills,
    memory,
    refreshMemoryAndSkills,
    sendPrompt: (text: string, images?: Array<{ data: string; mimeType: string }>, streamingBehavior?: "steer" | "followUp") =>
      send({ type: "prompt", text, images, streamingBehavior }),
    abortCurrent: () => send({ type: "abort" }),
    abortAll: () => send({ type: "abort_all" }),
    abortSubagent: (id: string) => send({ type: "abort_subagent", id }),
    respondUI: (id: string, payload: { confirmed?: boolean; value?: string; cancelled?: boolean }) =>
      send({ type: "ui_response", id, ...payload }),
    setPlanMode: (enabled: boolean) => send({ type: "set_plan_mode", enabled }),
    setPermissionMode: (mode: PermissionMode) => send({ type: "set_permission_mode", mode }),
    setComputerUseEnabled: (enabled: boolean) => send({ type: "set_computer_use", enabled }),
    setModel: (provider: string, modelId: string) => send({ type: "set_model", provider, modelId }),
    setExecutorModel: (model: string | null) => send({ type: "set_executor_model", model }),
    setThinkingLevel: (level: ThinkingLevel) => send({ type: "set_thinking_level", level }),
    captureScreen: (windowTitle?: string) => {
      send({ type: "cua_capture", windowTitle });
    },
    captureScreenRest,
    listWindows: () => send({ type: "cua_list_windows" }),
    listWindowsRest,
    focusWindow: (opts: { handle?: string; titleContains?: string }) => send({ type: "cua_focus_window", ...opts }),
    clickElement: (elementId: number, button: "left" | "right" | "double" = "left") =>
      send({ type: "cua_click_element", elementId, button }),
    newSession: () => send({ type: "new_session" }),
    switchSession: (path: string) => send({ type: "switch_session", path }),
    compactSession: () => send({ type: "compact_session" }),
    pruneObservations: () => send({ type: "prune_observations" }),
    setWorkspace,
    saveProviders,
    discoverLocalModels,
    saveMemory,
    saveSkill,
  };
}
