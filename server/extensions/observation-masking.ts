import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { ObservationMaskingStats } from "../../shared/protocol.js";

export const PROTECT_RECENT_TOOL_RESULTS = 6;
export const MIN_CANDIDATE_TEXT_CHARS = 1_200;
export const BATCH_CLEAR_AT_LEAST_CHARS = 80_000;
export const BATCH_CLEAR_AT_LEAST_IMAGES = 3;
export const MASK_PREFIX = "[Observação antiga mascarada em lote";

export interface ContextEditDraft {
  type: "context_edit";
  targetId: string;
  replacement: {
    content: Array<{ type: "text"; text: string }>;
  };
}

interface ProjectedEntryLike {
  sourceEntry: {
    id: string;
    type: string;
  };
  messages: readonly unknown[];
}

interface BranchEntryLike {
  type: string;
  targetId?: string;
}

interface CandidateObservation {
  targetId: string;
  toolName: string;
  textChars: number;
  lineCount: number;
  imageCount: number;
}

/**
 * Inspect projected session entries and plan an append-only `context_edit` batch
 * only once unmasked older tool results exceed batch hysteresis thresholds (or `force` is set).
 */
export function analyzeAndPlanObservationMasking(
  projectedEntries: readonly ProjectedEntryLike[],
  branchEntries: readonly BranchEntryLike[],
  opts?: { force?: boolean },
): { stats: ObservationMaskingStats; drafts: ContextEditDraft[] } {
  const editedIds = new Set<string>();
  for (const entry of branchEntries) {
    if (entry.type === "context_edit" && typeof entry.targetId === "string" && entry.targetId) {
      editedIds.add(entry.targetId);
    }
  }

  const toolResultEntries: Array<{ targetId: string; message: Record<string, unknown> }> = [];
  for (const projected of projectedEntries) {
    if (projected.sourceEntry.type !== "message") continue;
    for (const msg of projected.messages) {
      if (msg && typeof msg === "object" && (msg as Record<string, unknown>).role === "toolResult") {
        toolResultEntries.push({
          targetId: projected.sourceEntry.id,
          message: msg as Record<string, unknown>,
        });
      }
    }
  }

  const cutoff = Math.max(0, toolResultEntries.length - PROTECT_RECENT_TOOL_RESULTS);
  const olderEntries = toolResultEntries.slice(0, cutoff);

  const candidates: CandidateObservation[] = [];
  let prunableChars = 0;
  let prunableImages = 0;

  for (const item of olderEntries) {
    if (editedIds.has(item.targetId)) continue;
    const content = item.message.content;
    if (!Array.isArray(content)) continue;

    let textChars = 0;
    let lineCount = 0;
    let imageCount = 0;
    let firstText = "";

    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const block = part as Record<string, unknown>;
      if (block.type === "text" && typeof block.text === "string") {
        if (!firstText) firstText = block.text;
        textChars += block.text.length;
        lineCount += block.text.split(/\r?\n/).length;
      } else if (block.type === "image") {
        imageCount++;
      }
    }

    if (firstText.startsWith(MASK_PREFIX)) continue;
    if (imageCount === 0 && textChars < MIN_CANDIDATE_TEXT_CHARS) continue;

    candidates.push({
      targetId: item.targetId,
      toolName: typeof item.message.toolName === "string" ? item.message.toolName : "tool",
      textChars,
      lineCount,
      imageCount,
    });
    prunableChars += textChars;
    prunableImages += imageCount;
  }

  const stats: ObservationMaskingStats = {
    maskedEntries: editedIds.size,
    prunableEntries: candidates.length,
    prunableChars,
    prunableImages,
    thresholdChars: BATCH_CLEAR_AT_LEAST_CHARS,
  };

  const shouldApply = opts?.force
    ? candidates.length > 0
    : prunableChars >= BATCH_CLEAR_AT_LEAST_CHARS || prunableImages >= BATCH_CLEAR_AT_LEAST_IMAGES;

  if (!shouldApply) {
    return { stats, drafts: [] };
  }

  const drafts: ContextEditDraft[] = candidates.map((c) => {
    const imgSuffix = c.imageCount > 0 ? `, ${c.imageCount} imagem(ns)` : "";
    const text = `${MASK_PREFIX} (${c.toolName}: ${c.lineCount} linhas, ${c.textChars} chars${imgSuffix}) — suprimida para preservar contexto e cache de prefixo.]`;
    return {
      type: "context_edit",
      targetId: c.targetId,
      replacement: {
        content: [{ type: "text", text }],
      },
    };
  });

  return { stats, drafts };
}

export function createObservationMaskingExtension(
  onBatchApplied?: (count: number) => void,
): ExtensionFactory {
  return (pi) => {
    pi.on("turn_end", async (event, ctx) => {
      const { drafts } = analyzeAndPlanObservationMasking(
        event.context.contextEntries,
        ctx.sessionManager.getBranch(),
        { force: false },
      );
      if (drafts.length === 0) return undefined;
      onBatchApplied?.(drafts.length);
      return { entries: drafts };
    });
  };
}
