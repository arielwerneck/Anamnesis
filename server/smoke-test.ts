import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { HarnessService } from "./core/harness-service.js";

const EXPECTED_BUILTIN_TOOLS = ["read", "write", "edit", "grep", "find", "ls", "powershell"];
const EXPECTED_CUSTOM_TOOLS = [
  "pc_screenshot",
  "pc_list_windows",
  "pc_focus_window",
  "pc_click",
  "pc_type",
  "pc_hotkey",
  "pc_scroll",
  "pc_drag",
  "pc_launch_app",
  "pc_wait",
  "spawn_subagent",
  "run_subagents_parallel",
  "todo_write",
  "enter_plan_mode",
  "exit_plan_mode",
  "execute_mechanical_plan",
  "web_fetch",
  "web_search",
  "memory_read",
  "memory_write",
  "memory_delete",
  "list_skills",
  "save_skill",
];

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anamnesis-smoke-"));
  const harness = new HarnessService(tempRoot);

  try {
    console.log("1) Inicializando HarnessService...");
    await harness.init();

    const tools = harness.getToolCatalog();
    const activeNames = new Set(tools.filter((t) => t.active).map((t) => t.name));
    console.log(`   Total de tools registradas: ${tools.length} (ativas: ${activeNames.size})`);

    for (const name of [...EXPECTED_BUILTIN_TOOLS, ...EXPECTED_CUSTOM_TOOLS]) {
      if (!activeNames.has(name)) {
        throw new Error(`Tool esperada não está ativa na sessão: ${name}`);
      }
    }
    console.log("   Todas as ferramentas esperadas estão ativas!");

    console.log("2) Testando alternância de Plan Mode...");
    harness.setPlanMode(true);
    const planTools = new Set(harness.getToolCatalog().filter((t) => t.active).map((t) => t.name));
    if (planTools.size !== activeNames.size || [...activeNames].some((name) => !planTools.has(name))) {
      throw new Error("Plan Mode alterou o conjunto de ferramentas e invalidou o prefixo de cache.");
    }
    harness.setPlanMode(false);
    const restoredTools = new Set(harness.getToolCatalog().filter((t) => t.active).map((t) => t.name));
    if (restoredTools.size !== activeNames.size || [...activeNames].some((name) => !restoredTools.has(name))) {
      throw new Error("Saída do Plan Mode alterou o conjunto de ferramentas.");
    }
    console.log("   Plan Mode ativado e restaurado corretamente.");

    console.log("3) Testando round-trip de Memória e Skills...");
    await harness.saveMemoryContent("project", "Regra de teste do smoke test.");
    const mem = await harness.getMemoryContents();
    if (!mem.project.includes("Regra de teste do smoke test.")) {
      throw new Error("Falha ao persistir memória de projeto.");
    }
    await harness.saveSkill("smoke-skill", "Skill de verificação", "1. Passo A\n2. Passo B");
    const skills = await harness.getSkills();
    if (!skills.some((s) => s.name === "smoke-skill")) {
      throw new Error("Falha ao persistir skill.");
    }
    console.log("   Memória e Skills persistidas e lidas com sucesso.");

    console.log("4) Testando Kill Switch de Computer Use...");
    await harness.setComputerUseEnabled(false);
    if (harness.driver.isEnabled()) {
      throw new Error("Driver não refletiu Kill Switch desativado.");
    }
    await harness.setComputerUseEnabled(true);

    console.log("\n[PASS] Smoke test completo do Anamnesis Harness aprovado!");
  } finally {
    await harness.dispose();
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error("[FAIL] Smoke test do Harness falhou:", err);
  process.exit(1);
});
