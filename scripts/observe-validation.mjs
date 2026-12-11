#!/usr/bin/env node
/**
 * Bridge a short-lived validation observer to a longer-running tier command.
 * A pending observer exits nonzero; only the persisted worker result can prove
 * that the full command finished successfully.
 *
 * Usage: node scripts/observe-validation.mjs start [--wait-ms N] -- <command ...>
 *        node scripts/observe-validation.mjs status <run-id>
 * Terminal records are retained for 30 days. Live and terminal logs are capped at 8 MiB
 * per run and 256 MiB total; when needed, the oldest eligible logs are removed.
 */
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  closeSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  readSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Keep runtime evidence inspectable in the workspace, outside the disposable
// .local skill/task mirror. Logs may include sensitive test output; never commit.
const stateDir = resolve(root, "validation-runs");
const self = fileURLToPath(import.meta.url);
// The observed standard tier has two distinct bounded phases: the serial-lock
// queue timeout and the post-acquisition tier budget. Waiting for the queue
// must not consume the execution window; include a small margin for watchdog
// process-group cleanup and terminal-record publication.
const SERIAL_LOCK_QUEUE_TIMEOUT_MS = 3 * 60 * 60 * 1000;
const STANDARD_TIER_EXECUTION_BUDGET_MS = 30 * 60 * 1000;
const TERMINAL_CLEANUP_GRACE_MS = 30_000;
export const MAX_WAIT_MS =
  SERIAL_LOCK_QUEUE_TIMEOUT_MS
  + STANDARD_TIER_EXECUTION_BUDGET_MS
  + TERMINAL_CLEANUP_GRACE_MS;
export const VALIDATION_RUN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const VALIDATION_RUN_MAX_LOG_BYTES = 8 * 1024 * 1024;
export const VALIDATION_TOTAL_LOG_BUDGET_BYTES = 256 * 1024 * 1024;
export const VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES = 64 * 1024;
const FAILURE_EVIDENCE_SCAN_BYTES = 2 * 1024 * 1024;
const COMPACT_LOG_HEAD_BYTES = 128 * 1024;
const LIVE_LOG_TRUNCATION_MARKER = Buffer.from(
  "\n\n[observe-validation] log truncated: output exceeded per-run limit; retained beginning and end\n\n",
);

// Drain both child pipes even after reaching the disk limit. Keep a bounded
// circular tail in memory so final failure diagnostics survive verbose output.
function boundedRunLog(path) {
  const fd = openSync(path, "r+");
  const prefixLimit = VALIDATION_RUN_MAX_LOG_BYTES - LIVE_LOG_TRUNCATION_MARKER.length;
  const tail = Buffer.alloc(prefixLimit - COMPACT_LOG_HEAD_BYTES);
  let position = 0;
  let tailPosition = 0;
  let truncated = false;
  let error = null;
  const writeAll = (bytes, at) => {
    let offset = 0;
    while (offset < bytes.length) {
      const written = writeSync(fd, bytes, offset, bytes.length - offset, at + offset);
      if (written === 0) throw new Error("validation log write made no progress");
      offset += written;
    }
  };
  return {
    append(bytes) {
      if (error) return;
      try {
        // Only the last tail.length bytes of a large chunk need to be copied.
        const retained = bytes.subarray(Math.max(0, bytes.length - tail.length));
        const first = Math.min(retained.length, tail.length - tailPosition);
        retained.copy(tail, tailPosition, 0, first);
        retained.copy(tail, 0, first);
        tailPosition = (tailPosition + retained.length) % tail.length;
        const prefix = bytes.subarray(0, Math.max(0, prefixLimit - position));
        writeAll(prefix, position);
        position += prefix.length;
        if (!truncated && prefix.length < bytes.length) {
          writeAll(LIVE_LOG_TRUNCATION_MARKER, position);
          truncated = true;
        }
      } catch (failure) {
        error = failure;
      }
    },
    finish() {
      try {
        if (!error && truncated) {
          // Rewrite only within the existing cap, without a second on-disk copy.
          const head = readAt(fd, 0, COMPACT_LOG_HEAD_BYTES);
          writeAll(LIVE_LOG_TRUNCATION_MARKER, head.length);
          writeAll(tail.subarray(tailPosition), head.length + LIVE_LOG_TRUNCATION_MARKER.length);
          writeAll(tail.subarray(0, tailPosition),
            head.length + LIVE_LOG_TRUNCATION_MARKER.length + tail.length - tailPosition);
          ftruncateSync(fd, VALIDATION_RUN_MAX_LOG_BYTES);
        }
      } catch (failure) {
        error = failure;
      } finally {
        closeSync(fd);
      }
      return { logTruncated: truncated, ...(error ? { retentionError: error.message } : {}) };
    },
  };
}

function writeState(path, state) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(state)}\n`, { flag: "wx", mode: 0o600 });
  renameSync(temp, path);
}

function readState(id, directory = stateDir) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("invalid run ID");
  return JSON.parse(readFileSync(join(directory, `${id}.json`), "utf8"));
}

function workerAlive(state) {
  try {
    // Start ticks distinguish a reused PID from the original worker.
    const raw = readFileSync(`/proc/${state.pid}/stat`, "utf8");
    const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
    if (fields[0] === "Z") return false;
    return fields[19] === state.startTicks;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ESRCH") return false;
    throw new Error(`could not verify observer worker ${state.pid}: ${error.message}`);
  }
}

function startTicks(pid) {
  const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
  return raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
}

function unlinkIfPresent(path) {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

function readAt(fd, position, length) {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const count = readSync(fd, buffer, offset, length - offset, position + offset);
    if (count === 0) break;
    offset += count;
  }
  return buffer.subarray(0, offset);
}

function readTail(path, maxBytes) {
  let fd;
  try {
    fd = openSync(path, "r");
    const stats = fstatSync(fd);
    const length = Math.min(stats.size, maxBytes);
    return readAt(fd, stats.size - length, length).toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function decodeAtMost(bytes, maxBytes) {
  let text = bytes.toString("utf8");
  while (Buffer.byteLength(text, "utf8") > maxBytes) {
    text = text.slice(0, -1);
  }
  return text;
}

function boundedDiagnosticExcerpt(log) {
  const marker = "Jest failure diagnostics:";
  const start = log.lastIndexOf(marker);
  const relevant = start >= 0 ? log.slice(start) : log;
  const bytes = Buffer.from(relevant, "utf8");
  if (bytes.byteLength <= VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES) return relevant;

  const notice = "\n[observe-validation] failure diagnostics excerpt truncated\n";
  const noticeBytes = Buffer.byteLength(notice);
  const headBytes = VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES - noticeBytes - 16 * 1024;
  const tailBytes = VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES - noticeBytes - headBytes;
  return decodeAtMost(Buffer.concat([
    bytes.subarray(0, headBytes),
    Buffer.from(notice),
    bytes.subarray(bytes.byteLength - tailBytes),
  ]), VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES);
}

function compactTerminalLog(path) {
  let fd;
  try {
    fd = openSync(path, "r");
    const stats = fstatSync(fd);
    if (stats.size <= VALIDATION_RUN_MAX_LOG_BYTES) return false;

    const marker = `\n\n[observe-validation] log truncated: ${stats.size} bytes; retained beginning and end\n\n`;
    const markerBytes = Buffer.from(marker);
    const headBytes = Math.min(
      COMPACT_LOG_HEAD_BYTES,
      VALIDATION_RUN_MAX_LOG_BYTES - markerBytes.byteLength,
    );
    const tailBytes = VALIDATION_RUN_MAX_LOG_BYTES - markerBytes.byteLength - headBytes;
    const head = readAt(fd, 0, headBytes);
    const tail = readAt(fd, stats.size - tailBytes, tailBytes);
    const compacted = Buffer.concat([head, markerBytes, tail]);
    closeSync(fd);
    fd = undefined;

    const temp = `${path}.${process.pid}.tmp`;
    try {
      writeFileSync(temp, compacted, { flag: "wx", mode: 0o600 });
      renameSync(temp, path);
    } catch (error) {
      unlinkIfPresent(temp);
      throw error;
    }
    return true;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function isTerminalState(state, id) {
  return Boolean(
    state
    && typeof state === "object"
    && !Array.isArray(state)
    && state.id === id
    && (state.status === "PASSED" || state.status === "FAILED")
    && typeof state.completedAt === "string"
    && Number.isFinite(Date.parse(state.completedAt)),
  );
}

function prepareTerminalRun(recordPath, state) {
  if (
    typeof state.log !== "string"
    || resolve(state.log) !== resolve(recordPath.replace(/\.json$/, ".log"))
  ) {
    return state;
  }

  let logStats;
  try {
    logStats = lstatSync(state.log);
  } catch (error) {
    if (error.code === "ENOENT") return state;
    throw error;
  }
  if (!logStats.isFile()) return state;

  let updated = state;
  if (state.status === "FAILED") {
    const tail = readTail(state.log, FAILURE_EVIDENCE_SCAN_BYTES);
    if (tail !== null) {
      const evidence = getFailureEvidenceFromLog(tail, state.exitCode ?? 1);
      updated = {
        ...state,
        ...(!state.failureStep && evidence.failureStep ? {
          failureStep: evidence.failureStep,
          failureStepExitCode: evidence.failureStepExitCode,
          failureStepExitSignal: evidence.failureStepExitSignal,
        } : {}),
        ...(!state.failureDiagnostics && evidence.failureDiagnostics
          ? { failureDiagnostics: evidence.failureDiagnostics }
          : {}),
      };
      if (JSON.stringify(updated) !== JSON.stringify(state)) writeState(recordPath, updated);
    }
  }

  compactTerminalLog(state.log);
  return updated;
}

export function cleanupExpiredRuns(
  directory = stateDir,
  now = Date.now(),
  protectedRunId = null,
) {
  if (!Number.isFinite(now)) throw new TypeError("cleanup time must be a finite timestamp");
  const cutoff = now - VALIDATION_RUN_RETENTION_MS;
  let removedRecords = 0;
  let removedLogs = 0;
  const terminalRuns = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const match = /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.json$/i.exec(entry.name);
    if (!entry.isFile() || !match) continue;

    const [, id] = match;
    const recordPath = join(directory, entry.name);
    let state;
    let recordStats;
    try {
      recordStats = lstatSync(recordPath);
      state = JSON.parse(readFileSync(recordPath, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT" || error instanceof SyntaxError) continue;
      throw error;
    }
    if (!recordStats.isFile() || !isTerminalState(state, id)) continue;

    const completedAt = Date.parse(state.completedAt);
    const logPath = join(directory, `${id}.log`);
    if (typeof state.log !== "string" || resolve(state.log) !== resolve(logPath)) continue;

    let logStats = null;
    try {
      logStats = lstatSync(logPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (logStats && !logStats.isFile()) continue;

    const expired = completedAt < cutoff && recordStats.mtimeMs < cutoff;
    if (expired && (!logStats || logStats.mtimeMs < cutoff)) {
      // Remove the log first so a failed record unlink never discards terminal
      // status evidence. A missing log is safe: the terminal record is still old.
      if (logStats && unlinkIfPresent(logPath)) removedLogs += 1;
      if (unlinkIfPresent(recordPath)) removedRecords += 1;
      continue;
    }

    state = prepareTerminalRun(recordPath, state);
    let currentLogStats = null;
    try {
      currentLogStats = lstatSync(logPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    terminalRuns.push({
      id,
      completedAt,
      recordPath,
      logPath,
      logSize: currentLogStats?.isFile() ? currentLogStats.size : 0,
    });
  }

  const totalLogBytes = terminalRuns.reduce((sum, run) => sum + run.logSize, 0);
  if (totalLogBytes > VALIDATION_TOTAL_LOG_BUDGET_BYTES) {
    const newestRun = [...terminalRuns].sort((left, right) => right.completedAt - left.completedAt)[0];
    const protectedIds = new Set([protectedRunId, newestRun?.id].filter(Boolean));
    let remainingBytes = totalLogBytes;
    for (const run of terminalRuns
      .filter((candidate) => !protectedIds.has(candidate.id))
      .sort((left, right) => left.completedAt - right.completedAt)) {
      if (remainingBytes <= VALIDATION_TOTAL_LOG_BUDGET_BYTES) break;
      let logStats;
      try {
        logStats = lstatSync(run.logPath);
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
      if (!logStats.isFile()) continue;
      if (unlinkIfPresent(run.logPath)) removedLogs += 1;
      remainingBytes -= logStats.size;
    }
  }

  return { removedRecords, removedLogs };
}

function lastRunTierStep(logPath) {
  try {
    return lastRunTierStepFromLog(readFileSync(logPath, "utf8"));
  } catch {
    // A missing or unreadable log must not hide the worker-loss failure.
    return null;
  }
}

function lastRunTierStepFromLog(log) {
  const marker = /━━━ \[run-tier\] step: ([^\r\n]+?) ━━━/g;
  let lastStep = null;
  for (const match of log.matchAll(marker)) {
    const step = match[1].trim();
    if (step) lastStep = step;
  }
  return lastStep;
}

function failurePhasesFromLog(log) {
  return [...new Set(
    [...log.matchAll(/\bphase=([a-z0-9-]+)/g)].map((match) => match[1]),
  )];
}

function getFailureEvidenceFromLog(log, exitCode) {
  const failurePhases = failurePhasesFromLog(log);
  const withFailurePhases = (evidence) => failurePhases.length > 0
    ? { ...evidence, failurePhases }
    : evidence;

  const tierFailure = [...log.matchAll(
    /\[run-tier\] FAILED at step "([^"]+)" \(exit ([^)]+)\)/g,
  )].at(-1);
  if (tierFailure) {
    const stepExit = tierFailure[2];
    return withFailurePhases({
      failureStep: tierFailure[1],
      failureStepExitCode: /^\d+$/.test(stepExit) ? Number(stepExit) : null,
      failureStepExitSignal: stepExit.startsWith("signal ") ? stepExit.slice("signal ".length) : null,
      failureDiagnostics: boundedDiagnosticExcerpt(log),
    });
  }

  if (/\[validation-preflight\].*(?:ERROR|Refusing)/.test(log)) {
    return withFailurePhases({
      failureStep: "validation-preflight",
      failureStepExitCode: exitCode,
      failureStepExitSignal: null,
      failureDiagnostics: boundedDiagnosticExcerpt(log),
    });
  }

  const lastStep = lastRunTierStepFromLog(log);
  return withFailurePhases({
    ...(lastStep
      ? { failureStep: lastStep, failureStepExitCode: exitCode, failureStepExitSignal: null }
      : {}),
    failureDiagnostics: boundedDiagnosticExcerpt(log),
  });
}

function getFailureEvidence(logPath, exitCode) {
  const log = readTail(logPath, FAILURE_EVIDENCE_SCAN_BYTES);
  return log === null ? {} : getFailureEvidenceFromLog(log, exitCode);
}

export function status(id, directory = stateDir) {
  let state = readState(id, directory);
  if (state.status === "RUNNING") {
    try {
      if (!workerAlive(state)) {
        // The worker publishes its terminal record immediately before exit.
        // Re-read after observing it gone so a record written between our
        // initial read and liveness check is not overwritten as worker loss.
        const latest = readState(id, directory);
        if (latest.status !== "RUNNING") {
          state = latest;
        } else {
          const lastStep = lastRunTierStep(latest.log);
          const failurePhases = getFailureEvidence(latest.log, 1).failurePhases;
          const failure = `observer worker ${latest.pid} exited without recording a terminal result` +
            (lastStep ? `; last validation step: ${lastStep}` : "");
          state = {
            ...latest,
            status: "FAILED",
            exitCode: 1,
            signal: null,
            failureStep: "observer-worker",
            ...(failurePhases?.length ? { failurePhases } : {}),
            lastStep,
            error: failure,
            completedAt: new Date().toISOString(),
          };
          writeState(join(directory, `${id}.json`), state);
        }
      }
    } catch (error) {
      const failurePhases = getFailureEvidence(state.log, 1).failurePhases;
      state = {
        ...state,
        status: "FAILED",
        exitCode: 1,
        signal: null,
        failureStep: "observer-worker",
        ...(failurePhases?.length ? { failurePhases } : {}),
        error: error.message,
        completedAt: new Date().toISOString(),
      };
      writeState(join(directory, `${id}.json`), state);
    }
  }
  let logAvailable = false;
  try {
    logAvailable = lstatSync(state.log).isFile();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  console.log(
    `[observe-validation] ${state.status} ${id}: ${state.command.join(" ")}; log: ${state.log}` +
    `${logAvailable ? "" : " (not retained)"}`,
  );
  if (state.status === "RUNNING") return 75;
  console.log(`[observe-validation] exit=${state.exitCode} signal=${state.signal ?? "none"} completed=${state.completedAt}`);
  if (state.failureStep) {
    const stepExit = state.failureStepExitCode === undefined
      ? ""
      : ` (step exit=${state.failureStepExitCode ?? "unknown"}` +
        `${state.failureStepExitSignal ? `, signal=${state.failureStepExitSignal}` : ""})`;
    console.error(
      `[observe-validation] failure-step=${state.failureStep}${stepExit}` +
      `${state.error ? `: ${state.error}` : ""}`,
    );
  }
  if (state.failurePhases?.length) {
    console.error(`[observe-validation] failure-phases=${state.failurePhases.join(",")}`);
  }
  if (!logAvailable && typeof state.failureDiagnostics === "string" && state.failureDiagnostics) {
    console.error(`[observe-validation] retained failure diagnostics:\n${state.failureDiagnostics}`);
  }
  if (state.retentionError) {
    console.error(`[observe-validation] log retention warning: ${state.retentionError}`);
  }
  return state.exitCode === 0 && state.status === "PASSED" ? 0 : state.exitCode || 1;
}

export function reportDeadlineResult(id, directory = stateDir) {
  const exitCode = status(id, directory);
  if (exitCode === 75) {
    console.error(`[observe-validation] PENDING ${id}: service observation window ended; run is still active. ` +
      `Check terminal evidence with: node scripts/observe-validation.mjs status ${id}`);
  }
  return exitCode;
}

async function worker(id, command) {
  const path = join(stateDir, `${id}.json`);
  // The detached worker may be scheduled before its launcher publishes state.
  let state;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      state = readState(id);
      break;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await new Promise((done) => setTimeout(done, 50));
    }
  }
  if (!state) throw new Error("launcher did not publish run state");
  const log = boundedRunLog(state.log);
  let logFinished = false;
  let child;
  let interrupted = null;
  try {
    child = spawn(command[0], command.slice(1), {
      cwd: root,
      // Use the plan context captured by start, rather than relying on an
      // incidental environment inherited by the detached worker.
      env: { ...process.env, TASK_PLAN_FILE: state.taskPlanFile ?? "" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    child.stdout.on("data", (bytes) => log.append(bytes));
    child.stderr.on("data", (bytes) => log.append(bytes));
    for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
      process.on(signal, () => {
        interrupted = signal;
        try { process.kill(-child.pid, signal); } catch { /* already exited */ }
      });
    }
    const result = await new Promise((done) => {
      child.once("error", (error) => done({ code: 1, error: error.message }));
      child.once("close", (code, signal) => done({ code, signal }));
    });
    const exitCode = interrupted || result.signal ? 1 : result.code ?? 1;
    const logMetadata = log.finish();
    logFinished = true;
    const failureEvidence = exitCode === 0 ? {} : getFailureEvidence(state.log, exitCode);
    const terminalState = {
      ...state,
      status: exitCode === 0 ? "PASSED" : "FAILED",
      exitCode,
      signal: interrupted ?? result.signal ?? null,
      error: result.error ?? null,
      ...logMetadata,
      ...failureEvidence,
      completedAt: new Date().toISOString(),
    };
    // Publish terminal evidence before compacting. A crash during log cleanup
    // must never turn an active record into a pass or discard the result.
    writeState(path, terminalState);
    try {
      cleanupExpiredRuns(stateDir, Date.now(), id);
    } catch (error) {
      // Retention housekeeping cannot rewrite the validation outcome. Preserve
      // the issue in the record so operators can see when the budget could not
      // be enforced (for example, because the filesystem is full).
      writeState(path, { ...terminalState, retentionError: error.message });
    }
  } finally {
    if (!logFinished) log.finish();
  }
}

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  if (mode === "status") return status(args[0]);
  if (mode === "worker") {
    const separator = args.indexOf("--");
    if (separator < 0 || separator === args.length - 1) throw new Error("worker command missing");
    await worker(args[0], args.slice(separator + 1));
    return 0;
  }
  if (mode !== "start") throw new Error("expected start or status");
  const separator = args.indexOf("--");
  if (separator < 0 || separator === args.length - 1) throw new Error("command missing");
  const options = args.slice(0, separator);
  const waitMs = options.length === 0 ? MAX_WAIT_MS : Number(options[1]);
  if (options.length && (options.length !== 2 || options[0] !== "--wait-ms")) throw new Error("invalid start options");
  if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > MAX_WAIT_MS) throw new Error("invalid wait duration");
  const command = args.slice(separator + 1);
  const cleanup = cleanupExpiredRuns();
  if (cleanup.removedRecords > 0 || cleanup.removedLogs > 0) {
    console.log(
      `[observe-validation] removed ${cleanup.removedRecords} expired terminal record(s) and ` +
      `${cleanup.removedLogs} terminal log(s); limits: ${VALIDATION_RUN_MAX_LOG_BYTES} bytes/run, ` +
      `${VALIDATION_TOTAL_LOG_BUDGET_BYTES} bytes total, 30 days`,
    );
  }
  const id = randomUUID();
  const log = join(stateDir, `${id}.log`);
  // The worker owns the command, not the service's process group. Never report
  // a pass until its terminal evidence is present.
  const fd = openSync(log, "wx", 0o600);
  closeSync(fd);
  const child = spawn(process.execPath, [self, "worker", id, "--", ...command], {
    cwd: root,
    env: process.env,
    stdio: "ignore",
    detached: true,
  });
  const path = join(stateDir, `${id}.json`);
  try {
    writeState(path, {
      id, pid: child.pid, startTicks: startTicks(child.pid), status: "RUNNING",
      command, log, taskPlanFile: process.env.TASK_PLAN_FILE ?? "", startedAt: new Date().toISOString(),
    });
  } catch (error) {
    try { process.kill(child.pid, "SIGTERM"); } catch { /* child already exited */ }
    throw error;
  }
  child.unref();
  console.log(`[observe-validation] started ${id}; check later with: node scripts/observe-validation.mjs status ${id}`);
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, Math.min(1000, deadline - Date.now())));
    const state = readState(id);
    try {
      if (state.status !== "RUNNING" || !workerAlive(state)) return status(id);
    } catch {
      return status(id);
    }
  }
  return reportDeadlineResult(id);
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(`[observe-validation] ERROR: ${error.message}`);
    process.exitCode = 1;
  });
}