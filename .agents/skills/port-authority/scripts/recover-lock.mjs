#!/usr/bin/env node
/**
 * Proven-quiescent recovery for a retained validation-lock.mjs lease.
 * Usage: node recover-lock.mjs --lock PATH --reason TEXT [--dry-run]
 *
 * Recovers only when quiescence is proven, never by age:
 *  - the lease was written in a previous boot (every process of that boot has
 *    ended), or
 *  - it was written in this boot and its owner, watchdog, process group and
 *    every observed incarnation are gone.
 * In addition, no live validation-lock.mjs process may be using this lock, any
 * transition mutex must be ownerless or owned by a dead incarnation, and no
 * nested (advanced reentry) lease may exist. Anything uncertain blocks.
 *
 * Nothing is deleted. The lease, transition mutex and temp writes are moved into
 * <lock dir>/lock-recovery/<timestamp>-<name>/ with recovery.json. Waiter files,
 * other locks and processes are never touched; no signal is ever sent.
 * Exit: 0 recovered or nothing to recover, 2 invalid input/production, 4 blocked.
 */
import {
  readFileSync, readdirSync, mkdirSync, rmdirSync, renameSync, existsSync,
  writeFileSync, openSync, fsyncSync, closeSync, realpathSync, lstatSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { classifyRuntimeEnvironment, readBoundedJSON } from "./runtime-environment.mjs";

const out = (state, code, details) => {
  console.log(JSON.stringify({ tool: "recover-lock", state, ...details }));
  process.exit(code);
};
const block = (reason, details = {}) => out("BLOCKED", 4, { reason, ...details });

if (process.platform !== "linux") out("BLOCKED", 2, { reason: "Linux /proc required" });
const admission = await classifyRuntimeEnvironment(process.env);
if (!admission.allowed) out("BLOCKED", 2, { reason: admission.reason });

const argv = process.argv.slice(2);
let lockArg, reason, dryRun = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--lock" && i + 1 < argv.length) lockArg = argv[++i];
  else if (argv[i] === "--reason" && i + 1 < argv.length) reason = argv[++i];
  else if (argv[i] === "--dry-run") dryRun = true;
  else out("BLOCKED", 2, { reason: `invalid argument: ${argv[i]}` });
}
if (!lockArg) out("BLOCKED", 2, { reason: "--lock PATH required" });
if (!dryRun && (typeof reason !== "string" || reason.trim().length < 12)) {
  out("BLOCKED", 2, { reason: "--reason of at least 12 characters required" });
}

const requested = resolve(lockArg);
if (!existsSync(dirname(requested))) out("BLOCKED", 2, { reason: "lock directory does not exist" });
const lockFile = join(realpathSync(dirname(requested)), basename(requested));
const transitionDir = `${lockFile}.transition`;
const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();

function proc(pid) {
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const f = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
    return { pid, state: f[0], pgrp: Number(f[2]), session: Number(f[3]), startTime: f[19] };
  } catch (e) {
    if (["ENOENT", "ESRCH"].includes(e.code)) return null;
    throw e;
  }
}
const live = p => p && !["Z", "X"].includes(p.state);
function allProcesses() {
  return readdirSync("/proc").filter(n => /^\d+$/.test(n)).map(n => proc(Number(n))).filter(live);
}
const sameIncarnation = (identity, processes) => Boolean(identity) &&
  processes.some(p => p.pid === identity.pid && p.startTime === String(identity.startTime));
const exists = path => { try { lstatSync(path); return true; } catch { return false; } };

// Any live validation-lock.mjs that is (or may be) using this lock is a contender.
function contenders(processes) {
  const found = [];
  for (const p of processes) {
    if (p.pid === process.pid) continue;
    let cmd;
    try { cmd = readFileSync(`/proc/${p.pid}/cmdline`, "utf8").split("\0"); } catch { continue; }
    if (!cmd.some(a => a.endsWith("validation-lock.mjs"))) continue;
    let target = null;
    try {
      const env = readFileSync(`/proc/${p.pid}/environ`, "utf8").split("\0");
      const entry = env.find(e => e.startsWith("VALIDATION_LOCK_FILE="));
      if (entry) {
        const value = resolve(entry.slice("VALIDATION_LOCK_FILE=".length));
        target = existsSync(dirname(value)) ? join(realpathSync(dirname(value)), basename(value)) : value;
      }
    } catch { /* unreadable environment: treat as possibly this lock */ }
    if (target === null || target === lockFile) found.push({ pid: p.pid, startTime: p.startTime });
  }
  return found;
}

function readLease() {
  if (!exists(lockFile)) return { absent: true };
  let r;
  try { r = readBoundedJSON(lockFile, 1024 * 1024); }
  catch (e) { return { corrupt: e.message }; }
  const ok = r && r.version === 2 && typeof r.bootId === "string" && r.bootId &&
    typeof r.token === "string" && Number.isInteger(r.owner?.pid) &&
    typeof r.owner?.startTime === "string" && Array.isArray(r.observed) &&
    typeof r.phase === "string";
  return ok ? { lease: r } : { corrupt: "unrecognized lease format" };
}

function quiescence(lease, processes) {
  if (lease.bootId !== bootId) return { proof: "previous-boot" };
  if (sameIncarnation(lease.owner, processes)) return { blocked: "lease owner is alive" };
  if (lease.watchdog && sameIncarnation(lease.watchdog, processes)) return { blocked: "lease watchdog is alive" };
  if (lease.phase === "launching" && !lease.group) return { blocked: "interrupted launch in this boot: child identity unknown" };
  if (lease.group && processes.some(p => p.pgrp === lease.group && p.session === lease.group)) {
    return { blocked: "processes from the lease's process group are alive" };
  }
  if (lease.observed.some(o => sameIncarnation(o, processes))) return { blocked: "an observed workload process is alive" };
  return { proof: "same-boot-owner-and-workload-dead" };
}

function transitionState(processes, leaseFromPreviousBoot) {
  if (!exists(transitionDir)) return { present: false };
  let owner;
  try { owner = readBoundedJSON(join(transitionDir, "owner.json"), 8192); }
  catch { return { present: true, owner: null }; } // ownerless: crash between mkdir and write
  if (!Number.isInteger(owner?.owner?.pid) || typeof owner?.owner?.startTime !== "string") {
    return { present: true, owner: null };
  }
  if (!leaseFromPreviousBoot && sameIncarnation(owner.owner, processes)) {
    return { present: true, blocked: "transition mutex owner is alive" };
  }
  return { present: true, owner: owner.owner };
}

const processes = allProcesses();
const nested = readdirSync(dirname(lockFile)).filter(n => n.startsWith(`${basename(lockFile)}.nested-`));
if (nested.length) block("nested reentry leases present; use the advanced recovery route", { nested });

const read = readLease();
if (read.corrupt) block(`lease unreadable or corrupt (${read.corrupt}); owner-directed recovery required`);
const live_contenders = contenders(processes);
if (live_contenders.length) block("a validation-lock process may be using this lock", { contenders: live_contenders });

let proof = null;
if (read.lease) {
  const q = quiescence(read.lease, processes);
  if (q.blocked) block(q.blocked, { token: read.lease.token, phase: read.lease.phase });
  proof = q.proof;
}
const transition = transitionState(processes, proof === "previous-boot");
if (transition.blocked) block(transition.blocked);
const temps = readdirSync(dirname(lockFile)).filter(n => n.startsWith(`${basename(lockFile)}.write-`));

if (read.absent && !transition.present && !temps.length) out("NOTHING_TO_RECOVER", 0, { lockFile });
// Without a lease, a leftover mutex can only be proven abandoned by the absence of contenders.
proof ??= "no-lease-no-contenders";

const summary = {
  lockFile, proof, currentBootId: bootId,
  lease: read.lease ? { token: read.lease.token, bootId: read.lease.bootId, phase: read.lease.phase,
    recoveryRequired: read.lease.recoveryRequired, owner: read.lease.owner, group: read.lease.group ?? null,
    acquiredAt: read.lease.acquiredAt ?? null } : null,
  transitionPresent: transition.present, transitionOwner: transition.owner ?? null, tempWrites: temps,
};
if (dryRun) out("WOULD_RECOVER", 0, summary);

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const quarantine = join(dirname(lockFile), "lock-recovery", `${stamp}-${basename(lockFile)}`);
mkdirSync(quarantine, { recursive: true, mode: 0o700 });

// Move any stale mutex aside, then hold our own mutex so cooperating
// validation-lock processes wait as "busy" while the lease is moved.
if (transition.present) renameSync(transitionDir, join(quarantine, "transition"));
try { mkdirSync(transitionDir, { mode: 0o700 }); }
catch (e) {
  if (e.code === "EEXIST") block("a contender took the transition mutex during recovery; lease left in place", { quarantine });
  throw e;
}
const guardToken = randomUUID();
writeFileSync(join(transitionDir, "owner.json"),
  JSON.stringify({ token: guardToken, owner: proc(process.pid), recovery: true }), { mode: 0o600 });
let changed = false;
try {
  if (read.lease) {
    const again = readLease();
    if (again.lease?.token !== read.lease.token) changed = true;
    else renameSync(lockFile, join(quarantine, "lease.json"));
  }
  if (!changed) {
    for (const t of temps) renameSync(join(dirname(lockFile), t), join(quarantine, t));
    const record = { ...summary, recoveredAt: new Date().toISOString(), reason, recoveredBy: proc(process.pid) };
    const fd = openSync(join(quarantine, "recovery.json"), "wx", 0o600);
    try { writeFileSync(fd, JSON.stringify(record, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
    const dirFd = openSync(dirname(lockFile), "r");
    try { fsyncSync(dirFd); } finally { closeSync(dirFd); }
  }
} finally {
  try {
    const owner = readBoundedJSON(join(transitionDir, "owner.json"), 8192);
    if (owner.token === guardToken) {
      renameSync(join(transitionDir, "owner.json"), join(quarantine, "recovery-guard.json"));
      rmdirSync(transitionDir);
    }
  } catch { /* preserve uncertain state */ }
}
if (changed) block("lease changed during recovery; left in place", { quarantine });
out("RECOVERED", 0, { ...summary, quarantine });
