import { spawn } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { finalizedProof, proofDirectory, syncDirectory, workerTerminated } from "./worker-proof.mjs";

export function startTicks(pid) {
  const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
  return raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
}

export function workerState(worker) {
  try {
    const state = JSON.parse(readFileSync(worker.ownershipState, "utf8"));
    return state.version === 1 && state.pid === worker.pid &&
      state.startTicks === worker.ownershipTicks ? state : null;
  } catch { return null; }
}

export function spawnOwned(command, env, budgetMs, graceMs, lease = null) {
  const parentState = env.OWNED_WORKER_PARENT_STATE;
  // Harness scratch may be removed as soon as the workload exits. Nested proof
  // must instead live with the ancestor that still has to validate/reap it.
  const parent = parentState ? join(dirname(parentState), "nested") :
    env.OWNED_WORKER_STATE_ROOT || tmpdir();
  let directory;
  if (lease) {
    directory = proofDirectory(lease.file, lease.token);
    const resourceRoot = dirname(directory);
    mkdirSync(resourceRoot, { recursive: true, mode: 0o700 });
    const entry = lstatSync(resourceRoot);
    if (!entry.isDirectory() || entry.uid !== process.getuid() || (entry.mode & 0o077)) {
      throw new Error("worker proof root is not a private directory");
    }
    syncDirectory(dirname(resourceRoot));
    mkdirSync(directory, { mode: 0o700 });
    syncDirectory(resourceRoot);
  } else {
    mkdirSync(parent, { recursive: true });
    directory = mkdtempSync(join(parent, "validation-owned-"));
  }
  const state = join(directory, "state.json");
  const workerEnv = { ...env };
  // Enrol before spawn: ancestor cleanup must preserve this caller through
  // registration, dispatch, reaping and guarded release (including its helpers).
  delete workerEnv.OWNED_WORKER_ENROLLMENT;
  if (parentState) {
    const children = `${parentState}.children`;
    mkdirSync(children, { recursive: true, mode: 0o700 });
    const enrollment = join(children, `${process.pid}-${directory.split("/").pop()}.json`);
    writeFileSync(`${enrollment}.tmp`, JSON.stringify({
      ownerPid: process.pid, ownerStartTicks: startTicks(process.pid), state,
    }), { flag: "wx", mode: 0o600 });
    renameSync(`${enrollment}.tmp`, enrollment);
    workerEnv.OWNED_WORKER_ENROLLMENT = enrollment;
  }
  // Nested helpers may monitor an inherited lease, but never publish as its
  // registered worker. Only the explicit acquiring caller sets proof binding.
  delete workerEnv.OWNED_WORKER_PROOF_LEASE;
  delete workerEnv.OWNED_WORKER_PROOF_TOKEN;
  if (lease) {
    workerEnv.OWNED_WORKER_PROOF_LEASE = lease.file;
    workerEnv.OWNED_WORKER_PROOF_TOKEN = lease.token;
  }
  const worker = spawn("python3", [
    fileURLToPath(new URL("../owned-worker.py", import.meta.url)),
    state, String(process.pid), startTicks(process.pid),
    String(budgetMs), String(graceMs), ...command,
  ], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: workerEnv });
  worker.ownershipState = state;
  worker.ownershipTicks = worker.pid ? startTicks(worker.pid) : null;
  worker.ownershipLease = lease;
  worker.ownershipParent = parentState;
  // Install immediately: failed spawn must not be an unhandled event.
  worker.on("error", (error) => {
    console.error(`[owned-worker] Python 3/Linux subreaper could not start: ${error.message}; no work dispatched.`);
  });
  return worker;
}

export async function readyOwned(worker) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (workerState(worker)?.phase === "registered") return true;
    if (worker.exitCode !== null || worker.signalCode !== null || !worker.pid) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}

export function dispatchOwned(worker) {
  writeFileSync(`${worker.ownershipState}.go`, "", { flag: "wx", mode: 0o600 });
}

export function cleanOwned(worker) {
  // Lease-associated evidence is retained indefinitely, including on success.
  if (!worker.ownershipLease && !worker.ownershipParent && ownedFinished(worker)) {
    rmSync(dirname(worker.ownershipState), { recursive: true, force: true });
  }
}

export function ownedFinished(worker) {
  return Boolean(finalizedProof(worker.ownershipState, {
    pid: worker.pid, startTicks: worker.ownershipTicks,
    leaseFile: worker.ownershipLease?.file ?? null,
    leaseToken: worker.ownershipLease?.token ?? null,
  })) && workerTerminated(worker.pid, worker.ownershipTicks);
}

export function guardOwnedExit(worker, onFailure, drainMs) {
  let drainTimer;
  worker.once("exit", () => {
    if (!ownedFinished(worker)) {
      onFailure(4);
    } else {
      // A descendant cannot hold the pipes after a confirmed reap, but a
      // blocked caller can. Bound that drain independently of execution.
      drainTimer = setTimeout(() => onFailure(1), drainMs);
    }
  });
  worker.once("close", () => clearTimeout(drainTimer));
}
