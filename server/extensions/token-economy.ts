import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const OUTPUT_LIMIT = 24000;
const LOOP_WINDOW_SIZE = 12;
const CONSECUTIVE_REPEAT_LIMIT = 4;
const WINDOW_FREQUENCY_LIMIT = 5;
const LIMITED_TOOLS = new Set(["powershell", "bash", "grep", "find", "ls", "web_fetch", "web_search"]);
// Only deterministic, read-only lookups: repeated waits, UI and mutation tools may be intentional.
const LOOP_TOOLS = new Set(["read", "grep", "find", "ls", "web_fetch", "web_search", "memory_read", "list_skills"]);

export interface LoopDetectionMatch {
  kind: "consecutive" | "periodic" | "frequency";
  reason: string;
}

/** Detect identical streaks, alternating A/B/C cycles, or excessive repetition inside the recent read-only window. */
export function detectReadOnlyLoop(window: readonly string[]): LoopDetectionMatch | null {
  if (window.length === 0) return null;
  const latest = window[window.length - 1];

  if (
    window.length >= CONSECUTIVE_REPEAT_LIMIT &&
    window.slice(-CONSECUTIVE_REPEAT_LIMIT).every((entry) => entry === latest)
  ) {
    return {
      kind: "consecutive",
      reason:
        "A mesma consulta foi repetida quatro vezes. A execução foi interrompida para evitar um ciclo; reformule a tarefa ou informe um caminho diferente.",
    };
  }

  for (const period of [2, 3]) {
    const span = period * 3;
    if (window.length < span) continue;
    const tail = window.slice(-span);
    const hasDistinctCycle = new Set(tail.slice(0, period)).size > 1;
    if (hasDistinctCycle && tail.every((entry, idx) => entry === tail[idx % period])) {
      return {
        kind: "periodic",
        reason:
          "Ciclo alternado de consultas repetidas detectado na janela recente. A execução foi interrompida para evitar loop de leitura; consolide os achados ou siga para a próxima etapa.",
      };
    }
  }

  let countInWindow = 0;
  for (const entry of window) {
    if (entry === latest) countInWindow++;
  }
  if (countInWindow >= WINDOW_FREQUENCY_LIMIT) {
    return {
      kind: "frequency",
      reason:
        "A mesma consulta de leitura ocorreu 5 vezes na janela recente de 12 chamadas. A execução foi interrompida para evitar redundância e desperdício de contexto.",
    };
  }

  return null;
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().filter(k => obj[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function createTokenEconomyExtension(dataDir: string): ExtensionFactory {
  return (pi) => {
    let recentReadCalls: string[] = [];
    pi.on("before_agent_start", async () => { recentReadCalls = []; });
    pi.on("tool_call", async (event) => {
      if (!LOOP_TOOLS.has(event.toolName)) { recentReadCalls = []; return; }
      const fingerprint = `${event.toolName}:${canonicalJson(event.input)}`;
      recentReadCalls.push(fingerprint);
      if (recentReadCalls.length > LOOP_WINDOW_SIZE) {
        recentReadCalls.shift();
      }
      const match = detectReadOnlyLoop(recentReadCalls);
      if (match) {
        return {
          block: true,
          terminate: true,
          reason: match.reason,
        };
      }
    });
    pi.on("tool_result", async (event) => {
      if (!LIMITED_TOOLS.has(event.toolName) || event.structuredContent || event.content.length !== 1) return;
      const block = event.content[0];
      if (block.type !== "text" || block.text.length <= OUTPUT_LIMIT) return;
      const outputDir = path.join(dataDir, "tool-output");
      const target = path.join(outputDir, `${crypto.randomUUID()}.txt`);
      try {
        await fs.mkdir(outputDir, { recursive: true });
        await fs.writeFile(target, block.text, { encoding: "utf8", flag: "wx" });
      } catch {
        // Never discard output if saving the full result fails.
        return;
      }
      const head = block.text.slice(0, 16000);
      const tail = block.text.slice(-6000);
      const lines = block.text.split("\n").length;
      return { content: [{ type: "text", text: `${head}\n\n[Saída reduzida: ${block.text.length} caracteres, ${lines} linhas. Conteúdo completo: ${target}. Use read por intervalos para consultar.]\n\n${tail}` }] };
    });
  };
}
