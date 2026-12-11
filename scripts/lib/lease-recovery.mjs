// Explicit cooperative recovery. No cross-boot/environment attestation exists.
import { createHash } from "node:crypto";
import {
  constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, readlinkSync, realpathSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { finalizedProof, proofDirectory, readPrivateJson,
  syncDirectory, workerTerminated } from "./worker-proof.mjs";
import { captureRecoveryEvidence, evidenceBudget, verifyRecoveryEvidence } from "./recovery-evidence.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function privateDirectory(path, nested = false) {
  const entry = lstatSync(path);
  if (!entry.isDirectory() || entry.uid !== process.getuid() ||
      (entry.mode & (nested ? 0o022 : 0o077)) || realpathSync(path) !== path) {
    throw new Error("unsafe evidence directory");
  }
}

function privateBytes(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const entry = fstatSync(fd);
    if (!entry.isFile() || entry.nlink !== 1 || entry.uid !== process.getuid() ||
        (entry.mode & 0o077) || entry.size > 65_536) throw new Error("unsafe evidence file");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

const identityKeys = ["version", "proofVersion", "pid", "startTicks", "bootId",
  "ownerPid", "ownerStartTicks", "leaseFile", "leaseToken",
  "pidNamespace", "mountNamespace"];

function originalReaping(statePath, expected) {
  // This is the ORIGINAL publisher's ECHILD record, not a replacement
  // supervisor's process search. Never construct or repair this document.
  const reaped = readPrivateJson(join(dirname(statePath), "reaped.json"));
  if (reaped.version !== 1 || reaped.proofVersion !== 1 ||
      reaped.phase !== "reaped" || reaped.reaped !== true ||
      !Number.isSafeInteger(reaped.code) || reaped.code < 0 || reaped.code > 255 ||
      !Number.isSafeInteger(reaped.pid) || reaped.pid <= 0 ||
      !Number.isSafeInteger(reaped.ownerPid) || reaped.ownerPid <= 0 ||
      !/^\d+$/.test(reaped.startTicks ?? "") || !/^\d+$/.test(reaped.ownerStartTicks ?? "") ||
      reaped.bootId !== readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() ||
      reaped.pidNamespace !== readlinkSync("/proc/self/ns/pid") ||
      reaped.mountNamespace !== readlinkSync("/proc/self/ns/mnt") ||
      Object.entries(expected).some(([key, value]) => reaped[key] !== value)) {
    throw new Error("original current-environment reaping evidence unavailable");
  }
  try {
    const state = readPrivateJson(statePath);
    const validCode = ["registered", "running"].includes(state.phase) ? state.code === null :
      Number.isSafeInteger(state.code) && state.code >= 0 && state.code <= 255;
    if (identityKeys.some((key) => state[key] !== reaped[key]) ||
        !validCode ||
        !["registered", "running", "cleaning", "uncertain", "finished"].includes(state.phase) ||
        (state.phase === "finished" && (state.reaped !== true || state.code !== reaped.code))) {
      throw new Error("conflicting original state and reaping evidence");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    // Reaping was durable before terminal-state publication. Preserve the
    // absent state as absent; do not recreate original-supervisor evidence.
  }
  return reaped;
}

function readEvidenceTree(directory, fingerprintOnly) {
  const files = {}, directories = [];
  const fingerprint = createHash("sha256");
  // A full standard run retains hundreds of nested proof files. Prior-boot
  // quarantine moves the originals intact, so a compact content commitment
  // avoids embedding an oversized base64 tree in its bounded request record.
  const maxEntries = fingerprintOnly ? 4096 : 128;
  const maxBytes = fingerprintOnly ? 4 * 1024 * 1024 : 40_000;
  let count = 0, bytes = 0;
  function visit(path, relative = "", depth = 0) {
    if (depth > 16 || ++count > maxEntries) throw new Error("unbounded evidence");
    // Historical nested containers may be 0755 inside a private proof root.
    // They must remain canonical, same-UID and not writable by other users.
    privateDirectory(path, depth > 0);
    if (fingerprintOnly) fingerprint.update(JSON.stringify(["directory", relative]) + "\n");
    else directories.push(relative);
    for (const name of readdirSync(path).sort()) {
      const child = join(path, name), key = relative ? `${relative}/${name}` : name;
      const entry = lstatSync(child);
      if (entry.isDirectory()) visit(child, key, depth + 1);
      else {
        if (++count > maxEntries) throw new Error("unbounded evidence");
        const content = privateBytes(child);
        bytes += content.length;
        if (bytes > maxBytes) throw new Error("unbounded evidence bytes");
        if (fingerprintOnly) fingerprint.update(JSON.stringify(["file", key, digest(content)]) + "\n");
        else files[key] = content.toString("base64");
        const fd = openSync(child, constants.O_RDONLY | constants.O_NOFOLLOW);
        try { fsyncSync(fd); } finally { closeSync(fd); }
      }
    }
    syncDirectory(path);
  }
  visit(directory);
  syncDirectory(dirname(directory));
  return fingerprintOnly
    ? { format: "sha256-tree-v1", sha256: fingerprint.digest("hex"), entries: count, bytes }
    : { files, directories };
}

export function evidenceTree(directory, { fingerprintOnly = false } = {}) {
  return readEvidenceTree(directory, fingerprintOnly);
}

// Only the already validated prior-boot quarantine path uses this larger,
// finite profile. Same-boot termination proof and legacy snapshots are unchanged.
export function priorBootEvidenceFingerprint(directory) {
  return readEvidenceTree(directory, true);
}

function nestedEvidence(statePath, seen = new Set(), capture = evidenceTree) {
  if (seen.has(statePath) || seen.size >= 32) throw new Error("cyclic or unbounded nested proof");
  seen.add(statePath);
  const children = `${statePath}.children`;
  let names;
  try { privateDirectory(children); names = readdirSync(children).sort(); }
  catch (error) { if (error.code === "ENOENT") return {}; throw error; }
  const evidence = {};
  if (names.length > 32) throw new Error("unbounded nested enrollment");
  for (const name of names) {
    if (!name.endsWith(".json")) throw new Error("incomplete nested enrollment");
    const record = readPrivateJson(join(children, name));
    if (typeof record.state !== "string") throw new Error("incomplete nested identity");
    const expected = Object.fromEntries(identityKeys.map((key) => [key, record[key]]));
    const proof = originalReaping(record.state, expected);
    if (!finalizedProof(record.state, expected) || !workerTerminated(proof.pid, proof.startTicks)) {
      throw new Error("nested finalization unconfirmed");
    }
    const directory = dirname(record.state);
    privateDirectory(dirname(directory), true);
    evidence[record.state] = {
      ...capture(directory), children: nestedEvidence(record.state, seen, capture),
    };
  }
  return evidence;
}

export function recoverLease(lockFile, resource, requestPath) {
  const request = readPrivateJson(requestPath);
  if (request.version !== 1 || request.leaseFile !== lockFile ||
      request.resource !== resource || !/^[a-f0-9]{64}$/.test(request.leaseSha256 ?? "") ||
      typeof request.token !== "string" || !request.token ||
      typeof request.reason !== "string" || !request.reason.trim() || request.reason.length > 2000 ||
      typeof request.authorization !== "string" || !request.authorization.trim() ||
      request.authorization.length > 2000) throw new Error("invalid exact-scope recovery request");
  // Authorization is the operator's recorded instruction reference, not a
  // native-approval verifier. A request file cannot grant permission itself.
  if (realpathSync(dirname(lockFile)) !== dirname(lockFile)) throw new Error("noncanonical lease directory");
  const recoveryRoot = `${lockFile}.recoveries`;
  const recordPath = join(recoveryRoot, `${request.leaseSha256}.json`);
  const evidenceStore = join(recoveryRoot, `${request.leaseSha256}.evidence`);
  let original;
  try { original = privateBytes(lockFile); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    privateDirectory(recoveryRoot);
    const archived = readPrivateJson(recordPath);
    if (![1, 2].includes(archived.version) || archived.operation !== "obsolete-lease-recovery" ||
        archived.validationPass !== false || archived.workloadTerminationConfirmed !== true ||
        JSON.stringify(archived.request) !== JSON.stringify(request) ||
        digest(Buffer.from(archived.originalLease, "base64")) !== request.leaseSha256) {
      throw new Error("no identical completed recovery intent");
    }
    if ((archived.version === 2 && archived.evidenceFormat !== "recovery-evidence-v1") ||
        (archived.version === 1 && archived.evidenceFormat !== undefined)) {
      throw new Error("incompatible recovery evidence archive");
    }
    if (archived.version === 2) {
      const budget = evidenceBudget();
      verifyRecoveryEvidence(archived.workerSnapshot, evidenceStore, budget);
      let verified = 0;
      function verifyNested(nested) {
        for (const value of Object.values(nested)) {
          if (++verified > 32) throw new Error("unbounded retained nested evidence");
          verifyRecoveryEvidence(value, evidenceStore, budget);
          verifyNested(value.children);
        }
      }
      verifyNested(archived.nestedEvidence);
    }
    return { operation: "recovered", alreadyAbsent: true, validationPass: false,
      token: request.token, leaseSha256: request.leaseSha256, recordPath };
  }
  const lines = original.toString("utf8").split("\n");
  if (digest(original) !== request.leaseSha256 || lines[4] !== request.token || lines[8] !== resource) {
    throw new Error("target lease changed");
  }
  const ownerPid = Number(lines[0]);
  const workerPid = Number(lines[5]);
  if (!Number.isSafeInteger(ownerPid) || ownerPid <= 0 || !/^\d+$/.test(lines[3] ?? "") ||
      !Number.isSafeInteger(workerPid) || workerPid <= 0 || !/^\d+$/.test(lines[6] ?? "")) {
    throw new Error("legacy or unattached ownership is unverifiable");
  }
  const directory = proofDirectory(lockFile, request.token);
  const statePath = join(directory, "state.json");
  if (lines[7] !== statePath) throw new Error("unknown proof origin");
  privateDirectory(dirname(directory));
  privateDirectory(directory);
  const expected = {
    pid: workerPid, startTicks: lines[6], ownerPid, ownerStartTicks: lines[3],
    leaseFile: lockFile, leaseToken: request.token,
  };
  const proof = originalReaping(statePath, expected);
  const fullFinalization = Boolean(finalizedProof(statePath, expected));
  if (!workerTerminated(ownerPid, lines[3]) || !workerTerminated(workerPid, lines[6])) {
    throw new Error("protected owner or worker survives");
  }
  // Snapshot every retained worker artifact, including partial publications.
  // Unexpected/unreadable entries are uncertainty, not permission to omit them.
  // One shared aggregate envelope covers current and all nested snapshots.
  // The compact receipt never embeds evidence bytes.
  const budget = evidenceBudget();
  const capture = path => captureRecoveryEvidence(path, evidenceStore, budget);
  // Create private archive parents before any durable evidence publication.
  try { mkdirSync(recoveryRoot, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  privateDirectory(recoveryRoot);
  syncDirectory(dirname(recoveryRoot));
  const tree = capture(directory);
  const nested = nestedEvidence(statePath, new Set(), capture);
  const record = {
    version: 2, operation: "obsolete-lease-recovery",
    disposition: "authorized-release-intent-not-validation-success",
    validationPass: false, workloadTerminationConfirmed: true,
    originalSupervisorFinalizationComplete: fullFinalization,
    terminationEvidence: { kind: "original-supervisor-ECHILD", ...expected,
      bootId: proof.bootId, pidNamespace: proof.pidNamespace, mountNamespace: proof.mountNamespace },
    request, originalLease: original.toString("base64"),
    evidenceFormat: "recovery-evidence-v1", workerSnapshot: tree, nestedEvidence: nested,
  };
  const bytes = JSON.stringify(record, null, 2) + "\n";
  if (Buffer.byteLength(bytes) > 65_536) throw new Error("recovery evidence exceeds bounded archive");
  let fd;
  try {
    fd = openSync(recordPath, "wx", 0o600);
    writeFileSync(fd, bytes);
    fsyncSync(fd);
  } catch (error) {
    if (error.code !== "EEXIST" || privateBytes(recordPath).toString("utf8") !== bytes) throw error;
    // Retry only an identical preserved intent; never overwrite partial evidence.
    const existing = openSync(recordPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try { fsyncSync(existing); } finally { closeSync(existing); }
  } finally { if (fd !== undefined) closeSync(fd); }
  syncDirectory(recoveryRoot);
  // All participating mutations hold the same persistent kernel guard. Still
  // compare again immediately before unlink, never delete a replacement.
  if (!privateBytes(lockFile).equals(original)) throw new Error("target lease changed before release");
  const recheckBudget = evidenceBudget();
  const recheck = path => captureRecoveryEvidence(path, evidenceStore, recheckBudget);
  if (!workerTerminated(ownerPid, lines[3]) || !workerTerminated(workerPid, lines[6]) ||
      JSON.stringify(recheck(directory)) !== JSON.stringify(tree) ||
      JSON.stringify(nestedEvidence(statePath, new Set(), recheck)) !== JSON.stringify(nested)) {
    throw new Error("ownership evidence changed before release");
  }
  // The evidence reread above may take time. Lease identity is the final read.
  if (!privateBytes(lockFile).equals(original)) throw new Error("target lease changed before release");
  unlinkSync(lockFile);
  try {
    syncDirectory(dirname(lockFile));
  } catch (error) {
    // Still under the guard: restore the exact original exclusion on a failed
    // release sync. Never overwrite a successor or manufacture worker proof.
    const restore = openSync(lockFile, "wx", 0o600);
    try {
      writeFileSync(restore, original);
      fsyncSync(restore);
    } finally { closeSync(restore); }
    syncDirectory(dirname(lockFile));
    throw error;
  }
  return { operation: "recovered", validationPass: false,
    token: request.token, leaseSha256: request.leaseSha256, recordPath };
}
