import assert from "node:assert/strict";
import { runTasksWithPrefixWarmup, subagentToolBlockReason as check } from "./extensions/multi-agent.js";
const base = { planMode: false, permissionMode: "strict", computerUseEnabled: true };
assert.equal(check("researcher", "read", {}, base), undefined);
assert.ok(check("researcher", "write", {}, { ...base, permissionMode: "autonomous" }));
assert.ok(check("researcher", "powershell", {}, { ...base, permissionMode: "autonomous" }));
assert.ok(check("coder", "write", {}, base));
assert.ok(check("coder", "powershell", { command: "Get-ChildItem" }, { ...base, permissionMode: "ask" }));
assert.ok(check("coder", "write", {}, { ...base, permissionMode: "autonomous", planMode: true }));
assert.equal(check("coder", "write", {}, { ...base, permissionMode: "autonomous" }), undefined);
assert.ok(check("coder", "powershell", { command: "shutdown /s" }, { ...base, permissionMode: "autonomous" }));
assert.ok(check("computer_operator", "pc_click", {}, { ...base, permissionMode: "autonomous", computerUseEnabled: false }));
assert.ok(check("coder", "run_subagents_parallel", {}, { ...base, permissionMode: "autonomous" }));

// Staggered same-group warmup vs distinct-group immediate concurrency vs timeout fallback
const events: string[] = [];
const queued: string[] = [];
const sameGroup = await runTasksWithPrefixWarmup(
  [
    { name: "leader", key: "sonnet::researcher" },
    { name: "follower-1", key: "sonnet::researcher" },
    { name: "independent", key: "opus::reviewer" },
  ],
  (t) => t.key,
  async (task, _idx, hooks) => {
    events.push(`start:${task.name}:${hooks.waitedForLeader}`);
    if (task.name === "leader") {
      await new Promise((r) => setTimeout(r, 15));
      events.push("warmup:leader");
      hooks.onWarmupReady();
      await new Promise((r) => setTimeout(r, 20));
    }
    return task.name;
  },
  {
    warmupTimeoutMs: 500,
    onQueuedFollower: (t) => queued.push(t.name),
  },
);

assert.deepEqual(queued, ["follower-1"]);
assert.deepEqual(
  sameGroup.map((r) => (r.status === "fulfilled" ? r.value : "")),
  ["leader", "follower-1", "independent"],
);
assert(events.indexOf("warmup:leader") < events.indexOf("start:follower-1:true"));
assert(events.indexOf("start:independent:false") < events.indexOf("warmup:leader"));

// Slow leader falls back smoothly after warmupTimeoutMs without blocking follower
const timeoutEvents: string[] = [];
const timedOut = await runTasksWithPrefixWarmup(
  [
    { name: "slow-leader", key: "sonnet::coder" },
    { name: "sibling", key: "sonnet::coder" },
  ],
  (t) => t.key,
  async (task) => {
    timeoutEvents.push(task.name);
    if (task.name === "slow-leader") {
      await new Promise((r) => setTimeout(r, 70));
    }
    return task.name;
  },
  { warmupTimeoutMs: 20 },
);
assert.equal(timedOut.length, 2);
assert.deepEqual(timeoutEvents, ["slow-leader", "sibling"]);

console.log("[PASS] Permissões de subagentes, Plan Mode, Kill Switch e warmup escalonado de cache");
