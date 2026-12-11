#!/usr/bin/env node

import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { recoverLease } from "./lib/lease-recovery.mjs";
import { finalizedProof, proofDirectory, readPrivateJson, stabilizeProof, syncDirectory, workerTerminated } from "./lib/worker-proof.mjs";
import {
  automaticRecoveryInhibition, ownerRecoveryInhibited, recoverForeignSessionLeaseAutomatically,
  recoverOwnerAuthorizedLease,
} from "./lib/serial-lock-owner-recovery.mjs";
import { pruneRetainedProofs } from "./lib/proof-retention.mjs";

const [
  lockFile,
  lockResource,
  priorityText,
  ownerPidText,
  ownerStartTicks = "",
  staleHeartbeatText,
  maxHoldText,
  operation = "acquire",
  expectedToken = "",
  workerPidText = "",
  workerStartTicks = "",
  workerStatePath = "",
  expectedLeaseSha256 = "",
  expectedTokenSha256 = "",
  expectedStateSha256 = "",
  recordedBootId = "",
  taskReference = "",
  recoveryReason = "",
  environmentEvidence = "",
  workspaceRoot = "",
  queueDir = "",
] = process.argv.slice(2);

const priority = Number(priorityText);
const ownerPid = Number(ownerPidText);
const staleHeartbeatMs = Number(staleHeartbeatText);
const maxHoldMs = Number(maxHoldText);
const workerPid = Number(workerPidText);

function processStartTicks(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8").trim();
    const closeParen = stat.lastIndexOf(")");
    if (closeParen < 0) return null;
    const fieldsAfterComm = stat.slice(closeParen + 2).split(/\s+/);
    return fieldsAfterComm[19] ?? null;
  } catch {
    return null;
  }
}

function holderIsAlive(pid, expectedStartTicks) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code !== "EPERM") return false;
  }
  if (!expectedStartTicks) return true;
  const actual = processStartTicks(pid);
  return actual !== null && actual === String(expectedStartTicks);
}

function readLock() {
  const lines = readFileSync(lockFile, "utf8").split("\n");
  return {
    lines,
    token: lines[4] ?? "",
    workerPid: Number(lines[5]?.trim()),
    workerStartTicks: lines[6]?.trim() || null,
    workerStatePath: lines[7]?.trim() || null,
  };
}

function cleanupConfirmed(lock) {
  // A reserved lease with no attached worker never crossed the dispatch
  // barrier. Attached/legacy workers require positive finalization evidence.
  if (!lock.workerPid) {
    return lock.lines[5] === "" && lock.lines[6] === "" &&
      lock.lines[7] === "@reserved-v1";
  }
  if (!lock.workerStatePath) return false;
  if (!lock.token || lock.workerStatePath !== join(proofDirectory(lockFile, lock.token), "state.json")) return false;
  const proof = finalizedProof(lock.workerStatePath, {
    pid: lock.workerPid, startTicks: lock.workerStartTicks,
    ownerPid: Number(lock.lines[0]), ownerStartTicks: lock.lines[3],
    leaseFile: lockFile, leaseToken: lock.token,
  });
  return Boolean(proof) && workerTerminated(lock.workerPid, lock.workerStartTicks);
}

function preserveProof(lock) {
  if (lock.workerPid) stabilizeProof(lock.workerStatePath);
}

// Still under the guard, after the lease is gone. Retention is best effort:
// it never changes the release/reclaim outcome, and the just-ended lease's
// proof is always retained for its caller's own confirmation.
function retainBoundedProofs(endedToken) {
  try { pruneRetainedProofs(lockFile, { excludeTokens: [endedToken] }); }
  catch (error) {
    console.error(`[serial-lock] proof retention skipped: ${error.message}; historical evidence preserved.`);
  }
}

if (operation === "recover") {
  try {
    if (ownerRecoveryInhibited(lockFile)) throw new Error("owner recovery claim retains exclusion");
    console.log(JSON.stringify(recoverLease(lockFile, lockResource, workerStatePath)));
    process.exit(0);
  } catch (error) {
    console.error(`[serial-lock] recovery blocked: ${error.message}; preserve exclusion/evidence and resolve ownership through the supported host route.`);
    process.exit(4);
  }
}

if (!["acquire", "release", "attach", "attach-dispatch", "dispatch", "dispatch-nested", "heartbeat", "owner-recover"].includes(operation)) process.exit(2);

// Unknown or interrupted owner recovery excludes every competing mutator.
// Owner recovery alone reconciles its durable claim under this same guard.
// An interrupted automatic foreign-session claim is reconciled by the next
// acquisition attempt for the same lease; every other mutator stays excluded.
const automaticClaimPending = operation === "acquire" && automaticRecoveryInhibition(lockFile);
if (operation !== "owner-recover" && ownerRecoveryInhibited(lockFile) && !automaticClaimPending) process.exit(4);

// Owner-approved policy: a lease left by an earlier machine session (or a
// copied workspace's foreign namespaces once its heartbeat is stale) whose
// recorded holders are gone is quarantined automatically. Returns true when
// the lease moved into .local/lock-recovery and acquisition may be retried.
function automaticForeignSessionRecovery() {
  let outcome;
  try {
    outcome = recoverForeignSessionLeaseAutomatically({ resource: lockResource, lockFile, staleHeartbeatMs });
  } catch (error) {
    console.error(`[serial-lock] automatic recovery of the earlier-session ${lockResource} lock failed: ` +
      `${error.message}; exclusion retained.`);
    return false;
  }
  if (!outcome) return false;
  const origin = outcome.foreignBoot
    ? `earlier machine session (recorded boot ${outcome.recordedBootId}, current boot ${outcome.currentBootId})`
    : "copied workspace in foreign namespaces with a stale heartbeat";
  const message = `[serial-lock] AUTO-CLEARED old ${lockResource} lock left by an ${origin}; ` +
    `recorded holder pids ${outcome.ownerPid}/${outcome.workerPid} are gone. ` +
    `Quarantined at ${outcome.quarantinePath} (record ${outcome.recoveryRecordPath}); ` +
    "the interrupted run is not counted as a validation pass.";
  console.error(message);
  return true;
}

if (automaticClaimPending) process.exit(automaticForeignSessionRecovery() ? 3 : 4);

if (operation === "acquire") try {
  const fd = openSync(lockFile, "wx", 0o600);
  try {
    writeSync(
      fd,
      `${ownerPid}\n${Date.now()}\n${priority}\n${ownerStartTicks}\n${expectedToken}\n\n\n@reserved-v1\n${lockResource}\n`,
    );
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  syncDirectory(dirname(lockFile));
  process.exit(0);
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}

if (operation === "release") {
  try {
    const lock = readLock();
    if (lock.token !== expectedToken) process.exit(5);
    if (Number(lock.lines[0]) !== ownerPid || lock.lines[3] !== ownerStartTicks) process.exit(5);
    if (!cleanupConfirmed(lock)) process.exit(4);
    preserveProof(lock);
    unlinkSync(lockFile);
    syncDirectory(dirname(lockFile));
    // Zero alone is insufficient: the caller must observe this exact guarded
    // release. Missing leases and interrupted helpers never produce a receipt.
    console.log(JSON.stringify({ operation: "released", token: lock.token,
      workerPid: lock.workerPid || null, statePath: lock.workerStatePath }));
    retainBoundedProofs(lock.token);
  } catch (error) {
    process.exit(error.code === "ENOENT" ? 6 : 4);
  }
  process.exit(0);
}

if (operation === "owner-recover") {
  try {
    const outcome = recoverOwnerAuthorizedLease({
      resource: lockResource,
      lockFile,
      queueDir,
      workspaceRoot,
      expectedLeaseSha256,
      expectedTokenSha256,
      expectedStateSha256,
      expectedOwnerPid: ownerPidText,
      expectedOwnerStartTicks: ownerStartTicks,
      expectedWorkerPid: workerPidText,
      expectedWorkerStartTicks: workerStartTicks,
      expectedWorkerStatePath: workerStatePath,
      recordedBootId,
      taskReference,
      reason: recoveryReason,
      environmentEvidence,
    });
    console.log(JSON.stringify(outcome));
    process.exit(["recovered", "already-recovered"].includes(outcome.status) ? 0 : 4);
  } catch (error) {
    console.error(`[serial-lock] owner recovery refused: ${error.message}`);
    process.exit(Number.isInteger(error.exitCode) ? error.exitCode : 4);
  }
}

if (operation === "dispatch" || operation === "dispatch-nested") {
  try {
    const lock = readLock();
    if (lock.token !== expectedToken || Number(lock.lines[0]) !== ownerPid ||
        lock.lines[3] !== ownerStartTicks || !lock.workerPid ||
        lock.workerStatePath !== join(proofDirectory(lockFile, expectedToken), "state.json")) process.exit(5);
    let path = lock.workerStatePath;
    if (operation === "dispatch-nested") {
      const registered = readPrivateJson(workerStatePath);
      if (registered.phase !== "registered" || registered.pid !== workerPid ||
          registered.startTicks !== workerStartTicks ||
          processStartTicks(workerPid) !== workerStartTicks) process.exit(4);
      path = workerStatePath;
    } else {
      // The guard/helper startup may exceed a tightly configured heartbeat.
      // Start its freshness interval at the actual outer dispatch boundary.
      // Nested dispatch must not renew an ancestor's lease/deadline.
      const now = new Date();
      utimesSync(lockFile, now, now);
    }
    writeFileSync(`${path}.go`, "", { flag: "wx", mode: 0o600 });
    process.exit(0);
  } catch { process.exit(4); }
}

if (operation === "attach" || operation === "attach-dispatch") {
  try {
    const lock = readLock();
    if (lock.token !== expectedToken) process.exit(5);
    if (!Number.isInteger(workerPid) || workerPid <= 0 || !workerStartTicks ||
        workerStatePath !== join(proofDirectory(lockFile, expectedToken), "state.json")) process.exit(2);
    const registered = readPrivateJson(workerStatePath);
    if (registered.version !== 1 || registered.proofVersion !== 1 ||
        registered.phase !== "registered" || registered.pid !== workerPid ||
        registered.startTicks !== workerStartTicks ||
        registered.ownerPid !== Number(lock.lines[0]) ||
        registered.ownerStartTicks !== lock.lines[3] ||
        registered.leaseFile !== lockFile || registered.leaseToken !== lock.token ||
        processStartTicks(workerPid) !== workerStartTicks) process.exit(4);
    const temporary = `${lockFile}.${expectedToken}.attach`;
    writeFileSync(
      temporary,
      `${lock.lines.slice(0, 5).join("\n")}\n${workerPid}\n${workerStartTicks}\n${workerStatePath}\n${lockResource}\n`,
      { flag: "wx", mode: 0o600 },
    );
    const fd = openSync(temporary, "r");
    try { fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, lockFile);
    syncDirectory(dirname(lockFile));
    if (operation === "attach-dispatch") {
      // Registration and go publication share one guard, avoiding a second
      // helper startup in the lease-freshness/handshake interval.
      const now = new Date();
      utimesSync(lockFile, now, now);
      writeFileSync(`${workerStatePath}.go`, "", { flag: "wx", mode: 0o600 });
    }
    process.exit(0);
  } catch {
    process.exit(5);
  }
}

if (operation === "heartbeat") {
  try {
    const { token: currentToken } = readLock();
    if (currentToken !== expectedToken) process.exit(5);
    const now = new Date();
    utimesSync(lockFile, now, now);
    process.exit(0);
  } catch {
    process.exit(5);
  }
}

try {
  const stat = statSync(lockFile);
  const lock = readLock();
  const [pidLine, acquiredLine, , startTicksLine] = lock.lines;
  const holderPid = Number(pidLine?.trim());
  const acquiredAt = Number(acquiredLine?.trim());
  const startTicks = startTicksLine?.trim() || null;
  const now = Date.now();
  let reason = null;

  if (Number.isInteger(holderPid) && holderPid > 0 && !holderIsAlive(holderPid, startTicks)) {
    reason = `held by dead or reused pid ${holderPid}`;
  } else if (now - stat.mtimeMs > staleHeartbeatMs) {
    reason = `heartbeat stale for ${Math.round((now - stat.mtimeMs) / 1000)}s (pid ${holderPid} presumed reused/gone)`;
  } else if (Number.isFinite(acquiredAt) && acquiredAt > 0 && now - acquiredAt > maxHoldMs) {
    const liveMaxHoldReason = `held for ${Math.round((now - acquiredAt) / 60000)} min by pid ${holderPid}, ` +
      `exceeding the ${Math.round(maxHoldMs / 60000)} min max-hold safety valve — holder appears hung`;
    console.error(
      `[serial-lock] WARNING: refusing to reclaim a live ${lockResource} lock: ${liveMaxHoldReason}; ` +
      "waiting for the original holder to release it",
    );
    process.exit(4);
  }

  if (!reason) process.exit(4);

  if (!cleanupConfirmed(lock)) {
    if (automaticForeignSessionRecovery()) process.exit(3);
    console.error(
      `[serial-lock] ERROR: refusing to reclaim ${lockResource} lock while owned work is alive or unknown`,
    );
    process.exit(4);
  }

  console.error(`[serial-lock] WARNING: forcibly reclaiming ${lockResource} lock: ${reason}`);
  console.log(`[serial-lock] reclaiming stale lock (${reason})`);
  preserveProof(lock);
  unlinkSync(lockFile);
  syncDirectory(dirname(lockFile));
  retainBoundedProofs(lock.token);
  process.exit(3);
} catch {
  process.exit(4);
}