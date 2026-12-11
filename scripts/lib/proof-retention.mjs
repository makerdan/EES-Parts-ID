// Bounded retention for historical lease proof directories.
//
// Every finished lease leaves `<lease>.workers/<sha256(token)>/`. Without a
// retention rule those directories grow without limit and slow recovery and
// lock tooling. This module prunes ONLY directories that are provably terminal:
//   - not the current lease, and never while owner recovery is inhibited;
//   - original supervisor published finished state.json + reaped.json with
//     identical identity, and the recorded worker/owner are gone (same boot)
//     or belong to an earlier boot;
//   - every nested enrollment is complete, contained in the same proof tree
//     and itself finalized;
//   - no partial publication (.tmp/.pending) and no unsafe entries;
//   - older than the minimum age and outside the newest retained window;
//   - not referenced by any current lease (including nested enrollment from a
//     sibling resource) or any retained validation attempt record.
// Anything uncertain, unreadable or unfinished is preserved. Any failure to
// establish the reference set aborts the whole pass rather than guessing.
//
// Callers MUST hold the lease's persistent kernel guard.
import { createHash } from "node:crypto";
import {
  closeSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, readdirSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { proofDirectory, readPrivateJson, syncDirectory, workerTerminated } from "./worker-proof.mjs";

export const RETENTION_DEFAULTS = Object.freeze({
  keepNewest: 32,
  minAgeMs: 24 * 60 * 60 * 1000,
  maxPrunePerPass: 32,
  maxTreeEntries: 2048,
});

const PROOF_NAME = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IDENTITY = ["version", "proofVersion", "pid", "startTicks", "bootId",
  "ownerPid", "ownerStartTicks", "leaseFile", "leaseToken",
  "pidNamespace", "mountNamespace", "code", "reaped"];

const within = (path, root) => resolve(path).startsWith(`${resolve(root)}${sep}`);

function currentBootId() {
  return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
}

function privateDirectory(path, nested = false) {
  const entry = lstatSync(path);
  if (!entry.isDirectory() || entry.uid !== process.getuid() ||
      (entry.mode & (nested ? 0o022 : 0o077))) throw new Error("unsafe proof directory");
}

function ownerRecoveryPresent(lockFile) {
  try { lstatSync(`${lockFile}.owner-recovery`); return true; }
  catch (error) { return error.code !== "ENOENT"; }
}

// A finalized original publication: never a replacement's reconstruction.
function terminalState(statePath, boot, expected = {}) {
  const state = readPrivateJson(statePath);
  const reaped = readPrivateJson(join(dirname(statePath), "reaped.json"));
  if (state.version !== 1 || state.proofVersion !== 1 || state.phase !== "finished" ||
      reaped.phase !== "reaped" || state.reaped !== true ||
      !Number.isSafeInteger(state.code) || state.code < 0 || state.code > 255 ||
      !Number.isSafeInteger(state.pid) || state.pid <= 0 || !/^\d+$/.test(state.startTicks ?? "") ||
      !Number.isSafeInteger(state.ownerPid) || state.ownerPid <= 0 ||
      !/^\d+$/.test(state.ownerStartTicks ?? "") ||
      typeof state.bootId !== "string" || !state.bootId ||
      IDENTITY.some((key) => state[key] !== reaped[key]) ||
      Object.entries(expected).some(([key, value]) => state[key] !== value)) {
    throw new Error("unfinished or inconsistent proof");
  }
  // A PID cannot survive a reboot. In the current boot the recorded worker
  // and owner incarnations must be positively gone; unreadable means unknown.
  if (state.bootId === boot &&
      (!workerTerminated(state.pid, state.startTicks) ||
       !workerTerminated(state.ownerPid, state.ownerStartTicks))) {
    throw new Error("recorded worker or owner may survive");
  }
  return state;
}

function nestedTerminal(statePath, root, boot, seen) {
  if (seen.has(statePath) || seen.size >= 256) throw new Error("cyclic or unbounded nested proof");
  seen.add(statePath);
  const children = `${statePath}.children`;
  let names;
  try { privateDirectory(children, true); names = readdirSync(children); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const name of names) {
    if (!name.endsWith(".json")) throw new Error("incomplete nested enrollment");
    const record = readPrivateJson(join(children, name));
    if (typeof record.state !== "string" || !within(record.state, root)) {
      // Evidence outside this tree may still be needed by its own owner.
      throw new Error("nested enrollment outside the proof tree");
    }
    const expected = {};
    for (const key of ["pid", "startTicks", "ownerPid", "ownerStartTicks"]) {
      if (record[key] !== undefined) expected[key] = record[key];
    }
    terminalState(record.state, boot, expected);
    nestedTerminal(record.state, root, boot, seen);
  }
}

function safeTree(root, limit) {
  let count = 0, newest = 0;
  (function visit(path, depth) {
    if (depth > 16) throw new Error("unbounded proof depth");
    for (const name of readdirSync(path)) {
      if (++count > limit) throw new Error("unbounded proof tree");
      if (/\.(tmp|pending)$/.test(name)) {
        throw new Error("partial publication retained");
      }
      const child = join(path, name);
      const entry = lstatSync(child);
      if (entry.uid !== process.getuid() || entry.isSymbolicLink() ||
          !(entry.isDirectory() || entry.isFile()) || (entry.mode & 0o022)) {
        throw new Error("unexpected proof entry");
      }
      newest = Math.max(newest, entry.mtimeMs);
      if (entry.isDirectory()) visit(child, depth + 1);
    }
  })(root, 0);
  return newest;
}

function addNestedReferences(statePath, references, seen) {
  if (seen.has(statePath) || seen.size >= 512) throw new Error("unbounded current enrollment");
  seen.add(statePath);
  references.add(resolve(statePath));
  const children = `${statePath}.children`;
  let names;
  try { names = readdirSync(children); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const name of names) {
    const path = join(children, name);
    if (!name.endsWith(".json")) {
      // An in-flight enrollment may reference any sibling proof: fail closed.
      throw new Error("current lease has an incomplete nested enrollment");
    }
    const record = JSON.parse(readFileSync(path, "utf8"));
    if (typeof record.state !== "string") throw new Error("current enrollment lacks a state path");
    addNestedReferences(record.state, references, seen);
  }
}

// Current leases (on any resource sharing this directory) and their nested
// enrollments may point into this workers tree while their owners still run.
function currentLeaseReferences(lockDirectory) {
  const references = new Set();
  const seen = new Set();
  for (const name of readdirSync(lockDirectory)) {
    const lease = join(lockDirectory, name);
    let workers;
    try { workers = lstatSync(`${lease}.workers`); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    if (!workers.isDirectory()) continue;
    let bytes;
    try { bytes = readFileSync(lease, "utf8"); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    const token = bytes.split("\n")[4] ?? "";
    if (!token) continue;
    const directory = proofDirectory(lease, token);
    references.add(resolve(directory));
    try { addNestedReferences(join(directory, "state.json"), references, seen); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return references;
}

// Retained validation attempts rely on owner and step proofs to decide resume.
// Attempt storage is fixed to the workspace (validation-attempts.mjs resolves
// `.local/validation-attempts` from the guarded helper's workspace cwd), and
// may reference a lease stored anywhere. Scan that canonical root as well as
// one beside the lease directory; never infer an empty set from a wrong root.
export const CANONICAL_ATTEMPT_ROOT = resolve(".local/validation-attempts");

function attemptReferences(roots) {
  const references = new Set();
  for (const root of new Set(roots.map((path) => resolve(path)))) {
    let ids;
    try { ids = readdirSync(root); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    if (ids.includes("archive.pending")) throw new Error("attempt archival is uncertain");
    if (ids.includes("archive")) {
      const archive = join(root, "archive");
      privateDirectory(archive);
      const archived = readdirSync(archive);
      if (archived.length > 4096) throw new Error("archive inventory bound exceeded");
      for (const id of archived) {
        const path = join(archive, id);
        privateDirectory(path);
        const complete = readPrivateJson(join(path, "complete.json"));
        const manifest = readPrivateJson(join(path, "manifest.json"), 4 * 1024 * 1024);
        if (!UUID.test(id) || readdirSync(path).some((name) => name.endsWith(".pending")) ||
            complete.lineage !== id || complete.manifestHash !==
              createHash("sha256").update(JSON.stringify(manifest)).digest("hex")) {
          throw new Error("attempt archival is uncertain");
        }
      }
    }
    for (const id of ids) {
      if (!UUID.test(id)) continue;
      const directory = join(root, id);
      for (const name of readdirSync(directory)) {
        if (name.endsWith(".pending")) throw new Error("attempt publication is uncertain");
        if (name === "start.json") {
          const start = JSON.parse(readFileSync(join(directory, name), "utf8"));
          if (typeof start.owner?.state !== "string") throw new Error("attempt owner reference unreadable");
          references.add(resolve(start.owner.state));
        } else if (name.endsWith(".binding.json")) {
          const binding = JSON.parse(readFileSync(join(directory, name), "utf8"));
          if (typeof binding.state !== "string") throw new Error("attempt step reference unreadable");
          references.add(resolve(binding.state));
        }
      }
    }
  }
  return references;
}

function referenced(directory, references) {
  const root = resolve(directory);
  for (const path of references) {
    if (path === root || within(path, root)) return true;
  }
  return false;
}

function writeSummary(lockFile, summary) {
  const path = `${lockFile}.retention.json`;
  const temporary = `${path}.${process.pid}.tmp`;
  const fd = openSync(temporary, "w", 0o600);
  try { writeFileSync(fd, JSON.stringify(summary, null, 2) + "\n"); fsyncSync(fd); }
  finally { closeSync(fd); }
  renameSync(temporary, path);
  syncDirectory(dirname(path));
}

export function pruneRetainedProofs(lockFile, options = {}) {
  const settings = { ...RETENTION_DEFAULTS, ...options };
  const now = settings.now ?? Date.now();
  lockFile = resolve(lockFile);
  const workers = `${lockFile}.workers`;
  const summary = { version: 1, examined: 0, pruned: [], preserved: {} };
  const preserve = (name, reason) => {
    summary.preserved[reason] = (summary.preserved[reason] ?? 0) + 1;
    return name;
  };
  if (ownerRecoveryPresent(lockFile)) return { ...summary, skipped: "owner recovery present" };
  try { privateDirectory(workers); }
  catch (error) {
    if (error.code === "ENOENT") return { ...summary, skipped: "no proof directory" };
    return { ...summary, skipped: "unsafe proof directory" };
  }
  // Complete a pass interrupted after its guarded selection and rename.
  const staging = `${workers}.pruning`;
  try {
    privateDirectory(staging);
    for (const name of readdirSync(staging)) rmSync(join(staging, name), { recursive: true, force: true });
  } catch (error) { if (error.code !== "ENOENT") return { ...summary, skipped: "unsafe staging directory" }; }

  const entries = [];
  for (const name of readdirSync(workers)) {
    if (!PROOF_NAME.test(name)) continue;
    try { entries.push({ name, mtimeMs: lstatSync(join(workers, name)).mtimeMs }); }
    catch { /* vanished or unreadable: never a candidate */ }
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
  const candidates = entries.slice(settings.keepNewest)
    .filter((entry) => now - entry.mtimeMs >= settings.minAgeMs).reverse();
  if (!candidates.length) return summary;

  let references;
  try {
    references = new Set([...currentLeaseReferences(dirname(lockFile)),
      ...attemptReferences(settings.attemptRoots ??
        [CANONICAL_ATTEMPT_ROOT, join(dirname(lockFile), "validation-attempts")])]);
  } catch (error) {
    return { ...summary, skipped: `reference set unavailable: ${error.message}` };
  }
  const exclude = new Set((settings.excludeTokens ?? []).filter(Boolean)
    .map((token) => createHash("sha256").update(token).digest("hex")));
  const boot = currentBootId();

  for (const { name } of candidates) {
    if (summary.pruned.length >= settings.maxPrunePerPass) break;
    summary.examined += 1;
    const directory = join(workers, name);
    if (exclude.has(name)) { preserve(name, "current"); continue; }
    if (referenced(directory, references)) { preserve(name, "referenced"); continue; }
    try {
      privateDirectory(directory);
      const newest = safeTree(directory, settings.maxTreeEntries);
      if (now - newest < settings.minAgeMs) { preserve(name, "recent"); continue; }
      const statePath = join(directory, "state.json");
      const state = terminalState(statePath, boot, { leaseFile: lockFile });
      if (createHash("sha256").update(state.leaseToken ?? "").digest("hex") !== name) {
        throw new Error("proof directory does not match its lease token");
      }
      nestedTerminal(statePath, directory, boot, new Set());
    } catch {
      preserve(name, "uncertain");
      continue;
    }
    try {
      mkdirSync(staging, { mode: 0o700 });
    } catch (error) { if (error.code !== "EEXIST") throw error; }
    privateDirectory(staging);
    const target = join(staging, name);
    renameSync(directory, target);
    syncDirectory(workers);
    rmSync(target, { recursive: true, force: true });
    summary.pruned.push(name);
  }
  if (summary.examined) {
    try {
      syncDirectory(staging);
    } catch { /* staging absent when nothing was pruned */ }
    writeSummary(lockFile, { ...summary, at: new Date(now).toISOString(),
      keepNewest: settings.keepNewest, minAgeMs: settings.minAgeMs, prunedCount: summary.pruned.length });
  }
  return summary;
}
