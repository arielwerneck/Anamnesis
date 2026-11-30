import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import express from "express";
import { WebSocket, WebSocketServer } from "ws";
import type { ClientMessage, ServerEvent } from "../shared/protocol.js";
import { HarnessService } from "./core/harness-service.js";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const DIST_WEB = path.join(PROJECT_ROOT, "dist", "web");
const PORT = Number(process.env.PORT || 3847);

async function main() {
  const harness = new HarnessService(PROJECT_ROOT);
  await harness.init();

  const app = express();
  const suppliedToken = process.env.PI_STUDIO_TOKEN;
  delete process.env.PI_STUDIO_TOKEN;
  const token = suppliedToken || randomBytes(32).toString("hex");
  const origins = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
  if (process.env.PI_STUDIO_DEV === "1") {
    origins.add("http://localhost:5173");
    origins.add("http://127.0.0.1:5173");
  }
  app.use("/api", (req, res, next) => {
    if (req.headers.origin && !origins.has(req.headers.origin)) return void res.sendStatus(403);
    if (req.headers.authorization !== `Bearer ${token}`) return void res.sendStatus(401);
    next();
  });
  app.use(express.json({ limit: "12mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, workspaceDir: harness.bridge.workspaceDir });
  });

  app.get("/api/state", async (_req, res, next) => {
    try {
      res.json(await harness.getStateSnapshot());
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/workspace", async (req, res, next) => {
    try {
      await harness.setWorkspaceDir(String(req.body?.workspaceDir ?? ""));
      res.json({ ok: true, workspaceDir: harness.bridge.workspaceDir });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/workspace/browse", async (_req, res, next) => {
    try {
      const initial = harness.bridge.workspaceDir.replace(/'/g, "''");
      const ps = [
        "$utf8 = New-Object System.Text.UTF8Encoding($false)",
        "[Console]::OutputEncoding = $utf8",
        "Add-Type -AssemblyName System.Windows.Forms",
        "$dlg = New-Object System.Windows.Forms.FolderBrowserDialog",
        "$dlg.Description = 'Selecione a pasta do workspace para o Pi Studio'",
        `$dlg.SelectedPath = '${initial}'`,
        "$dlg.ShowNewFolderButton = $true",
        "$top = New-Object System.Windows.Forms.Form",
        "$top.TopMost = $true",
        "$result = $dlg.ShowDialog($top)",
        "$top.Dispose()",
        "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }",
      ].join("; ");

      const { stdout } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-STA", "-Command", ps],
        { windowsHide: true, timeout: 120_000 },
      );
      const selected = stdout.trim();
      if (!selected) {
        res.json({ cancelled: true });
        return;
      }
      await harness.setWorkspaceDir(selected);
      res.json({ cancelled: false, workspaceDir: harness.bridge.workspaceDir });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/settings/providers", async (req, res, next) => {
    try {
      await harness.updateProvidersConfig(req.body ?? {});
      res.json({
        ok: true,
        providerSettings: harness.getProviderSettings(),
        availableModels: harness.getAvailableModels(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/settings/discover", async (req, res, next) => {
    try {
      const provider = req.body?.provider === "lmstudio" ? "lmstudio" : "ollama";
      const baseUrl = typeof req.body?.baseUrl === "string" ? req.body.baseUrl : undefined;
      const models = await harness.discoverLocalModels(provider, baseUrl);
      res.json({
        ok: true,
        models,
        providerSettings: harness.getProviderSettings(),
        availableModels: harness.getAvailableModels(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/memory", async (_req, res, next) => {
    try {
      res.json(await harness.getMemoryContents());
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/memory", async (req, res, next) => {
    try {
      const scope = req.body?.scope === "global" ? "global" : "project";
      await harness.saveMemoryContent(scope, String(req.body?.content ?? ""));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/skills", async (_req, res, next) => {
    try {
      res.json({ skills: await harness.getSkills() });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/skills", async (req, res, next) => {
    try {
      const skill = await harness.saveSkill(
        String(req.body?.name ?? ""),
        String(req.body?.description ?? ""),
        String(req.body?.content ?? ""),
      );
      res.json({ ok: true, skill });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/files", async (req, res, next) => {
    try {
      const subPath = typeof req.query.path === "string" ? req.query.path : "";
      res.json({ entries: await harness.listWorkspaceFiles(subPath) });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/file", async (req, res, next) => {
    try {
      const relPath = typeof req.query.path === "string" ? req.query.path : "";
      res.json(await harness.readWorkspaceFile(relPath));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/cua/capture", async (req, res, next) => {
    try {
      const snap = await harness.captureScreen(
        typeof req.body?.windowTitle === "string" ? req.body.windowTitle : undefined,
      );
      res.json(snap);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/cua/windows", async (_req, res, next) => {
    try {
      res.json({ windows: await harness.listWindows() });
    } catch (err) {
      next(err);
    }
  });

  if (fs.existsSync(DIST_WEB)) {
    app.use(express.static(DIST_WEB));
    app.get("/{*path}", (req, res, next) => {
      if (req.path.startsWith("/api") || req.path.startsWith("/ws")) {
        return next();
      }
      res.sendFile(path.join(DIST_WEB, "index.html"));
    });
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws",
    verifyClient: ({ req, origin }: { req: http.IncomingMessage; origin: string }) => origins.has(origin) && req.headers["sec-websocket-protocol"] === token });

  const sendToSocket = (ws: WebSocket, event: ServerEvent) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(event));
    }
  };

  harness.subscribe((event) => {
    const serialized = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  });

  wss.on("connection", async (ws) => {
    try {
      const initState = await harness.getStateSnapshot();
      sendToSocket(ws, { type: "state:init", state: initState });
    } catch (err) {
      sendToSocket(ws, {
        type: "ui:notify",
        level: "error",
        message: `Erro ao inicializar estado: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    ws.on("message", async (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString("utf8")) as ClientMessage;
      } catch {
        return;
      }

      try {
        switch (msg.type) {
          case "prompt":
            void harness.sendPrompt(msg.text, msg.images, msg.streamingBehavior);
            break;
          case "abort":
            await harness.abortCurrent();
            break;
          case "abort_all":
            await harness.abortAll();
            break;
          case "abort_subagent":
            harness.bridge.abortSubagent(msg.id);
            break;
          case "ui_response":
            harness.dialogs.respond(msg.id, {
              confirmed: msg.confirmed,
              value: msg.value,
              cancelled: msg.cancelled,
            });
            break;
          case "set_plan_mode":
            harness.setPlanMode(msg.enabled);
            break;
          case "set_permission_mode":
            await harness.setPermissionMode(msg.mode);
            break;
          case "set_computer_use":
            await harness.setComputerUseEnabled(msg.enabled);
            break;
          case "set_model":
            await harness.setModel(msg.provider, msg.modelId);
            break;
          case "set_thinking_level":
            await harness.setThinkingLevel(msg.level);
            break;
          case "cua_capture":
            await harness.captureScreen(msg.windowTitle);
            break;
          case "cua_list_windows":
            await harness.listWindows();
            break;
          case "cua_focus_window":
            await harness.focusWindow({ handle: msg.handle, titleContains: msg.titleContains });
            await harness.captureScreen();
            break;
          case "cua_click_element":
            await harness.clickElement(msg.elementId, msg.button ?? "left");
            await harness.captureScreen();
            break;
          case "new_session":
            await harness.newSession();
            break;
          case "switch_session":
            await harness.switchSession(msg.path);
            break;
          case "compact_session":
            await harness.compactSession();
            break;
        }
      } catch (err) {
        sendToSocket(ws, {
          type: "ui:notify",
          level: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  });

  const shutdown = async () => {
    await harness.dispose();
    server.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  server.listen(PORT, "127.0.0.1", () => {
    if (!suppliedToken) {
      const port = process.env.PI_STUDIO_DEV === "1" ? 5173 : PORT;
      console.log(`Abra http://127.0.0.1:${port}/#token=${token}`);
    }
  });
}

main().catch((err) => {
  console.error("Fatal error starting Pi Studio:", err);
  process.exit(1);
});
