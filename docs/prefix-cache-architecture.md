# Anamnesis Prefix-Cache & Token-Economy Architecture

This document records the incremental changes introduced in **Anamnesis 1.3** to preserve provider prompt/prefix caches (`tools -> system -> messages`) before applying aggressive compression or multi-agent fan-out.

## 1. Deferred MCP Tool Exposure by Default (`tool_search`)

- **Problem:** Registering external MCP servers with `exposure: "direct"` injects all remote tool schemas directly into the top-level provider `tools` array on every request. Adding, toggling, or reconnecting an MCP server inflates the fixed token overhead and invalidates the entire prefix cache downstream (`tools -> system -> messages`).
- **Change:**
  - `shared/protocol.ts` defines `McpExposureMode = "deferred" | "direct"` on `McpServerSetting`.
  - `server/core/config-store.ts` normalizes loaded and updated MCP server entries and emits `"exposure": "deferred"` by default in `data/agent/mcp.json` (preserving `"direct"` only when explicitly selected per server).
  - `src/components/SettingsModal.tsx` (**Configurações → MCP**) defaults new MCP server registrations to `"Diferido via Tool Search (preserva cache)"` and exposes a per-server inline selector to switch between `Tool Search` and `Direto`.
- **Verification:** `server/token-economy-test.ts` verifies `ConfigStore.syncMcpJson()` writes `"exposure": "deferred"` by default and honors explicit `"direct"` overrides.

## 2. Per-Request Cache Telemetry & Silent Cache-Break Diagnostics

- **Problem:** Session-wide token totals hide sudden mid-session prefix cache rebuilds (for example when TTL expires after inactivity or when a non-deterministic edit mutates an earlier message).
- **Change:**
  - `shared/protocol.ts` adds `CacheRebuildReason` (`"initial" | "compaction" | "batch_prune" | "model_change" | "thinking_change" | "unexpected_prefix_miss"`), `RequestTokenUsageItem`, and `unexpectedCacheBreaks` / `lastRebuildReason` / `recentRequests` on `TokenUsageInfo`.
  - `server/core/token-usage.ts` walks branch entries in order (`model_change`, `thinking_level_change`, `compaction`, `context_edit`, and model metadata deltas) and classifies any request after `#1` that writes a fresh dominant cache prefix (`cacheWrite > cacheRead` and `>= 1024` tokens or `>= 65%` of input). Unexplained cache rebuilds increment `unexpectedCacheBreaks`.
  - `src/components/LeftSidebar.tsx` renders a cache-hit badge, an amber alert when `unexpectedCacheBreaks > 0`, and the latest 10 per-request cache read/write entries under **Sessões → Uso de tokens da sessão**.
- **Verification:** `server/token-economy-test.ts` verifies `initial`, `model_change`, `thinking_change`, `compaction`, `batch_prune`, and `unexpected_prefix_miss` detection.

