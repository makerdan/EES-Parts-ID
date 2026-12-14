// Explicit, cooperative retention under the existing validation exclusion.
// No leases, native task state, outcomes or original proof files are removed.
import { createHash } from "node:crypto";
import {
  closeSync, constants, existsSync, fstatSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, renameSync, writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  ATTEMPT_ROOT, assertArchivableAttempt, assertAttemptStorageReady, publishEvidence, readAttempt,
} from "./validation-attempts.mjs";
import { finalizedProof, proofDirectory, readPrivateJson, syncDirectory, workerTerminated } from "./worker-proof.mjs";

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const archiveRoot = join(ATTEMPT_ROOT, "archive");
const pending = join(ATTEMPT_ROOT, "archive.pending");
const LIMITS = { files: 8192, bytes: 64 * 1024 * 1024, depth: 16 };

function safeDirectory(path, nested = false) {
  const st = lstatSync(path);
  if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & (nested ? 0o022 : 0o077))) {
    throw new Error("unsafe retention directory");
  }
  // Refuse symlinked ancestors too, not just the final path component.
  for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) {
    if (lstatSync(parent).isSymbolicLink()) throw new Error("symlinked retention ancestry");
  }
}

function bytes(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== process.getuid() || (st.mode & 0o077) || st.nlink !== 1 ||
        st.size > LIMITS.bytes) throw new Error("unsafe retention file");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

function snapshot(path, budget, depth = 0, prefix = "", omitArchiveMetadata = false) {
  safeDirectory(path, depth > 0);
  if (depth > LIMITS.depth) throw new Error("retention depth bound exceeded");
  const result = [];
  for (const name of readdirSync(path).sort()) {
    if (omitArchiveMetadata && depth === 0 && ["manifest.json", "complete.json"].includes(name)) continue;
    if (++budget.files > LIMITS.files || /\.(?:pending|tmp)$/.test(name)) {
      throw new Error("partial or oversized retention inventory");
    }
    const child = join(path, name), target = join(prefix, name);
    if (lstatSync(child).isDirectory()) result.push(...snapshot(child, budget, depth + 1, target));
    else {
      const data = bytes(child);
      budget.bytes += data.length;
      if (budget.bytes > LIMITS.bytes) throw new Error("retention byte bound exceeded");
      result.push({ source: child, path: target, sha256: sha(data), size: data.length });
    }
  }
  return result;
}

function syncTree(path) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory()) syncTree(join(path, entry.name));
    else {
      const fd = openSync(join(path, entry.name), constants.O_RDONLY | constants.O_NOFOLLOW);
      try { fsyncSync(fd); } finally { closeSync(fd); }
    }
  }
  syncDirectory(path);
}

function proofGraph(statePath, expected, roots, seen = new Set()) {
  if (seen.has(statePath)) return;
  if (seen.size >= 512 || !resolve(statePath).startsWith(resolve(".local") + sep)) {
    throw new Error("external or oversized proof graph");
  }
  seen.add(statePath);
  safeDirectory(dirname(statePath));
  const proof = finalizedProof(statePath, expected);
  if (!proof || !workerTerminated(proof.pid, proof.startTicks) ||
      !workerTerminated(proof.ownerPid, proof.ownerStartTicks)) {
    throw new Error("unknown or active proof owner");
  }
  roots.add(dirname(statePath));
  const children = `${statePath}.children`;
  if (!existsSync(children)) return;
  safeDirectory(children);
  for (const name of readdirSync(children)) {
    if (!name.endsWith(".json")) throw new Error("incomplete enrollment");
    const child = readPrivateJson(join(children, name));
    if (typeof child.state !== "string") throw new Error("unknown enrollment");
    const identity = Object.fromEntries(["pid", "startTicks", "ownerPid", "ownerStartTicks"]
      .filter((key) => child[key] !== undefined).map((key) => [key, child[key]]));
    proofGraph(child.state, identity, roots, seen);
  }
}

function lineageInventory(all, id) {
  const members = all.filter((item) => item.start.lineage === id);
  const ids = new Set(members.map((item) => item.start.id));
  const root = members.find((item) => item.start.id === id);
  if (!root || root.start.parent !== null || root.start.mode !== "full" ||
      !members.some((item) => item.start.mode === "full" && item.terminal?.status === "PASSED")) {
    throw new Error("no complete passing lineage");
  }
  for (const item of all) {
    const refs = [item.start.parent, ...item.results.map((entry) => entry.result?.from)].filter(Boolean);
    if (!ids.has(item.start.id) && refs.some((ref) => ids.has(ref))) {
      throw new Error("history is referenced externally");
    }
  }
  const completion = resolve(".local/failure-gate/completion-context.json");
  if (existsSync(completion)) {
    const context = readPrivateJson(completion);
    if (context.resume !== undefined &&
        (typeof context.resume !== "string" || ids.has(context.resume))) {
      throw new Error("pending completion references this history");
    }
  }
  if (process.env.VALIDATION_RESUME_ATTEMPT && ids.has(process.env.VALIDATION_RESUME_ATTEMPT)) {
    throw new Error("pending resume references this history");
  }
  const roots = new Set();
  for (const item of members) {
    if (JSON.stringify(item.start.task) !== JSON.stringify(root.start.task) ||
        JSON.stringify(item.start.steps) !== JSON.stringify(root.start.steps)) {
      throw new Error("conflicting lineage task or workload");
    }
    const seen = new Set();
    let cursor = item;
    while (cursor.start.id !== id) {
      if (seen.has(cursor.start.id)) throw new Error("cyclic ancestry");
      seen.add(cursor.start.id);
      cursor = members.find((candidate) => candidate.start.id === cursor.start.parent);
      if (!cursor) throw new Error("missing ancestry");
    }
    assertArchivableAttempt(item);
    proofGraph(item.start.owner.state, item.start.owner.expected, roots);
    for (const entry of item.results) {
      if (!entry.intent) continue;
      const binding = readPrivateJson(`${entry.pointer}.binding.json`);
      proofGraph(binding.state, { pid: binding.pid, startTicks: binding.startTicks,
        ownerPid: binding.ownerPid, ownerStartTicks: binding.ownerStartTicks,
        leaseFile: null, leaseToken: null }, roots);
    }
  }
  // Every reference must be contained in this lineage, even unsupported result fields.
  for (const item of members) {
    for (const entry of item.results) {
      if (entry.result?.from && !ids.has(entry.result.from)) throw new Error("external result ancestry");
    }
  }
  // Parent proof snapshots include their nested trees; avoid copying them twice.
  const proofRoots = [...roots].filter((path) => ![...roots].some((other) =>
    other !== path && path.startsWith(other + sep))).sort();
  // Include the prefix directories that readback visits. Commit metadata has
  // its own byte bound and is checked separately, not charged as payload.
  const budget = { files: 2 + members.length + proofRoots.length, bytes: 0 };
  const inventory = members.flatMap((item) =>
    snapshot(item.path, budget, 2, join("attempts", item.start.id)));
  for (const [index, path] of proofRoots.entries()) {
    inventory.push(...snapshot(path, budget, 2, join("proofs", String(index))));
  }
  if (Buffer.byteLength(JSON.stringify(inventory)) > 4 * 1024 * 1024 - 60_000) {
    throw new Error("archive manifest bound exceeded");
  }
  return { id, members: [...ids].sort(), inventory, bytes: budget.bytes };
}

export function inspectAttemptRetention() {
  if (!existsSync(ATTEMPT_ROOT)) return { capacity: 256, reserved: 0, eligible: [], blocked: [] };
  safeDirectory(ATTEMPT_ROOT);
  assertAttemptStorageReady();
  const entries = readdirSync(ATTEMPT_ROOT);
  if (entries.length > 1024) throw new Error("attempt inventory bound exceeded");
  if (entries.some((name) => !UUID.test(name) && !["identity.json", "archive"].includes(name))) {
    throw new Error("unclassified attempt storage");
  }
  const ids = entries.filter((name) => UUID.test(name));
  if (ids.length > 256) throw new Error("attempt inventory exceeds supported capacity");
  // Any unreadable record prevents establishing the external reference set.
  const all = ids.map((id) => { safeDirectory(join(ATTEMPT_ROOT, id)); return readAttempt(id); });
  const eligible = [], blocked = [];
  for (const id of new Set(all.map((item) => item.start.lineage))) {
    try {
      const item = lineageInventory(all, id);
      eligible.push({ id, members: item.members, bytes: item.bytes });
    } catch {
      blocked.push({ id, reason: "recoverable, referenced, active or incomplete evidence" });
    }
  }
  return { capacity: 256, reserved: ids.length, eligible, blocked };
}

function assertExclusion() {
  if (!process.env.SERIAL_LOCK_HELD_RESOURCES?.split(",").includes("validation")) {
    throw new Error("archival requires guarded validation exclusion");
  }
  const leaseFile = process.env.OWNED_WORKER_LEASE;
  const token = process.env.OWNED_WORKER_TOKEN;
  if (!leaseFile || !token) throw new Error("archival owner unavailable");
  const lease = bytes(leaseFile).toString().trim().split("\n");
  const statePath = join(proofDirectory(leaseFile, token), "state.json");
  const state = readPrivateJson(statePath);
  if (lease[4] !== token || state.leaseToken !== token || state.leaseFile !== leaseFile ||
      state.ownerPid !== Number(lease[0]) || state.ownerStartTicks !== lease[3] ||
      state.pid !== Number(lease[5]) || state.startTicks !== lease[6] || statePath !== lease[7] ||
      process.env.OWNED_WORKER_PARENT_STATE !== statePath || state.phase !== "running" ||
      workerTerminated(state.pid, state.startTicks) || workerTerminated(state.ownerPid, state.ownerStartTicks)) {
    throw new Error("archival lease ownership conflicts");
  }
}

export function archiveAttemptLineage(id) {
  if (!UUID.test(id ?? "")) throw new Error("invalid lineage ID");
  assertExclusion();
  const report = inspectAttemptRetention();
  if (!report.eligible.some((item) => item.id === id)) throw new Error("lineage is not archivable");
  const all = readdirSync(ATTEMPT_ROOT).filter((name) => UUID.test(name)).map(readAttempt);
  const selected = lineageInventory(all, id);
  if (!existsSync(archiveRoot)) { mkdirSync(archiveRoot, { mode: 0o700 }); syncDirectory(ATTEMPT_ROOT); }
  safeDirectory(archiveRoot);
  const destination = join(archiveRoot, id);
  if (existsSync(destination)) throw new Error("archive destination already reserved");
  // This durable barrier remains after every uncertain partial operation.
  mkdirSync(pending, { mode: 0o700 });
  syncDirectory(ATTEMPT_ROOT);
  const manifest = { version: 1, lineage: id, members: selected.members,
    createdAt: new Date().toISOString(), completionEvidence: false, inventory: selected.inventory };
  for (const file of selected.inventory.filter((item) => item.path.startsWith("proofs/"))) {
    const target = join(pending, file.path);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const data = bytes(file.source);
    if (sha(data) !== file.sha256) throw new Error("proof changed during archival");
    const fd = openSync(target, "wx", 0o600);
    try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
    syncDirectory(dirname(target));
  }
  mkdirSync(join(pending, "attempts"), { mode: 0o700 });
  for (const member of selected.members) {
    renameSync(join(ATTEMPT_ROOT, member), join(pending, "attempts", member));
    syncDirectory(join(pending, "attempts"));
    syncDirectory(ATTEMPT_ROOT);
  }
  for (const file of selected.inventory) {
    if (sha(bytes(join(pending, file.path))) !== file.sha256) throw new Error("archival bytes conflict");
  }
  publishEvidence(join(pending, "manifest.json"), manifest, 4 * 1024 * 1024);
  syncTree(pending);
  renameSync(pending, destination);
  syncDirectory(archiveRoot);
  syncDirectory(ATTEMPT_ROOT);
  // A renamed archive without this final durable publication still blocks all
  // reservations. It is never inferred committed from directory placement.
  publishEvidence(join(destination, "complete.json"), {
    lineage: id, manifestHash: sha(bytes(join(destination, "manifest.json"))),
  });
  return { archived: id, members: selected.members, path: destination, completionEvidence: false };
}

export function inspectArchivedLineage(id) {
  if (!UUID.test(id ?? "")) throw new Error("invalid lineage ID");
  safeDirectory(ATTEMPT_ROOT);
  safeDirectory(archiveRoot);
  const path = join(archiveRoot, id);
  safeDirectory(path);
  if (readdirSync(path).some((name) => name.endsWith(".pending"))) throw new Error("archive publication is uncertain");
  const manifest = readPrivateJson(join(path, "manifest.json"), 4 * 1024 * 1024);
  const complete = readPrivateJson(join(path, "complete.json"));
  if (complete.lineage !== id || complete.manifestHash !== sha(bytes(join(path, "manifest.json")))) {
    throw new Error("archive commit conflicts");
  }
  if (manifest.version !== 1 || manifest.lineage !== id || !Array.isArray(manifest.inventory) ||
      manifest.inventory.length > LIMITS.files || manifest.completionEvidence !== false) {
    throw new Error("invalid archive manifest");
  }
  const actual = snapshot(path, { files: 0, bytes: 0 }, 0, "", true);
  if (actual.length !== manifest.inventory.length) throw new Error("archive inventory differs");
  for (const file of manifest.inventory) {
    if (typeof file.path !== "string" || relative(path, resolve(path, file.path)).startsWith("..") ||
        !actual.some((entry) => entry.path === file.path && entry.sha256 === file.sha256 && entry.size === file.size)) {
      throw new Error("archive evidence missing or conflicting");
    }
  }
  return { ...manifest, path, resumeSupported: false };
}
