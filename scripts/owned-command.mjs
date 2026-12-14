#!/usr/bin/env node
// Finite, lock-free child containment for an already-owned harness step.
import { cleanOwned, dispatchOwned, guardOwnedExit, ownedFinished, readyOwned, spawnOwned } from "./lib/owned-worker.mjs";
import { closeSync, fsyncSync, openSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { startTicks } from "./lib/owned-worker.mjs";
import { syncDirectory } from "./lib/worker-proof.mjs";

const [budgetText, graceText, ...command] = process.argv.slice(2);
const budget = Number(budgetText);
const grace = Number(graceText);
if (!command.length || !Number.isSafeInteger(budget) || budget <= 0 ||
    !Number.isSafeInteger(grace) || grace <= 0) process.exit(2);
// The result pointer belongs to this wrapper, not to nested wrappers launched
// by its workload. Keep enrollment and step identity, but do not let children
// claim this wrapper's immutable binding/output filenames.
const childEnv = { ...process.env };
delete childEnv.OWNED_COMMAND_STATE_POINTER;
const worker = spawnOwned(command, childEnv, budget, grace);
let logHead = Buffer.alloc(0);
let logTail = Buffer.alloc(0);
let logBytes = 0;
if (process.env.VALIDATION_STEP_TOKEN) {
  const capture = (bytes) => {
    logBytes += bytes.length;
    if (logHead.length < 4096) logHead = Buffer.concat([logHead, bytes]).subarray(0, 4096);
    logTail = Buffer.concat([logTail, bytes]).subarray(-4096);
  };
  worker.stdout.on("data", capture);
  worker.stderr.on("data", capture);
}
guardOwnedExit(worker, (code) => process.exit(code), 10_000);
let setupFailed = false;
let bindingPublished = false;
function publishPointer() {
  if (!process.env.OWNED_COMMAND_STATE_POINTER) return;
  const pointer = process.env.OWNED_COMMAND_STATE_POINTER;
  if (process.env.VALIDATION_STEP_TOKEN) {
    // Reserve the binding before changing the pointer. A collision must not
    // replace the previous command's evidence.
    const fd = openSync(`${pointer}.binding.json`, "wx", 0o600);
    try {
      writeFileSync(fd, JSON.stringify({
        token: process.env.VALIDATION_STEP_TOKEN, coordinatorPid: process.ppid,
        ownerPid: process.pid, ownerStartTicks: startTicks(process.pid),
        pid: worker.pid, startTicks: worker.ownershipTicks, state: worker.ownershipState,
      }));
      fsyncSync(fd);
    } finally { closeSync(fd); }
  }
  writeFileSync(pointer, worker.ownershipState, { mode: 0o600 });
  if (process.env.VALIDATION_STEP_TOKEN) {
    const pointerFd = openSync(pointer, "r");
    try { fsyncSync(pointerFd); } finally { closeSync(pointerFd); }
    syncDirectory(dirname(pointer));
    bindingPublished = true;
  }
}
worker.stdout.pipe(process.stdout, { end: false });
worker.stderr.pipe(process.stderr, { end: false });
let stopTimer;
let stopRequested = false;
let registered = false;
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => {
    stopRequested = true;
    // Python installs its handlers before publishing registration. Killing it
    // earlier can strand the enrollment without any finalization publisher.
    if (registered) worker.kill("SIGTERM");
    stopTimer ??= setTimeout(() => process.exit(4), 2 * grace + 10_000);
  });
}
worker.on("close", async (code) => {
  clearTimeout(stopTimer);
  let result = ownedFinished(worker) ? (setupFailed ? 1 : code ?? 1) : 4;
  let drainTimer;
  try {
    await Promise.race([
      Promise.all([process.stdout, process.stderr].map((stream) =>
        new Promise((resolve, reject) => stream.write("", (error) => error ? reject(error) : resolve())))),
      new Promise((_, reject) => {
        drainTimer = setTimeout(() => reject(new Error("output drain expired")), 10_000);
      }),
    ]);
  } catch { result = result || 1; }
  finally { clearTimeout(drainTimer); }
  if (bindingPublished) {
    try {
      const pointer = process.env.OWNED_COMMAND_STATE_POINTER;
      const fd = openSync(`${pointer}.output.json`, "wx", 0o600);
      try {
        writeFileSync(fd, JSON.stringify({ bytes: logBytes, truncated: logBytes > 8192,
          head: logHead.toString("base64"), tail: logTail.toString("base64") }));
        fsyncSync(fd);
      } finally { closeSync(fd); }
      syncDirectory(dirname(pointer));
    } catch { result = result || 1; }
  }
  if (!process.env.OWNED_COMMAND_STATE_POINTER) cleanOwned(worker);
  process.exit(result);
});
if (await readyOwned(worker)) {
  registered = true;
  try {
    if (stopRequested) {
      worker.kill("SIGTERM");
    } else {
      publishPointer();
      dispatchOwned(worker);
    }
  } catch (error) {
    // Registration installs the supervisor's signal handlers and publishes
    // its enrollment identity. Keep this caller alive while it finalizes a
    // setup failure; an uncaught error here strands a pre-registration child.
    setupFailed = true;
    console.error(`[owned-command] setup failed; no work dispatched: ${error.message}`);
    worker.kill("SIGTERM");
    stopTimer ??= setTimeout(() => process.exit(4), 2 * grace + 10_000);
  }
} else {
  worker.kill("SIGTERM");
  stopTimer ??= setTimeout(() => process.exit(4), 2 * grace + 10_000);
}
