import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ImageContent, Model } from "@earendil-works/pi-ai";
import {
  type AgentSession,
  createAgentSession,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type {
  ChatAssistantItem,
  ChatItem,
  ChatSystemItem,
  ChatUserItem,
  ContextUsageInfo,
  LocalModelDefinition,
  McpServerSetting,
  ModelOption,
  PermissionMode,
  ServerEvent,
  SessionSummaryInfo,
  SkillRecord,
  ThinkingLevel,
  ToolCallItem,
  ToolCatalogItem,
} from "../../shared/protocol.js";
import { WindowsComputerDriver } from "../computer-use/windows-driver.js";
import { createClaudeToolsExtension, getMemoryPaths, readAllSkills } from "../extensions/claude-tools.js";
import { createComputerUseExtension } from "../extensions/computer-use.js";
import { createFileTrackerExtension } from "../extensions/file-tracker.js";
import { createMultiAgentExtension, type MultiAgentRuntimeContext } from "../extensions/multi-agent.js";
import { createPlanAndPermissionsExtension } from "../extensions/plan-and-permissions.js";
import { createPlannedExecutorExtension } from "../extensions/planned-executor.js";
import { HarnessBridge } from "../extensions/shared-state.js";
import { analyzeAndPlanObservationMasking, createObservationMaskingExtension } from "../extensions/observation-masking.js";
import { createTokenEconomyExtension } from "../extensions/token-economy.js";
import { collectTokenUsage } from "./token-usage.js";
import { type CloudProviderId, ConfigStore } from "./config-store.js";
import { createWebExtensionUIContext, PendingDialogRegistry } from "./ui-bridge.js";

const CLOUD_PROVIDERS: CloudProviderId[] = ["anthropic", "openai", "google", "openrouter"];

function categorizeTool(name: string): ToolCatalogItem["category"] {
  if (name.startsWith("pc_")) return "computer";
  if (name === "spawn_subagent" || name === "run_subagents_parallel") return "multiagent";
  if (name === "todo_write" || name === "enter_plan_mode" || name === "exit_plan_mode" || name === "execute_mechanical_plan") return "plan";
  if (name.startsWith("mcp__")) return "mcp";
  if (["read", "write", "edit", "grep", "find", "ls", "powershell", "bash"].includes(name)) return "core";
  if (["web_fetch", "web_search", "memory_read", "memory_write", "memory_delete", "list_skills", "save_skill"].includes(name)) {
    return "claude";
  }
  return "other";
}

function extractResultContent(result: unknown): {
  text: string;
  images?: Array<{ data: string; mimeType: string }>;
} {
  if (!result || typeof result !== "object") {
    return { text: result ? String(result) : "" };
  }
  const content = (result as { content?: Array<Record<string, unknown>> }).content;
  if (!Array.isArray(content)) {
    return { text: JSON.stringify(result, null, 2) };
  }
  const texts: string[] = [];
  const images: Array<{ data: string; mimeType: string }> = [];
  for (const part of content) {
    if (part?.type === "text" && typeof part.text === "string") {
      texts.push(part.text);
    } else if (part?.type === "image" && typeof part.data === "string") {
      images.push({
        data: part.data,
        mimeType: typeof part.mimeType === "string" ? part.mimeType : "image/jpeg",
      });
    }
  }
  return {
    text: texts.join("\n"),
    images: images.length > 0 ? images : undefined,
  };
}

function messagesToChatItems(messages: AgentMessage[]): ChatItem[] {
  const items: ChatItem[] = [];
  const toolIndex = new Map<string, ToolCallItem>();

  for (const msg of messages) {
    const m = msg as unknown as Record<string, unknown>;
    const ts = typeof m.timestamp === "number" ? m.timestamp : Date.now();
    if (m.role === "user") {
      const content = m.content;
      let text = "";
      const images: Array<{ data: string; mimeType: string }> = [];
      if (typeof content === "string") {
        text = content;
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type === "text") text += String(block.text ?? "");
          if (block?.type === "image" && typeof block.data === "string") {
            images.push({ data: block.data, mimeType: String(block.mimeType ?? "image/png") });
          }
        }
      }
      items.push({
        id: crypto.randomUUID(),
        role: "user",
        timestamp: ts,
        text,
        images: images.length > 0 ? images : undefined,
      });
    } else if (m.role === "assistant") {
      const content = Array.isArray(m.content) ? m.content : [];
      let text = "";
      let thinking = "";
      const toolCalls: ToolCallItem[] = [];
      for (const block of content) {
        if (block?.type === "text") text += String(block.text ?? "");
        else if (block?.type === "thinking") thinking += String(block.thinking ?? "");
        else if (block?.type === "toolCall") {
          const tc: ToolCallItem = {
            id: String(block.id ?? crypto.randomUUID()),
            name: String(block.name ?? "tool"),
            args: (block.arguments && typeof block.arguments === "object" ? block.arguments : {}) as Record<string, unknown>,
            status: "success",
            startedAt: ts,
            endedAt: ts,
          };
          toolCalls.push(tc);
          toolIndex.set(tc.id, tc);
        }
      }
      const provider = typeof m.provider === "string" ? m.provider : "";
      const model = typeof m.model === "string" ? m.model : "";
      items.push({
        id: crypto.randomUUID(),
        role: "assistant",
        timestamp: ts,
        text,
        thinking,
        toolCalls,
        isStreaming: false,
        modelLabel: provider && model ? `${provider}/${model}` : undefined,
        errorMessage: typeof m.errorMessage === "string" ? m.errorMessage : undefined,
      });
    } else if (m.role === "toolResult") {
      const toolCallId = String(m.toolCallId ?? "");
      const target = toolIndex.get(toolCallId);
      if (target) {
        const extracted = extractResultContent(m);
        target.outputText = extracted.text;
        target.images = extracted.images;
        target.isError = Boolean(m.isError);
        target.status = m.isError ? "error" : "success";
      }
    }
  }

  return items;
}

export class HarnessService {
  readonly dataDir: string;
  readonly agentDir: string;
  readonly sessionsDir: string;
  readonly configStore: ConfigStore;
  readonly driver: WindowsComputerDriver;
  readonly bridge: HarnessBridge;
  readonly dialogs = new PendingDialogRegistry();

  private modelRuntime!: ModelRuntime;
  private settingsManager!: SettingsManager;
  private session!: AgentSession;
  private unsubscribeSession: (() => void) | null = null;

  private listeners = new Set<(event: ServerEvent) => void>();
  private chatItems: ChatItem[] = [];
  private activeAssistantId: string | null = null;
  private isStreaming = false;
  private statusBadges: Record<string, string> = {};

  constructor(private readonly projectRoot: string) {
    this.dataDir = path.join(projectRoot, "data");
    this.agentDir = path.join(this.dataDir, "agent");
    this.sessionsDir = path.join(this.dataDir, "sessions");
    this.configStore = new ConfigStore(this.dataDir, this.agentDir, projectRoot);
    this.driver = new WindowsComputerDriver();
    this.bridge = new HarnessBridge(projectRoot, this.dataDir);
    this.bindBridgeEvents();
  }

  private bindBridgeEvents(): void {
    this.bridge.on("todos:updated", (todos) => this.broadcast({ type: "todos:updated", todos }));
    this.bridge.on("subagent:updated", (subagent) => this.broadcast({ type: "subagent:updated", subagent }));
    this.bridge.on("cua:snapshot", (snapshot) => this.broadcast({ type: "cua:snapshot", snapshot }));
    this.bridge.on("cua:windows", (windows) => this.broadcast({ type: "cua:windows", windows }));
    this.bridge.on("cua:action", (action) => this.broadcast({ type: "cua:action", action }));
    this.bridge.on("file:modified", (file) => this.broadcast({ type: "file:modified", file }));
    this.bridge.on("config:updated", (patch) => this.broadcast({ type: "config:updated", ...patch }));
  }

  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private broadcast(event: ServerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // ignore listener failure
      }
    }
  }

  async init(): Promise<void> {
    await fs.mkdir(this.sessionsDir, { recursive: true });
    await fs.mkdir(path.join(this.dataDir, "skills"), { recursive: true });
    await fs.mkdir(path.join(this.dataDir, "memory"), { recursive: true });

    const cfg = await this.configStore.load();
    this.bridge.workspaceDir = cfg.workspaceDir || this.projectRoot;
    this.bridge.permissionMode = cfg.permissionMode;
    this.bridge.computerUseEnabled = cfg.computerUseEnabled;
    this.driver.setEnabled(cfg.computerUseEnabled);

    this.modelRuntime = await ModelRuntime.create({
      authPath: path.join(this.agentDir, "auth.json"),
      modelsPath: path.join(this.agentDir, "models.json"),
    });

    await this.applyProviderConfigToRuntime();

    this.settingsManager = SettingsManager.create(this.bridge.workspaceDir, this.agentDir);
    if (this.settingsManager.setProjectTrusted) {
      // Trust workspace so project .pi skills/context work seamlessly
      try {
        this.settingsManager.setProjectTrusted(true);
      } catch {
        // optional
      }
    }

    await this.createOrReplaceSession({
      sessionManager: SessionManager.create(this.bridge.workspaceDir, this.sessionsDir),
    });
  }

  private async applyProviderConfigToRuntime(): Promise<void> {
    const cfg = this.configStore.get();

    for (const provider of CLOUD_PROVIDERS) {
      const resolved = this.configStore.resolveCloudApiKey(provider);
      if (resolved?.key) {
        await this.modelRuntime.setRuntimeApiKey(provider, resolved.key);
      } else {
        await this.modelRuntime.removeRuntimeApiKey(provider).catch(() => undefined);
      }
    }

    const toProviderModels = (models: LocalModelDefinition[]) =>
      models.map((m) => ({
        id: m.id,
        name: m.name || m.id,
        api: "openai-completions" as const,
        reasoning: Boolean(m.reasoning),
        input: (m.supportsImages ? ["text", "image"] : ["text"]) as ("text" | "image")[],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: m.contextWindow ?? 32768,
        maxTokens: m.maxTokens ?? 8192,
      }));

    const ollamaModels = cfg.customModels.filter((m) => m.provider === "ollama");
    if (ollamaModels.length > 0) {
      this.modelRuntime.registerProvider("ollama", {
        name: "Ollama (Local)",
        baseUrl: cfg.ollamaBaseUrl || "http://localhost:11434/v1",
        apiKey: "ollama",
        api: "openai-completions",
        models: toProviderModels(ollamaModels),
      });
    } else {
      this.modelRuntime.unregisterProvider("ollama");
    }

    const lmstudioModels = cfg.customModels.filter((m) => m.provider === "lmstudio");
    if (lmstudioModels.length > 0) {
      this.modelRuntime.registerProvider("lmstudio", {
        name: "LM Studio (Local)",
        baseUrl: cfg.lmstudioBaseUrl || "http://localhost:1234/v1",
        apiKey: "lm-studio",
        api: "openai-completions",
        models: toProviderModels(lmstudioModels),
      });
    } else {
      this.modelRuntime.unregisterProvider("lmstudio");
    }

    const customModels = cfg.customModels.filter((m) => m.provider === "custom");
    if (customModels.length > 0 && cfg.customBaseUrl.trim()) {
      this.modelRuntime.registerProvider("custom", {
        name: "Endpoint Customizado",
        baseUrl: cfg.customBaseUrl.trim(),
        apiKey: cfg.apiKeys.custom?.trim() || "custom-key",
        api: "openai-completions",
        models: toProviderModels(customModels),
      });
    } else {
      this.modelRuntime.unregisterProvider("custom");
    }

    await this.modelRuntime.refresh({ allowNetwork: false });
  }

  private getMultiAgentContext(): MultiAgentRuntimeContext {
    return {
      modelRuntime: this.modelRuntime,
      defaultModel: this.session?.model,
      cwd: this.bridge.workspaceDir,
      agentDir: this.agentDir,
      driver: this.driver,
    };
  }

  private async createOrReplaceSession(opts: {
    sessionManager: SessionManager;
    model?: Model<any>;
  }): Promise<void> {
    if (this.unsubscribeSession) {
      this.unsubscribeSession();
      this.unsubscribeSession = null;
    }
    if (this.session) {
      try {
        this.session.dispose();
      } catch {
        // ignore
      }
    }

    this.bridge.resetSessionRuntime();
    this.dialogs.cancelAll();
    this.activeAssistantId = null;
    this.isStreaming = false;

    const cfg = this.configStore.get();
    const cwd = this.bridge.workspaceDir;
    const settingsManager = SettingsManager.create(cwd, this.agentDir);
    this.settingsManager = settingsManager;

    let selectedModel = opts.model;
    if (!selectedModel && cfg.activeProvider && cfg.activeModelId) {
      const candidate = this.modelRuntime.getModel(cfg.activeProvider, cfg.activeModelId);
      if (candidate && this.modelRuntime.hasConfiguredAuth(candidate.provider)) {
        selectedModel = candidate;
      }
    }

    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir: this.agentDir,
      settingsManager,
      additionalSkillPaths: [path.join(this.dataDir, "skills")],
      extensionFactories: [
        createComputerUseExtension(this.bridge, this.driver),
        createMultiAgentExtension(this.bridge, () => this.getMultiAgentContext()),
        createPlanAndPermissionsExtension(this.bridge, () => this.broadcastToolsUpdated()),
        createPlannedExecutorExtension(this.bridge, () => ({ modelRuntime: this.modelRuntime, executorModel: this.configStore.get().executorModel ?? null })),
        createClaudeToolsExtension(this.bridge),
        createFileTrackerExtension(this.bridge),
        createTokenEconomyExtension(this.dataDir),
        createObservationMaskingExtension(),
        createMcpExtension({ logPath: path.join(this.agentDir, "mcp.log") }),
        createToolSearchExtension(),
      ],
    });
    await resourceLoader.reload();

    const { session } = await createAgentSession({
      cwd,
      agentDir: this.agentDir,
      modelRuntime: this.modelRuntime,
      model: selectedModel,
      thinkingLevel: cfg.thinkingLevel,
      // IMPORTANT: Use +/- modifiers ONLY so Pi keeps all custom extension tools active!
      tools: ["+grep", "+find", "+ls", "+powershell", "-bash"],
      resourceLoader,
      sessionManager: opts.sessionManager,
      settingsManager,
    });

    this.session = session;

    const uiContext = createWebExtensionUIContext(
      this.bridge,
      this.dialogs,
      (ev) => this.broadcast(ev),
      this.statusBadges,
    );

    await session.bindExtensions({
      uiContext,
      mode: "rpc",
      abortHandler: () => {
        void session.abort();
      },
      shutdownHandler: () => {
        void this.dispose();
      },
      onError: (err) => {
        this.pushSystemMessage("warning", `Erro na extensão (${err.extensionPath})`, err.error);
      },
    });

    this.unsubscribeSession = session.subscribe((event) => this.handleAgentSessionEvent(event));
    this.chatItems = messagesToChatItems(session.messages);

    this.broadcast({
      type: "chat:sync",
      chatItems: this.chatItems,
      isStreaming: false,
    });
    this.broadcastToolsUpdated();
    this.broadcast({ type: "session:context_usage", usage: this.getContextUsageInfo() });
    this.broadcast({ type: "session:token_usage", usage: this.getTokenUsageInfo() });
    await this.broadcastSessionList();
  }

  private pushSystemMessage(level: ChatSystemItem["level"], title: string, text: string): void {
    const item: ChatSystemItem = {
      id: crypto.randomUUID(),
      role: "system",
      timestamp: Date.now(),
      level,
      title,
      text,
    };
    this.chatItems.push(item);
    this.broadcast({ type: "chat:system_message", item });
  }

  private handleAgentSessionEvent(event: unknown): void {
    const ev = event as Record<string, unknown>;
    const type = ev.type as string;

    if (type === "agent_start") {
      this.isStreaming = true;
      this.broadcast({ type: "session:streaming", isStreaming: true });
      return;
    }

    if (type === "turn_end") {
      this.broadcast({ type: "session:token_usage", usage: this.getTokenUsageInfo() });
      this.broadcast({ type: "session:context_usage", usage: this.getContextUsageInfo() });
    }

    if (type === "agent_end" || type === "agent_settled") {
      if (type === "agent_end" && Boolean(ev.willRetry)) {
        return;
      }
      this.isStreaming = false;
      this.activeAssistantId = null;
      this.broadcast({ type: "session:streaming", isStreaming: false });
      this.broadcast({ type: "session:context_usage", usage: this.getContextUsageInfo() });
      this.broadcast({ type: "session:token_usage", usage: this.getTokenUsageInfo() });
      void this.broadcastSessionList();
      return;
    }

    if (type === "message_start") {
      const msg = ev.message as Record<string, unknown> | undefined;
      if (msg?.role === "assistant") {
        const model = this.session.model;
        const item: ChatAssistantItem = {
          id: crypto.randomUUID(),
          role: "assistant",
          timestamp: Date.now(),
          text: "",
          thinking: "",
          toolCalls: [],
          isStreaming: true,
          modelLabel: model ? `${model.provider}/${model.id}` : undefined,
        };
        this.activeAssistantId = item.id;
        this.chatItems.push(item);
        this.broadcast({ type: "chat:assistant_start", item });
      }
      return;
    }

    if (type === "message_update") {
      if (!this.activeAssistantId) return;
      const sub = ev.assistantMessageEvent as Record<string, unknown> | undefined;
      if (!sub) return;
      const target = this.chatItems.find((i) => i.id === this.activeAssistantId) as ChatAssistantItem | undefined;
      if (!target) return;

      if (sub.type === "text_delta" && typeof sub.delta === "string") {
        target.text += sub.delta;
        this.broadcast({ type: "chat:text_delta", messageId: target.id, delta: sub.delta });
      } else if (sub.type === "thinking_delta" && typeof sub.delta === "string") {
        target.thinking += sub.delta;
        this.broadcast({ type: "chat:thinking_delta", messageId: target.id, delta: sub.delta });
      }
      return;
    }

    if (type === "message_end") {
      const msg = ev.message as Record<string, unknown> | undefined;
      if (msg?.role === "assistant" && this.activeAssistantId) {
        const target = this.chatItems.find((i) => i.id === this.activeAssistantId) as ChatAssistantItem | undefined;
        if (target) {
          target.isStreaming = false;
          if (typeof msg.errorMessage === "string" && msg.errorMessage) {
            target.errorMessage = msg.errorMessage;
          }
          this.broadcast({
            type: "chat:assistant_end",
            messageId: target.id,
            errorMessage: target.errorMessage,
          });
        }
      }
      return;
    }

    if (type === "tool_execution_start") {
      let target = this.chatItems.find((i) => i.id === this.activeAssistantId) as ChatAssistantItem | undefined;
      if (!target) {
        const item: ChatAssistantItem = {
          id: crypto.randomUUID(),
          role: "assistant",
          timestamp: Date.now(),
          text: "",
          thinking: "",
          toolCalls: [],
          isStreaming: true,
        };
        this.activeAssistantId = item.id;
        this.chatItems.push(item);
        this.broadcast({ type: "chat:assistant_start", item });
        target = item;
      }

      const tc: ToolCallItem = {
        id: String(ev.toolCallId ?? crypto.randomUUID()),
        name: String(ev.toolName ?? "tool"),
        args: (ev.args && typeof ev.args === "object" ? ev.args : {}) as Record<string, unknown>,
        status: "running",
        startedAt: Date.now(),
      };
      target.toolCalls.push(tc);
      this.broadcast({ type: "chat:tool_start", messageId: target.id, toolCall: tc });
      return;
    }

    if (type === "tool_execution_update") {
      const toolCallId = String(ev.toolCallId ?? "");
      const target = this.findMessageForTool(toolCallId);
      if (!target) return;
      const extracted = extractResultContent(ev.partialResult);
      const tc = target.toolCalls.find((t) => t.id === toolCallId);
      if (tc) {
        tc.outputText = extracted.text;
        this.broadcast({
          type: "chat:tool_update",
          messageId: target.id,
          toolCallId,
          outputText: extracted.text,
        });
      }
      return;
    }

    if (type === "tool_execution_end") {
      const toolCallId = String(ev.toolCallId ?? "");
      const target = this.findMessageForTool(toolCallId);
      if (!target) return;
      const tc = target.toolCalls.find((t) => t.id === toolCallId);
      if (!tc) return;

      const extracted = extractResultContent(ev.result);
      const isError = Boolean(ev.isError);
      const endedAt = Date.now();
      tc.outputText = extracted.text;
      tc.images = extracted.images;
      tc.isError = isError;
      tc.status = isError ? "error" : "success";
      tc.endedAt = endedAt;

      this.broadcast({
        type: "chat:tool_end",
        messageId: target.id,
        toolCallId,
        outputText: extracted.text,
        images: extracted.images,
        isError,
        endedAt,
      });
    }
  }

  private findMessageForTool(toolCallId: string): ChatAssistantItem | undefined {
    for (let i = this.chatItems.length - 1; i >= 0; i--) {
      const item = this.chatItems[i];
      if (item.role === "assistant" && item.toolCalls.some((t) => t.id === toolCallId)) {
        return item;
      }
    }
    return undefined;
  }

  private broadcastToolsUpdated(): void {
    this.broadcast({
      type: "tools:updated",
      tools: this.getToolCatalog(),
      planMode: this.bridge.planMode,
    });
  }

  private async broadcastSessionList(): Promise<void> {
    const sessions = await this.listSessions();
    this.broadcast({
      type: "session:list",
      sessions,
      activeSessionId: this.session.sessionId,
    });
  }

  getToolCatalog(): ToolCatalogItem[] {
    if (!this.session) return [];
    const active = new Set(this.session.getActiveToolNames());
    return this.session.getAllTools().map((t) => ({
      name: t.name,
      description: t.description,
      active: active.has(t.name),
      category: categorizeTool(t.name),
    }));
  }

  getAvailableModels(): ModelOption[] {
    const models = this.modelRuntime.getAvailableSnapshot();
    return models.map((m) => ({
      provider: m.provider,
      id: m.id,
      name: m.name || m.id,
      reasoning: Boolean(m.reasoning),
      supportsImages: Array.isArray(m.input) ? m.input.includes("image") : false,
      contextWindow: m.contextWindow ?? 128000,
      available: true,
    }));
  }

  getProviderSettings() {
    const counts: Record<string, number> = {};
    for (const m of this.modelRuntime.getAvailableSnapshot()) {
      counts[m.provider] = (counts[m.provider] ?? 0) + 1;
    }
    return this.configStore.buildProviderSettings(counts);
  }

  getTokenUsageInfo() {
    return collectTokenUsage(this.session?.sessionManager.getBranch() ?? []);
  }

  getContextUsageInfo(): ContextUsageInfo {
    const model = this.session?.model;
    const usage = this.session?.getContextUsage?.();
    const observationMasking = this.session
      ? analyzeAndPlanObservationMasking(
          this.session.sessionManager.buildSessionProjection().entries,
          this.session.sessionManager.getBranch(),
        ).stats
      : undefined;
    return {
      tokens: usage?.tokens ?? null,
      contextWindow: usage?.contextWindow ?? model?.contextWindow ?? 0,
      percent: usage?.percent ?? null,
      observationMasking,
    };
  }

  async listSessions(): Promise<SessionSummaryInfo[]> {
    try {
      const list = await SessionManager.list(this.bridge.workspaceDir, this.sessionsDir);
      const activeId = this.session?.sessionId;
      return list
        .sort((a, b) => b.modified.getTime() - a.modified.getTime())
        .map((s) => ({
          id: s.id,
          path: s.path,
          name: s.name || s.firstMessage?.slice(0, 60) || `Sessão ${s.id.slice(0, 8)}`,
          createdAt: s.created.getTime(),
          updatedAt: s.modified.getTime(),
          messageCount: s.messageCount,
          isActive: s.id === activeId,
        }));
    } catch {
      return [];
    }
  }

  async getStateSnapshot() {
    const model = this.session?.model;
    return {
      workspaceDir: this.bridge.workspaceDir,
      sessionId: this.session.sessionId,
      sessionName: this.session.sessionName || `Sessão ${this.session.sessionId.slice(0, 8)}`,
      isStreaming: this.isStreaming,
      planMode: this.bridge.planMode,
      permissionMode: this.bridge.permissionMode,
      computerUseEnabled: this.bridge.computerUseEnabled,
      thinkingLevel: (this.session.thinkingLevel || this.configStore.get().thinkingLevel) as ThinkingLevel,
      activeModel: model ? { provider: model.provider, id: model.id, name: model.name || model.id } : null,
      executorModel: this.configStore.get().executorModel ?? null,
      availableModels: this.getAvailableModels(),
      contextUsage: this.getContextUsageInfo(),
      tokenUsage: this.getTokenUsageInfo(),
      providerSettings: this.getProviderSettings(),
      tools: this.getToolCatalog(),
      todos: this.bridge.todos,
      subagents: Array.from(this.bridge.subagents.values()),
      cuaHistory: this.bridge.cuaHistory,
      latestSnapshot: this.bridge.latestSnapshot,
      windows: this.bridge.windows,
      modifiedFiles: this.bridge.modifiedFiles,
      sessions: await this.listSessions(),
      pendingDialog: this.dialogs.getActive(),
      chatItems: this.chatItems,
      statusBadges: this.statusBadges,
    };
  }

  async sendPrompt(
    text: string,
    images?: Array<{ data: string; mimeType: string }>,
    streamingBehavior?: "steer" | "followUp",
  ): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed && (!images || images.length === 0)) return;

    if (!this.session.model && !this.isStreaming) {
      this.pushSystemMessage(
        "warning",
        "Nenhum provedor de LLM configurado",
        "Abra Configurações (ícone de engrenagem no topo) e informe uma API key (Anthropic, OpenAI, Gemini, OpenRouter) ou conecte o Ollama / LM Studio local.",
      );
      return;
    }

    const userItem: ChatUserItem = {
      id: crypto.randomUUID(),
      role: "user",
      timestamp: Date.now(),
      text: trimmed,
      images,
    };
    this.chatItems.push(userItem);
    this.broadcast({ type: "chat:user_added", item: userItem });

    const piImages: ImageContent[] | undefined = images?.map((img) => ({
      type: "image",
      data: img.data,
      mimeType: img.mimeType,
    }));

    try {
      await this.session.prompt(trimmed, {
        images: piImages,
        streamingBehavior: this.isStreaming ? streamingBehavior ?? "followUp" : undefined,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.isStreaming = false;
      this.broadcast({ type: "session:streaming", isStreaming: false });
      this.pushSystemMessage("error", "Falha ao executar prompt", message);
    }
  }

  async abortCurrent(): Promise<void> {
    this.dialogs.cancelAll();
    await this.session.abort();
  }

  async abortAll(): Promise<void> {
    this.bridge.computerUseEnabled = false;
    this.driver.setEnabled(false);
    await this.configStore.update({ computerUseEnabled: false });
    this.broadcast({ type: "config:updated", computerUseEnabled: false });

    this.bridge.abortAllSubagents();
    this.dialogs.cancelAll();
    await this.session.abort();
    this.pushSystemMessage(
      "warning",
      "Parada de Emergência Acionada",
      "Sessão principal abortada, subagentes encerrados e Computer Use pausado.",
    );
  }

  setPlanMode(enabled: boolean): void {
    this.bridge.emit("request:plan_mode", enabled);
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    this.bridge.permissionMode = mode;
    if (mode === "strict") {
      this.bridge.sessionAllowedTools.clear();
    }
    await this.configStore.update({ permissionMode: mode });
    this.broadcast({ type: "config:updated", permissionMode: mode });
  }

  async setComputerUseEnabled(enabled: boolean): Promise<void> {
    this.bridge.computerUseEnabled = enabled;
    this.driver.setEnabled(enabled);
    await this.configStore.update({ computerUseEnabled: enabled });
    this.broadcast({ type: "config:updated", computerUseEnabled: enabled });
  }

  async setModel(provider: string, modelId: string): Promise<void> {
    const model = this.modelRuntime.getModel(provider, modelId);
    if (!model) {
      throw new Error(`Modelo não encontrado: ${provider}/${modelId}`);
    }
    await this.session.setModel(model);
    await this.configStore.update({ activeProvider: provider, activeModelId: modelId });
    this.broadcast({
      type: "settings:updated",
      providerSettings: this.getProviderSettings(),
      availableModels: this.getAvailableModels(),
      activeModel: { provider: model.provider, id: model.id, name: model.name || model.id },
    });
    this.broadcast({ type: "session:context_usage", usage: this.getContextUsageInfo() });
  }

  async setExecutorModel(spec: string | null): Promise<void> {
    if (this.isStreaming || this.session.isStreaming) throw new Error("Aguarde a resposta atual terminar antes de trocar o executor.");
    if (spec !== null) {
      const slash = spec.indexOf("/");
      const model = slash > 0 ? this.modelRuntime.getModel(spec.slice(0, slash), spec.slice(slash + 1)) : undefined;
      if (!model || !this.modelRuntime.hasConfiguredAuth(model.provider)) throw new Error("Modelo executor indisponível ou sem autenticação.");
    }
    await this.configStore.update({ executorModel: spec });
    this.broadcast({ type: "config:updated", executorModel: spec });
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    this.session.setThinkingLevel(level);
    await this.configStore.update({ thinkingLevel: level });
    this.broadcast({
      type: "config:updated",
      thinkingLevel: this.session.thinkingLevel as ThinkingLevel,
    });
  }

  async setWorkspaceDir(nextDir: string): Promise<void> {
    if (!nextDir.trim()) throw new Error("Informe o caminho de uma pasta.");
    const resolved = path.resolve(nextDir.trim());
    let stat;
    try {
      stat = await fs.stat(resolved);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") throw new Error("Pasta não encontrada. Confira o caminho e tente novamente.");
      if (code === "EACCES" || code === "EPERM") throw new Error("Sem permissão para acessar esta pasta. Escolha outra pasta ou verifique as permissões.");
      throw err;
    }
    if (!stat.isDirectory()) {
      throw new Error(`O caminho "${resolved}" não é um diretório válido.`);
    }
    this.bridge.workspaceDir = resolved;
    await this.configStore.update({ workspaceDir: resolved });
    await this.createOrReplaceSession({
      sessionManager: SessionManager.create(resolved, this.sessionsDir),
      model: this.session.model,
    });
    this.broadcast({ type: "config:updated", workspaceDir: resolved });
  }

  async newSession(): Promise<void> {
    await this.createOrReplaceSession({
      sessionManager: SessionManager.create(this.bridge.workspaceDir, this.sessionsDir),
      model: this.session.model,
    });
  }

  async switchSession(sessionPath: string): Promise<void> {
    const sm = SessionManager.open(sessionPath, this.sessionsDir, this.bridge.workspaceDir);
    await this.createOrReplaceSession({
      sessionManager: sm,
      model: this.session.model,
    });
  }

  async compactSession(): Promise<void> {
    await this.session.compact();
    this.broadcast({ type: "session:token_usage", usage: this.getTokenUsageInfo() });
    this.broadcast({ type: "session:context_usage", usage: this.getContextUsageInfo() });
    this.pushSystemMessage("info", "Contexto compactado", "O histórico foi resumido para liberar janela de contexto.");
  }

  async pruneOldObservations(): Promise<void> {
    if (this.isStreaming || this.session.isStreaming) {
      throw new Error("Aguarde a resposta atual terminar antes de podar observações antigas.");
    }
    const { drafts } = analyzeAndPlanObservationMasking(
      this.session.sessionManager.buildSessionProjection().entries,
      this.session.sessionManager.getBranch(),
      { force: true },
    );
    if (drafts.length === 0) {
      this.broadcast({
        type: "ui:notify",
        level: "info",
        message: "Nenhuma observação antiga elegível fora da janela protegida (6 resultados recentes).",
      });
      return;
    }
    for (const draft of drafts) {
      this.session.sessionManager.appendContextEdit(draft.targetId, draft.replacement);
    }
    (this.session as unknown as { _refreshFinalizedContext?: () => void })._refreshFinalizedContext?.();
    this.broadcast({ type: "session:token_usage", usage: this.getTokenUsageInfo() });
    this.broadcast({ type: "session:context_usage", usage: this.getContextUsageInfo() });
    this.broadcast({
      type: "ui:notify",
      level: "info",
      message: `${drafts.length} observação(ões) antiga(s) mascarada(s) em lote (context_edit).`,
    });
  }

  async updateProvidersConfig(payload: {
    appearance?: import("../../shared/appearance.js").Appearance;
    apiKeys?: Partial<Record<CloudProviderId | "custom", string>>;
    clearKeys?: Array<CloudProviderId | "custom">;
    ollamaBaseUrl?: string;
    lmstudioBaseUrl?: string;
    customBaseUrl?: string;
    customModels?: LocalModelDefinition[];
    mcpServers?: McpServerSetting[];
  }): Promise<void> {
    const current = this.configStore.get();
    const nextKeys = { ...current.apiKeys };

    if (payload.apiKeys) {
      for (const [k, v] of Object.entries(payload.apiKeys)) {
        if (typeof v === "string" && v.trim()) {
          nextKeys[k as CloudProviderId | "custom"] = v.trim();
        }
      }
    }
    if (payload.clearKeys) {
      for (const k of payload.clearKeys) {
        delete nextKeys[k];
      }
    }

    await this.configStore.update({
      appearance: payload.appearance ?? current.appearance,
      apiKeys: nextKeys,
      ollamaBaseUrl: payload.ollamaBaseUrl?.trim() || current.ollamaBaseUrl,
      lmstudioBaseUrl: payload.lmstudioBaseUrl?.trim() || current.lmstudioBaseUrl,
      customBaseUrl: payload.customBaseUrl !== undefined ? payload.customBaseUrl.trim() : current.customBaseUrl,
      customModels: payload.customModels ?? current.customModels,
      mcpServers: payload.mcpServers ?? current.mcpServers,
    });

    await this.applyProviderConfigToRuntime();

    const available = this.getAvailableModels();
    if (!this.session.model && available.length > 0) {
      const first = this.modelRuntime.getModel(available[0].provider, available[0].id);
      if (first) {
        await this.session.setModel(first);
      }
    }

    if (payload.mcpServers !== undefined) {
      await this.session.reload().catch(() => undefined);
      this.broadcastToolsUpdated();
    }

    const active = this.session.model;
    this.broadcast({
      type: "settings:updated",
      providerSettings: this.getProviderSettings(),
      availableModels: available,
      activeModel: active ? { provider: active.provider, id: active.id, name: active.name || active.id } : null,
    });
  }

  async discoverLocalModels(provider: "ollama" | "lmstudio", baseUrlOverride?: string, persist = true): Promise<LocalModelDefinition[]> {
    const cfg = this.configStore.get();
    const rawBase = (baseUrlOverride || (provider === "ollama" ? cfg.ollamaBaseUrl : cfg.lmstudioBaseUrl)).replace(/\/+$/, "");

    const fetchModels = async (url: string, label: string) => {
      try {
        return await fetch(url, { signal: AbortSignal.timeout(5000) });
      } catch {
        throw new Error(`Não foi possível conectar ao ${label}. Verifique se o serviço está em execução e confira o endereço.`);
      }
    };

    if (provider === "ollama") {
      const rootUrl = rawBase.replace(/\/v1$/i, "");
      const res = await fetchModels(`${rootUrl}/api/tags`, "Ollama");
      if (!res.ok) throw new Error(`Ollama respondeu HTTP ${res.status}`);
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      const discovered: LocalModelDefinition[] = (json.models ?? []).map((m) => ({
        id: m.name,
        name: `${m.name} (Ollama)`,
        provider: "ollama",
        reasoning: /deepseek-r1|qwq|qwen3|thinking/i.test(m.name),
        supportsImages: /llava|vision|qwen2\.5-vl|gemma3/i.test(m.name),
        contextWindow: 32768,
        maxTokens: 8192,
      }));
      const others = cfg.customModels.filter((m) => m.provider !== "ollama");
      if (persist) await this.updateProvidersConfig({
        ollamaBaseUrl: rawBase.endsWith("/v1") ? rawBase : `${rootUrl}/v1`,
        customModels: [...others, ...discovered],
      });
      return discovered;
    }

    const v1Base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
    const res = await fetchModels(`${v1Base}/models`, "LM Studio");
    if (!res.ok) throw new Error(`LM Studio respondeu HTTP ${res.status}`);
    const json = (await res.json()) as { data?: Array<{ id: string }> };
    const discovered: LocalModelDefinition[] = (json.data ?? []).map((m) => ({
      id: m.id,
      name: `${m.id} (LM Studio)`,
      provider: "lmstudio",
      reasoning: /r1|qwq|thinking/i.test(m.id),
      supportsImages: /vision|vl/i.test(m.id),
      contextWindow: 32768,
      maxTokens: 8192,
    }));
    const others = cfg.customModels.filter((m) => m.provider !== "lmstudio");
    if (persist) await this.updateProvidersConfig({
      lmstudioBaseUrl: v1Base,
      customModels: [...others, ...discovered],
    });
    return discovered;
  }

  async captureScreen(windowTitle?: string) {
    const snap = await this.driver.screenshot({
      includeUiTree: true,
      maxElements: 45,
      maxWidth: 1280,
      windowTitle,
    });
    this.bridge.setLatestSnapshot(snap);
    return snap;
  }

  async listWindows() {
    const wins = await this.driver.listWindows();
    this.bridge.setWindows(wins);
    return wins;
  }

  async focusWindow(opts: { handle?: string; titleContains?: string }) {
    return this.driver.focusWindow(opts);
  }

  async clickElement(elementId: number, button: "left" | "right" | "double" = "left") {
    return this.driver.click({ elementId, button });
  }

  async getMemoryContents(): Promise<{ global: string; project: string; globalPath: string; projectPath: string }> {
    const { globalPath, projectPath } = getMemoryPaths(this.bridge);
    const readSafe = async (p: string) => {
      try {
        return await fs.readFile(p, "utf8");
      } catch {
        return "";
      }
    };
    return {
      global: await readSafe(globalPath),
      project: await readSafe(projectPath),
      globalPath,
      projectPath,
    };
  }

  async saveMemoryContent(scope: "global" | "project", content: string): Promise<void> {
    const { globalPath, projectPath } = getMemoryPaths(this.bridge);
    const target = scope === "global" ? globalPath : projectPath;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
  }

  async getSkills(): Promise<SkillRecord[]> {
    return readAllSkills(this.bridge);
  }

  async saveSkill(name: string, description: string, content: string): Promise<SkillRecord> {
    const slug = name.toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "") || "custom-skill";
    const skillDir = path.join(this.dataDir, "skills", slug);
    const skillFile = path.join(skillDir, "SKILL.md");
    await fs.mkdir(skillDir, { recursive: true });
    const doc = `---\nname: ${slug}\ndescription: ${JSON.stringify(description)}\n---\n\n${content.trim()}\n`;
    await fs.writeFile(skillFile, doc, "utf8");
    await this.session.reload().catch(() => undefined);
    return { name: slug, description, content: content.trim(), path: skillFile };
  }

  private async resolveExplorerPath(relativePath: string) {
    const base = await fs.realpath(this.bridge.workspaceDir);
    const target = await fs.realpath(path.resolve(base, relativePath));
    const relative = path.relative(base, target);
    if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      throw new Error("Acesso fora do workspace não permitido.");
    }
    return { base, target };
  }

  async listWorkspaceFiles(subPath = ""): Promise<Array<{ name: string; path: string; isDirectory: boolean; size: number }>> {
    const { base, target } = await this.resolveExplorerPath(subPath);
    const entries = await fs.readdir(target, { withFileTypes: true });
    const ignored = new Set(["node_modules", ".git", "dist"]);
    const results: Array<{ name: string; path: string; isDirectory: boolean; size: number }> = [];

    for (const entry of entries) {
      if (ignored.has(entry.name)) continue;
      const full = path.join(target, entry.name);
      const rel = path.relative(base, full).replace(/\\/g, "/");
      let size = 0;
      if (!entry.isDirectory()) {
        try {
          size = (await fs.lstat(full)).size;
        } catch {
          size = 0;
        }
      }
      results.push({
        name: entry.name,
        path: rel,
        isDirectory: entry.isDirectory(),
        size,
      });
    }

    return results.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
  }

  async readWorkspaceFile(relPath: string): Promise<{ path: string; content: string; truncated: boolean }> {
    const { target } = await this.resolveExplorerPath(relPath);
    const handle = await fs.open(target, "r");
    try {
      const limit = 120_000;
      const buffer = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const truncated = bytesRead > limit;
      const content = new TextDecoder().decode(buffer.subarray(0, Math.min(bytesRead, limit)), { stream: truncated });
      return { path: relPath, content, truncated };
    } finally {
      await handle.close();
    }
  }

  async dispose(): Promise<void> {
    this.bridge.abortAllSubagents();
    this.dialogs.cancelAll();
    if (this.unsubscribeSession) {
      this.unsubscribeSession();
      this.unsubscribeSession = null;
    }
    if (this.session) {
      try {
        this.session.dispose();
      } catch {
        // ignore
      }
    }
    this.driver.dispose();
  }
}
