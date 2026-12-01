import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { ConfigStore } from "./core/config-store.js";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "anamnesis-security-"));
const data = path.join(root, "data");
let server: ReturnType<typeof spawn> | undefined;
try {
  await fs.mkdir(data, { recursive: true });
  const secret = "test-secret-á-123";
  await fs.writeFile(path.join(data, "config.json"), JSON.stringify({ apiKeys: { openai: secret } }));
  const store = new ConfigStore(data, path.join(data, "agent"), root);
  await store.load();
  assert.equal(store.get().apiKeys.openai, secret);
  const saved = await fs.readFile(store.configPath, "utf8");
  assert(!saved.includes(secret));
  assert(!JSON.parse(saved).apiKeys);
  const reloaded = new ConfigStore(data, path.join(data, "agent"), root);
  await reloaded.load();
  assert.equal(reloaded.get().apiKeys.openai, secret);
  await reloaded.update({ apiKeys: {} });
  await reloaded.load();
  assert.equal(reloaded.get().apiKeys.openai, undefined);
  await fs.writeFile(store.configPath, JSON.stringify({ protectedApiKeys: "invalid" }));
  await assert.rejects(() => reloaded.load());
  assert.equal(await fs.readFile(store.configPath, "utf8"), '{"protectedApiKeys":"invalid"}');
  console.log("[PASS] Migração, criptografia e preservação de credenciais inválidas");

  const port = 43847;
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/index.ts"], {
    env: { ...process.env, PORT: String(port), ANAMNESIS_DEV: "0" }, stdio: "ignore", windowsHide: true,
  });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, "Servidor não iniciou");
  assert.equal((await fetch(`${origin}/api/state`)).status, 401);
  assert.equal((await fetch(`${origin}/api/session`, { method: "POST", headers: { Origin: "https://attacker.example", "X-Anamnesis": "1" } })).status, 403);
  assert.equal((await fetch(`${origin}/api/session`, { method: "POST", headers: { Origin: origin } })).status, 403);
  const badHost = await new Promise<number | undefined>((resolve, reject) => {
    http.get(`${origin}/api/health`, { headers: { Host: "attacker.example" } }, (response) => { response.resume(); resolve(response.statusCode); }).on("error", reject);
  });
  assert.equal(badHost, 403);
  const bootstrap = await fetch(`${origin}/api/session`, { method: "POST", headers: { Origin: origin, "X-Anamnesis": "1" } });
  assert.equal(bootstrap.status, 200);
  const cookie = bootstrap.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await fetch(`${origin}/api/state`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${origin}/api/state`, { headers: { Cookie: cookie, Origin: "https://attacker.example" } })).status, 403);
  const connect = (headers: Record<string, string>) => new Promise<boolean>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    ws.on("open", () => { ws.close(); resolve(true); });
    ws.on("error", () => resolve(false));
  });
  assert.equal(await connect({ Origin: origin }), false);
  assert.equal(await connect({ Origin: "https://attacker.example", Cookie: cookie }), false);
  assert.equal(await connect({ Origin: origin, Cookie: cookie }), true);
  console.log("[PASS] HTTP e WebSocket: sessão, origem e host");
} finally {
  server?.kill();
  await fs.rm(root, { recursive: true, force: true });
}
