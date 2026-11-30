import { WindowsComputerDriver } from "./windows-driver.js";

async function main() {
  const driver = new WindowsComputerDriver();
  try {
    console.log("1) Testando ping no worker PowerShell...");
    const pingRes = await driver.ping();
    console.log("   Ping OK:", pingRes);

    console.log("2) Consultando informações da sessão desktop...");
    const desktopInfo = await driver.getDesktopInfo();
    console.log("   Desktop Info:", desktopInfo);

    console.log("3) Listando janelas abertas no Windows...");
    const windows = await driver.listWindows();
    console.log(`   Janelas encontradas: ${windows.length}`);
    for (const w of windows.slice(0, 6)) {
      console.log(`   - [${w.processName}] "${w.title}" (${w.bounds.width}x${w.bounds.height}) fg=${w.isForeground}`);
    }

    console.log("4) Capturando screenshot + árvore UI Automation (Set-of-Marks)...");
    const snap = await driver.screenshot({ includeUiTree: true, maxElements: 35, maxWidth: 1280 });
    console.log(
      `   Snapshot OK: ${snap.width}x${snap.height} (tela real ${snap.screenWidth}x${snap.screenHeight}), desktop="${snap.desktopName}", janela ativa="${snap.activeWindow}"`,
    );
    console.log(`   Base64 limpa: ${snap.imageBase64.length} chars | Base64 SoM: ${snap.annotatedBase64.length} chars`);
    console.log(`   Elementos UIA coletados: ${snap.elements.length}`);

    if (snap.width <= 0 || snap.height <= 0 || snap.imageBase64.length < 1000) {
      throw new Error("Snapshot inválido retornado pelo driver.");
    }

    if (snap.desktopUnavailable) {
      console.log(
        `[INFO] Rodando em desktop isolado/bloqueado (${snap.desktopName ?? "unknown"}) — fallback diagnóstico validado.`,
      );
      if (snap.warning) console.log(`   Aviso: ${snap.warning}`);
    } else {
      if (windows.length === 0) {
        throw new Error("Esperava pelo menos 1 janela visível na sessão interativa.");
      }
      for (const el of snap.elements.slice(0, 8)) {
        console.log(
          `   - ${el.tag} [${el.controlType}] "${el.name || el.automationId || "(sem nome)"}" @ (${el.center.x}, ${el.center.y})`,
        );
      }
    }

    console.log("5) Validando Kill Switch (setEnabled(false) bloqueando click)...");
    driver.setEnabled(false);
    let killSwitchBlocked = false;
    try {
      await driver.click({ x: 10, y: 10, button: "left" });
    } catch (err) {
      killSwitchBlocked = err instanceof Error && err.message.includes("Kill Switch");
      console.log("   Bloqueio esperado confirmado:", err instanceof Error ? err.message : String(err));
    }
    driver.setEnabled(true);
    if (!killSwitchBlocked) {
      throw new Error("Kill Switch falhou em bloquear click() quando desabilitado.");
    }

    console.log("\n[PASS] Smoke test de Computer Use concluído com sucesso!");
  } finally {
    driver.dispose();
  }
}

main().catch((err) => {
  console.error("[FAIL] Smoke test de Computer Use falhou:", err);
  process.exit(1);
});
