import type {
  CacheRebuildReason,
  RequestTokenUsageItem,
  TokenUsageInfo,
} from "../../shared/protocol.js";

/** Aggregate the active persisted branch and diagnose cache rebuild causes per request. */
export function collectTokenUsage(entries: readonly unknown[]): TokenUsageInfo {
  const totals: TokenUsageInfo = {
    requests: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cacheWrite1h: null,
    cacheHitPercent: null,
    unexpectedCacheBreaks: 0,
    lastRebuildReason: null,
    recentRequests: [],
  };
  const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

  const requests: RequestTokenUsageItem[] = [];
  let sawModelChange = false;
  let sawThinkingChange = false;
  let sawCompaction = false;
  let sawContextEdit = false;
  let prevModel: string | undefined;

  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;

    if (entry.type === "model_change") {
      sawModelChange = true;
      continue;
    }
    if (entry.type === "thinking_level_change") {
      sawThinkingChange = true;
      continue;
    }
    if (entry.type === "context_edit") {
      sawContextEdit = true;
      continue;
    }
    if (entry.type === "compaction") {
      sawCompaction = true;
    }

    let usage: unknown;
    let kind: "assistant" | "compaction" = "assistant";
    let currentModel: string | undefined;

    if (entry.type === "message") {
      const msg = entry.message as Record<string, unknown> | undefined;
      if (msg?.role !== "assistant") continue;
      usage = msg.usage;
      const provider = typeof msg.provider === "string" ? msg.provider : "";
      const model = typeof msg.model === "string" ? msg.model : "";
      if (provider && model) currentModel = `${provider}/${model}`;
      else if (model) currentModel = model;
    } else if (entry.type === "compaction" || entry.type === "branch_summary" || entry.type === "usage") {
      usage = entry.usage;
      kind = entry.type === "compaction" ? "compaction" : "assistant";
    } else {
      continue;
    }

    if (!usage || typeof usage !== "object") continue;
    const u = usage as Record<string, unknown>;
    const inTok = number(u.input);
    const outTok = number(u.output);
    const cacheReadTok = number(u.cacheRead);
    const cacheWriteTok = number(u.cacheWrite);
    const sum = inTok + outTok + cacheReadTok + cacheWriteTok;
    if (!sum) continue;

    totals.requests++;
    totals.input += inTok;
    totals.output += outTok;
    totals.cacheRead += cacheReadTok;
    totals.cacheWrite += cacheWriteTok;
    if (typeof u.cacheWrite1h === "number" && Number.isFinite(u.cacheWrite1h) && u.cacheWrite1h >= 0) {
      totals.cacheWrite1h = (totals.cacheWrite1h ?? 0) + u.cacheWrite1h;
    }

    const reqTotalInput = inTok + cacheReadTok + cacheWriteTok;
    const reqHit = reqTotalInput > 0 ? (100 * cacheReadTok) / reqTotalInput : null;
    const modelChangedInMessage =
      prevModel !== undefined && currentModel !== undefined && currentModel !== prevModel;
    if (currentModel) prevModel = currentModel;

    let rebuildReason: CacheRebuildReason | undefined;
    if (totals.requests === 1 && cacheWriteTok > 0) {
      rebuildReason = "initial";
    } else if (
      totals.requests > 1 &&
      cacheWriteTok > 0 &&
      (cacheWriteTok >= 1024 || (reqTotalInput > 0 && cacheWriteTok / reqTotalInput >= 0.65)) &&
      cacheWriteTok > cacheReadTok
    ) {
      if (entry.type === "compaction" || sawCompaction) {
        rebuildReason = "compaction";
      } else if (sawContextEdit) {
        rebuildReason = "batch_prune";
      } else if (sawModelChange || modelChangedInMessage) {
        rebuildReason = "model_change";
      } else if (sawThinkingChange) {
        rebuildReason = "thinking_change";
      } else {
        rebuildReason = "unexpected_prefix_miss";
        totals.unexpectedCacheBreaks++;
      }
    }

    if (rebuildReason) {
      totals.lastRebuildReason = rebuildReason;
    }

    requests.push({
      index: totals.requests,
      kind,
      ...(currentModel ? { model: currentModel } : {}),
      input: inTok,
      output: outTok,
      cacheRead: cacheReadTok,
      cacheWrite: cacheWriteTok,
      cacheHitPercent: reqHit,
      ...(rebuildReason ? { rebuildReason } : {}),
    });

    sawModelChange = false;
    sawThinkingChange = false;
    sawCompaction = false;
    sawContextEdit = false;
  }

  const totalInput = totals.input + totals.cacheRead + totals.cacheWrite;
  if (totalInput) totals.cacheHitPercent = (100 * totals.cacheRead) / totalInput;
  totals.recentRequests = requests.slice(-10);
  return totals;
}
