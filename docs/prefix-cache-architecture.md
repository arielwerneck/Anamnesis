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

## 3. Byte-Stable System Prefix & Append-Only `<system-reminder>` Injection

- **Problem:** In `@earendil-works/pi-ai`, providers without mid-conversation system message support (`supportsMidConvoSystemMessages === false`) fold any update to `systemPromptOptions.sections` back into the leading system block (`collapseSystemMessages()`). Mutating `anamnesis_memory`, `anamnesis_plan_mode`, or `anamnesis_executor` during a session therefore invalidates the entire prompt cache.
- **Change:**
  - `server/extensions/claude-tools.ts` freezes `anamnesis_harness` and the initial `MEMORY.md` snapshot (`anamnesis_memory`) once at `session_start`; any mid-session edits to `MEMORY.md` are emitted once via `BeforeAgentStartEventResult.message` (`customType: "system-reminder"`, `display: false`).
  - `server/extensions/plan-and-permissions.ts` stops mutating `systemPromptOptions.sections["anamnesis_plan_mode"]` and emits `<system-reminder>` messages at the conversation tail when Plan Mode is active or transitions back off.
  - `server/extensions/planned-executor.ts` stops mutating `systemPromptOptions.sections["anamnesis_executor"]` and emits `<system-reminder>` messages only when the selected `executorModel` changes mid-session.
  - `src/components/LeftSidebar.tsx` documents the cache-safe frozen snapshot behavior under **Memória → Memória Persistente**.
- **Verification:** `server/token-economy-test.ts` proves `systemPromptOptions.sections` remains 100% byte-identical across turns while toggling Plan Mode, changing executor, and editing `MEMORY.md` on disk.

## 4. Sliding-Window Read-Only Loop Detector (`A <-> B` Cycles)

- **Problem:** A single `last === current` repeat counter catches `A, A, A, A`, but fails to stop alternating ping-pong loops (`read(a) -> grep(x) -> read(a) -> grep(x)`) or frequent redundant re-reads within a short span.
- **Change:**
  - `server/extensions/token-economy.ts` exports `detectReadOnlyLoop(window)` over a sliding window of the last 12 deterministic read-only tool calls (`LOOP_TOOLS`), catching (a) 4 consecutive identical lookups, (b) 2-step or 3-step periodic cycles repeated 3x (`A, B, A, B, A, B` or `A, B, C` x3), and (c) 5 occurrences of the same call within 12 calls. Any mutating/UI tool or `before_agent_start` resets the window.
  - `src/components/LeftSidebar.tsx` displays the active tool ratio and sliding-window anti-loop status banner under the **Tools** tab.
- **Verification:** `server/token-economy-test.ts` validates consecutive streaks, 2-step and 3-step alternating cycles, 5-in-12 window frequency, and window reset across `write`.

## 5. Hysteresis Batch Observation & Screenshot Masking (`context_edit`)

- **Problem:** Deleting one old tool result on every turn causes a rolling prefix shift that misses provider prompt cache on every request. Leaving all huge read outputs and screenshots indefinitely fills the context window instead.
- **Change:**
  - `server/extensions/observation-masking.ts` implements append-only `context_edit` batch planning protecting the most recent `PROTECT_RECENT_TOOL_RESULTS` (`6`) tool results.
  - Automatic pruning only fires at `turn_end` when unmasked older tool results cross batch hysteresis (`>= 80,000` chars / ~20k tokens or `>= 3` old screenshot images), masking the entire older batch in a single `context_edit` wave and keeping the resulting prefix frozen for subsequent turns.
  - `server/core/harness-service.ts`, `server/index.ts`, `shared/protocol.ts`, and `src/components/LeftSidebar.tsx` expose hysteresis counters (`Mascaradas` / `Elegíveis`) and a manual **Podar antigas** action under **Sessões → Janela de Contexto**.
- **Verification:** `server/token-economy-test.ts` verifies no-op below threshold, single-batch masking across `>= 80,000` chars or `>= 3` old screenshots while keeping the 6 latest results intact, and zero duplicate edits once already masked.

## 6. Cache-Warm Staggered Parallel Subagent Fan-Out

- **Problem:** Launching N parallel subagents against the same model and role at `t = 0` causes all N workers to miss the shared prefix cache simultaneously (`N * cache_creation` billing instead of `1 * cache_creation + (N - 1) * cache_read`). Embedding each subagent's unique instance name inside `anamnesis_subagent_role` also diverged their system prompt prefix.
- **Change:**
  - `server/extensions/multi-agent.ts` stabilizes `anamnesis_subagent_role` per `SubagentRole` (moving the worker instance name to the initial user prompt) and coordinates parallel fan-out via `runTasksWithPrefixWarmup`, grouped by `${provider}/${id}::${role}`.
  - Within each shared prefix group, the leader starts immediately while siblings enter `"queued"` (`Aguardando cache`) until the leader produces its first stream event (or a 4500ms timeout/completion), then all siblings launch concurrently against the warm cache. Distinct model/role groups still launch immediately.
  - `shared/protocol.ts` adds `warmupNote` on `SubagentState`, and `src/components/SubagentsPanel.tsx` displays the queued status badge, warmup note, and cache-warm orchestration summary.
- **Verification:** `server/subagent-security-test.ts` verifies leader-first staggering for matching prefix groups, immediate start for independent groups, ordered results, and non-blocking timeout fallback.

## 7. Mid-Session Model & Thinking Warm-Cache Guard

- **Problem:** Switching the active LLM model or reasoning (`Thinking`) effort mid-conversation after thousands of input/cached tokens have accumulated breaks the active provider prefix cache (and cannot reuse Anthropic prompt caches across models or reasoning effort levels). Users often trigger this accidentally from the top bar when they meant to start a fresh task or delegate via subagent/executor.
- **Change:**
  - `src/App.tsx` passes `onNewSession` into `TopBar`.
  - `src/components/TopBar.tsx` tracks accumulated warm tokens (`input + cacheRead + cacheWrite`). Once a session has `requests > 0` and `>= 2000` accumulated tokens, changing `Modelo` or `Thinking` opens an inline confirmation dialog (`fixed left-3 top-12 z-50`) explaining the warm-cache invalidation and offering three choices: **Cancelar**, **Trocar nesta sessão**, or **Nova sessão** (`Nova sessão com este modelo`).
  - `server/index.ts` serializes stateful WebSocket control commands per socket (`wsQueue`) so launching a new session and immediately selecting a model executes deterministically in order while keeping `abort*` and `ui_response` instant.
- **Verification:** TypeScript (`tsconfig.json` and `tsconfig.server.json`), Vite production build, all 6 server smoke/security/token test suites, `impeccable` UI detector, native Windows desktop compilation (`desktop-app/Anamnesis.exe`), and live browser verification of the top-bar confirmation dialog on a warm session.

## Verification Commands

| Check | Command |
| :--- | :--- |
| Token economy, cache telemetry & batch masking | `npm.cmd run test:tokens` |
| Multi-agent security & staggered cache warmup | `npm.cmd run test:subagent-security` |
| Security (DPAPI, origins, cookies, WebSocket) | `npm.cmd run test:security` |
| Mechanical executor gate & checks | `npm.cmd run test:planned-executor` |
| Full Pi SDK harness smoke test | `npm.cmd run test:harness` |
| Windows Computer Use smoke test | `npm.cmd run test:cua` |
| Full frontend + server build & typecheck | `npm.cmd run build` |
| Native Windows WebView2 executable build | `npm.cmd run build:desktop` |






