export type PermissionMode = "ask" | "workspace_auto" | "strict" | "autonomous";

export type ThinkingLevel = "off" | "low" | "medium" | "high";

export type SubagentRole = "researcher" | "coder" | "reviewer" | "computer_operator" | "general";

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface UIElementInfo {
  id: number;
  tag: string;
  name: string;
  controlType: string;
  automationId: string;
  bounds: RectBounds;
  center: Point2D;
  isEnabled: boolean;
  value?: string;
  windowTitle?: string;
}

export interface DesktopWindowInfo {
  handle: string;
  title: string;
  processName: string;
  pid: number;
  bounds: RectBounds;
  isForeground: boolean;
  isMinimized: boolean;
}

export interface ComputerSnapshot {
  timestamp: number;
  width: number;
  height: number;
  screenWidth: number;
  screenHeight: number;
  scaleX: number;
  scaleY: number;
  imageBase64: string;
  annotatedBase64: string;
  activeWindow: string;
  elements: UIElementInfo[];
  desktopUnavailable?: boolean;
  desktopName?: string;
  warning?: string;
}

export interface ComputerActionRecord {
  id: string;
  timestamp: number;
  tool: string;
  summary: string;
  params: Record<string, unknown>;
  status: "running" | "success" | "error" | "blocked";
  durationMs: number;
  error?: string;
  targetPoint?: Point2D;
}

export interface SubagentToolCallSummary {
  id: string;
  name: string;
  status: "running" | "success" | "error";
  startedAt: number;
  endedAt?: number;
  summary?: string;
}

export interface SubagentState {
  id: string;
  name: string;
  role: SubagentRole;
  task: string;
  model: string;
  status: "queued" | "running" | "completed" | "error" | "aborted";
  warmupNote?: string;
  startedAt: number;
  endedAt?: number;
  streamText: string;
  toolCalls: SubagentToolCallSummary[];
  resultSummary?: string;
  error?: string;
}

export interface TodoItem {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed" | "blocked";
  notes?: string;
}

export interface ModifiedFileRecord {
  path: string;
  tool: "write" | "edit";
  timestamp: number;
  diff: string;
}

export interface LocalModelDefinition {
  id: string;
  name: string;
  provider: "ollama" | "lmstudio" | "custom";
  reasoning?: boolean;
  supportsImages?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}

export type McpExposureMode = "deferred" | "direct";

export interface McpServerSetting {
  name: string;
  enabled: boolean;
  exposure?: McpExposureMode;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
}

export interface ProviderStatusInfo {
  id: "anthropic" | "openai" | "google" | "openrouter" | "ollama" | "lmstudio" | "custom";
  label: string;
  kind: "cloud" | "local";
  configured: boolean;
  source?: "config" | "env" | "local";
  maskedKey?: string;
  baseUrl?: string;
  modelsCount: number;
}

export interface ProviderSettings {
  appearance: import("./appearance.js").Appearance;
  providers: ProviderStatusInfo[];
  ollamaBaseUrl: string;
  lmstudioBaseUrl: string;
  customBaseUrl: string;
  customApiKeyConfigured: boolean;
  customModels: LocalModelDefinition[];
  mcpServers: McpServerSetting[];
}

export interface ModelOption {
  provider: string;
  id: string;
  name: string;
  reasoning: boolean;
  supportsImages: boolean;
  contextWindow: number;
  available: boolean;
}

export interface PendingUIRequest {
  id: string;
  method: "confirm" | "select" | "input" | "editor";
  title: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  riskLevel?: "low" | "medium" | "high";
  toolName?: string;
  toolArgs?: Record<string, unknown>;
}

export interface ToolCallItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "running" | "success" | "error";
  startedAt: number;
  endedAt?: number;
  outputText?: string;
  images?: Array<{ data: string; mimeType: string }>;
  isError?: boolean;
}

export interface ChatUserItem {
  id: string;
  role: "user";
  timestamp: number;
  text: string;
  images?: Array<{ data: string; mimeType: string }>;
}

export interface ChatAssistantItem {
  id: string;
  role: "assistant";
  timestamp: number;
  text: string;
  thinking: string;
  toolCalls: ToolCallItem[];
  isStreaming: boolean;
  modelLabel?: string;
  errorMessage?: string;
}

export interface ChatSystemItem {
  id: string;
  role: "system";
  timestamp: number;
  level: "info" | "warning" | "error" | "success";
  title: string;
  text: string;
}

export type ChatItem = ChatUserItem | ChatAssistantItem | ChatSystemItem;

export interface SessionSummaryInfo {
  id: string;
  path: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  isActive: boolean;
}

export interface ObservationMaskingStats {
  maskedEntries: number;
  prunableEntries: number;
  prunableChars: number;
  prunableImages: number;
  thresholdChars: number;
}

export interface ContextUsageInfo {
  tokens: number | null;
  contextWindow: number;
  percent: number | null;
  observationMasking?: ObservationMaskingStats;
}

export type CacheRebuildReason =
  | "initial"
  | "compaction"
  | "batch_prune"
  | "model_change"
  | "thinking_change"
  | "unexpected_prefix_miss";

export interface RequestTokenUsageItem {
  index: number;
  kind: "assistant" | "compaction";
  model?: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheHitPercent: number | null;
  rebuildReason?: CacheRebuildReason;
}

export interface TokenUsageInfo {
  requests: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h: number | null;
  cacheHitPercent: number | null;
  unexpectedCacheBreaks: number;
  lastRebuildReason: CacheRebuildReason | null;
  recentRequests: RequestTokenUsageItem[];
}

export interface ToolCatalogItem {
  name: string;
  description: string;
  active: boolean;
  category: "core" | "computer" | "multiagent" | "plan" | "claude" | "mcp" | "other";
}

export interface SkillRecord {
  name: string;
  description: string;
  content: string;
  path: string;
}

export interface HarnessStateSnapshot {
  workspaceDir: string;
  sessionId: string;
  sessionName: string;
  isStreaming: boolean;
  planMode: boolean;
  permissionMode: PermissionMode;
  computerUseEnabled: boolean;
  thinkingLevel: ThinkingLevel;
  activeModel: { provider: string; id: string; name: string } | null;
  executorModel: string | null;
  availableModels: ModelOption[];
  contextUsage: ContextUsageInfo;
  tokenUsage: TokenUsageInfo;
  providerSettings: ProviderSettings;
  tools: ToolCatalogItem[];
  todos: TodoItem[];
  subagents: SubagentState[];
  cuaHistory: ComputerActionRecord[];
  latestSnapshot: ComputerSnapshot | null;
  windows: DesktopWindowInfo[];
  modifiedFiles: ModifiedFileRecord[];
  sessions: SessionSummaryInfo[];
  pendingDialog: PendingUIRequest | null;
  chatItems: ChatItem[];
  statusBadges: Record<string, string>;
}

// ============================================================================
// WebSocket Protocol Messages
// ============================================================================

export type ClientMessage =
  | { type: "prompt"; text: string; images?: Array<{ data: string; mimeType: string }>; streamingBehavior?: "steer" | "followUp" }
  | { type: "abort" }
  | { type: "abort_all" }
  | { type: "abort_subagent"; id: string }
  | { type: "ui_response"; id: string; confirmed?: boolean; value?: string; cancelled?: boolean }
  | { type: "set_plan_mode"; enabled: boolean }
  | { type: "set_permission_mode"; mode: PermissionMode }
  | { type: "set_computer_use"; enabled: boolean }
  | { type: "set_model"; provider: string; modelId: string }
  | { type: "set_executor_model"; model: string | null }
  | { type: "set_thinking_level"; level: ThinkingLevel }
  | { type: "cua_capture"; windowTitle?: string }
  | { type: "cua_list_windows" }
  | { type: "cua_focus_window"; handle?: string; titleContains?: string }
  | { type: "cua_click_element"; elementId: number; button?: "left" | "right" | "double" }
  | { type: "new_session" }
  | { type: "switch_session"; path: string }
  | { type: "compact_session" }
  | { type: "prune_observations" };

export type ServerEvent =
  | { type: "state:init"; state: HarnessStateSnapshot }
  | { type: "chat:sync"; chatItems: ChatItem[]; isStreaming: boolean }
  | { type: "chat:user_added"; item: ChatUserItem }
  | { type: "chat:assistant_start"; item: ChatAssistantItem }
  | { type: "chat:text_delta"; messageId: string; delta: string }
  | { type: "chat:thinking_delta"; messageId: string; delta: string }
  | { type: "chat:tool_start"; messageId: string; toolCall: ToolCallItem }
  | { type: "chat:tool_update"; messageId: string; toolCallId: string; outputText?: string }
  | {
      type: "chat:tool_end";
      messageId: string;
      toolCallId: string;
      outputText: string;
      images?: Array<{ data: string; mimeType: string }>;
      isError: boolean;
      endedAt: number;
    }
  | { type: "chat:assistant_end"; messageId: string; errorMessage?: string }
  | { type: "chat:system_message"; item: ChatSystemItem }
  | { type: "session:streaming"; isStreaming: boolean }
  | { type: "session:context_usage"; usage: ContextUsageInfo }
  | { type: "session:token_usage"; usage: TokenUsageInfo }
  | { type: "session:list"; sessions: SessionSummaryInfo[]; activeSessionId: string }
  | { type: "tools:updated"; tools: ToolCatalogItem[]; planMode: boolean }
  | { type: "settings:updated"; providerSettings: ProviderSettings; availableModels: ModelOption[]; activeModel: { provider: string; id: string; name: string } | null }
  | { type: "config:updated"; workspaceDir?: string; permissionMode?: PermissionMode; computerUseEnabled?: boolean; thinkingLevel?: ThinkingLevel; planMode?: boolean; executorModel?: string | null }
  | { type: "todos:updated"; todos: TodoItem[] }
  | { type: "subagent:updated"; subagent: SubagentState }
  | { type: "cua:snapshot"; snapshot: ComputerSnapshot }
  | { type: "cua:windows"; windows: DesktopWindowInfo[] }
  | { type: "cua:action"; action: ComputerActionRecord }
  | { type: "file:modified"; file: ModifiedFileRecord }
  | { type: "ui:dialog_request"; request: PendingUIRequest }
  | { type: "ui:dialog_cleared"; id: string }
  | { type: "ui:status"; key: string; text?: string }
  | { type: "ui:notify"; level: "info" | "warning" | "error"; message: string };
