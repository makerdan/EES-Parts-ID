// Cooperative Linux ownership proof, not an attestation against hostile code.
import { createHash } from "node:crypto";
import { closeSync, fsyncSync, fstatSync, openSync, readFileSync, constants } from "node:fs";
import { dirname, join, resolve } from "node:path";

export function proofDirectory(leaseFile, token) {
  return join(`${resolve(leaseFile)}.workers`, createHash("sha256").update(token).digest("hex"));
}

export function syncDirectory(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function readPrivateJson(path, maxBytes = 65_536) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 4 * 1024 * 1024) {
    throw new Error("invalid private evidence byte bound");
  }
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const entry = fstatSync(fd);
    if (!entry.isFile() || entry.uid !== process.getuid() || (entry.mode & 0o077) ||
        entry.size > maxBytes) {
      throw new Error("worker proof is not a private regular file");
    }
    return JSON.parse(readFileSync(fd, "utf8"));
  } finally { closeSync(fd); }
}

export function workerTerminated(pid, ticks) {
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
    // A zombie has terminated; only the original parent can reap the worker.
    return fields[19] !== ticks || fields[0] === "Z";
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ESRCH") return true;
    return false; // unreadable /proc is unknown, never absence
  }
}

export function finalizedProof(statePath, expected) {
  try {
    const state = readPrivateJson(statePath);
    const reaped = readPrivateJson(join(dirname(statePath), "reaped.json"));
    const keys = ["version", "proofVersion", "pid", "startTicks", "bootId",
      "ownerPid", "ownerStartTicks", "leaseFile", "leaseToken", "code", "reaped"];
    if (state.version !== 1 || state.proofVersion !== 1 || state.phase !== "finished" ||
        reaped.phase !== "reaped" || state.reaped !== true ||
        !Number.isSafeInteger(state.code) || state.code < 0 || state.code > 255 ||
        !Number.isSafeInteger(state.pid) || state.pid <= 0 ||
        !/^\d+$/.test(state.startTicks ?? "") ||
        !Number.isSafeInteger(state.ownerPid) || state.ownerPid <= 0 ||
        !/^\d+$/.test(state.ownerStartTicks ?? "") ||
        state.bootId !== readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() ||
        keys.some((key) => state[key] !== reaped[key]) ||
        Object.entries(expected).some(([key, value]) => state[key] !== value)) return null;
    return state;
  } catch { return null; }
}

export function stabilizeProof(statePath) {
  // Called under the kernel guard before unlink. Re-sync also covers a
  // publisher killed after its final rename, before its last directory sync.
  for (const path of [statePath, join(dirname(statePath), "reaped.json")]) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try { fsyncSync(fd); } finally { closeSync(fd); }
  }
  syncDirectory(dirname(statePath));
  syncDirectory(dirname(dirname(statePath)));
}
