// Cooperative owner recovery. All calls hold the canonical persistent flock.
// Authorization records intent; only the safety mechanism may permit release.
import { createHash } from "node:crypto";
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, readlinkSync, realpathSync, readdirSync,
  renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { evidenceTree, priorBootEvidenceFingerprint, recoverLease } from "./lease-recovery.mjs";
import { proofDirectory, readPrivateJson, syncDirectory } from "./worker-proof.mjs";
import { captureRecoveryEvidence, verifyRecoveryEvidence } from "./recovery-evidence.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hash = value => /^[a-f0-9]{64}$/.test(value ?? "");
const fail = (message, exitCode = 4) => {
  throw Object.assign(new Error(message), { exitCode });
};
const inhibitPath = file => `${file}.owner-recovery`;
function privateBytes(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 ||
        (stat.mode & 0o077) || stat.size > 65_536) fail("unsafe private recovery evidence");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}
function directory(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) ||
      realpathSync(path) !== path) fail("unsafe private recovery directory");
}
function publish(path, bytes) {
  // Atomic, durable, immutable publication. Interrupted candidates remain private.
  const temp = `${path}.${process.pid}.pending`;
  const fd = openSync(temp, "wx", 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, path);
  syncDirectory(dirname(path));
}
function immutable(path, value) {
  const bytes = Buffer.from(JSON.stringify(value) + "\n");
  if (bytes.length > 65_536) fail("recovery record exceeds bounded archive");
  try {
    if (!privateBytes(path).equals(bytes)) fail("conflicting recovery evidence; preserve and reconcile", 5);
    const fd = openSync(path, "r");
    try { fsyncSync(fd); } finally { closeSync(fd); }
    syncDirectory(dirname(path));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    publish(path, bytes);
  }
}
function optionalBytes(path) {
  try { return privateBytes(path); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

// Presence, unreadability and partial publication all deny. This is dispatch
// inhibition, NOT resource fencing and NOT evidence that earlier work stopped.
export function ownerRecoveryInhibited(lockFile) {
  try { lstatSync(inhibitPath(lockFile)); return true; }
  catch (error) { return error.code !== "ENOENT"; }
}

function recoveryEvidence(path, previousBoot) {
  try { return evidenceTree(path); }
  catch (error) {
    if (!previousBoot || !/^unbounded evidence(?: bytes)?$/.test(error.message)) throw error;
    return priorBootEvidenceFingerprint(path);
  }
}

function snapshot(file, token, previousBoot = false, store) {
  if (!token) return { absent: true };
  const path = proofDirectory(file, token);
  try { lstatSync(path); }
  catch (error) { if (error.code === "ENOENT") return { absent: true }; throw error; }
  return previousBoot ? recoveryEvidence(path, true) : captureRecoveryEvidence(path, store);
}

// The canonical validation lease supports every owner route. Package-results
// and codegen leases support only the owner-policy prior-boot quarantine:
// neither gains a same-boot supervisor stop/recovery contract.
const OWNER_RECOVERY_RESOURCES = new Set(["validation", "shared-test-results", "codegen"]);
const PRIOR_BOOT_ONLY_RESOURCES = new Set(["shared-test-results", "codegen"]);

function validateRequest(input) {
  if (typeof input.workspaceRoot !== "string" || !input.workspaceRoot ||
      resolve(input.workspaceRoot) !== input.workspaceRoot ||
      realpathSync(input.workspaceRoot) !== input.workspaceRoot ||
      !OWNER_RECOVERY_RESOURCES.has(input.resource) ||
      input.lockFile !== join(input.workspaceRoot, `.local/serial-${input.resource}.lock`) ||
      input.queueDir !== join(input.workspaceRoot, `.local/serial-lock-queues/${input.resource}`) ||
      !hash(input.expectedLeaseSha256) ||
      !/^#[1-9]\d*$/.test(input.taskReference ?? "") ||
      typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 2000 ||
      typeof input.environmentEvidence !== "string" || !input.environmentEvidence.trim() ||
      input.environmentEvidence.length > 2000) {
    fail("owner recovery requires canonical validation scope, exact lease hash, task reference and reason", 2);
  }
  if (realpathSync(dirname(input.lockFile)) !== dirname(input.lockFile)) fail("noncanonical lease directory", 2);
}
function bind(input, bytes) {
  if (sha(bytes) !== input.expectedLeaseSha256) fail("target lease changed", 5);
  const lines = bytes.toString("utf8").split("\n");
  // Additional legacy CLI bindings remain assertions when supplied, not
  // prerequisites for authorization or substitutes for safety evidence.
  const bindings = [
    [input.expectedTokenSha256, sha(lines[4] ?? "")],
    [input.expectedOwnerPid, lines[0]], [input.expectedOwnerStartTicks, lines[3]],
    [input.expectedWorkerPid, lines[5]], [input.expectedWorkerStartTicks, lines[6]],
    [input.expectedWorkerStatePath, lines[7]],
  ];
  for (const [expected, actual] of bindings) {
    if (expected !== undefined && expected !== "" && String(expected) !== String(actual)) {
      fail("reviewed lease incarnation changed", 5);
    }
  }
  const statePath = lines[4] ? join(proofDirectory(input.lockFile, lines[4]), "state.json") : null;
  if (input.expectedStateSha256) {
    const state = statePath ? optionalBytes(statePath) : null;
    if ((state ? sha(state) : "absent") !== input.expectedStateSha256) fail("reviewed worker evidence changed", 5);
  }
  return { lines, statePath, token: lines[4] ?? "" };
}
function event(root, phase, detail) {
  const names = readdirSync(root).filter(name => /^\d{6}\.json$/.test(name)).sort();
  const value = { phase, detail, validationPass: false };
  // A retry is reconciliation of one request, not a new action authorization.
  // Re-sync an identical retained transition rather than exhausting the journal
  // with polling records or replaying an already requested stop.
  for (const name of names) {
    if (privateBytes(join(root, name)).toString() === JSON.stringify(value) + "\n") {
      immutable(join(root, name), value);
      return;
    }
  }
  if (names.length >= 128) fail("recovery event bound reached; preserve evidence");
  const name = String(names.length + 1).padStart(6, "0") + ".json";
  immutable(join(root, name), value);
}
function exact(input, original) {
  if (!privateBytes(input.lockFile).equals(original)) fail("target lease changed before recovery action", 5);
}
function finishInhibition(file, leaseSha256, recordDir) {
  const path = inhibitPath(file), bytes = optionalBytes(path);
  if (!bytes) return;
  const record = JSON.parse(bytes);
  if (record.version !== 2 || record.leaseSha256 !== leaseSha256 || record.recordDir !== recordDir) {
    fail("another recovery owns inhibition", 5);
  }
  try {
    unlinkSync(path);
    syncDirectory(dirname(file));
  } catch (error) {
    // A caught durability error must not advertise an open resource. The
    // persistent guard excludes successors throughout restoration.
    immutable(path, record);
    throw error;
  }
}

function requestCooperativeStop(input, lease, original, recordDir) {
  // Only the ORIGINAL currently enrolled supervisor can produce new ECHILD
  // proof. Never infer remote, prior-namespace or detached ownership by search.
  if (!lease.statePath || lease.lines[7] !== lease.statePath) return false;
  let state;
  try {
    directory(dirname(lease.statePath));
    directory(dirname(dirname(lease.statePath)));
    state = readPrivateJson(lease.statePath);
  } catch { return false; }
  if (state.version !== 1 || state.proofVersion !== 1 ||
      state.leaseFile !== input.lockFile || state.leaseToken !== lease.token ||
      String(state.pid) !== lease.lines[5] || state.startTicks !== lease.lines[6] ||
      String(state.ownerPid) !== lease.lines[0] || state.ownerStartTicks !== lease.lines[3] ||
      state.bootId !== readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() ||
      state.pidNamespace !== readlinkSync("/proc/self/ns/pid") ||
      state.mountNamespace !== readlinkSync("/proc/self/ns/mnt") ||
      !["registered", "running", "cleaning"].includes(state.phase)) return false;
  try {
    const raw = readFileSync(`/proc/${state.pid}/stat`, "utf8");
    const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
    if (fields[0] === "Z" || fields[19] !== state.startTicks) return false;
  } catch { return false; }
  // No signal is sent, even to an apparently matching PID. The incumbent
  // supervisor consumes this incarnation-bound request at its own boundary.
  const stopPath = `${lease.statePath}.owner-stop`;
  const alreadyRequested = optionalBytes(stopPath);
  if (!alreadyRequested) event(recordDir, "stop-intent", { mechanism: "original-enrolled-supervisor" });
  exact(input, original);
  immutable(stopPath, {
    version: 1, leaseFile: input.lockFile, leaseToken: lease.token,
    pid: state.pid, startTicks: state.startTicks,
    ownerPid: state.ownerPid, ownerStartTicks: state.ownerStartTicks,
    bootId: state.bootId, pidNamespace: state.pidNamespace, mountNamespace: state.mountNamespace,
  });
  if (!alreadyRequested) event(recordDir, "stop-requested", { completeTerminationConfirmed: false });
  return true;
}

function pidAbsent(pid) {
  try { lstatSync(`/proc/${pid}`); return false; }
  catch (error) {
    if (error.code === "ENOENT" || error.code === "ESRCH") return true;
    throw error;
  }
}

// Previous holders are gone when their PID is absent. Automatic recovery from
// a foreign session also accepts a present PID with a different start tick:
// that number now names an unrelated process, never the recorded holder.
function recordedProcessGone(pid, startTicks, automatic) {
  if (pidAbsent(pid)) return true;
  if (!automatic) return false;
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
    return fields[19] !== startTicks;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ESRCH") return true;
    throw error;
  }
}

// Owner policy: a lease from an earlier machine session (different boot id)
// whose recorded owner and worker are gone is quiescent. Automatic recovery
// also treats a same-boot lease recorded in foreign PID/mount namespaces (a
// copied task workspace) as foreign, but only once its heartbeat is stale.
function priorBootState(input, lease, policy = {}) {
  if (!lease.statePath || lease.lines[7] !== lease.statePath) return null;
  let state;
  try { state = readPrivateJson(lease.statePath); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  const currentBootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  if (typeof state.bootId !== "string" || !state.bootId) return null;
  const foreignBoot = state.bootId !== currentBootId;
  const foreignNamespace = typeof state.pidNamespace === "string" && state.pidNamespace &&
    typeof state.mountNamespace === "string" && state.mountNamespace &&
    (state.pidNamespace !== readlinkSync("/proc/self/ns/pid") ||
     state.mountNamespace !== readlinkSync("/proc/self/ns/mnt"));
  if (!foreignBoot && !(policy.automatic && policy.heartbeatStale && foreignNamespace)) return null;
  const validCode = ["registered", "running"].includes(state.phase) ? state.code === null :
    Number.isSafeInteger(state.code) && state.code >= 0 && state.code <= 255;
  if (state.version !== 1 || state.proofVersion !== 1 ||
      !Number.isSafeInteger(state.pid) || state.pid <= 0 ||
      !Number.isSafeInteger(state.ownerPid) || state.ownerPid <= 0 ||
      !/^\d+$/.test(state.startTicks ?? "") || !/^\d+$/.test(state.ownerStartTicks ?? "") ||
      state.leaseFile !== input.lockFile || state.leaseToken !== lease.token ||
      String(state.pid) !== lease.lines[5] || state.startTicks !== lease.lines[6] ||
      String(state.ownerPid) !== lease.lines[0] || state.ownerStartTicks !== lease.lines[3] ||
      !/^\d+$/.test(lease.lines[1] ?? "") || !/^\d+$/.test(lease.lines[2] ?? "") ||
      !lease.token || (lease.lines[8] && lease.lines[8] !== input.resource) ||
      lease.lines.slice(9).some(line => line !== "") ||
      !["registered", "running", "cleaning", "uncertain", "finished"].includes(state.phase) ||
      !validCode ||
      // owned-worker.py records `reaped` only on the finished state; earlier
      // phases omit it. Accept that real producer shape, never a contradiction.
      (state.phase === "finished" ? state.reaped !== true :
        state.reaped !== undefined && state.reaped !== false)) {
    return null; // Corrupt/legacy identity cannot enter this recovery exception.
  }
  if (!recordedProcessGone(state.ownerPid, state.ownerStartTicks, policy.automatic) ||
      !recordedProcessGone(state.pid, state.startTicks, policy.automatic)) {
    if (policy.automatic) return null;
    fail("recorded owner or worker PID is still present");
  }
  if (input.recordedBootId && input.recordedBootId !== state.bootId) fail("reviewed boot identity changed", 5);
  return { state, currentBootId, foreignBoot, foreignNamespace: Boolean(foreignNamespace) };
}

function quarantinePriorBoot(input, lease, original, recordDir, proof, policy = {}) {
  const root = join(input.workspaceRoot, ".local/lock-recovery");
  try { mkdirSync(root, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  directory(root);
  const pointer = join(recordDir, "quarantine.json");
  let planned = optionalBytes(pointer);
  if (!planned) {
    const path = join(root, new Date().toISOString().replaceAll(":", "-"));
    mkdirSync(path, { mode: 0o700 });
    syncDirectory(root);
    immutable(pointer, { path, leaseSha256: input.expectedLeaseSha256 });
    planned = privateBytes(pointer);
  }
  const destination = JSON.parse(planned).path;
  if (dirname(destination) !== root) fail("invalid quarantine destination");
  directory(destination);
  const workers = `${input.lockFile}.workers`;
  directory(workers);
  // The workers directory accumulates finished proof directories from every
  // earlier lease on this resource, so a bounded whole-tree snapshot can never
  // succeed on a long-lived workspace. Bind change detection to this lease's
  // own bounded proof tree plus the exact sibling listing; all siblings still
  // move into the same private quarantine unchanged.
  const workersEvidence = () => JSON.stringify({
    lease: recoveryEvidence(dirname(lease.statePath), true),
    entries: readdirSync(workers).sort(),
  });
  const tree = workersEvidence();
  const inhibition = privateBytes(inhibitPath(input.lockFile));
  const inhibitionRecord = JSON.parse(inhibition);
  if (inhibitionRecord.recordDir !== recordDir ||
      inhibitionRecord.leaseSha256 !== input.expectedLeaseSha256) fail("quarantine inhibition changed", 5);
  const record = {
    version: 1, operation: policy.automatic ? "automatic-foreign-session-quarantine" : "prior-boot-quarantine",
    status: "recovered", automatic: Boolean(policy.automatic),
    leaseFile: input.lockFile, leaseSha256: input.expectedLeaseSha256,
    recordedBootId: proof.state.bootId, currentBootId: proof.currentBootId,
    ownerPid: proof.state.ownerPid, workerPid: proof.state.pid,
    reason: input.reason, taskReference: input.taskReference,
    recordedPidNamespace: proof.state.pidNamespace ?? null,
    foreignBoot: proof.foreignBoot, foreignNamespace: proof.foreignNamespace,
    proof: proof.foreignBoot ? "previous-boot-and-recorded-pids-absent" :
      "foreign-namespace-stale-heartbeat-and-recorded-pids-absent",
    workerCleanupConfirmed: true, terminationProofRequired: false,
    validationPass: false,
  };
  const moved = [];
  let receiptPublished = false;
  try {
    exact(input, original);
    if (!priorBootState(input, lease, policy) ||
        workersEvidence() !== tree ||
        !privateBytes(inhibitPath(input.lockFile)).equals(inhibition)) fail("quarantine evidence changed", 5);
    // Waiters are not the prior holder's work. Preserve them untouched; the
    // persistent guard and inhibition exclude their dispatch during this move.
    // Keep inhibition until the lease and all worker evidence have moved.
    const move = (source, name) => {
      const target = join(destination, name);
      try { lstatSync(target); fail("quarantine destination already contains evidence", 5); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      renameSync(source, target);
      moved.push([source, target]);
      syncDirectory(dirname(source));
      syncDirectory(destination);
    };
    move(workers, "workers");
    move(input.lockFile, "lease");
    if (policy.automatic) {
      // Automatic claims publish the receipt while inhibition still excludes
      // dispatch, so an interruption before the final rename can be finalized
      // from complete evidence by the next queued acquisition.
      immutable(join(destination, "recovery.json"), record);
      receiptPublished = true;
      move(inhibitPath(input.lockFile), "inhibition");
    } else {
      move(inhibitPath(input.lockFile), "inhibition");
      immutable(join(destination, "recovery.json"), record);
    }
  } catch (error) {
    // Restore exclusion on caught publication/rename errors; never overwrite a
    // replacement. A crash retains the private planned destination for inspection.
    if (receiptPublished && moved.length < 3) {
      try { unlinkSync(join(destination, "recovery.json")); syncDirectory(destination); }
      catch (rollbackError) {
        fail(`${error.message}; quarantine rollback unconfirmed: ${rollbackError.message}`);
      }
    }
    for (const [source, target] of moved.reverse()) {
      try {
        try { lstatSync(source); fail("replacement prevents quarantine rollback", 5); }
        catch (missing) { if (missing.code !== "ENOENT") throw missing; }
        renameSync(target, source);
        syncDirectory(dirname(source));
        syncDirectory(destination);
      } catch (rollbackError) {
        fail(`${error.message}; quarantine rollback unconfirmed: ${rollbackError.message}`);
      }
    }
    throw error;
  }
  return { operation: "owner-authorized-stale-lease-recovery", status: "recovered",
    validationPass: false, workerCleanupConfirmed: true,
    recoveryRecordPath: join(destination, "recovery.json"), quarantinePath: destination };
}

function recoverClaim(input) {
  const { lockFile } = input;
  const recoveryRoot = `${lockFile}.recoveries`;
  try { mkdirSync(recoveryRoot, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  directory(recoveryRoot);
  const recordDir = join(recoveryRoot, `owner-v2-${input.expectedLeaseSha256}`);
  // No deletion/reuse of historical owner-v1 records or ordinary release intents.
  try { mkdirSync(recordDir, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  directory(recordDir);
  syncDirectory(recoveryRoot);
  const originalPath = join(recordDir, "request.json");
  const saved = optionalBytes(originalPath);
  const live = optionalBytes(lockFile);
  const original = saved ? Buffer.from(JSON.parse(saved).originalLease, "base64") : live;
  if (!original) fail("target lease absent without a matching owner recovery record", 5);
  const lease = bind({ ...input,
    // Worker state may legitimately advance after a durable claim.
    expectedStateSha256: saved ? undefined : input.expectedStateSha256,
  }, original);
  if (live && !live.equals(original)) fail("replacement lease remains protected", 5);
  // Prior-boot-only resources must qualify before any request or claim is
  // published, so an ineligible lease never gains owner-recovery inhibition.
  if (live && PRIOR_BOOT_ONLY_RESOURCES.has(input.resource) && !priorBootState(input, lease)) {
    fail(`${input.resource} owner recovery supports only a previous-boot lease with absent recorded PIDs`, 4);
  }
  const request = {
    version: 2, kind: "owner-authorized-lease-recovery",
    authorization: { taskReference: input.taskReference, reason: input.reason,
      environmentEvidence: input.environmentEvidence },
    reviewedBootId: input.recordedBootId || null,
    leaseFile: lockFile, resource: input.resource, leaseSha256: input.expectedLeaseSha256,
    originalLease: original.toString("base64"), validationPass: false,
  };
  if (saved) {
    const old = JSON.parse(saved);
    const { originalWorkerEvidence, ...oldRequest } = old;
    if (JSON.stringify(oldRequest) !== JSON.stringify(request)) fail("authorization differs from retained request", 5);
    if (originalWorkerEvidence?.format === "recovery-evidence-v1") {
      verifyRecoveryEvidence(originalWorkerEvidence, join(recordDir, "evidence"));
    }
  } else {
    exact(input, original);
    immutable(originalPath, { ...request,
      originalWorkerEvidence: snapshot(lockFile, lease.token, Boolean(priorBootState(input, lease)),
        join(recordDir, "evidence")) });
  }
  const recoveryRequest = {
    version: 1, leaseFile: lockFile, resource: input.resource,
    leaseSha256: input.expectedLeaseSha256, token: lease.token,
    reason: input.reason, authorization: `Owner instruction ${input.taskReference}: ${input.environmentEvidence}`,
  };
  const ordinaryRequest = join(recordDir, "safety-request.json");
  immutable(ordinaryRequest, recoveryRequest);
  if (!live) {
    const pointer = optionalBytes(join(recordDir, "quarantine.json"));
    if (pointer) {
      const path = JSON.parse(pointer).path;
      if (dirname(path) !== join(input.workspaceRoot, ".local/lock-recovery")) fail("invalid quarantine path");
      directory(path);
      const record = JSON.parse(privateBytes(join(path, "recovery.json")));
      if (record.status !== "recovered" || record.validationPass !== false ||
          record.leaseSha256 !== input.expectedLeaseSha256 ||
          !privateBytes(join(path, "lease")).equals(original)) fail("quarantine receipt conflicts");
      return { operation: "owner-authorized-stale-lease-recovery", status: "already-recovered",
        validationPass: false, workerCleanupConfirmed: true,
        recoveryRecordPath: join(path, "recovery.json"), quarantinePath: path };
    }
    if (PRIOR_BOOT_ONLY_RESOURCES.has(input.resource)) {
      fail(`${input.resource} owner recovery supports only prior-boot quarantine receipts`, 4);
    }
    // A crash between exact unlink and receipt is reconciled only using the
    // ordinary verifier's durable safety intent, never a historical unsafe v1.
    const result = recoverLease(lockFile, input.resource, ordinaryRequest);
    immutable(join(recordDir, "released.json"), { operation: "released", validationPass: false,
      safetyRecordPath: result.recordPath, workerCleanupConfirmed: true });
    finishInhibition(lockFile, input.expectedLeaseSha256, recordDir);
    return { operation: "owner-authorized-stale-lease-recovery", status: "already-recovered",
      validationPass: false, workerCleanupConfirmed: true, recoveryRecordPath: originalPath };
  }
  // Persist inhibition before any action. An uncertain publication still
  // leaves the original exclusion and can never authorize dispatch/release.
  immutable(inhibitPath(lockFile), { version: 2, leaseSha256: input.expectedLeaseSha256, recordDir });
  exact(input, original);
  event(recordDir, "claimed", { dispatchInhibited: true });
  const previousBoot = priorBootState(input, lease);
  if (previousBoot) return quarantinePriorBoot(input, lease, original, recordDir, previousBoot);
  if (PRIOR_BOOT_ONLY_RESOURCES.has(input.resource)) {
    // Retained claim whose lease no longer qualifies: keep exclusion.
    fail(`${input.resource} lease no longer qualifies for prior-boot quarantine; exclusion retained`, 4);
  }
  try {
    // Safety is checked by the same verifier and guarded release as ordinary
    // recovery. This also validates all nested publishers and retained artifacts.
    const result = recoverLease(lockFile, input.resource, ordinaryRequest);
    immutable(join(recordDir, "released.json"), { operation: "released", validationPass: false,
      safetyRecordPath: result.recordPath, workerCleanupConfirmed: true });
    finishInhibition(lockFile, input.expectedLeaseSha256, recordDir);
    return { operation: "owner-authorized-stale-lease-recovery", status: "recovered",
      validationPass: false, workerCleanupConfirmed: true, recoveryRecordPath: originalPath };
  } catch (error) {
    // Never interpret a possibly committed unlink as a failed safety check.
    // Inhibition stays until the exact absent-target retry reconciles the intent.
    if (!optionalBytes(lockFile)) throw error;
    event(recordDir, "safety-unconfirmed", { error: error.message });
    let stopRequested = false;
    try { stopRequested = requestCooperativeStop(input, lease, original, recordDir); }
    catch (actionError) {
      event(recordDir, "action-failed", { error: actionError.message });
      throw actionError;
    }
    event(recordDir, "retained", {
      stopRequested, capability: "complete-workload-termination-or-resource-boundary-fencing",
      hostTerminationBoundary: "unavailable", effectiveResourceFence: "unavailable",
    });
    return { operation: "owner-authorized-stale-lease-recovery",
      status: stopRequested ? "cleanup-pending" : "capability-denied",
      capability: "complete-workload-termination-or-resource-boundary-fencing",
      detail: "No verified complete original-supervisor proof or supported exact-workload host termination/resource fence",
      dispatchInhibited: true, workerCleanupConfirmed: false, validationPass: false,
      recoveryRecordPath: originalPath };
  }
}

const AUTOMATIC_RECORD_PREFIX = "auto-v1-";

function automaticClaim(lockFile) {
  try {
    const record = JSON.parse(privateBytes(inhibitPath(lockFile)));
    if (record.version !== 2 || typeof record.recordDir !== "string" || !hash(record.leaseSha256) ||
        dirname(record.recordDir) !== `${lockFile}.recoveries` ||
        record.recordDir.slice(dirname(record.recordDir).length + 1) !==
          `${AUTOMATIC_RECORD_PREFIX}${record.leaseSha256}`) return null;
    return record;
  } catch { return null; }
}

// True only for a readable inhibition published by automatic foreign-session
// recovery. Owner claims, unreadable and partial records remain owner-only.
export function automaticRecoveryInhibition(lockFile) {
  return automaticClaim(lockFile) !== null;
}

function pathPresent(path) {
  try { lstatSync(path); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

// A helper interrupted between quarantine renames leaves the automatic
// inhibition active with the workers directory and/or lease already moved.
// Under the persistent guard, restore the exact retained evidence to its
// source paths so the complete eligibility checks run again from scratch.
// Anything that does not match the retained request keeps exclusion.
function restoreInterruptedAutomaticQuarantine(lockFile, workspaceRoot, claim) {
  directory(claim.recordDir);
  const request = JSON.parse(privateBytes(join(claim.recordDir, "request.json")));
  const original = Buffer.from(request.originalLease ?? "", "base64");
  if (request.kind !== "automatic-foreign-session-lease-recovery" || request.leaseFile !== lockFile ||
      request.leaseSha256 !== claim.leaseSha256 || sha(original) !== claim.leaseSha256) {
    fail("automatic claim conflicts with its retained request", 5);
  }
  const pointer = optionalBytes(join(claim.recordDir, "quarantine.json"));
  if (!pointer) return; // No rename was planned, so nothing moved.
  const planned = JSON.parse(pointer);
  const destination = planned.path;
  if (planned.leaseSha256 !== claim.leaseSha256 ||
      dirname(destination) !== join(workspaceRoot, ".local/lock-recovery")) fail("invalid quarantine destination", 5);
  directory(destination);
  if (pathPresent(join(destination, "inhibition"))) {
    fail("automatic quarantine receipt conflicts with active inhibition", 5);
  }
  const live = optionalBytes(lockFile);
  const receipt = optionalBytes(join(destination, "recovery.json"));
  if (receipt) {
    // Interrupted after the complete receipt but before the inhibition moved:
    // finalize by moving the exact claim into the quarantine; nothing returns.
    const record = JSON.parse(receipt);
    const movedLease = optionalBytes(join(destination, "lease"));
    if (live || !movedLease?.equals(original) || record.status !== "recovered" ||
        record.automatic !== true || record.validationPass !== false ||
        record.leaseSha256 !== claim.leaseSha256 || record.leaseFile !== lockFile) {
      fail("automatic quarantine receipt conflicts with active inhibition", 5);
    }
    directory(join(destination, "workers"));
    renameSync(inhibitPath(lockFile), join(destination, "inhibition"));
    syncDirectory(dirname(lockFile));
    syncDirectory(destination);
    event(claim.recordDir, "interrupted-quarantine-finalized", { automatic: true });
    return { operation: "automatic-foreign-session-lease-recovery", status: "recovered",
      validationPass: false, workerCleanupConfirmed: true,
      recoveryRecordPath: join(destination, "recovery.json"), quarantinePath: destination,
      recordedBootId: record.recordedBootId, currentBootId: record.currentBootId,
      foreignBoot: record.foreignBoot, ownerPid: record.ownerPid, workerPid: record.workerPid };
  }
  const movedLease = optionalBytes(join(destination, "lease"));
  if (live && movedLease) fail("interrupted automatic quarantine has duplicate leases", 5);
  if (!(live ?? movedLease)?.equals(original)) fail("interrupted automatic quarantine lease changed", 5);
  let restored = false;
  for (const [source, target] of [[`${lockFile}.workers`, join(destination, "workers")],
    [lockFile, join(destination, "lease")]]) {
    if (!pathPresent(target)) continue;
    if (pathPresent(source)) fail("interrupted automatic quarantine has duplicate evidence", 5);
    renameSync(target, source);
    syncDirectory(dirname(source));
    syncDirectory(destination);
    restored = true;
  }
  if (restored) event(claim.recordDir, "interrupted-quarantine-restored", { automatic: true });
  return null;
}

// Owner-approved automatic policy: a canonical validation, shared-test-results
// or codegen lease recorded under another machine session (different boot id,
// or foreign namespaces with a stale heartbeat) whose recorded holder processes
// are gone moves into the private .local/lock-recovery quarantine without a
// manual command. Returns null when the lease does not qualify; current-session
// and live-holder leases never qualify. Caller holds the persistent guard.
export function recoverForeignSessionLeaseAutomatically({ resource, lockFile, staleHeartbeatMs }) {
  if (!OWNER_RECOVERY_RESOURCES.has(resource)) return null;
  const workspaceRoot = dirname(dirname(lockFile));
  if (lockFile !== join(workspaceRoot, `.local/serial-${resource}.lock`)) return null;
  try {
    if (realpathSync(workspaceRoot) !== workspaceRoot ||
        realpathSync(dirname(lockFile)) !== dirname(lockFile)) return null;
  } catch { return null; }
  const claim = automaticClaim(lockFile);
  if (claim) {
    const finalized = restoreInterruptedAutomaticQuarantine(lockFile, workspaceRoot, claim);
    if (finalized) return finalized;
  }
  let original;
  try { original = privateBytes(lockFile); } catch { return null; }
  const leaseSha256 = sha(original);
  const recoveryRoot = `${lockFile}.recoveries`;
  const recordDir = join(recoveryRoot, `${AUTOMATIC_RECORD_PREFIX}${leaseSha256}`);
  if (claim && claim.leaseSha256 !== leaseSha256) fail("another recovery owns inhibition", 5);
  // Rename preserves mtime, so a restored lease keeps its heartbeat age.
  const heartbeatStale = Date.now() - lstatSync(lockFile).mtimeMs > staleHeartbeatMs;
  const input = {
    resource, lockFile, workspaceRoot,
    queueDir: join(workspaceRoot, `.local/serial-lock-queues/${resource}`),
    expectedLeaseSha256: leaseSha256, taskReference: "automatic",
    reason: "Automatic recovery of a lease left by an earlier machine session whose recorded holder processes are gone.",
    environmentEvidence: "Owner-approved automatic foreign-session policy.",
  };
  const policy = { automatic: true, heartbeatStale };
  const lease = bind(input, original);
  let proof = null;
  try { proof = priorBootState(input, lease, policy); } catch { proof = null; }
  if (!proof) {
    // The intact original lease keeps ordinary exclusion; never leave an
    // automatic claim behind for a lease that no longer qualifies.
    if (claim) {
      event(recordDir, "automatic-recovery-refused", { error: "lease no longer qualifies" });
      finishInhibition(lockFile, leaseSha256, recordDir);
    }
    return null;
  }
  try { mkdirSync(recoveryRoot, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  directory(recoveryRoot);
  try { mkdirSync(recordDir, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  directory(recordDir);
  syncDirectory(recoveryRoot);
  immutable(join(recordDir, "request.json"), {
    version: 1, kind: "automatic-foreign-session-lease-recovery",
    leaseFile: lockFile, resource, leaseSha256,
    recordedBootId: proof.state.bootId,
    recordedPidNamespace: proof.state.pidNamespace ?? null,
    originalLease: original.toString("base64"), validationPass: false,
  });
  if (!claim) {
    if (optionalBytes(inhibitPath(lockFile))) fail("another recovery owns inhibition", 5);
    immutable(inhibitPath(lockFile), { version: 2, leaseSha256, recordDir });
  }
  exact(input, original);
  event(recordDir, "claimed", { dispatchInhibited: true, automatic: true });
  try {
    const outcome = quarantinePriorBoot(input, lease, original, recordDir, proof, policy);
    return { ...outcome, operation: "automatic-foreign-session-lease-recovery",
      recordedBootId: proof.state.bootId, currentBootId: proof.currentBootId,
      foreignBoot: proof.foreignBoot, ownerPid: proof.state.ownerPid, workerPid: proof.state.pid };
  } catch (error) {
    // A failed rollback keeps inhibition: dispatch must stay excluded.
    if (/rollback unconfirmed/.test(error.message)) throw error;
    // Rollback restored the original lease; drop only this automatic claim so
    // the lease keeps ordinary exclusion semantics.
    const live = optionalBytes(lockFile);
    if (live && live.equals(original)) finishInhibition(lockFile, leaseSha256, recordDir);
    event(recordDir, "automatic-recovery-refused", { error: error.message });
    return null;
  }
}

export function recoverOwnerAuthorizedLease(input) {
  validateRequest(input);
  try { return recoverClaim(input); }
  catch (error) {
    // Even a changed target is a privately recorded rejected request, not a
    // reason to overwrite its replacement or discard the reviewed evidence.
    // Failed audit storage remains an explicit unknown, never release authority.
    try {
      const root = `${input.lockFile}.recoveries`;
      directory(root);
      const path = join(root, `owner-v2-${input.expectedLeaseSha256}`);
      directory(path);
      const observed = optionalBytes(input.lockFile);
      const record = { phase: "request-failed", authorization: {
        taskReference: input.taskReference, reason: input.reason,
        environmentEvidence: input.environmentEvidence,
      }, expectedLeaseSha256: input.expectedLeaseSha256,
      observedLease: observed?.toString("base64") ?? null,
      error: error.message, validationPass: false };
      immutable(join(path, `failure-${sha(JSON.stringify(record))}.json`), record);
    } catch (storageError) {
      fail(`${error.message}; recovery outcome storage unconfirmed: ${storageError.message}`);
    }
    throw error;
  }
}
