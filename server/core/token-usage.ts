import type { TokenUsageInfo } from "../../shared/protocol.js";

/** Aggregate the active persisted branch, including compaction usage when reported. */
export function collectTokenUsage(entries: readonly unknown[]): TokenUsageInfo {
  const totals: TokenUsageInfo = { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: null, cacheHitPercent: null };
  const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    let usage: unknown;
    if (entry.type === "message") {
      const msg = entry.message as Record<string, unknown> | undefined;
      if (msg?.role !== "assistant") continue;
      usage = msg.usage;
    } else if (entry.type === "compaction" || entry.type === "branch_summary" || entry.type === "usage") usage = entry.usage;
    if (!usage || typeof usage !== "object") continue;
    const u = usage as Record<string, unknown>;
    const sum = number(u.input) + number(u.output) + number(u.cacheRead) + number(u.cacheWrite);
    if (!sum) continue;
    totals.requests++;
    totals.input += number(u.input); totals.output += number(u.output);
    totals.cacheRead += number(u.cacheRead); totals.cacheWrite += number(u.cacheWrite);
    if (typeof u.cacheWrite1h === "number" && Number.isFinite(u.cacheWrite1h) && u.cacheWrite1h >= 0) totals.cacheWrite1h = (totals.cacheWrite1h ?? 0) + u.cacheWrite1h;
  }
  const totalInput = totals.input + totals.cacheRead + totals.cacheWrite;
  if (totalInput) totals.cacheHitPercent = 100 * totals.cacheRead / totalInput;
  return totals;
}
