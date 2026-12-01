import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const OUTPUT_LIMIT = 24000;
const LIMITED_TOOLS = new Set(["powershell", "bash", "grep", "find", "ls", "web_fetch", "web_search"]);
// Only deterministic, read-only lookups: repeated waits, UI and mutation tools may be intentional.
const LOOP_TOOLS = new Set(["read", "grep", "find", "ls", "web_fetch", "web_search", "memory_read", "list_skills"]);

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
    let last = "";
    let repeats = 0;
    pi.on("before_agent_start", async () => { last = ""; repeats = 0; });
    pi.on("tool_call", async (event) => {
      if (!LOOP_TOOLS.has(event.toolName)) { last = ""; repeats = 0; return; }
      const fingerprint = `${event.toolName}:${canonicalJson(event.input)}`;
      repeats = fingerprint === last ? repeats + 1 : 1;
      last = fingerprint;
      if (repeats >= 4) return {
        block: true,
        terminate: true,
        reason: "A mesma consulta foi repetida quatro vezes. A execução foi interrompida para evitar um ciclo; reformule a tarefa ou informe um caminho diferente.",
      };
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
