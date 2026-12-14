// Large evidence is data, not a cleanup receipt. Only the caller's proof
// verifier can authorize release. All callers hold the persistent lease guard.
import { createHash } from "node:crypto";
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync,
  opendirSync, readSync, realpathSync, renameSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { syncDirectory } from "./worker-proof.mjs";

// Reuse the existing large prior-boot processing envelope, not a larger inline
// record. Path metadata and serialized storage have separate finite bounds.
export const RECOVERY_EVIDENCE_LIMITS = Object.freeze({
  entries: 4096, bytes: 4 * 1024 * 1024, fileBytes: 65_536,
  depth: 16, pathBytes: 256 * 1024, archiveBytes: 6 * 1024 * 1024,
  milliseconds: 2000,
});
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const fail = bound => { throw new Error(`recovery evidence outside supported envelope: ${bound}`); };
export function evidenceBudget() {
  return { entries: 0, bytes: 0, paths: 0,
    deadline: performance.now() + RECOVERY_EVIDENCE_LIMITS.milliseconds };
}
function tick(budget) {
  if (performance.now() > budget.deadline) fail("assessment deadline");
}
function directory(path, nested = false) {
  const s = lstatSync(path);
  if (!s.isDirectory() || s.uid !== process.getuid() ||
      (s.mode & (nested ? 0o022 : 0o077)) || realpathSync(path) !== path) {
    throw new Error("unsafe recovery evidence directory");
  }
}
function bytes(path, limit, stabilize = true) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.uid !== process.getuid() || s.nlink !== 1 ||
        (s.mode & 0o077) || s.size > limit) throw new Error("unsafe recovery evidence file");
    // Never read to EOF: a concurrently growing file cannot exceed this allocation.
    const buffer = Buffer.alloc(s.size + 1);
    let offset = 0, n;
    while (offset < buffer.length &&
        (n = readSync(fd, buffer, offset, buffer.length - offset, null)) > 0) offset += n;
    const after = fstatSync(fd);
    if (offset !== s.size || after.size !== s.size || after.mtimeMs !== s.mtimeMs ||
        after.ctimeMs !== s.ctimeMs) throw new Error("recovery evidence changed while reading");
    if (stabilize) fsyncSync(fd);
    return buffer.subarray(0, offset);
  } finally { closeSync(fd); }
}
function checkPending(path, content) {
  try {
    if (!bytes(`${path}.pending`, RECOVERY_EVIDENCE_LIMITS.archiveBytes).equals(content)) {
      throw new Error("conflicting pending recovery evidence");
    }
  } catch (error) { if (error.code !== "ENOENT") throw error; }
}
function retain(path, content) {
  checkPending(path, content);
  try {
    if (!bytes(path, RECOVERY_EVIDENCE_LIMITS.archiveBytes).equals(content)) {
      throw new Error("conflicting retained recovery evidence");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const pending = `${path}.pending`;
    let fd;
    try {
      fd = openSync(pending, "wx", 0o600);
      writeFileSync(fd, content);
      fsyncSync(fd);
    } catch (publicationError) {
      if (publicationError.code !== "EEXIST" ||
          !bytes(pending, RECOVERY_EVIDENCE_LIMITS.archiveBytes).equals(content)) throw publicationError;
    } finally { if (fd !== undefined) closeSync(fd); }
    // Serialized by the persistent guard; no other participating publisher can
    // replace this destination between the absence check and rename.
    renameSync(pending, path);
  }
  syncDirectory(dirname(path));
}

export function captureRecoveryEvidence(root, store, budget = evidenceBudget()) {
  const files = Object.create(null), directories = [], seen = new Set();
  let entries = 0, total = 0;
  function entry(key, depth) {
    tick(budget);
    budget.paths += Buffer.byteLength(key);
    if (++budget.entries > RECOVERY_EVIDENCE_LIMITS.entries) fail("entry count");
    if (budget.paths > RECOVERY_EVIDENCE_LIMITS.pathBytes) fail("path bytes");
    if (depth > RECOVERY_EVIDENCE_LIMITS.depth) fail("directory depth");
    // Distinct raw filenames can decode to the same UTF-8 string. Never let an
    // object-key overwrite silently omit a file or a directory subtree.
    if (seen.has(key)) throw new Error("duplicate decoded recovery evidence path");
    seen.add(key);
    entries++;
  }
  function visit(path, key = "", depth = 0) {
    entry(key, depth);
    directory(path, depth > 0);
    directories.push(key);
    // opendir is incremental: a huge directory listing cannot allocate an
    // unbounded array before the entry bound is enforced.
    const dir = opendirSync(path);
    try {
      let child;
      while ((child = dir.readSync())) {
        const name = key ? `${key}/${child.name}` : child.name;
        const p = join(path, child.name);
        if (lstatSync(p).isDirectory()) visit(p, name, depth + 1);
        else {
          // Match the original tree contract: depth bounds directories; a
          // regular file inside the deepest supported directory remains valid.
          entry(name, depth);
          // The complete archive is fsynced before an intent may be published.
          // Do not flush thousands of original partial files separately: their
          // captured bytes become durable together, without rewriting originals.
          const content = bytes(p, RECOVERY_EVIDENCE_LIMITS.fileBytes, false);
          budget.bytes += content.length; total += content.length;
          if (budget.bytes > RECOVERY_EVIDENCE_LIMITS.bytes) fail("source bytes");
          files[name] = content.toString("base64");
        }
      }
    } finally { dir.closeSync(); }
    syncDirectory(path);
  }
  visit(root);
  directories.sort();
  const sorted = Object.fromEntries(Object.keys(files).sort().map(k => [k, files[k]]));
  const content = Buffer.from(JSON.stringify({ files: sorted, directories }) + "\n");
  if (content.length > RECOVERY_EVIDENCE_LIMITS.archiveBytes) fail("serialized archive bytes");
  tick(budget);
  try { mkdirSync(store, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  directory(store);
  syncDirectory(dirname(store));
  const reference = { format: "recovery-evidence-v1", sha256: sha(content),
    entries, bytes: total, archiveBytes: content.length };
  retain(join(store, `${reference.sha256}.json`), content);
  tick(budget);
  return reference;
}

export function verifyRecoveryEvidence(reference, store, budget = evidenceBudget()) {
  tick(budget);
  if (reference?.format !== "recovery-evidence-v1" ||
      !/^[a-f0-9]{64}$/.test(reference.sha256 ?? "") ||
      !Number.isSafeInteger(reference.entries) || reference.entries < 1 ||
      !Number.isSafeInteger(reference.bytes) || reference.bytes < 0 ||
      !Number.isSafeInteger(reference.archiveBytes) ||
      reference.archiveBytes < 1 || reference.archiveBytes > RECOVERY_EVIDENCE_LIMITS.archiveBytes) {
    throw new Error("invalid recovery evidence reference");
  }
  budget.entries += reference.entries; budget.bytes += reference.bytes;
  if (budget.entries > RECOVERY_EVIDENCE_LIMITS.entries ||
      budget.bytes > RECOVERY_EVIDENCE_LIMITS.bytes) fail("retained aggregate");
  directory(store);
  const content = bytes(join(store, `${reference.sha256}.json`), RECOVERY_EVIDENCE_LIMITS.archiveBytes);
  if (content.length !== reference.archiveBytes || sha(content) !== reference.sha256) {
    throw new Error("retained recovery evidence changed");
  }
  checkPending(join(store, `${reference.sha256}.json`), content);
  syncDirectory(store);
  tick(budget);
}
