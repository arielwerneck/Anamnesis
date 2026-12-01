# Anamnesis Prefix-Cache & Token-Economy Architecture

This document records the incremental changes introduced in **Anamnesis 1.3** to preserve provider prompt/prefix caches (`tools -> system -> messages`) before applying aggressive compression or multi-agent fan-out.

## 1. Deferred MCP Tool Exposure by Default (`tool_search`)

- **Problem:** Registering external MCP servers with `exposure: "direct"` injects all remote tool schemas directly into the top-level provider `tools` array on every request. Adding, toggling, or reconnecting an MCP server inflates the fixed token overhead and invalidates the entire prefix cache downstream (`tools -> system -> messages`).
- **Change:**
  - `shared/protocol.ts` defines `McpExposureMode = "deferred" | "direct"` on `McpServerSetting`.
  - `server/core/config-store.ts` normalizes loaded and updated MCP server entries and emits `"exposure": "deferred"` by default in `data/agent/mcp.json` (preserving `"direct"` only when explicitly selected per server).
  - `src/components/SettingsModal.tsx` (**Configurações → MCP**) defaults new MCP server registrations to `"Diferido via Tool Search (preserva cache)"` and exposes a per-server inline selector to switch between `Tool Search` and `Direto`.
- **Verification:** `server/token-economy-test.ts` verifies `ConfigStore.syncMcpJson()` writes `"exposure": "deferred"` by default and honors explicit `"direct"` overrides.
