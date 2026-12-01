# Harness comparison and review, December 2026

| Reference | Feature in the reference | Anamnesis 1.3 | Next refinement |
| --- | --- | --- | --- |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | Cordis plugins compose the harness. The [Web UI guide](https://github.com/deepseek-ai/deepseek-harness/blob/HEAD/docs/user/guide/index.md) describes workspace selection, model configuration and delegation. | Pi extensions implement permissions, delegation, file tracking and Windows control. Settings support model discovery. A missing model now opens settings while retaining the draft. | Provide a first-run workspace picker. On a fresh installation the current default can be the application directory. |
| [OpenCode](https://opencode.ai/docs/themes/) | Built-in and custom themes share colors across interface elements. | The appearance panel previews background, accent, interface font and scale. Saved preferences live in the local application configuration. | Add named presets and theme import/export if users need to share profiles. |
| [Aider](https://aider.chat/docs/repomap.html) | A symbol map gives the model repository context within a token budget. Aider can also [lint and test edits](https://aider.chat/docs/usage/lint-test.html). | File browsing, diff tracking, token metrics and checked mechanical edits cover related tasks. File previews now read at most 120,001 bytes and show when content is truncated. | Prioritize an optional symbol index. Measure navigation quality and input tokens on the same tasks before enabling it by default. |

## Review findings

- The composer cleared drafts after a disconnected send or a submission with no model. The UI now keeps the text and attachments in both cases. WebSocket delivery still has no application-level acknowledgement for a disconnect immediately after sending.
- Clearing a saved provider key previously merged it back into the configuration. Saving now replaces the key set assembled by the provider service.
- Local discovery used to persist edits even when the user cancelled. The settings dialog requests a preview and applies it on save.
- Concurrent approval requests could replace each other on screen. Pending requests are now presented in order, and a response must identify the displayed request.
- File previews and selected diffs could show stale context. The explorer now resets on session or workspace change and resolves the selected diff against current records. Directory and file requests check the canonical workspace boundary.
- The settings modal lacked native keyboard focus containment, and fixed gray surfaces did not respond to theme changes. Settings now uses a native modal dialog and shared surface, text and accent colors. Alternative fonts load on selection and fall back to the system font when unavailable.
- The top bar can truncate long model names at desktop widths. A separate model picker with search would make large catalogs easier to navigate. The memory/skills editor also needs explicit save-error feedback.
- Prefix-cache stability (Anamnesis 1.3): deferred MCP tool loading is now the default, system sections are frozen per session with tail `<system-reminder>` deltas, sliding-window read loops (`A <-> B`) are blocked, `context_edit` batch masking applies with hysteresis, same-prefix parallel subagents stagger behind a leader warmup, per-request cache rebuild causes are surfaced in the Sessions sidebar, and warm-session model/thinking changes request confirmation. See [Prefix-Cache Architecture](prefix-cache-architecture.md).

This comparison covers documented capabilities and the local implementation. It does not benchmark model quality or inference cost.
