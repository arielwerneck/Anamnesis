import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ConfigStore } from "./core/config-store.js";
import { workspacePath } from "./core/workspace-path.js";
import { registerToolPolicy } from "./extensions/plan-and-permissions.js";
import { HarnessBridge } from "./extensions/shared-state.js";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "pi-security-"));
try {
  const project = path.join(root, "project");
  const sibling = project + "-other";
  await fs.mkdir(project);
  await fs.mkdir(sibling);
  await fs.symlink(sibling, path.join(project, "link"), "junction");
  await assert.rejects(workspacePath(project, sibling));
  await assert.rejects(workspacePath(project, "link/new.txt", true));
  await workspacePath(project, "new/file.txt", true);

  const bridge = new HarnessBridge(project, root);
  bridge.permissionMode = "strict";
  let policy!: (event: unknown, ctx: unknown) => Promise<{block: boolean} | undefined>;
  registerToolPolicy({ on: (_: string, handler: typeof policy) => { policy = handler; } } as never, bridge, false);
  assert.equal((await policy({toolName: "write", input: {path: "new.txt"}}, {}))?.block, true);
  assert.equal(await policy({toolName: "read", input: {}}, {}), undefined);

  const store = new ConfigStore(root, path.join(root, "agent"), project);
  const fixture = "fixture-key-for-local-test";
  await fs.writeFile(store.configPath, JSON.stringify({apiKeys: {custom: fixture}}));
  await store.load();
  assert.ok(!(await fs.readFile(store.configPath, "utf8")).includes(fixture));
  assert.equal((await store.load()).apiKeys.custom, fixture);
  console.log("OK: workspace, permissões delegadas e migração DPAPI.");
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
