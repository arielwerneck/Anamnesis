import {
  type ExtensionFactory,
  isEditToolResult,
  isWriteToolResult,
} from "@earendil-works/pi-coding-agent";
import type { HarnessBridge } from "./shared-state.js";

export function createFileTrackerExtension(bridge: HarnessBridge): ExtensionFactory {
  return (pi) => {
    pi.on("tool_result", async (event) => {
      if (event.isError) return;

      if (isEditToolResult(event)) {
        const filePath = String(event.input.path ?? "");
        const diff =
          event.details?.diff ||
          event.details?.patch ||
          "(arquivo modificado via edit)";
        bridge.recordModifiedFile({
          path: filePath,
          tool: "edit",
          timestamp: Date.now(),
          diff,
        });
      } else if (isWriteToolResult(event)) {
        const filePath = String(event.input.path ?? "");
        const content = String(event.input.content ?? "");
        const lineCount = content ? content.split(/\r?\n/).length : 0;
        const previewLines = content
          .split(/\r?\n/)
          .slice(0, 60)
          .map((l) => `+ ${l}`)
          .join("\n");
        const suffix = lineCount > 60 ? `\n... (+${lineCount - 60} linhas)` : "";
        bridge.recordModifiedFile({
          path: filePath,
          tool: "write",
          timestamp: Date.now(),
          diff: `Arquivo gravado (${lineCount} linhas):\n${previewLines}${suffix}`,
        });
      }
    });
  };
}
