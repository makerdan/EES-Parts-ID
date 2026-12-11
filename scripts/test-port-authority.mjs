#!/usr/bin/env node
/**
 * Deterministic black-box tests for the validation lock and port cleanup
 * recovery contracts. These tests intentionally run the production scripts in
 * child processes instead of importing implementation details.
 */
import "./test/private-fixture-root.mjs";
import {
  accessSync,
  chmodSync,
  existsSync,
  copyFileSync,
  constants,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { getValidationHostTools } from "./validation-steps.mjs";
import { runFinalizationTests } from "./test/worker-finalization-fixtures.mjs";
import { runNestedFinalizationTests } from "./test/nested-finalization-fixtures.mjs";
import { runRecoveryTests } from "./test/lease-recovery-fixtures.mjs";
import { runProofRetentionTests } from "./test/proof-retention-fixtures.mjs";
import { createFixtureProofRoot, finishFixtureProofRoot } from "./test/fixture-proof-lifetime.mjs";
import { evidenceTree } from "./lib/lease-recovery.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const SERIAL_LOCK = join(ROOT, "scripts", "serial-lock.mjs");
const SERIAL_LOCK_CRITICAL = join(ROOT, "scripts", "serial-lock-critical.mjs");
const FREE_PORTS = join(ROOT, "scripts", "free-ports.mjs");
const PORT_CHECK = join(ROOT, "scripts", "check-hardcoded-ports.sh");
const SLEEP_CODE = "setTimeout(() => process.exit(0), Number(process.argv[1]))";
const MARK_CODE =
  "require('node:fs').appendFileSync(process.argv[1], process.argv[2] + '\\n')";
const MARK_AND_SLEEP_CODE = [
  "const fs = require('node:fs');",
  "fs.appendFileSync(process.argv[1], process.argv[2] + '\\n');",
  "setTimeout(() => process.exit(0), Number(process.argv[3]));",
].join("");
const EXCLUSIVE_MARK_CODE = [
  "const fs = require('node:fs');",
  "const guard = process.argv[1];",
  "const marker = process.argv[2];",
  "const label = process.argv[3];",
  "const duration = Number(process.argv[4] || 150);",
  "let fd;",
  "try { fd = fs.openSync(guard, 'wx'); }",
  "catch { fs.appendFileSync(marker, 'OVERLAP\\n'); process.exit(9); }",
  "fs.appendFileSync(marker, label + ':start\\n');",
  "setTimeout(() => {",
  "  fs.closeSync(fd);",
  "  fs.rmSync(guard, { force: true });",
  "  fs.appendFileSync(marker, label + ':end\\n');",
  "}, duration);",
].join("");
const SERVER_CODE = [
  "const net = require('node:net');",
  "const server = net.createServer();",
  "server.listen(0, '127.0.0.1', () => console.log('PORT:' + server.address().port));",
  "setInterval(() => {}, 1000);",
].join("");
const SIGNAL_IGNORING_TREE_CODE = [
  "const fs = require('node:fs');",
  "const { spawn } = require('node:child_process');",
  "const marker = process.argv[1];",
  "const child = spawn(process.execPath, ['-e', \"process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)\"], { detached: false, stdio: 'ignore' });",
  "fs.writeFileSync(marker, `${process.pid}\\n${child.pid}\\n`);",
  "process.on('SIGTERM', () => {});",
  "setInterval(() => {}, 1000);",
].join("");
const RECOVERABLE_WORKER_CODE = [
  "const fs = require('node:fs');",
  "const pidFile = process.argv[1];",
  "const marker = process.argv[2];",
  "fs.writeFileSync(pidFile, String(process.pid));",
  "fs.appendFileSync(marker, 'old:start\\n');",
  "process.on('SIGTERM', () => { fs.appendFileSync(marker, 'old:term\\n'); process.exit(0); });",
  "setInterval(() => {}, 1000);",
].join("");
const RECOVERY_SUCCESSOR_CODE = [
  "const fs = require('node:fs');",
  "const oldPid = Number(fs.readFileSync(process.argv[1], 'utf8'));",
  "const marker = process.argv[2];",
  "try { process.kill(oldPid, 0); fs.appendFileSync(marker, 'OVERLAP\\n'); } catch {}",
  "fs.appendFileSync(marker, 'successor\\n');",
].join("");
const SIBLING_BARRIER_CODE = [
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const dir = process.argv[1];",
  "const name = process.argv[2];",
  "const peer = path.join(dir, name === 'sibling-a' ? 'sibling-b.started' : 'sibling-a.started');",
  "const deadline = Date.now() + 5000;",
  "fs.writeFileSync(path.join(dir, name + '.started'), String(process.pid));",
  "const delay = ms => new Promise(resolve => setTimeout(resolve, ms));",
  "(async () => {",
  "  while (!fs.existsSync(peer) && Date.now() < deadline) await delay(5);",
  "  if (!fs.existsSync(peer)) process.exit(31);",
  "  fs.writeFileSync(path.join(dir, name + '.overlapped'), 'yes');",
  "  while (!fs.existsSync(path.join(dir, 'release-siblings')) && Date.now() < deadline) await delay(5);",
  "  if (!fs.existsSync(path.join(dir, 'release-siblings'))) process.exit(32);",
  "})().catch(error => { console.error(error); process.exit(33); });",
].join("");
const SIBLING_ORCHESTRATOR_CODE = [
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const { spawn } = require('node:child_process');",
  "const serialLock = process.argv[1];",
  "const resource = process.argv[2];",
  "const dir = process.argv[3];",
  `const siblingCode = ${JSON.stringify(SIBLING_BARRIER_CODE)};`,
  "(async () => {",
  "  const children = ['sibling-a', 'sibling-b'].map(name => spawn(process.execPath, [",
  "    serialLock, '--resource', resource, '--priority', '1', '--',",
  "    process.execPath, '-e', siblingCode, dir, name,",
  "  ], { stdio: 'inherit' }));",
  "  const codes = await Promise.all(children.map(child => new Promise(resolve => {",
  "    child.once('error', () => resolve(1));",
  "    child.once('close', code => resolve(code ?? 1));",
  "  })));",
  "  if (codes.some(code => code !== 0)) process.exit(34);",
  "  fs.appendFileSync(path.join(dir, 'events.log'), 'outer:finished\\n');",
  "})().catch(error => { console.error(error); process.exit(35); });",
].join("");
const SIBLING_WAITER_CODE =
  "require('node:fs').appendFileSync(process.argv[1], 'waiter:started\\n')";

// An enclosing owned supervisor checks enrolled lease proof after this suite
// exits. Its lifetime is longer than the suite's, even on assertion failure.
const testRoot = createFixtureProofRoot("port-authority-");
const results = [];
const nestedOnly = process.argv[2] === "--nested-only";
const ownerRecoveryOnly = process.argv[2] === "--owner-recovery-only";
if (process.argv.length > (nestedOnly || ownerRecoveryOnly ? 3 : 2)) {
  throw new Error("Usage: test-port-authority.mjs [--nested-only|--owner-recovery-only]");
}
const fixtureEnv = {
  ...process.env,
  OWNED_WORKER_PARENT_STATE: "",
  OWNED_COMMAND_STATE_POINTER: "",
  VALIDATION_STEP_TOKEN: "",
};

function uniqueName(label) {
  return `task987-${label}-${process.pid}-${results.length}`;
}

function lockEnv(lockFile, overrides = {}) {
  return {
    ...fixtureEnv,
    SERIAL_LOCK_FILE: lockFile,
    SERIAL_LOCK_POLL_MS: "10",
    SERIAL_LOCK_TIMEOUT_MS: "5000",
    SERIAL_LOCK_HEARTBEAT_MS: "1000",
    SERIAL_LOCK_STALE_HEARTBEAT_MS: "10000",
    SERIAL_LOCK_MAX_HOLD_MS: "10000",
    SERIAL_LOCK_QUEUE_DIR: join(testRoot, "queues", basename(lockFile, ".lock")),
    SERIAL_LOCK_HELD_PID: "",
    SERIAL_LOCK_HELD_RESOURCES: "",
    OWNED_WORKER_STATE_ROOT: join(testRoot, "standalone-workers"),
    // Each black-box fixture is its own root. Expected corrupt/killed proof
    // must retain its PRIVATE lease, not enrol an intentional fault as a
    // successful resource dependency of the suite's enclosing validation.
    // Kernel descendant containment is unchanged; real nested callers inherit
    // their immediate fixture supervisor's parent state at dispatch.
    OWNED_WORKER_PARENT_STATE: "",
    ...overrides,
  };
}

function runProcess(command, args, env = fixtureEnv, timeoutMs = 7000, cwd = ROOT) {
  return new Promise((resolveResult) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      child.kill("SIGKILL");
      finish(124, "timeout");
    }, timeoutMs);
    timer.unref();

    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", (error) => finish(1, error.message));
    child.on("close", (code, signal) => finish(code ?? 1, signal ?? ""));

    function finish(code, signal) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult({ child, code, signal, output });
    }
  });
}

function lockArgs(resource, lockFile, priority, command) {
  return [
    SERIAL_LOCK,
    "--resource",
    resource,
    "--priority",
    String(priority),
    "--",
    ...command,
  ];
}

function criticalArgs(lockFile, resource, operation, token) {
  return [
    "--exclusive",
    join(testRoot, `${basename(lockFile, ".lock")}.guard`),
    process.execPath,
    SERIAL_LOCK_CRITICAL,
    lockFile,
    resource,
    "1",
    String(process.pid),
    "",
    "10000",
    "10000",
    operation,
    token,
  ];
}

function queueDirFor(resource) {
  return join(testRoot, "queues", resource);
}

function findExecutable(name) {
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Keep searching the host PATH.
    }
  }
  throw new Error(`could not resolve required host utility "${name}"`);
}

function createIsolatedValidationPath({
  tier = "fast",
  omittedTool = null,
  failingTool = null,
  hangingTool = null,
} = {}) {
  const isolatedPath = join(
    testRoot,
    `isolated-path-${tier}-${omittedTool ?? "complete"}-${failingTool ?? "healthy"}`,
  );
  mkdirSync(isolatedPath, { recursive: true });
  const hostPath = process.env.PATH ?? "";
  for (const requirement of getValidationHostTools(tier)) {
    if (requirement.name === omittedTool) continue;
    const wrapperPath = join(isolatedPath, requirement.name);
    if (requirement.name === failingTool) {
      writeFileSync(wrapperPath, "#!/bin/sh\nexit 42\n", { mode: 0o755 });
      continue;
    }
    if (requirement.name === hangingTool) {
      writeFileSync(wrapperPath, "#!/bin/sh\nwhile :; do :; done\n", { mode: 0o755 });
      continue;
    }
    const executable = findExecutable(requirement.name);
    writeFileSync(
      wrapperPath,
      [
        `#!${process.execPath}`,
        "const { spawnSync } = require('node:child_process');",
        `const result = spawnSync(${JSON.stringify(executable)}, process.argv.slice(2), {`,
        "  stdio: 'inherit',",
        `  env: { ...process.env, PATH: ${JSON.stringify(hostPath)} },`,
        "});",
        "process.exit(result.status ?? 1);",
        "",
      ].join("\n"),
    );
    chmodSync(wrapperPath, 0o755);
  }
  return isolatedPath;
}

function spawnLock(resource, lockFile, priority, command, overrides = {}) {
  const child = spawn(process.execPath, lockArgs(resource, lockFile, priority, command), {
    cwd: ROOT,
    env: lockEnv(lockFile, overrides),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  const result = new Promise((resolveResult) => {
    child.on("error", (error) => resolveResult({ child, code: 1, output: `${output}${error.message}` }));
    child.on("close", (code, signal) => resolveResult({ child, code: code ?? 1, signal, output }));
  });
  return { child, result };
}

async function waitFor(predicate, label, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
  }
  throw new Error(`timed out waiting for ${label}`);
}

function hasAttachedWorker(lockFile, pidFile) {
  try {
    const commandPid = Number(readFileSync(pidFile, "utf8").trim());
    const lease = readFileSync(lockFile, "utf8").split("\n");
    const supervisorPid = Number(lease[5]);
    if (!Number.isSafeInteger(commandPid) || commandPid <= 0 ||
        !Number.isSafeInteger(supervisorPid) || supervisorPid <= 0) return false;
    const fields = (pid) => {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/);
    };
    const supervisor = fields(supervisorPid);
    const command = fields(commandPid);
    const state = JSON.parse(readFileSync(lease[7], "utf8"));
    // The lease owns the subreaper, not its command. Verify complete live
    // supervisor identity plus the command's actual parent before aging it.
    return supervisor[0] !== "Z" && command[0] !== "Z" &&
      /^\d+$/.test(lease[6]?.trim() ?? "") && supervisor[19] === lease[6].trim() &&
      Number(command[1]) === supervisorPid &&
      state.version === 1 && state.pid === supervisorPid && state.phase === "running";
  } catch {
    // Command startup, lease attachment and supervisor state are separate publications.
    return false;
  }
}

async function waitForAttachedWorker(lockFile, pidFile, label) {
  await waitFor(() => hasAttachedWorker(lockFile, pidFile), label);
}

async function stopRecoveryHolder(holder, label) {
  if (!holder || holder.child.exitCode !== null || holder.child.signalCode !== null) return;
  // Let the wrapper terminate its detached worker before releasing ownership.
  holder.child.kill("SIGTERM");
  await waitFor(
    () => holder.child.exitCode !== null || holder.child.signalCode !== null,
    `${label} cleanup`,
    3000,
  );
}

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

function writeLock(lockFile, { pid, acquiredAt, startTicks = "" }) {
  mkdirSync(resolve(lockFile, ".."), { recursive: true });
  writeFileSync(lockFile, `${pid}\n${acquiredAt}\n0\n${startTicks}\nfixture-token\n\n\n@reserved-v1\n`);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function testBootId() {
  return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
}

function testProcessStartTicks(pid) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  return stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
}

function unusedPid(start) {
  let pid = start;
  while (existsSync(`/proc/${pid}`)) pid += 1;
  return pid;
}

function createOwnerRecoveryFixture(label, options = {}) {
  const workspaceRoot = mkdtempSync(join(testRoot, `owner-recovery-${label}-`));
  const localDir = join(workspaceRoot, ".local");
  const resource = options.resource ?? "validation";
  const lockFile = join(localDir, `serial-${resource}.lock`);
  const queueDir = join(localDir, "serial-lock-queues", resource);
  mkdirSync(localDir, { recursive: true, mode: 0o700 });
  mkdirSync(queueDir, { recursive: true, mode: 0o700 });

  const ownerPid = options.ownerPid ?? unusedPid(980_000_000);
  const workerPid = options.workerPid ?? unusedPid(981_000_000);
  const ownerStartTicks = options.ownerStartTicks ??
    (ownerPid === process.pid ? testProcessStartTicks(ownerPid) : "1200");
  const workerStartTicks = options.workerStartTicks ??
    (workerPid === process.pid ? testProcessStartTicks(workerPid) : "3400");
  const token = `owner-recovery-${label}-${process.pid}`;
  const tokenSha256 = sha256(Buffer.from(token));
  const workerStatePath = join(`${lockFile}.workers`, tokenSha256, "state.json");
  mkdirSync(resolve(workerStatePath, ".."), { recursive: true, mode: 0o700 });
  const recordedBootId = options.recordedBootId ?? `foreign-boot-${label}`;
  const state = {
    version: 1,
    proofVersion: 1,
    pid: workerPid,
    startTicks: workerStartTicks,
    bootId: recordedBootId,
    ownerPid,
    ownerStartTicks,
    leaseFile: lockFile,
    leaseToken: token,
    phase: options.phase ?? "running",
    code: Object.hasOwn(options, "code") ? options.code : null,
    reaped: options.reaped ?? false,
  };
  if (options.omitReaped) delete state.reaped;
  const stateBytes = Buffer.from(`${JSON.stringify(state)}\n`);
  writeFileSync(workerStatePath, stateBytes, { mode: 0o600 });
  const leaseBytes = Buffer.from(
    `${ownerPid}\n1700000000000\n5\n${ownerStartTicks}\n${token}\n` +
    `${workerPid}\n${workerStartTicks}\n${workerStatePath}\n${options.resource ? `${resource}\n` : ""}`,
  );
  writeFileSync(lockFile, leaseBytes, { mode: 0o600 });

  return {
    resource,
    workspaceRoot,
    lockFile,
    queueDir,
    ownerPid,
    ownerStartTicks,
    workerPid,
    workerStartTicks,
    token,
    tokenSha256,
    workerStatePath,
    recordedBootId,
    taskReference: "#2332",
    reason: "Owner-authorized stale validation lease recovery fixture.",
    environmentEvidence: "Disposable isolated task-workspace fixture; no host attestation claimed.",
    leaseBytes,
    stateBytes,
    leaseSha256: sha256(leaseBytes),
    stateSha256: sha256(stateBytes),
  };
}

function ownerRecoveryArgs(fixture, overrides = {}) {
  const value = { ...fixture, ...overrides };
  return [
    "--no-fork",
    "--exclusive",
    "--nonblock",
    `${value.lockFile}.guard`,
    process.execPath,
    SERIAL_LOCK_CRITICAL,
    value.lockFile,
    value.resource,
    "0",
    String(value.ownerPid),
    value.ownerStartTicks,
    "0",
    "0",
    "owner-recover",
    "",
    String(value.workerPid),
    value.workerStartTicks,
    value.workerStatePath,
    value.leaseSha256,
    value.tokenSha256,
    value.stateSha256,
    value.recordedBootId,
    value.taskReference,
    value.reason,
    value.environmentEvidence,
    value.workspaceRoot,
    value.queueDir,
  ];
}

function runOwnerRecovery(fixture, overrides = {}, environment = {}) {
  const env = { ...process.env, ...environment };
  for (const name of [
    "SERIAL_LOCK_RESOURCE",
    "SERIAL_LOCK_FILE",
    "SERIAL_LOCK_INHERITED_FILE",
    "SERIAL_LOCK_QUEUE_DIR",
    "SERIAL_LOCK_HELD_PID",
    "SERIAL_LOCK_HELD_RESOURCES",
    "SERIAL_LOCK_HELD_TOKEN",
    "OWNED_WORKER_LEASE",
    "OWNED_WORKER_TOKEN",
  ]) delete env[name];
  return runProcess(findExecutable("flock"), ownerRecoveryArgs(fixture, overrides), env, 5000);
}

function setMtime(lockFile, mtimeMs) {
  const date = new Date(mtimeMs);
  utimesSync(lockFile, date, date);
}

async function test(name, callback) {
  if (nestedOnly && !name.startsWith("nested ")) return;
  if (ownerRecoveryOnly &&
      !name.startsWith("owner recovery") && !name.startsWith("previous-boot") &&
      !name.startsWith("concurrent owner recovery") && !name.startsWith("ordinary ") &&
      !name.startsWith("automatic recovery")) return;
  try {
    await callback();
    results.push({ name, ok: true });
    console.log(`PASS: ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.error(`FAIL: ${name} — ${error.message}`);
  }
}

await test("serial lock rejects priorities outside the documented 1-9 scale", async () => {
  const resource = uniqueName("invalid-priority");
  const lockFile = join(testRoot, `${resource}.lock`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 10, [process.execPath, "-e", SLEEP_CODE, "1"]),
    lockEnv(lockFile),
  );
  assert(result.code === 2, `invalid priority exited ${result.code}: ${result.output}`);
  assert(result.output.includes("expected an integer from 1 to 9"), `missing priority diagnostic: ${result.output}`);
});

await test("serial lock rejects malformed execution budgets before queueing or child execution", async () => {
  for (const budget of ["", "not-a-number", "0", "-1", "1.5", "2147483648", "9007199254740992"]) {
    const resource = uniqueName(`invalid-budget-${budget || "empty"}`);
    const lockFile = join(testRoot, `${resource}.lock`);
    const queueDir = queueDirFor(resource);
    const marker = join(testRoot, `${resource}.marker`);
    const result = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        MARK_CODE,
        marker,
        "should-not-run",
      ]),
      lockEnv(lockFile, {
        SERIAL_LOCK_BUDGET_MS: budget,
        SERIAL_LOCK_QUEUE_DIR: queueDir,
      }),
    );
    assert(result.code === 2, `invalid budget ${JSON.stringify(budget)} exited ${result.code}: ${result.output}`);
    assert(
      result.output.includes(`invalid SERIAL_LOCK_BUDGET_MS: ${JSON.stringify(budget)}`),
      `missing invalid-budget value diagnostic for ${JSON.stringify(budget)}: ${result.output}`,
    );
    assert(
      result.output.includes("expected a positive integer from 1 to 2147483647 milliseconds"),
      `missing invalid-budget correction for ${JSON.stringify(budget)}: ${result.output}`,
    );
    assert(
      result.output.includes("omit the variable for no execution budget"),
      `missing omitted-budget guidance for ${JSON.stringify(budget)}: ${result.output}`,
    );
    assert(!existsSync(marker), `child ran for invalid budget ${JSON.stringify(budget)}`);
    assert(!existsSync(lockFile), `lock was created for invalid budget ${JSON.stringify(budget)}`);
    assert(!existsSync(queueDir), `queue was created for invalid budget ${JSON.stringify(budget)}`);
  }
});

await test("serial lock rejects malformed timing settings before queueing or child execution", async () => {
  const timingSettings = [
    "SERIAL_LOCK_POLL_MS",
    "SERIAL_LOCK_TIMEOUT_MS",
    "SERIAL_LOCK_HEARTBEAT_MS",
    "SERIAL_LOCK_STALE_HEARTBEAT_MS",
    "SERIAL_LOCK_PRIORITY_GRACE_MS",
    "SERIAL_LOCK_MAX_HOLD_MS",
    "SERIAL_LOCK_KILL_GRACE_MS",
    "SERIAL_LOCK_GROUP_POLL_MS",
  ];
  for (const setting of timingSettings) {
    for (const value of ["", "not-a-number", "0", "-1", "1.5", "2147483648", "9007199254740992"]) {
      const resource = uniqueName(`invalid-${setting.toLowerCase()}-${value || "empty"}`);
      const lockFile = join(testRoot, `${resource}.lock`);
      const queueDir = queueDirFor(resource);
      const marker = join(testRoot, `${resource}.marker`);
      const result = await runProcess(
        process.execPath,
        lockArgs(resource, lockFile, 1, [
          process.execPath,
          "-e",
          MARK_CODE,
          marker,
          "should-not-run",
        ]),
        lockEnv(lockFile, {
          [setting]: value,
          SERIAL_LOCK_QUEUE_DIR: queueDir,
        }),
      );
      assert(
        result.code === 2,
        `invalid ${setting} ${JSON.stringify(value)} exited ${result.code}: ${result.output}`,
      );
      assert(
        result.output.includes(`invalid ${setting}: ${JSON.stringify(value)}`),
        `missing invalid-setting value diagnostic for ${setting}=${JSON.stringify(value)}: ${result.output}`,
      );
      assert(
        result.output.includes("expected a positive integer from 1 to 2147483647 milliseconds"),
        `missing correction for ${setting}=${JSON.stringify(value)}: ${result.output}`,
      );
      assert(
        result.output.includes("omit the variable to use the documented default"),
        `missing default guidance for ${setting}=${JSON.stringify(value)}: ${result.output}`,
      );
      assert(!existsSync(marker), `child ran for invalid ${setting}=${JSON.stringify(value)}`);
      assert(!existsSync(lockFile), `lock was created for invalid ${setting}=${JSON.stringify(value)}`);
      assert(!existsSync(queueDir), `queue was created for invalid ${setting}=${JSON.stringify(value)}`);
    }
  }
});

await test("serial lock rejects a stale threshold at or below heartbeat before side effects", async () => {
  const heartbeatMs = "30000";
  for (const staleMs of ["100", heartbeatMs]) {
    const resource = uniqueName(`contradictory-heartbeat-stale-${staleMs}`);
    const lockFile = join(testRoot, `${resource}.lock`);
    const queueDir = queueDirFor(resource);
    const marker = join(testRoot, `${resource}.marker`);
    const result = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        MARK_CODE,
        marker,
        "should-not-run",
      ]),
      lockEnv(lockFile, {
        SERIAL_LOCK_HEARTBEAT_MS: heartbeatMs,
        SERIAL_LOCK_STALE_HEARTBEAT_MS: staleMs,
        SERIAL_LOCK_QUEUE_DIR: queueDir,
      }),
    );
    assert(result.code === 2, `heartbeat=${heartbeatMs}, stale=${staleMs} exited ${result.code}: ${result.output}`);
    assert(
      result.output.includes(`SERIAL_LOCK_STALE_HEARTBEAT_MS (${staleMs}) must be greater than SERIAL_LOCK_HEARTBEAT_MS (${heartbeatMs})`),
      `diagnostic did not name both settings and their required relationship: ${result.output}`,
    );
    assert(!existsSync(marker), `workload ran for heartbeat=${heartbeatMs}, stale=${staleMs}`);
    assert(!existsSync(lockFile), `lease was created for heartbeat=${heartbeatMs}, stale=${staleMs}`);
    assert(!existsSync(`${lockFile}.guard`), `lease guard was created for heartbeat=${heartbeatMs}, stale=${staleMs}`);
    assert(!existsSync(queueDir), `queue entry was published for heartbeat=${heartbeatMs}, stale=${staleMs}`);
  }
});

await test("serial lock accepts the strict safe heartbeat/stale boundary", async () => {
  const resource = uniqueName("valid-heartbeat-stale-boundary");
  const lockFile = join(testRoot, `${resource}.lock`);
  const queueDir = queueDirFor(resource);
  const marker = join(testRoot, `${resource}.marker`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "ran",
    ]),
    lockEnv(lockFile, {
      SERIAL_LOCK_HEARTBEAT_MS: "100",
      SERIAL_LOCK_STALE_HEARTBEAT_MS: "101",
      SERIAL_LOCK_QUEUE_DIR: queueDir,
    }),
  );
  assert(result.code === 0, `safe boundary timings exited ${result.code}: ${result.output}`);
  assert(readFileSync(marker, "utf8").trim() === "ran", "safe boundary workload did not run");
  assert(!existsSync(lockFile), "safe boundary run left a lease behind");
  assert(!existsSync(queueDir) || readdirSync(queueDir).length === 0, "safe boundary run left a queue entry");
});

await test("serial lock leaves independent queue and cleanup timings configurable", async () => {
  const resource = uniqueName("independent-timing-boundaries");
  const lockFile = join(testRoot, `${resource}.lock`);
  const queueDir = queueDirFor(resource);
  const marker = join(testRoot, `${resource}.marker`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "ran",
    ]),
    lockEnv(lockFile, {
      SERIAL_LOCK_POLL_MS: "20",
      SERIAL_LOCK_TIMEOUT_MS: "1000",
      SERIAL_LOCK_HEARTBEAT_MS: "10",
      SERIAL_LOCK_STALE_HEARTBEAT_MS: "1000",
      SERIAL_LOCK_PRIORITY_GRACE_MS: "50",
      SERIAL_LOCK_MAX_HOLD_MS: "1",
      SERIAL_LOCK_KILL_GRACE_MS: "1",
      SERIAL_LOCK_GROUP_POLL_MS: "20",
      SERIAL_LOCK_QUEUE_DIR: queueDir,
    }),
  );
  assert(result.code === 0, `independent timing values exited ${result.code}: ${result.output}`);
  assert(readFileSync(marker, "utf8").trim() === "ran", "independent timing workload did not run");
  assert(!existsSync(lockFile), "independent timing run left a lease behind");
  assert(!existsSync(queueDir) || readdirSync(queueDir).length === 0, "independent timing run left a queue entry");
});

await test("serial lock uses documented timing defaults when controls are omitted", async () => {
  const resource = uniqueName("omitted-timing-defaults");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const env = lockEnv(lockFile);
  for (const setting of [
    "SERIAL_LOCK_POLL_MS",
    "SERIAL_LOCK_TIMEOUT_MS",
    "SERIAL_LOCK_HEARTBEAT_MS",
    "SERIAL_LOCK_STALE_HEARTBEAT_MS",
    "SERIAL_LOCK_PRIORITY_GRACE_MS",
    "SERIAL_LOCK_MAX_HOLD_MS",
    "SERIAL_LOCK_KILL_GRACE_MS",
    "SERIAL_LOCK_GROUP_POLL_MS",
  ]) {
    delete env[setting];
  }
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "ran",
    ]),
    env,
  );
  assert(result.code === 0, `omitted timing settings exited ${result.code}: ${result.output}`);
  assert(readFileSync(marker, "utf8").trim() === "ran", "child did not run with timing defaults");
});

await test("serial lock accepts the maximum runtime timer budget", async () => {
  const resource = uniqueName("maximum-budget");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "ran",
    ]),
    lockEnv(lockFile, { SERIAL_LOCK_BUDGET_MS: "2147483647" }),
  );
  assert(result.code === 0, `maximum budget exited ${result.code}: ${result.output}`);
  assert(readFileSync(marker, "utf8").trim() === "ran", "maximum-budget child did not run");
});

await test("serial lock fails closed with an actionable diagnostic when flock is unavailable", async () => {
  const resource = uniqueName("missing-flock");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, { PATH: "" }),
  );
  assert(result.code !== 0, `missing-flock wrapper unexpectedly succeeded: ${result.output}`);
  assert(
    result.output.includes(`flock utility is unavailable for the ${resource} serialization path`),
    `missing actionable flock diagnostic: ${result.output}`,
  );
  assert(
    result.output.includes("refusing to fall back to an unsafe lock implementation"),
    `missing fail-closed diagnostic: ${result.output}`,
  );
  assert(!existsSync(marker), "wrapped command ran without the flock guard");
  assert(!existsSync(lockFile), "missing-flock failure created a lock file");
});

await test("serial lock fails closed when flock disappears during acquisition", async () => {
  const resource = uniqueName("flock-race");
  const lockFile = join(testRoot, `${resource}.lock`);
  const guardFile = `${lockFile}.guard`;
  const queueDir = queueDirFor(resource);
  const marker = join(testRoot, `${resource}.marker`);
  const flockShimDir = join(testRoot, `${resource}-bin`);
  const flockShim = join(flockShimDir, "flock");
  mkdirSync(flockShimDir, { recursive: true });
  symlinkSync(findExecutable("python3"), join(flockShimDir, "python3"));
  writeFileSync(
    flockShim,
    [
      "#!/bin/sh",
      'if [ "$1" = "--help" ]; then',
      `  ${process.execPath} -e 'require("node:fs").unlinkSync(${JSON.stringify(flockShim)})'`,
      "  exit 0",
      "fi",
      "exit 127",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );

  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: flockShimDir,
    }),
  );
  assert(result.code !== 0, `flock-race wrapper unexpectedly succeeded: ${result.output}`);
  assert(
    result.output.includes(`flock utility is unavailable for the ${resource} serialization path`),
    `missing mid-run flock diagnostic: ${result.output}`,
  );
  assert(
    result.output.includes("refusing to fall back to an unsafe lock implementation"),
    `missing mid-run fail-closed diagnostic: ${result.output}`,
  );
  assert(!existsSync(marker), "wrapped command ran after flock disappeared");
  assert(!existsSync(lockFile), "flock-race failure created a lock file");
  assert(!existsSync(guardFile), "flock-race failure left a guard file");
  assert(!existsSync(join(queueDir, `${result.child.pid}.json`)), "flock-race failure left a queue entry");
});

await test("serial lock fails closed on an unexpected acquisition-helper exit", async () => {
  const resource = uniqueName("flock-unexpected-exit");
  const lockFile = join(testRoot, `${resource}.lock`);
  const guardFile = `${lockFile}.guard`;
  const queueDir = queueDirFor(resource);
  const marker = join(testRoot, `${resource}.marker`);
  const flockShimDir = join(testRoot, `${resource}-bin`);
  const flockShim = join(flockShimDir, "flock");
  mkdirSync(flockShimDir, { recursive: true });
  symlinkSync(findExecutable("python3"), join(flockShimDir, "python3"));
  writeFileSync(
    flockShim,
    [
      "#!/bin/sh",
      'if [ "$1" = "--help" ]; then',
      "  exit 0",
      "fi",
      "exit 42",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );

  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: flockShimDir,
      SERIAL_LOCK_QUEUE_DIR: queueDir,
    }),
  );
  assert(result.code !== 0, `unexpected-helper wrapper unexpectedly succeeded: ${result.output}`);
  assert(
    result.output.includes(`[serial-lock] acquisition helper exited 42`),
    `missing unexpected acquisition-helper diagnostic: ${result.output}`,
  );
  assert(!existsSync(marker), "wrapped command ran after unexpected acquisition-helper failure");
  assert(!existsSync(lockFile), "unexpected-helper failure created a lock file");
  assert(!existsSync(guardFile), "unexpected-helper failure left a guard file");
  assert(
    !existsSync(queueDir) || readdirSync(queueDir).length === 0,
    "unexpected-helper failure left a queue entry",
  );
});

await test("validation preflight reports every missing host tool before queueing", async () => {
  const resource = "validation";
  const lockFile = join(testRoot, `${resource}-preflight.lock`);
  const queueDir = join(testRoot, "queues", "validation-preflight");
  const marker = join(testRoot, `${resource}-preflight.marker`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: "",
      SERIAL_LOCK_QUEUE_DIR: queueDir,
      VALIDATION_TIER: "fast",
    }),
  );
  assert(result.code === 2, `validation preflight exited ${result.code}: ${result.output}`);
  for (const tool of ["node", "pnpm", "bash", "git", "flock"]) {
    assert(
      result.output.includes(`[validation-preflight] - ${tool}:`),
      `missing ${tool} preflight diagnostic: ${result.output}`,
    );
  }
  assert(
    result.output.includes("serialized validation, codegen, test, and port-guard steps"),
    `missing affected-capability diagnostic: ${result.output}`,
  );
  assert(
    result.output.includes("setup source: the host util-linux package"),
    `missing setup-source diagnostic: ${result.output}`,
  );
  assert(
    result.output.includes("Refusing to queue validation or use an unsafe fallback"),
    `missing fail-closed preflight diagnostic: ${result.output}`,
  );
  assert(!existsSync(marker), "validation child ran despite failed preflight");
  assert(!existsSync(lockFile), "validation preflight created a lock file");
  assert(!existsSync(queueDir), "validation preflight created a queue entry");
});

await test("validation preflight reports one missing host tool before queueing", async () => {
  const resource = "validation";
  const lockFile = join(testRoot, `${resource}-single-preflight.lock`);
  const queueDir = join(testRoot, "queues", "validation-single-preflight");
  const marker = join(testRoot, `${resource}-single-preflight.marker`);
  const isolatedPath = createIsolatedValidationPath({ omittedTool: "git" });
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: isolatedPath,
      SERIAL_LOCK_QUEUE_DIR: queueDir,
      VALIDATION_TIER: "fast",
    }),
  );
  assert(result.code === 2, `single-tool validation preflight exited ${result.code}: ${result.output}`);
  assert(
    result.output.includes("[validation-preflight] ERROR: 1 required host tool(s) are unavailable for fast validation."),
    `missing single-tool count diagnostic: ${result.output}`,
  );
  assert(
    result.output.includes(
      "[validation-preflight] - git: public repository boundary and history checks; " +
      "setup source: the host Git package;",
    ),
    `missing affected capability/setup diagnostic: ${result.output}`,
  );
  for (const tool of ["node", "pnpm", "bash", "flock"]) {
    assert(
      !result.output.includes(`[validation-preflight] - ${tool}:`),
      `unexpected missing-tool diagnostic for ${tool}: ${result.output}`,
    );
  }
  assert(!existsSync(marker), "validation child ran despite failed single-tool preflight");
  assert(!existsSync(lockFile), "single-tool validation preflight created a lock file");
  assert(!existsSync(queueDir), "single-tool validation preflight created a queue entry");
});

await test("validation preflight reports one broken host-tool probe before queueing", async () => {
  const resource = "validation";
  const lockFile = join(testRoot, `${resource}-broken-preflight.lock`);
  const queueDir = join(testRoot, "queues", "validation-broken-preflight");
  const marker = join(testRoot, `${resource}-broken-preflight.marker`);
  const isolatedPath = createIsolatedValidationPath({ failingTool: "git" });
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: isolatedPath,
      SERIAL_LOCK_QUEUE_DIR: queueDir,
      VALIDATION_TIER: "fast",
    }),
  );
  assert(result.code === 2, `broken-tool validation preflight exited ${result.code}: ${result.output}`);
  assert(
    result.output.includes("[validation-preflight] ERROR: 1 required host tool(s) are unavailable for fast validation."),
    `missing broken-tool count diagnostic: ${result.output}`,
  );
  assert(
    result.output.includes(
      "[validation-preflight] - git: public repository boundary and history checks; " +
      "setup source: the host Git package; probe: probe exited 42.",
    ),
    `missing broken-tool capability/setup/probe diagnostic: ${result.output}`,
  );
  for (const tool of ["node", "pnpm", "bash", "flock"]) {
    assert(
      !result.output.includes(`[validation-preflight] - ${tool}:`),
      `unexpected broken-tool diagnostic for ${tool}: ${result.output}`,
    );
  }
  assert(!existsSync(marker), "validation child ran despite failed broken-tool preflight");
  assert(!existsSync(lockFile), "broken-tool preflight created a lock file");
  assert(!existsSync(queueDir), "broken-tool preflight created a queue entry");
});

await test("validation preflight bounds a hung host-tool probe before queueing", async () => {
  const resource = "validation";
  const lockFile = join(testRoot, `${resource}-hung-preflight.lock`);
  const queueDir = join(testRoot, "queues", "validation-hung-preflight");
  const marker = join(testRoot, `${resource}-hung-preflight.marker`);
  const isolatedPath = createIsolatedValidationPath({ hangingTool: "git" });
  const startedAt = Date.now();
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: isolatedPath,
      SERIAL_LOCK_QUEUE_DIR: queueDir,
      VALIDATION_TIER: "fast",
    }),
    25_000,
  );
  const elapsedMs = Date.now() - startedAt;
  assert(result.code === 2, `hung-tool validation preflight exited ${result.code}: ${result.output}`);
  assert(
    elapsedMs < 20_000,
    `hung-tool validation preflight exceeded its outer bound (${elapsedMs}ms): ${result.output}`,
  );
  assert(
    result.output.includes(
      "[validation-preflight] - git: public repository boundary and history checks; " +
      "setup source: the host Git package; probe: probe timed out after 10000ms.",
    ),
    `missing hung-tool timeout diagnostic: ${result.output}`,
  );
  assert(!existsSync(marker), "validation child ran despite hung-tool preflight");
  assert(!existsSync(lockFile), "hung-tool preflight created a lock file");
  assert(!existsSync(queueDir), "hung-tool preflight created a queue entry");
});

await test("serial lock bounds a hung flock capability probe before queueing", async () => {
  const resource = uniqueName("hung-flock");
  const lockFile = join(testRoot, `${resource}.lock`);
  const queueDir = queueDirFor(resource);
  const marker = join(testRoot, `${resource}.marker`);
  const isolatedPath = mkdtempSync(join(testRoot, "hung-flock-path-"));
  writeFileSync(
    join(isolatedPath, "flock"),
    "#!/bin/sh\nwhile :; do :; done\n",
    { mode: 0o755 },
  );
  const startedAt = Date.now();
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "should-not-run",
    ]),
    lockEnv(lockFile, {
      PATH: isolatedPath,
      SERIAL_LOCK_QUEUE_DIR: queueDir,
    }),
    25_000,
  );
  const elapsedMs = Date.now() - startedAt;
  assert(result.code === 1, `hung-flock probe exited ${result.code}: ${result.output}`);
  assert(
    elapsedMs < 20_000,
    `hung-flock probe exceeded its outer bound (${elapsedMs}ms): ${result.output}`,
  );
  assert(
    result.output.includes(
      "[serial-lock] ERROR: the flock utility is unavailable for the " +
      `${resource} serialization path (the capability probe timed out after 10000ms).`,
    ),
    `missing hung-flock timeout diagnostic: ${result.output}`,
  );
  assert(!existsSync(marker), "child command ran despite hung-flock probe");
  assert(!existsSync(lockFile), "hung-flock probe created a lock file");
  assert(!existsSync(queueDir), "hung-flock probe created a queue entry");
});

await test("standard-plus preflight includes post-merge host tools", async () => {
  const resource = "validation";
  const lockFile = join(testRoot, `${resource}-standard-plus.lock`);
  const queueDir = join(testRoot, "queues", "validation-standard-plus");
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "scripts/run-tier.mjs",
      "standard-plus",
      "--allow-no-plan",
    ]),
    lockEnv(lockFile, {
      PATH: "",
      SERIAL_LOCK_QUEUE_DIR: queueDir,
    }),
  );
  assert(result.code === 2, `standard-plus preflight exited ${result.code}: ${result.output}`);
  for (const tool of ["curl", "timeout"]) {
    assert(
      result.output.includes(`[validation-preflight] - ${tool}:`),
      `missing standard-plus ${tool} diagnostic: ${result.output}`,
    );
  }
  assert(!existsSync(lockFile), "standard-plus preflight created a lock file");
  assert(!existsSync(queueDir), "standard-plus preflight created a queue entry");
});

for (const {
  tier,
  tool,
  capability,
  setup,
} of [
  {
    tier: "standard-plus",
    tool: "curl",
    capability: "standard-plus post-merge health checks",
    setup: "the host curl package",
  },
  {
    tier: "heavy",
    tool: "timeout",
    capability: "standard-plus post-merge command time limits",
    setup: "the host coreutils package",
  },
]) {
  await test(`${tier} preflight reports one broken ${tool} probe before queueing`, async () => {
    const resource = "validation";
    const lockFile = join(testRoot, `${resource}-${tier}-broken-${tool}.lock`);
    const queueDir = join(testRoot, "queues", `${resource}-${tier}-broken-${tool}`);
    const marker = join(testRoot, `${resource}-${tier}-broken-${tool}.marker`);
    const isolatedPath = createIsolatedValidationPath({ tier, failingTool: tool });
    const result = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        MARK_CODE,
        marker,
        "should-not-run",
      ]),
      lockEnv(lockFile, {
        PATH: isolatedPath,
        SERIAL_LOCK_QUEUE_DIR: queueDir,
        VALIDATION_TIER: tier,
      }),
    );
    assert(result.code === 2, `${tier} broken-${tool} preflight exited ${result.code}: ${result.output}`);
    assert(
      result.output.includes(
        `[validation-preflight] ERROR: 1 required host tool(s) are unavailable for ${tier} validation.`,
      ),
      `missing ${tier} broken-${tool} count diagnostic: ${result.output}`,
    );
    assert(
      result.output.includes(
        `[validation-preflight] - ${tool}: ${capability}; setup source: ${setup}; ` +
        "probe: probe exited 42.",
      ),
      `missing ${tier} broken-${tool} capability/setup/probe diagnostic: ${result.output}`,
    );
    for (const requirement of getValidationHostTools(tier)) {
      if (requirement.name === tool) continue;
      assert(
        !result.output.includes(`[validation-preflight] - ${requirement.name}:`),
        `unexpected ${tier} diagnostic for ${requirement.name}: ${result.output}`,
      );
    }
    assert(!existsSync(marker), `${tier} validation child ran despite failed ${tool} probe`);
    assert(!existsSync(lockFile), `${tier} broken-${tool} preflight created a lock file`);
    assert(!existsSync(queueDir), `${tier} broken-${tool} preflight created a queue entry`);
  });
}

await test("port cleanup rejects a missing port argument", async () => {
  const result = await runProcess(process.execPath, [FREE_PORTS]);
  assert(result.code === 2, `missing-port cleanup exited ${result.code}: ${result.output}`);
  assert(result.output.includes("Usage: free-ports.mjs"), `missing usage diagnostic: ${result.output}`);
});

await test("port cleanup leaves an unused ephemeral port untouched", async () => {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const port = server.address().port;
  await new Promise((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()));
  const result = await runProcess(process.execPath, [FREE_PORTS, String(port)]);
  assert(result.code === 0, `unused-port cleanup exited ${result.code}: ${result.output}`);
  assert(!result.output.includes("terminating tree"), `unused port was treated as occupied: ${result.output}`);
});

await test("serial lock propagates child status and removes the lock", async () => {
  for (const exitCode of [0, 7]) {
    const resource = uniqueName(`child-exit-${exitCode}`);
    const lockFile = join(testRoot, `${resource}.lock`);
    const result = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 2, [process.execPath, "-e", `process.exit(${exitCode})`]),
      lockEnv(lockFile),
    );
    assert(result.code === exitCode, `child exit ${exitCode} became ${result.code}: ${result.output}`);
    assert(!existsSync(lockFile), `lock remained after child exit ${exitCode}`);
    assert(!existsSync(join(queueDirFor(resource), `${result.child.pid}.json`)), `queue entry remained after child exit ${exitCode}`);
  }
});

await test("serial lock preserves normal worker stdout and stderr", async () => {
  const resource = uniqueName("worker-output");
  const lockFile = join(testRoot, `${resource}.lock`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 2, [
      process.execPath,
      "-e",
      'process.stdout.write("worker stdout\\n"); process.stderr.write("worker stderr\\n")',
    ]),
    lockEnv(lockFile),
  );
  assert(result.code === 0, `output worker exited ${result.code}: ${result.output}`);
  assert(result.output.includes("worker stdout"), `worker stdout was not preserved: ${result.output}`);
  assert(result.output.includes("worker stderr"), `worker stderr was not preserved: ${result.output}`);
  assert(!existsSync(lockFile), "output worker left the lock behind");
});

await test("serial lock drains large worker output after a caller pauses both pipes", async () => {
  const resource = uniqueName("paused-output");
  const lockFile = join(testRoot, `${resource}.lock`);
  const startedFile = join(testRoot, `${resource}.started`);
  const bytes = 2 * 1024 * 1024;
  const child = spawn(process.execPath, lockArgs(resource, lockFile, 2, [
    process.execPath,
    "-e",
    [
      "const fs = require('node:fs');",
      "fs.writeFileSync(process.argv[1], 'started');",
      "Promise.all([",
      "  new Promise(resolve => process.stdout.write(Buffer.alloc(Number(process.argv[2]), 65), resolve)),",
      "  new Promise(resolve => process.stderr.write(Buffer.alloc(Number(process.argv[2]), 66), resolve)),",
      "]).then(() => process.exit(0));",
    ].join(""),
    startedFile,
    String(bytes),
  ]), {
    cwd: ROOT,
    env: lockEnv(lockFile),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.pause();
  child.stderr.pause();
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  try {
    await waitFor(() => existsSync(startedFile), "paused-output worker start", 3000);
    await delay(200);
    assert(child.exitCode === null, "wrapper exited before its buffered output was consumed");
    const closed = new Promise((resolveClose, rejectClose) => {
      child.once("error", rejectClose);
      child.once("close", (code, signal) => resolveClose({ code, signal }));
    });
    child.stdout.resume();
    child.stderr.resume();
    const result = await Promise.race([closed, delay(6000).then(() => null)]);
    assert(result, "paused-output wrapper did not close after the caller resumed reading");
    assert(result.code === 0, `paused-output wrapper exited ${result.code}: ${stderr.slice(0, 200)}`);
    assert(stdout.endsWith("A".repeat(bytes)), `worker stdout was truncated: ${stdout.length} bytes`);
    assert(stderr === "B".repeat(bytes), `worker stderr was truncated: ${stderr.length} bytes`);
    assert(!existsSync(lockFile), "paused-output wrapper left the lock behind");
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
});

await test("serial lock wrapper loss closes caller pipes within the recovery bound", async () => {
  const resource = uniqueName("wrapper-loss-pipes");
  const lockFile = join(testRoot, `${resource}.lock`);
  const pidFile = join(testRoot, `${resource}.pid`);
  const marker = join(testRoot, `${resource}.marker`);
  let holder;
  try {
    holder = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      RECOVERABLE_WORKER_CODE,
      pidFile,
      marker,
    ]);
    await waitFor(() => existsSync(pidFile), "wrapper-loss worker registration");
    holder.child.kill("SIGKILL");
    const observedAt = Date.now();
    const holderResult = await Promise.race([
      holder.result,
      delay(1000).then(() => null),
    ]);
    assert(holderResult, "wrapper-loss observation remained open after the wrapper exited");
    assert(holderResult.signal === "SIGKILL", `wrapper-loss signal was ${holderResult.signal}`);
    assert(Date.now() - observedAt < 1000, "wrapper-loss observation exceeded its recovery bound");

    const successor = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        RECOVERY_SUCCESSOR_CODE,
        pidFile,
        marker,
      ]),
      lockEnv(lockFile, {
        // Recovery is triggered by owner death, not an unrealistically short
        // heartbeat that expires while the successor registers its watchdog.
        SERIAL_LOCK_HEARTBEAT_MS: "100",
        SERIAL_LOCK_STALE_HEARTBEAT_MS: "1000",
        SERIAL_LOCK_POLL_MS: "10",
      }),
    );
    assert(successor.code === 0, `wrapper-loss successor exited ${successor.code}: ${successor.output}`);
    assert(
      readFileSync(marker, "utf8").trim() === "old:start\nold:term\nsuccessor",
      `wrapper-loss recovery overlapped the worker: ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
    assert(!existsSync(lockFile), "wrapper-loss recovery left the lock behind");
    assert(
      !existsSync(queueDirFor(resource)) || readdirSync(queueDirFor(resource)).length === 0,
      "wrapper-loss recovery left a queue entry",
    );
  } finally {
    if (holder?.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(queueDirFor(resource), { recursive: true, force: true });
    rmSync(lockFile, { force: true });
  }
});

await test("serial lock honors priority-aware queue ordering", async () => {
  const resource = uniqueName("priority");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.order`);
  const queueDir = queueDirFor(resource);
  const graceEnv = { SERIAL_LOCK_PRIORITY_GRACE_MS: "50" };
  const holder = spawnLock(resource, lockFile, 5, [process.execPath, "-e", SLEEP_CODE, "350"], graceEnv);
  try {
    await waitFor(() => existsSync(lockFile), "priority holder lock");
    const low = spawnLock(resource, lockFile, 9, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "low",
    ], graceEnv);
    await waitFor(
      () => existsSync(join(queueDir, `${low.child.pid}.json`)),
      "low-priority queue entry",
    );
    const high = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "high",
    ], graceEnv);
    const [holderResult, highResult, lowResult] = await Promise.all([
      holder.result,
      high.result,
      low.result,
    ]);
    assert(holderResult.code === 0, `holder exited ${holderResult.code}`);
    assert(highResult.code === 0, `high-priority waiter exited ${highResult.code}: ${highResult.output}`);
    assert(lowResult.code === 0, `low-priority waiter exited ${lowResult.code}: ${lowResult.output}`);
    assert(
      readFileSync(marker, "utf8").trim() === "high\nlow",
      `expected high then low, got ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
  } finally {
    if (holder.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(queueDir, { recursive: true, force: true });
  }
});

await test("serial lock preserves FIFO order before the priority grace expires", async () => {
  const resource = uniqueName("priority-grace");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.order`);
  const queueDir = queueDirFor(resource);
  const graceEnv = { SERIAL_LOCK_PRIORITY_GRACE_MS: "1000" };
  const holder = spawnLock(resource, lockFile, 5, [process.execPath, "-e", SLEEP_CODE, "300"], graceEnv);
  try {
    await waitFor(() => existsSync(lockFile), "grace holder lock");
    const low = spawnLock(resource, lockFile, 9, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "low",
    ], graceEnv);
    await waitFor(() => existsSync(join(queueDir, `${low.child.pid}.json`)), "older low-priority waiter");
    const high = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "high",
    ], graceEnv);
    await waitFor(() => existsSync(join(queueDir, `${high.child.pid}.json`)), "newer high-priority waiter");
    const [holderResult, lowResult, highResult] = await Promise.all([
      holder.result,
      low.result,
      high.result,
    ]);
    assert(holderResult.code === 0, `grace holder exited ${holderResult.code}`);
    assert(lowResult.code === 0, `older waiter exited ${lowResult.code}: ${lowResult.output}`);
    assert(highResult.code === 0, `newer waiter exited ${highResult.code}: ${highResult.output}`);
    assert(
      readFileSync(marker, "utf8").trim() === "low\nhigh",
      `expected low then high before grace, got ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
  } finally {
    if (holder.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(queueDir, { recursive: true, force: true });
  }
});

await test("serial lock removes a terminated waiter without disturbing the holder", async () => {
  const resource = uniqueName("terminated-waiter");
  const lockFile = join(testRoot, `${resource}.lock`);
  const queueDir = queueDirFor(resource);
  const marker = join(testRoot, `${resource}.marker`);
  const holder = spawnLock(resource, lockFile, 1, [
    process.execPath,
    "-e",
    SLEEP_CODE,
    "350",
  ]);
  let waiter;
  let later;
  try {
    await waitFor(() => existsSync(lockFile), "termination holder lock");
    waiter = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "terminated",
    ]);
    await waitFor(() => existsSync(join(queueDir, `${waiter.child.pid}.json`)), "terminated waiter queue entry");

    waiter.child.kill("SIGTERM");
    const waiterResult = await waiter.result;
    assert(waiterResult.code === 1, `terminated waiter exited ${waiterResult.code}: ${waiterResult.output}`);
    assert(!existsSync(join(queueDir, `${waiter.child.pid}.json`)), "terminated waiter queue entry remained");
    assert(holder.child.exitCode === null, "terminating waiter disturbed the holder");

    later = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "later",
    ]);
    const [holderResult, laterResult] = await Promise.all([holder.result, later.result]);
    assert(holderResult.code === 0, `holder exited ${holderResult.code}: ${holderResult.output}`);
    assert(laterResult.code === 0, `later waiter exited ${laterResult.code}: ${laterResult.output}`);
    assert(readFileSync(marker, "utf8").trim() === "later", "terminated waiter command ran or later waiter did not run");
    assert(!existsSync(queueDir) || readdirSync(queueDir).length === 0, "abandoned queue state remained");
  } finally {
    if (waiter?.child.exitCode === null) waiter.child.kill("SIGKILL");
    if (later?.child.exitCode === null) later.child.kill("SIGKILL");
    if (holder.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(queueDir, { recursive: true, force: true });
  }
});

await test("serial lock skips nested acquisition for a live holder", async () => {
  const resource = uniqueName("reentrant");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  try {
    const nested = lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      MARK_CODE,
      marker,
      "nested",
    ]);
    const outer = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [process.execPath, ...nested]),
      lockEnv(lockFile),
    );
    assert(outer.code === 0, `reentrant wrapper exited ${outer.code}: ${outer.output}`);
    assert(outer.output.includes("running reentrantly"), `missing reentrant log: ${outer.output}`);
    assert(readFileSync(marker, "utf8").trim() === "nested", "nested command did not run");
  } finally {
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("serial lock allows sibling work while excluding top-level waiters", async () => {
  // Supported callers wrap a whole validation command or test harness once;
  // nested work shares that tree-wide exclusion but sibling commands may overlap.
  const resource = uniqueName("reentrant-siblings");
  const directory = mkdtempSync(join(tmpdir(), "serial-lock-siblings-"));
  const lockFile = join(directory, "resource.lock");
  const queueDir = join(directory, "queue");
  const eventsFile = join(directory, "events.log");
  const releaseFile = join(directory, "release-siblings");
  const isolatedEnv = {
    SERIAL_LOCK_QUEUE_DIR: queueDir,
    OWNED_WORKER_STATE_ROOT: join(directory, "worker-state"),
    SERIAL_LOCK_TIMEOUT_MS: "10000",
    SERIAL_LOCK_MAX_HOLD_MS: "20000",
  };
  let outer;
  let waiter;
  try {
    outer = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      SIBLING_ORCHESTRATOR_CODE,
      SERIAL_LOCK,
      resource,
      directory,
    ], isolatedEnv);

    await waitFor(
      () => ["sibling-a", "sibling-b"].every((name) => existsSync(join(directory, `${name}.overlapped`))),
      "both nested sibling wrappers to overlap",
    );
    assert(existsSync(lockFile), "outer owner released its lock while sibling work was active");

    waiter = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      SIBLING_WAITER_CODE,
      eventsFile,
    ], isolatedEnv);
    await waitFor(
      () => existsSync(join(queueDir, `${waiter.child.pid}.json`)),
      "independent top-level waiter to queue",
    );
    assert(!existsSync(eventsFile), "independent waiter ran before the outer command finished");
    assert(outer.child.exitCode === null, "outer command finished before the test released its sibling barrier");

    writeFileSync(releaseFile, "release");
    const [outerResult, waiterResult] = await Promise.all([outer.result, waiter.result]);
    assert(outerResult.code === 0, `outer wrapper exited ${outerResult.code}: ${outerResult.output}`);
    assert(waiterResult.code === 0, `independent waiter exited ${waiterResult.code}: ${waiterResult.output}`);
    assert(
      readFileSync(eventsFile, "utf8") === "outer:finished\nwaiter:started\n",
      `top-level waiter did not wait for the outer command: ${JSON.stringify(readFileSync(eventsFile, "utf8"))}`,
    );
  } finally {
    writeFileSync(releaseFile, "release");
    for (const process_ of [waiter, outer]) {
      if (process_?.child.exitCode === null) {
        try {
          await stopRecoveryHolder(process_, "sibling-lock fixture");
        } catch {
          process_.child.kill("SIGKILL");
        }
      }
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

await test("serial lock removes stale queue entries before acquisition", async () => {
  const resource = uniqueName("stale-queue");
  const lockFile = join(testRoot, `${resource}.lock`);
  const queueDir = queueDirFor(resource);
  const staleQueue = join(queueDir, "987654321.json");
  const staleTemp = join(queueDir, "987654321.json.old-start.tmp");
  try {
    mkdirSync(queueDir, { recursive: true });
    writeFileSync(
      staleQueue,
      JSON.stringify({ pid: 987654321, priority: 999, queuedAt: Date.now() - 60000, startTicks: "old" }),
    );
    writeFileSync(staleTemp, "incomplete publication");
    setMtime(staleTemp, Date.now() - 60000);
    const result = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [process.execPath, "-e", SLEEP_CODE, "1"]),
      lockEnv(lockFile),
    );
    assert(result.code === 0, `waiter exited ${result.code}: ${result.output}`);
    assert(!existsSync(staleQueue), "stale queue entry was not removed");
    assert(!existsSync(staleTemp), "stale queue publication temp was not removed");
  } finally {
    rmSync(queueDir, { recursive: true, force: true });
  }
});

const recoveryCases = [
  {
    label: "dead holder",
    reason: "dead or reused pid 987654321",
    pid: 987654321,
    acquiredAt: Date.now(),
    startTicks: "",
    mtimeMs: Date.now(),
  },
  {
    label: "PID reuse",
    reason: `dead or reused pid ${process.pid}`,
    pid: process.pid,
    acquiredAt: Date.now(),
    startTicks: "not-the-current-process-start-tick",
    mtimeMs: Date.now(),
  },
  {
    label: "stale heartbeat",
    reason: "heartbeat stale",
    pid: process.pid,
    acquiredAt: Date.now(),
    startTicks: "",
    mtimeMs: Date.now() - 60000,
  },
];

for (const recoveryCase of recoveryCases) {
  await test(`serial lock recovers and logs ${recoveryCase.label}`, async () => {
    const resource = uniqueName(recoveryCase.label.replaceAll(" ", "-"));
    const lockFile = join(testRoot, `${resource}.lock`);
    try {
      writeLock(lockFile, recoveryCase);
      setMtime(lockFile, recoveryCase.mtimeMs);
      const result = await runProcess(
        process.execPath,
        lockArgs(resource, lockFile, 1, [process.execPath, "-e", SLEEP_CODE, "1"]),
        lockEnv(lockFile, {
          SERIAL_LOCK_MAX_HOLD_MS: recoveryCase.maxHoldMs ?? "10000",
        }),
      );
      assert(result.code === 0, `recovery exited ${result.code}: ${result.output}`);
      assert(result.output.includes("WARNING: forcibly reclaiming"), `missing warning: ${result.output}`);
      assert(result.output.includes(recoveryCase.reason), `missing ${recoveryCase.label} reason: ${result.output}`);
      const diagnostics = result.output
        .split("\n")
        .filter((line) => line.includes("forcibly reclaiming") || line.includes("reclaiming stale lock"))
        .join(" | ");
      console.log(`  recovery diagnostics: ${diagnostics}`);
    } finally {
      rmSync(queueDirFor(resource), { recursive: true, force: true });
    }
  });
}

await test("serial lock refuses a token-mismatched release without removing ownership", async () => {
  const resource = uniqueName("token-mismatch");
  const lockFile = join(testRoot, `${resource}.lock`);
  const flock = findExecutable("flock");
  try {
    const acquired = await runProcess(
      flock,
      criticalArgs(lockFile, resource, "acquire", "original-token"),
    );
    assert(acquired.code === 0, `lock acquisition helper exited ${acquired.code}: ${acquired.output}`);
    const mismatchedRelease = await runProcess(
      flock,
      criticalArgs(lockFile, resource, "release", "successor-token"),
    );
    assert(mismatchedRelease.code === 5, `mismatched release exited ${mismatchedRelease.code}: ${mismatchedRelease.output}`);
    assert(existsSync(lockFile), "token-mismatched release removed ownership");
    const release = await runProcess(
      flock,
      criticalArgs(lockFile, resource, "release", "original-token"),
    );
    assert(release.code === 0, `original release exited ${release.code}: ${release.output}`);
    assert(!existsSync(lockFile), "original release left the lock behind");
  } finally {
    rmSync(lockFile, { force: true });
    rmSync(join(testRoot, `${resource}.guard`), { force: true });
  }
});

await test("serial lock recovers a lock when its release helper fails", async () => {
  const resource = uniqueName("release-failure");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const shimDir = join(testRoot, `${resource}-bin`);
  const realFlock = findExecutable("flock");
  mkdirSync(shimDir, { recursive: true });
  const shim = join(shimDir, "flock");
  writeFileSync(
    shim,
    [
      "#!/bin/sh",
      "for arg in \"$@\"; do",
      "  if [ \"$arg\" = release ]; then exit 42; fi",
      "done",
      `exec ${JSON.stringify(realFlock)} "$@"`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  const shimEnv = {
    PATH: `${shimDir}${delimiter}${process.env.PATH ?? ""}`,
    SERIAL_LOCK_HEARTBEAT_MS: "10000",
    SERIAL_LOCK_STALE_HEARTBEAT_MS: "30000",
  };
  try {
    const holder = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        MARK_AND_SLEEP_CODE,
        marker,
        "holder",
        "1",
      ]),
      lockEnv(lockFile, shimEnv),
    );
    assert(holder.code === 4, `release-failure holder must report unconfirmed release, exited ${holder.code}: ${holder.output}`);
    assert(holder.output.includes("could not release"), `missing release-failure warning: ${holder.output}`);
    assert(existsSync(lockFile), "failed release unexpectedly removed the lock");
    const oldLease = readFileSync(lockFile, "utf8").split("\n");
    const oldProof = readFileSync(oldLease[7], "utf8");
    assert(JSON.parse(oldProof).phase === "finished", "failed release lost authentic finalization");

    const successor = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        MARK_CODE,
        marker,
        "successor",
      ]),
      lockEnv(lockFile),
    );
    assert(successor.code === 0, `release-failure successor exited ${successor.code}: ${successor.output}`);
    assert(readFileSync(marker, "utf8").trim() === "holder\nsuccessor", "successor did not run after release recovery");
    assert(!existsSync(lockFile), "release-recovery successor left the lock behind");
    assert(readFileSync(oldLease[7], "utf8") === oldProof, "recovery erased original proof");
  } finally {
    rmSync(queueDirFor(resource), { recursive: true, force: true });
    rmSync(lockFile, { force: true });
  }
});

await test("serial lock reclaims a killed wrapper's owned worker before successor execution", async () => {
  const resource = uniqueName("crashed-worker");
  const lockFile = join(testRoot, `${resource}.lock`);
  const pidFile = join(testRoot, `${resource}.pid`);
  const marker = join(testRoot, `${resource}.marker`);
  let holder;
  try {
    holder = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      RECOVERABLE_WORKER_CODE,
      pidFile,
      marker,
    ]);
    await waitFor(() => existsSync(pidFile), "crashed wrapper worker registration");
    holder.child.kill("SIGKILL");

    const successor = runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        RECOVERY_SUCCESSOR_CODE,
        pidFile,
        marker,
      ]),
      lockEnv(lockFile, {
        SERIAL_LOCK_HEARTBEAT_MS: "100",
        SERIAL_LOCK_STALE_HEARTBEAT_MS: "1000",
        SERIAL_LOCK_POLL_MS: "10",
      }),
    );
    const holderResult = await holder.result;
    const successorResult = await successor;
    assert(holderResult.signal === "SIGKILL", `wrapper was not killed: ${holderResult.signal}`);
    assert(successorResult.code === 0, `successor exited ${successorResult.code}: ${successorResult.output}`);
    assert(
      readFileSync(marker, "utf8").trim() === "old:start\nold:term\nsuccessor",
      `successor overlapped or failed to recover the worker: ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
    assert(!existsSync(lockFile), "crashed-worker lock remained after successor completion");
    assert(
      !existsSync(queueDirFor(resource)) || readdirSync(queueDirFor(resource)).length === 0,
      "crashed-worker queue remained",
    );
  } finally {
    if (holder?.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("recovery fixture waits for matching worker attachment before aging a lease", async () => {
  const resource = uniqueName("attachment-readiness");
  const lockFile = join(testRoot, `${resource}.lock`);
  const pidFile = join(testRoot, `${resource}.pid`);
  const stateFile = join(testRoot, `${resource}.state.json`);
  const command = spawn(process.execPath, ["-e", "setTimeout(() => {}, 4000)"], { stdio: "ignore" });
  const closed = new Promise((resolveClose) => command.once("close", resolveClose));
  try {
    const stat = readFileSync(`/proc/${process.pid}/stat`, "utf8");
    const ticks = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
    const publishLease = (pid = process.pid, start = ticks) =>
      writeFileSync(lockFile, `1\n0\n1\n1\ntoken\n${pid}\n${start}\n${stateFile}\n`);
    const publishState = (pid = process.pid, phase = "running") =>
      writeFileSync(stateFile, JSON.stringify({ version: 1, pid, phase }));
    writeFileSync(pidFile, String(command.pid));
    writeFileSync(lockFile, "1\n0\n1\n1\ntoken\n\n\n");
    assert(!hasAttachedWorker(lockFile, pidFile), "command PID alone must not permit lease aging");
    publishState();
    publishLease(process.pid, "");
    assert(!hasAttachedWorker(lockFile, pidFile), "partial supervisor identity must not satisfy readiness");
    publishLease(process.pid, `${ticks}0`);
    assert(!hasAttachedWorker(lockFile, pidFile), "stale supervisor start ticks must not satisfy readiness");
    publishLease();
    publishState(process.pid + 1);
    assert(!hasAttachedWorker(lockFile, pidFile), "mismatched state identity must not satisfy readiness");
    publishState(process.pid, "registered");
    assert(!hasAttachedWorker(lockFile, pidFile), "undispatched state must not satisfy readiness");
    publishState();
    writeFileSync(pidFile, String(process.pid));
    assert(!hasAttachedWorker(lockFile, pidFile), "unrelated command ancestry must not satisfy readiness");
    writeFileSync(pidFile, String(command.pid));
    assert(command.pid !== process.pid, "fixture must distinguish command and supervisor PIDs");
    await waitForAttachedWorker(lockFile, pidFile, "fixture attachment");
    assert(hasAttachedWorker(lockFile, pidFile), "complete supervisor and command attachment must satisfy readiness");
  } finally {
    command.kill("SIGTERM");
    await closed;
  }
});

await test("serial lock reclaims a stale-heartbeat worker group before successor execution", async () => {
  const resource = uniqueName("stale-worker");
  const lockFile = join(testRoot, `${resource}.lock`);
  const pidFile = join(testRoot, `${resource}.pid`);
  const marker = join(testRoot, `${resource}.marker`);
  let holder;
  try {
    holder = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      RECOVERABLE_WORKER_CODE,
      pidFile,
      marker,
    ], {
      SERIAL_LOCK_HEARTBEAT_MS: "10000",
      SERIAL_LOCK_STALE_HEARTBEAT_MS: "30000",
      SERIAL_LOCK_BUDGET_MS: "6000",
      SERIAL_LOCK_KILL_GRACE_MS: "1000",
    });
    await waitForAttachedWorker(lockFile, pidFile, "stale-heartbeat worker attachment");
    setMtime(lockFile, Date.now() - 30_001);

    const successor = runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        RECOVERY_SUCCESSOR_CODE,
        pidFile,
        marker,
      ]),
      lockEnv(lockFile, {
        SERIAL_LOCK_STALE_HEARTBEAT_MS: "30000",
        SERIAL_LOCK_POLL_MS: "10",
      }),
    );
    const [holderResult, successorResult] = await Promise.all([holder.result, successor]);
    assert(holderResult.code === 1, `stale-heartbeat holder must report interrupted work, got ${holderResult.code}: ${holderResult.output}`);
    assert(successorResult.code === 0, `stale-heartbeat successor exited ${successorResult.code}: ${successorResult.output}`);
    assert(
      readFileSync(marker, "utf8").trim() === "old:start\nold:term\nsuccessor",
      `stale-heartbeat successor overlapped the worker: ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
    assert(!existsSync(lockFile), "stale-heartbeat lock remained after recovery");
  } finally {
    await stopRecoveryHolder(holder, "stale-heartbeat holder");
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("serial lock bounds repeated crash recovery and preserves priority fairness", async () => {
  const resource = uniqueName("repeated-recovery");
  const lockFile = join(testRoot, `${resource}.lock`);
  const guard = join(testRoot, `${resource}.guard`);
  const marker = join(testRoot, `${resource}.order`);
  const recoveryModes = ["crash", "stale", "crash", "stale"];
  const successorDefinitions = [
    { priority: 3, name: "low" },
    { priority: 1, name: "high" },
    { priority: 2, name: "middle" },
  ];
  const expected = [];
  const holders = [];
  try {
    for (const [round, mode] of recoveryModes.entries()) {
      const pidFile = join(testRoot, `${resource}-${round}.pid`);
      const workerMarker = join(testRoot, `${resource}-${round}.worker`);
      const staleHeartbeatMs = "30000";
      const holder = spawnLock(resource, lockFile, 1, [
        process.execPath,
        "-e",
        RECOVERABLE_WORKER_CODE,
        pidFile,
        workerMarker,
      ], {
        SERIAL_LOCK_HEARTBEAT_MS: "10000",
        SERIAL_LOCK_STALE_HEARTBEAT_MS: staleHeartbeatMs,
        SERIAL_LOCK_PRIORITY_GRACE_MS: "20",
        SERIAL_LOCK_BUDGET_MS: "6000",
        SERIAL_LOCK_KILL_GRACE_MS: "1000",
      });
      holders.push(holder);
      await waitForAttachedWorker(lockFile, pidFile, `${mode} round ${round} worker attachment`);

      const successors = successorDefinitions.map(({ priority, name }) =>
        spawnLock(resource, lockFile, priority, [
          process.execPath,
          "-e",
          EXCLUSIVE_MARK_CODE,
          guard,
          marker,
          `round${round}:${name}`,
          "30",
        ], {
          SERIAL_LOCK_STALE_HEARTBEAT_MS: staleHeartbeatMs,
          SERIAL_LOCK_PRIORITY_GRACE_MS: "20",
          SERIAL_LOCK_POLL_MS: "10",
        }),
      );
      await waitFor(
        () =>
          existsSync(queueDirFor(resource)) &&
          readdirSync(queueDirFor(resource)).filter((entry) => entry.endsWith(".json")).length >= 3,
        `${mode} round ${round} queue`,
      );
      if (mode === "stale") setMtime(lockFile, Date.now() - Number(staleHeartbeatMs) - 1);
      await delay(150);
      if (mode === "crash") holder.child.kill("SIGKILL");

      const successorResults = await Promise.all(successors.map(({ result }) => result));
      const holderResult = await holder.result;
      assert(
        mode === "crash" ? holderResult.signal === "SIGKILL" : holderResult.code === 1,
        `${mode} round ${round} holder ended unexpectedly: ${JSON.stringify(holderResult)}`,
      );
      for (const [index, result] of successorResults.entries()) {
        assert(
          result.code === 0,
          `${mode} round ${round} successor ${successorDefinitions[index].name} exited ${result.code}: ${result.output}; ` +
          `all successors: ${JSON.stringify(successorResults.map(({ code, signal, output }) => ({ code, signal, output })))}; ` +
          `lock exists: ${existsSync(lockFile)}; queue: ${
            existsSync(queueDirFor(resource)) ? readdirSync(queueDirFor(resource)).join(",") : "<missing>"
          }`,
        );
      }
      expected.push(
        `round${round}:high:start`,
        `round${round}:high:end`,
        `round${round}:middle:start`,
        `round${round}:middle:end`,
        `round${round}:low:start`,
        `round${round}:low:end`,
      );
      assert(!existsSync(lockFile), `${mode} round ${round} left the lock behind`);
      assert(
        !existsSync(queueDirFor(resource)) || readdirSync(queueDirFor(resource)).length === 0,
        `${mode} round ${round} left queue state behind`,
      );
      rmSync(pidFile, { force: true });
    }

    assert(
      !readFileSync(marker, "utf8").includes("OVERLAP"),
      `repeated recovery allowed exclusive workers to overlap: ${readFileSync(marker, "utf8")}`,
    );
    assert(
      readFileSync(marker, "utf8").trim() === expected.join("\n"),
      `repeated recovery lost documented priority order: ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
  } finally {
    for (const holder of holders) {
      await stopRecoveryHolder(holder, "repeated-recovery holder");
    }
    rmSync(guard, { force: true });
    rmSync(lockFile, { force: true });
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("serial lock serializes concurrent stale-lock reclaimers", async () => {
  const resource = uniqueName("concurrent-reclaim");
  const lockFile = join(testRoot, `${resource}.lock`);
  const guard = join(testRoot, `${resource}.guard`);
  const marker = join(testRoot, `${resource}.order`);
  try {
    writeLock(lockFile, { pid: 987654321, acquiredAt: Date.now() });
    const first = spawnLock(resource, lockFile, 9, [
      process.execPath,
      "-e",
      EXCLUSIVE_MARK_CODE,
      guard,
      marker,
      "first",
    ], { SERIAL_LOCK_PRIORITY_GRACE_MS: "1" });
    const second = spawnLock(resource, lockFile, 1, [
      process.execPath,
      "-e",
      EXCLUSIVE_MARK_CODE,
      guard,
      marker,
      "second",
    ], { SERIAL_LOCK_PRIORITY_GRACE_MS: "1" });
    const [firstResult, secondResult] = await Promise.all([first.result, second.result]);
    assert(firstResult.code === 0, `first reclaimer exited ${firstResult.code}: ${firstResult.output}`);
    assert(secondResult.code === 0, `second reclaimer exited ${secondResult.code}: ${secondResult.output}`);
    const lines = readFileSync(marker, "utf8").trim().split("\n");
    assert(!lines.includes("OVERLAP"), `concurrent holders overlapped: ${JSON.stringify(lines)}`);
    assert(lines.length === 4, `expected two serialized child spans, got ${JSON.stringify(lines)}`);
    assert(lines[0].endsWith(":start") && lines[1] === lines[0].replace(":start", ":end"), `first span was not serialized: ${JSON.stringify(lines)}`);
    assert(lines[2].endsWith(":start") && lines[3] === lines[2].replace(":start", ":end"), `second span was not serialized: ${JSON.stringify(lines)}`);
  } finally {
    rmSync(guard, { force: true });
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("serial lock will not reclaim a live max-hold owner", async () => {
  const resource = uniqueName("live-max-hold");
  const lockFile = join(testRoot, `${resource}.lock`);
  const guard = join(testRoot, `${resource}.guard`);
  const marker = join(testRoot, `${resource}.marker`);
  const command = [process.execPath, "-e", EXCLUSIVE_MARK_CODE, guard, marker];
  const holder = spawnLock(resource, lockFile, 1, [...command, "holder", "1000"], {
    SERIAL_LOCK_MAX_HOLD_MS: "50",
  });
  let waiter;
  try {
    await waitFor(() => existsSync(lockFile), "live max-hold owner lock");
    waiter = spawnLock(resource, lockFile, 1, [...command, "waiter", "1000"], {
      SERIAL_LOCK_MAX_HOLD_MS: "50",
    });
    const [holderResult, waiterResult] = await Promise.all([holder.result, waiter.result]);
    assert(holderResult.code === 0, `live max-hold holder exited ${holderResult.code}: ${holderResult.output}`);
    assert(waiterResult.code === 0, `live max-hold waiter exited ${waiterResult.code}: ${waiterResult.output}`);
    assert(
      readFileSync(marker, "utf8").trim() === "holder:start\nholder:end\nwaiter:start\nwaiter:end",
      `live max-hold recovery overlapped the holder: ${JSON.stringify(readFileSync(marker, "utf8"))}`,
    );
  } finally {
    if (waiter?.child.exitCode === null) waiter.child.kill("SIGKILL");
    if (holder.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(guard, { force: true });
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("serial lock starts the resource budget after queue acquisition", async () => {
  const resource = uniqueName("budget");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const holder = spawnLock(resource, lockFile, 1, [process.execPath, "-e", SLEEP_CODE, "800"]);
  try {
    await waitFor(() => existsSync(lockFile), "budget holder lock");
    const waiter = await runProcess(
      process.execPath,
      lockArgs(resource, lockFile, 1, [
        process.execPath,
        "-e",
        `${MARK_CODE}; ${SLEEP_CODE}`,
        marker,
        "acquired",
        "20",
      ]),
      lockEnv(lockFile, { SERIAL_LOCK_BUDGET_MS: "500" }),
      5000,
    );
    const holderResult = await holder.result;
    assert(holderResult.code === 0, `budget holder exited ${holderResult.code}`);
    assert(waiter.code === 0, `budget waiter exited ${waiter.code}: ${waiter.output}`);
    assert(readFileSync(marker, "utf8").trim() === "acquired", "waiter never ran after acquiring");
    assert(!waiter.output.includes("budget of 500ms exceeded"), `budget included queue wait: ${waiter.output}`);
  } finally {
    if (holder.child.exitCode === null) holder.child.kill("SIGKILL");
    rmSync(queueDirFor(resource), { recursive: true, force: true });
  }
});

await test("serial lock lets a completed child report success before its outer budget expires", async () => {
  const resource = uniqueName("completion-before-budget");
  const lockFile = join(testRoot, `${resource}.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      `${MARK_CODE}; ${SLEEP_CODE}`,
      marker,
      "completed",
      "100",
    ]),
    lockEnv(lockFile, { SERIAL_LOCK_BUDGET_MS: "500" }),
    5000,
  );
  assert(result.code === 0, `completed child was mistaken for a timeout: ${result.output}`);
  assert(readFileSync(marker, "utf8").trim() === "completed", "completed child did not publish its result");
  assert(!result.output.includes("budget of 500ms exceeded"), "outer budget fired after the child completed");
  assert(!existsSync(lockFile), "lock remained after successful completion");
});

await test("serial lock budget kills signal-ignoring descendants before releasing the lock", async () => {
  const resource = uniqueName("budget-process-group");
  const lockFile = join(testRoot, `${resource}.lock`);
  const pidFile = join(testRoot, `${resource}.pids`);
  const result = await runProcess(
    process.execPath,
    lockArgs(resource, lockFile, 1, [
      process.execPath,
      "-e",
      SIGNAL_IGNORING_TREE_CODE,
      pidFile,
    ]),
    lockEnv(lockFile, {
      SERIAL_LOCK_BUDGET_MS: "1500",
      SERIAL_LOCK_KILL_GRACE_MS: "50",
      SERIAL_LOCK_GROUP_POLL_MS: "10",
    }),
    5000,
  );
  assert(result.code === 124, `budget timeout must be nonzero timeout status: ${result.code}: ${result.output}`);
  assert(/terminating owned workers|owned cleanup confirmed/.test(result.output), `missing owned-worker timeout diagnostic: ${result.output}`);
  const pids = readFileSync(pidFile, "utf8").trim().split(/\s+/).map(Number);
  assert(pids.length === 2, `timeout fixture recorded ${pids.length} processes instead of two`);
  await waitFor(() => pids.every((pid) => !isAlive(pid)), "budget descendant cleanup", 2000);
  assert(!existsSync(lockFile), "lock remained after budget process-group cleanup");
});

await test("serial lock cancellation kills signal-ignoring descendants before releasing the lock", async () => {
  const resource = uniqueName("cancel-process-group");
  const lockFile = join(testRoot, `${resource}.lock`);
  const pidFile = join(testRoot, `${resource}.pids`);
  const holder = spawnLock(resource, lockFile, 1, [
    process.execPath,
    "-e",
    SIGNAL_IGNORING_TREE_CODE,
    pidFile,
  ], {
    SERIAL_LOCK_KILL_GRACE_MS: "50",
    SERIAL_LOCK_GROUP_POLL_MS: "10",
  });
  try {
    await waitFor(() => existsSync(pidFile), "cancellation descendant fixture");
    holder.child.kill("SIGTERM");
    const result = await holder.result;
    assert(result.code === 1, `cancelled wrapper must fail nonzero: ${result.code}: ${result.output}`);
    const pids = readFileSync(pidFile, "utf8").trim().split(/\s+/).map(Number);
    assert(pids.length === 2, `cancellation fixture recorded ${pids.length} processes instead of two`);
    await waitFor(() => pids.every((pid) => !isAlive(pid)), "cancellation descendant cleanup", 2000);
    assert(!existsSync(lockFile), "lock remained after cancellation process-group cleanup");
  } finally {
    if (holder.child.exitCode === null) holder.child.kill("SIGKILL");
  }
});

await test("port cleanup refuses to claim a protected active caller is cleared", async () => {
  const server = spawn(process.execPath, ["-e", SERVER_CODE], {
    cwd: ROOT,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOutput = "";
  server.stdout.on("data", (chunk) => {
    serverOutput += chunk;
  });
  server.stderr.on("data", (chunk) => {
    serverOutput += chunk;
  });
  const serverClosed = new Promise((resolveServer) => server.once("close", resolveServer));
  try {
    await waitFor(() => /PORT:\d+/.test(serverOutput), "descendant TCP listener");
    const port = Number(serverOutput.match(/PORT:(\d+)/)[1]);
    const result = await runProcess(process.execPath, [FREE_PORTS, String(port)]);
    assert(result.code === 1, `protected cleanup exited ${result.code}: ${result.output}`);
    assert(result.output.includes("refusing to claim port"), `missing protected refusal: ${result.output}`);
    assert(server.exitCode === null, "protected listener was terminated");

    const takeover = await runProcess(
      process.execPath,
      [FREE_PORTS, "--include-own-tree", String(port)],
    );
    assert(takeover.code === 0, `takeover cleanup exited ${takeover.code}: ${takeover.output}`);
    await waitFor(
      () => server.exitCode !== null || server.signalCode !== null,
      "same-supervisor stale listener termination",
    );
    await serverClosed;
    assert(isAlive(process.pid), "takeover cleanup terminated its invoking process");

    const replacement = createServer();
    await new Promise((resolveListen, rejectListen) => {
      replacement.once("error", rejectListen);
      replacement.listen(port, "127.0.0.1", resolveListen);
    });
    await new Promise((resolveClose, rejectClose) =>
      replacement.close((error) => error ? rejectClose(error) : resolveClose()),
    );
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await serverClosed;
    }
  }
});

await test("fast port check rejects development startup without safe takeover", async () => {
  const fixtureRoot = join(testRoot, "startup-drift-fixture");
  for (const artifact of ["parts-id", "api-server", "mockup-sandbox"]) {
    for (const relative of [
      join(".replit-artifact", "artifact.toml"),
      "package.json",
    ]) {
      const source = join(ROOT, "artifacts", artifact, relative);
      const target = join(fixtureRoot, artifact, relative);
      mkdirSync(resolve(target, ".."), { recursive: true });
      copyFileSync(source, target);
    }
  }

  const apiPackagePath = join(fixtureRoot, "api-server", "package.json");
  const apiPackage = JSON.parse(readFileSync(apiPackagePath, "utf8"));
  apiPackage.scripts.dev = apiPackage.scripts.dev.replace(" --include-own-tree", "");
  writeFileSync(apiPackagePath, `${JSON.stringify(apiPackage, null, 2)}\n`);

  const result = await runProcess(
    "bash",
    [PORT_CHECK],
    { ...process.env, PORT_CONTRACT_ARTIFACT_ROOT: fixtureRoot },
  );
  assert(result.code === 1, `startup drift fixture exited ${result.code}: ${result.output}`);
  assert(
    result.output.includes(
      "API Server development startup must begin with the canonical port cleaner and --include-own-tree before launching the replacement service",
    ),
    `missing actionable startup drift diagnostic: ${result.output}`,
  );
});

await test("fast port check rejects artifact manifest drift", async () => {
  const fixtureRoot = join(testRoot, "manifest-drift-fixture");
  for (const artifact of ["parts-id", "api-server", "mockup-sandbox"]) {
    for (const relative of [
      join(".replit-artifact", "artifact.toml"),
      "package.json",
    ]) {
      const source = join(ROOT, "artifacts", artifact, relative);
      const target = join(fixtureRoot, artifact, relative);
      mkdirSync(resolve(target, ".."), { recursive: true });
      copyFileSync(source, target);
    }
  }

  const apiManifest = join(fixtureRoot, "api-server", ".replit-artifact", "artifact.toml");
  writeFileSync(apiManifest, readFileSync(apiManifest, "utf8").replace("localPort = 3001", "localPort = 3999"));

  const result = await runProcess(
    "bash",
    [PORT_CHECK],
    { ...process.env, PORT_CONTRACT_ARTIFACT_ROOT: fixtureRoot },
  );
  assert(result.code === 1, `drift fixture exited ${result.code}: ${result.output}`);
  assert(
    result.output.includes("API Server artifact manifest localPort drift: expected 3001, found 3999"),
    `missing actionable manifest drift diagnostic: ${result.output}`,
  );
});

// Private barriers, not sleeps, establish the worker topology before the
// lifecycle transition. Teardown records exact incarnations independently of
// the lock code under test.
for (const mode of ["normal", "timeout", "cancel", "wrapper-loss", "term-reparent"]) {
  await test(`subreaper contains detached descendants through ${mode}`, async () => {
    const resource = uniqueName(`subreaper-${mode}`);
    const lockFile = join(testRoot, `${resource}.lock`);
    const directory = join(testRoot, resource);
    mkdirSync(directory);
    const ready = join(directory, "ready");
    const release = join(directory, "release");
    const ledger = join(directory, "pids");
    const successorMarker = join(directory, "successor");
    const fixture = join(directory, "fixture.cjs");
    writeFileSync(fixture, `
      const fs = require("node:fs"), cp = require("node:child_process");
      const ticks = () => fs.readFileSync("/proc/" + process.pid + "/stat", "utf8").split(") ")[1].split(" ")[19];
      fs.appendFileSync(${JSON.stringify(ledger)}, JSON.stringify({pid:process.pid,ticks:ticks()})+"\\n");
      const leaf = () => cp.spawn(process.execPath, [__filename, "leaf"], {detached:true, stdio:"ignore"});
      if (process.argv[2] === "leaf") {
        process.on("SIGTERM", () => {});
        fs.writeFileSync(${JSON.stringify(ready)}, String(process.pid));
      } else {
        leaf();
        process.on("SIGTERM", () => {
          ${mode === "term-reparent" ? "leaf();" : ""}
          process.exit(0);
        });
      }
      setInterval(() => {
        if (process.argv[2] !== "leaf" && fs.existsSync(${JSON.stringify(release)})) process.exit(0);
      }, 10);
    `);
    const unrelated = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
    let holder;
    try {
      holder = spawnLock(resource, lockFile, 1, [process.execPath, fixture], {
        SERIAL_LOCK_BUDGET_MS: mode === "timeout" ? "1500" : "5000",
        SERIAL_LOCK_KILL_GRACE_MS: "200",
      });
      // This wait starts before lease acquisition and worker attachment. The
      // 5s queue and 10s attachment bounds are separate from execution time;
      // a 4s wall-clock wait can kill a healthy publisher before dispatch.
      await waitFor(() => existsSync(ready), "detached leaf registration", 20000);
      const originalLease = readFileSync(lockFile, "utf8").split("\n");
      const leafPid = Number(readFileSync(ready, "utf8"));
      const successor = spawnLock(resource, lockFile, 2, [
        process.execPath, "-e",
        `try { process.kill(${leafPid}, 0); process.exit(9); } catch {} require("node:fs").writeFileSync(${JSON.stringify(successorMarker)}, "safe");`,
      ], { SERIAL_LOCK_KILL_GRACE_MS: "200" });
      await waitFor(() => existsSync(queueDirFor(resource)) && readdirSync(queueDirFor(resource)).length >= 2,
        "successor queued behind owned work", 4000);
      assert(!existsSync(successorMarker), "successor ran before lifecycle transition");
      if (mode === "normal") writeFileSync(release, "");
      else if (mode === "wrapper-loss") holder.child.kill("SIGKILL");
      else if (mode !== "timeout") holder.child.kill("SIGTERM");
      const holderResult = await Promise.race([holder.result, delay(7000).then(() => { throw new Error("holder supervision hung"); })]);
      if (mode !== "wrapper-loss") {
        assert(holderResult.code === (mode === "timeout" ? 124 : 1),
          `wrong ${mode} outcome: ${holderResult.code}: ${holderResult.output}`);
      }
      const result = await Promise.race([successor.result, delay(7000).then(() => { throw new Error("successor hung"); })]);
      assert(result.code === 0 && existsSync(successorMarker), `successor overlapped owned work: ${result.output}`);
      const retainedProof = JSON.parse(readFileSync(originalLease[7], "utf8"));
      assert(retainedProof.phase === "finished" && retainedProof.reaped === true &&
        retainedProof.leaseToken === originalLease[4] &&
        retainedProof.startTicks === originalLease[6],
      "detached-descendant cleanup proof was discarded or lost its lease incarnation");
      for (const line of readFileSync(ledger, "utf8").trim().split("\n")) {
        assert(!isAlive(JSON.parse(line).pid), `owned incarnation survived ${mode}`);
      }
      assert(isAlive(unrelated.pid), "unrelated fixture was terminated");
    } finally {
      if (holder?.child.exitCode === null) holder.child.kill("SIGKILL");
      if (existsSync(ledger)) for (const line of readFileSync(ledger, "utf8").trim().split("\n")) {
        const { pid, ticks } = JSON.parse(line);
        try {
          const current = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ")[19];
          if (current === ticks) process.kill(pid, "SIGKILL");
        } catch { /* already reaped */ }
      }
      unrelated.kill("SIGKILL");
    }
  });
}

await test("registration failure never dispatches and hung helpers finish finitely", async () => {
  for (const hung of [false, true]) {
    const resource = uniqueName(`attach-${hung}`);
    const lockFile = join(testRoot, `${resource}.lock`);
    const bin = join(testRoot, resource);
    const marker = join(bin, "dispatched");
    mkdirSync(bin);
    const flock = findExecutable("flock");
    writeFileSync(join(bin, "flock"), `#!/bin/sh
      for arg in "$@"; do
        if [ "$arg" = attach ] || [ "$arg" = attach-dispatch ]; then
          ${hung ? "exec sleep 60" : "exit 42"}
        fi
      done
      exec ${JSON.stringify(flock)} "$@"
    `, { mode: 0o755 });
    const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1, [
      process.execPath, "-e", MARK_CODE, marker, "unsafe",
    ]), lockEnv(lockFile, {
      PATH: `${bin}:${process.env.PATH}`,
      SERIAL_LOCK_HELPER_TIMEOUT_MS: "300",
      SERIAL_LOCK_KILL_GRACE_MS: "100",
    }), 6000);
    assert(result.code === 1, `attach failure did not terminate finitely: ${result.output}`);
    assert(!existsSync(marker), "executable work preceded recoverable registration");
  }
});

await test("unknown watchdog state retains exclusion without age-based recovery", async () => {
  // Inert incompatible state: no live uncertain fixture is deleted by teardown.
  const resource = uniqueName("unknown-watchdog");
  const lockFile = join(testRoot, `${resource}.lock`);
  const state = join(testRoot, `${resource}.state`);
  const marker = join(testRoot, `${resource}.marker`);
  writeFileSync(state, JSON.stringify({ version: 1, pid: 987654321, phase: "running" }));
  writeFileSync(lockFile, `987654322\n1\n1\nmissing\nunknown-token\n987654321\nmissing\n${state}\n`);
  const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1, [
    process.execPath, "-e", MARK_CODE, marker, "unsafe",
  ]), lockEnv(lockFile, { SERIAL_LOCK_TIMEOUT_MS: "300" }));
  assert(result.code === 3, `unknown-state successor must queue-timeout, got ${result.code}`);
  assert(!existsSync(marker), "unknown ownership allowed successor dispatch");
  assert(existsSync(lockFile) && existsSync(state), "unknown ownership was age-deleted");
});

await test("nested resource settings cannot change the inherited lease deadline", async () => {
  const resource = uniqueName("inherited-lease-deadline");
  const lockFile = join(testRoot, `${resource}.lock`);
  const innerLock = join(testRoot, `${resource}-inner.lock`);
  const marker = join(testRoot, `${resource}.marker`);
  const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1, [
    process.execPath, "-e", `
      const fs = require("node:fs"), cp = require("node:child_process");
      const past = new Date(Date.now() - 2000);
      fs.utimesSync(process.env.SERIAL_LOCK_FILE, past, past);
      const result = cp.spawnSync(process.execPath, [
        ${JSON.stringify(SERIAL_LOCK)}, "--resource", ${JSON.stringify(resource + "-inner")}, "--",
        process.execPath, "-e", ${JSON.stringify(`require("node:fs").writeFileSync(${JSON.stringify(marker)}, "safe");`)},
      ], {
        stdio: "inherit", timeout: 5000,
        env: {...process.env, SERIAL_LOCK_FILE: ${JSON.stringify(innerLock)},
          SERIAL_LOCK_QUEUE_DIR: ${JSON.stringify(innerLock + ".queue")},
          SERIAL_LOCK_HEARTBEAT_MS: "10", SERIAL_LOCK_STALE_HEARTBEAT_MS: "1000"},
      });
      process.exit(result.status ?? 1);
    `,
  ]), lockEnv(lockFile, {
    SERIAL_LOCK_HEARTBEAT_MS: "10000",
    SERIAL_LOCK_STALE_HEARTBEAT_MS: "30000",
  }), 7000);
  assert(result.code === 0 && existsSync(marker), `inner policy changed parent ownership: ${result.output}`);
  assert(!existsSync(lockFile) && !existsSync(innerLock), "nested resource did not release its own lease");
});

await test("watchdog loss ends supervision nonzero and preserves its uncertain lease", async () => {
  // Retain this directory: killing a watchdog is deliberately uncertain.
  // Teardown only stops this fixture's recorded incarnations, never repairs
  // the lease or represents that cleanup as watchdog-confirmed.
  const retainedRoot = join(ROOT, ".local", "retained-worker-fixtures");
  mkdirSync(retainedRoot, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(retainedRoot, "watchdog-loss-"));
  const lockFile = join(directory, "lock");
  const pidFile = join(directory, "pid");
  const successorMarker = join(directory, "successor");
  const resource = uniqueName("watchdog-loss");
  const holder = spawnLock(resource, lockFile, 1, [
    process.execPath, "-e",
    `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); process.on("SIGTERM",()=>{}); setInterval(()=>{},1000);`,
  ], {
    SERIAL_LOCK_BUDGET_MS: "4000",
    SERIAL_LOCK_KILL_GRACE_MS: "100",
    SERIAL_LOCK_HELPER_TIMEOUT_MS: "300",
  });
  let worker;
  let ticks;
  try {
    await waitFor(() => hasAttachedWorker(lockFile, pidFile), "watchdog-loss complete command attachment", 4000);
    worker = Number(readFileSync(pidFile, "utf8"));
    ticks = readFileSync(`/proc/${worker}/stat`, "utf8").split(") ")[1].split(" ")[19];
    const lease = readFileSync(lockFile, "utf8").split("\n");
    process.kill(Number(lease[5]), "SIGKILL");
    const result = await Promise.race([holder.result, delay(4000).then(() => { throw new Error("lost watchdog stranded wrapper"); })]);
    assert(result.code === 4, `watchdog loss must report uncertain cleanup, got ${result.code}: ${result.output}`);
    const successor = await runProcess(process.execPath, lockArgs(resource, lockFile, 1, [
      process.execPath, "-e", MARK_CODE, successorMarker, "unsafe",
    ]), lockEnv(lockFile, { SERIAL_LOCK_TIMEOUT_MS: "500" }));
    assert(successor.code === 3 && !existsSync(successorMarker), "successor crossed an uncertain lease");
    assert(existsSync(lockFile) && existsSync(lease[7]), "lost watchdog state was discarded");
  } finally {
    holder.child.kill("SIGKILL");
    if (worker) try {
      const current = readFileSync(`/proc/${worker}/stat`, "utf8").split(") ")[1].split(" ")[19];
      if (current === ticks) process.kill(worker, "SIGKILL");
    } catch { /* already gone */ }
    console.log(`  retained uncertain fixture: ${directory}`);
  }
});

await test("previous-boot owners with absent PIDs recover by quarantine without termination proof", async () => {
  for (const options of [
    { phase: "running", code: null },
    // Real owned-worker.py state omits `reaped` before the finished phase.
    { phase: "running", code: null, omitReaped: true },
    { phase: "running", code: null, largeProof: true },
    { phase: "cleaning", code: 1 },
    { phase: "cleaning", code: 0 },
    { phase: "cleaning", code: 124 },
  ]) {
  const fixture = createOwnerRecoveryFixture(`valid-${options.phase}-${options.code}`, options);
  try {
    if (options.largeProof) {
      const nested = join(dirname(fixture.workerStatePath), "nested-history");
      mkdirSync(nested, { mode: 0o700 });
      for (let i = 0; i < 220; i++) {
        writeFileSync(join(nested, `${i}.json`), "x".repeat(300), { mode: 0o600 });
      }
      let ordinaryRejected = false;
      try { evidenceTree(dirname(fixture.workerStatePath)); }
      catch (error) { ordinaryRejected = /^unbounded evidence/.test(error.message); }
      assert(ordinaryRejected, "ordinary evidence limits were relaxed");
      const before = evidenceTree(nested, { fingerprintOnly: true });
      writeFileSync(join(nested, "0.json"), "y".repeat(300), { mode: 0o600 });
      const after = evidenceTree(nested, { fingerprintOnly: true });
      assert(before.sha256 !== after.sha256, "large evidence fingerprint missed changed bytes");
      writeFileSync(join(nested, "0.json"), "x".repeat(300), { mode: 0o600 });
    }
    const waiter = join(fixture.queueDir, "waiting-runner.json");
    const waiterBytes = Buffer.from("{\"pid\":987654320}\n");
    writeFileSync(waiter, waiterBytes, { mode: 0o600 });
    const result = await runOwnerRecovery(fixture);
    assert(result.code === 0, `prior-boot quarantine failed: ${result.output}`);
    const outcome = JSON.parse(result.output.trim());
    assert(outcome.status === "recovered", `unexpected recovery result: ${result.output}`);
    assert(!existsSync(fixture.lockFile), "quarantined lease remains active");
    assert(!existsSync(`${fixture.lockFile}.workers`), "workers directory remains active");
    assert(!existsSync(`${fixture.lockFile}.owner-recovery`), "inhibition remains active");
    assert(readFileSync(waiter).equals(waiterBytes), "quarantine changed queued work");
    assert(dirname(outcome.quarantinePath) === join(fixture.workspaceRoot, ".local/lock-recovery"),
      "quarantine escaped the private recovery directory");
    assert(readFileSync(join(outcome.quarantinePath, "lease")).equals(fixture.leaseBytes),
      "quarantine lost original lease bytes");
    assert(readFileSync(join(outcome.quarantinePath, "workers", fixture.tokenSha256, "state.json"))
      .equals(fixture.stateBytes), "quarantine lost worker bytes");
    assert(existsSync(join(outcome.quarantinePath, "inhibition")), "inhibition was not quarantined");
    const receipt = JSON.parse(readFileSync(join(outcome.quarantinePath, "recovery.json")));
    assert(receipt.validationPass === false && receipt.terminationProofRequired === false,
      "quarantine changed validation status or required historical proof");
    assert(existsSync(`${fixture.lockFile}.guard`), "persistent guard inode was removed");

    const recoveryDir = join(`${fixture.lockFile}.recoveries`, `owner-v2-${fixture.leaseSha256}`);
    const record = JSON.parse(readFileSync(join(recoveryDir, "request.json"), "utf8"));
    assert(Buffer.from(record.originalLease, "base64").equals(fixture.leaseBytes),
      "original lease bytes were not preserved");
    if (options.largeProof) {
      assert(/^[a-f0-9]{64}$/.test(record.originalWorkerEvidence.sha256),
        "large proof did not receive a bounded fingerprint");
      const nested = join(outcome.quarantinePath, "workers", fixture.tokenSha256, "nested-history");
      assert(readdirSync(nested).length === 220, "large quarantine lost nested records");
      for (let i = 0; i < 220; i++) {
        assert(readFileSync(join(nested, `${i}.json`), "utf8") === "x".repeat(300),
          "large quarantine changed nested evidence bytes");
      }
    } else {
      assert(Buffer.from(record.originalWorkerEvidence.files["state.json"], "base64").equals(fixture.stateBytes),
        "original worker-state bytes were not preserved");
    }
    assert(record.kind === "owner-authorized-lease-recovery", "record mislabels the recovery");
    assert(outcome.workerCleanupConfirmed === true, "prior-boot quiescence was not recorded");
    assert(record.validationPass === false, "owner recovery claimed validation success");
    assert(record.authorization.taskReference === "#2332", "task scope was not retained");
    assert(!existsSync(join(outcome.quarantinePath, "workers", fixture.tokenSha256, "reaped.json")),
      "owner recovery fabricated a reaping record");

    const repeated = await runOwnerRecovery(fixture);
    assert(repeated.code === 0 && JSON.parse(repeated.output.trim()).status === "already-recovered",
      `quarantine retry did not reconcile: ${repeated.output}`);

    const successorMarker = join(fixture.workspaceRoot, "successor.marker");
    const successor = await runProcess(
      process.execPath,
      lockArgs("validation", fixture.lockFile, 1, [
        process.execPath,
        "-e",
        MARK_CODE,
        successorMarker,
        "successor",
      ]),
      lockEnv(fixture.lockFile, {
        SERIAL_LOCK_QUEUE_DIR: fixture.queueDir,
        OWNED_WORKER_STATE_ROOT: join(fixture.workspaceRoot, ".local", "successor-workers"),
      }),
      7000,
    );
    assert(successor.code === 0 && existsSync(successorMarker),
      `successor could not acquire after quarantine: ${successor.output}`);
    assert(readFileSync(join(outcome.quarantinePath, "lease")).equals(fixture.leaseBytes),
      "successor changed quarantined evidence");
  } finally {
    rmSync(fixture.workspaceRoot, { recursive: true, force: true });
  }
  }
});

await test("previous-boot large standard proof quarantines intact with a bounded content fingerprint", async () => {
  const fixture = createOwnerRecoveryFixture("large-standard-proof");
  try {
    const proofRoot = dirname(fixture.workerStatePath);
    const expected = new Map();
    for (let step = 0; step < 60; step++) {
      const folder = join(proofRoot, `step-${step}`);
      mkdirSync(folder, { mode: 0o700 });
      for (let file = 0; file < 4; file++) {
        const relative = `step-${step}/proof-${file}.json`;
        const bytes = Buffer.from(JSON.stringify({ step, file, retained: "x".repeat(256) }));
        expected.set(relative, bytes);
        writeFileSync(join(proofRoot, relative), bytes, { mode: 0o600 });
      }
    }
    const { evidenceTree, priorBootEvidenceFingerprint } = await import("./lib/lease-recovery.mjs");
    let legacyRejected = false;
    try { evidenceTree(proofRoot); }
    catch (error) { legacyRejected = error.message.startsWith("unbounded evidence"); }
    assert(legacyRejected, "negative control: old inline snapshot must reject standard-sized proof");
    const commitment = priorBootEvidenceFingerprint(proofRoot);
    assert(commitment.entries > 128 && commitment.bytes > 40_000, "fixture missed both old bounds");
    assert(commitment.sha256 === priorBootEvidenceFingerprint(proofRoot).sha256, "unstable fingerprint");
    const changed = join(proofRoot, "step-0/proof-0.json");
    writeFileSync(changed, "changed", { mode: 0o600 });
    assert(commitment.sha256 !== priorBootEvidenceFingerprint(proofRoot).sha256, "content change was missed");
    writeFileSync(changed, expected.get("step-0/proof-0.json"), { mode: 0o600 });
    const result = await runOwnerRecovery(fixture);
    assert(result.code === 0, `large prior-boot quarantine failed: ${result.output}`);
    const outcome = JSON.parse(result.output.trim());
    const archive = join(outcome.quarantinePath, "workers", fixture.tokenSha256);
    for (const [relative, bytes] of expected) {
      assert(readFileSync(join(archive, relative)).equals(bytes), `lost original ${relative}`);
    }
    assert(readFileSync(join(archive, "state.json")).equals(fixture.stateBytes), "lost state bytes");
    const request = JSON.parse(readFileSync(join(`${fixture.lockFile}.recoveries`,
      `owner-v2-${fixture.leaseSha256}`, "request.json")));
    assert(JSON.stringify(request.originalWorkerEvidence) === JSON.stringify(commitment),
      "large request did not retain exact bounded commitment");
    assert(Buffer.byteLength(JSON.stringify(request)) < 65_536, "request exceeds private reader limit");
    assert(outcome.validationPass === false && outcome.workerCleanupConfirmed === true, "false validation claim");
    assert((await runOwnerRecovery(fixture)).code === 0, "large recovery retry lost compatibility");
  } finally { rmSync(fixture.workspaceRoot, { recursive: true, force: true }); }
});

await test("previous-boot fingerprint detects changed large proof before quarantine", async () => {
  const fixture = createOwnerRecoveryFixture("changed-large-proof");
  try {
    const proofRoot = dirname(fixture.workerStatePath);
    for (let i = 0; i < 140; i++) {
      writeFileSync(join(proofRoot, `proof-${i}`), "original", { mode: 0o600 });
    }
    const preload = join(fixture.workspaceRoot, "change-proof.mjs");
    writeFileSync(preload, `
      import fs from "node:fs";
      import {syncBuiltinESMExports} from "node:module";
      const read = fs.readdirSync;
      let changed = false;
      fs.readdirSync = function(path, ...args) {
        const result = read.call(this, path, ...args);
        if (!changed && path === ${JSON.stringify(`${fixture.lockFile}.workers`)}) {
          changed = true;
          fs.writeFileSync(${JSON.stringify(join(proofRoot, "proof-0"))}, "changed");
        }
        return result;
      };
      syncBuiltinESMExports();
    `, { mode: 0o600 });
    const result = await runOwnerRecovery(fixture, {}, { NODE_OPTIONS: `--import=${preload}` });
    assert(result.code !== 0 && result.output.includes("quarantine evidence changed"),
      `large proof mutation escaped recheck: ${result.output}`);
    assert(readFileSync(fixture.lockFile).equals(fixture.leaseBytes), "changed proof removed lease");
    assert(readFileSync(fixture.workerStatePath).equals(fixture.stateBytes), "changed proof replaced state");
    assert(existsSync(`${fixture.lockFile}.owner-recovery`), "uncertain transition lost inhibition");
  } finally { rmSync(fixture.workspaceRoot, { recursive: true, force: true }); }
});

await test("previous-boot fingerprint rejects oversized or unsafe trees without releasing the lease", async () => {
  for (const variant of ["entries", "bytes", "symlink", "permissions", "same-boot"]) {
    const fixture = createOwnerRecoveryFixture(`fingerprint-${variant}`,
      variant === "same-boot" ? { recordedBootId: testBootId() } : {});
    try {
      const proofRoot = dirname(fixture.workerStatePath);
      const count = variant === "entries" ? 4096 : variant === "bytes" ? 65 : 140;
      const content = variant === "bytes" ? "x".repeat(65_536) : "";
      for (let i = 0; i < count; i++) {
        writeFileSync(join(proofRoot, `proof-${i}`), content, { mode: 0o600 });
      }
      if (variant === "symlink") symlinkSync(fixture.workerStatePath, join(proofRoot, "unsafe-link"));
      if (variant === "permissions") chmodSync(join(proofRoot, "proof-0"), 0o644);
      const result = await runOwnerRecovery(fixture);
      assert(result.code !== 0, `${variant} tree must fail closed`);
      assert(readFileSync(fixture.lockFile).equals(fixture.leaseBytes), `${variant} changed lease`);
      assert(readFileSync(fixture.workerStatePath).equals(fixture.stateBytes), `${variant} changed proof`);
      assert(!existsSync(join(fixture.workspaceRoot, ".local/lock-recovery")), `${variant} was quarantined`);
      // Main's same-boot archival path can capture a large tree and publish
      // inhibition, but still cannot release without original-supervisor proof.
      if (variant !== "same-boot") {
        assert(!existsSync(`${fixture.lockFile}.owner-recovery`), `${variant} published inhibition before snapshot`);
      }
    } finally { rmSync(fixture.workspaceRoot, { recursive: true, force: true }); }
  }
});

for (const resource of ["shared-test-results", "codegen"]) {
await test(`previous-boot ${resource} lease quarantines while same-boot or live leases stay excluded`, async () => {
  // Owner policy extension: these resource leases may use only the
  // prior-boot quarantine route. A previous-boot lease with absent PIDs moves to
  // private quarantine and admits a successor; same-boot and live-PID leases are
  // refused before any request, inhibition or quarantine is published.
  const fixture = createOwnerRecoveryFixture(`${resource}-prior-boot`, {
    resource,
    // Cover the actual unfinished producer shape that stranded codegen.
    ...(resource === "codegen"
      ? { phase: "running", code: null, omitReaped: true }
      : { phase: "finished", code: 0, reaped: true }),
  });
  try {
    // Long-lived workspaces retain many finished sibling proof directories;
    // these exceed one bounded evidence snapshot and must still quarantine.
    for (let index = 0; index < 80; index += 1) {
      const sibling = join(`${fixture.lockFile}.workers`, `historical-${index}`);
      mkdirSync(sibling, { mode: 0o700 });
      writeFileSync(join(sibling, "state.json"), "{}\n", { mode: 0o600 });
      writeFileSync(join(sibling, "reaped.json"), "{}\n", { mode: 0o600 });
    }
    const result = await runOwnerRecovery(fixture);
    assert(result.code === 0, `shared prior-boot quarantine failed: ${result.output}`);
    const outcome = JSON.parse(result.output.trim());
    assert(outcome.status === "recovered" && outcome.validationPass === false,
      `unexpected shared recovery result: ${result.output}`);
    assert(!existsSync(fixture.lockFile), "quarantined shared lease remains active");
    assert(!existsSync(`${fixture.lockFile}.owner-recovery`), "shared inhibition remains active");
    assert(readFileSync(join(outcome.quarantinePath, "lease")).equals(fixture.leaseBytes),
      "shared quarantine lost original lease bytes");
    assert(readFileSync(join(outcome.quarantinePath, "workers", fixture.tokenSha256, "state.json"))
      .equals(fixture.stateBytes), "quarantine changed original worker-state bytes");
    assert(!existsSync(join(outcome.quarantinePath, "workers", fixture.tokenSha256, "reaped.json")),
      "quarantine fabricated original termination evidence");
    assert(!existsSync(join(fixture.workspaceRoot, ".local/failure-gate")),
      "recovery created task admission state");
    assert(readdirSync(join(outcome.quarantinePath, "workers")).length === 81,
      "shared quarantine did not preserve every historical proof directory");
    const repeated = await runOwnerRecovery(fixture);
    assert(repeated.code === 0 && JSON.parse(repeated.output.trim()).status === "already-recovered",
      `shared quarantine retry did not reconcile: ${repeated.output}`);
    const marker = join(fixture.workspaceRoot, "shared-successor.marker");
    const successor = await runProcess(
      process.execPath,
      lockArgs(resource, fixture.lockFile, 1, [process.execPath, "-e", MARK_CODE, marker, "ok"]),
      lockEnv(fixture.lockFile, {
        SERIAL_LOCK_QUEUE_DIR: fixture.queueDir,
        OWNED_WORKER_STATE_ROOT: join(fixture.workspaceRoot, ".local", "successor-workers"),
      }),
      7000,
    );
    assert(successor.code === 0 && existsSync(marker),
      `successor could not acquire the shared lease after quarantine: ${successor.output}`);
  } finally {
    rmSync(fixture.workspaceRoot, { recursive: true, force: true });
  }

  const currentBoot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  for (const [label, options] of [
    ["same-boot", { recordedBootId: currentBoot }],
    ["live-owner", { ownerPid: process.pid }],
    ["live-worker", { workerPid: process.pid }],
    ["malformed-state", { phase: "running", code: 42 }],
  ]) {
    const refused = createOwnerRecoveryFixture(`${resource}-${label}`, {
      resource, phase: "running", code: null, ...options,
    });
    try {
      const result = await runOwnerRecovery(refused);
      assert(result.code !== 0, `${label} shared lease was recovered: ${result.output}`);
      assert(readFileSync(refused.lockFile).equals(refused.leaseBytes), `${label} shared lease changed`);
      assert(readFileSync(refused.workerStatePath).equals(refused.stateBytes), `${label} worker evidence moved`);
      assert(!existsSync(`${refused.lockFile}.owner-recovery`), `${label} shared lease gained inhibition`);
      assert(!existsSync(join(refused.workspaceRoot, ".local/lock-recovery")), `${label} entered quarantine`);
      assert(!existsSync(join(`${refused.lockFile}.recoveries`, `owner-v2-${refused.leaseSha256}`, "request.json")),
        `${label} published an owner request`);
    } finally {
      rmSync(refused.workspaceRoot, { recursive: true, force: true });
    }
  }
});
}

// Regression guard: a lease left by an earlier machine session (a different
// boot id, typically copied into a new task workspace) whose recorded holder
// processes are gone must be cleared automatically by an ordinary queued
// acquisition, not block validation until its budget expires.
function setLeaseState(fixture, patch, mtimeSeconds = null) {
  const state = { ...JSON.parse(fixture.stateBytes), ...patch };
  fixture.stateBytes = Buffer.from(`${JSON.stringify(state)}\n`);
  writeFileSync(fixture.workerStatePath, fixture.stateBytes, { mode: 0o600 });
  if (mtimeSeconds !== null) utimesSync(fixture.lockFile, mtimeSeconds, mtimeSeconds);
}

function acquireFixtureLease(fixture, marker, timeoutMs = "5000") {
  return runProcess(
    process.execPath,
    lockArgs(fixture.resource, fixture.lockFile, 5, [process.execPath, "-e", MARK_CODE, marker, "ran"]),
    lockEnv(fixture.lockFile, {
      SERIAL_LOCK_QUEUE_DIR: fixture.queueDir,
      SERIAL_LOCK_TIMEOUT_MS: timeoutMs,
      OWNED_WORKER_STATE_ROOT: join(fixture.workspaceRoot, ".local", "successor-workers"),
    }),
    12000,
  );
}

function assertAutomaticQuarantine(fixture, result, marker, label) {
  assert(result.code === 0 && existsSync(marker),
    `${label}: queued command did not run after automatic recovery: ${result.output}`);
  assert(/AUTO-CLEARED old .* lock/.test(result.output), `${label}: auto-clear was not logged: ${result.output}`);
  const quarantineRoot = join(fixture.workspaceRoot, ".local/lock-recovery");
  const entries = readdirSync(quarantineRoot);
  assert(entries.length === 1, `${label}: expected one quarantine record, found ${entries.length}`);
  const destination = join(quarantineRoot, entries[0]);
  const receipt = JSON.parse(readFileSync(join(destination, "recovery.json"), "utf8"));
  assert(receipt.operation === "automatic-foreign-session-quarantine" && receipt.automatic === true &&
    receipt.status === "recovered" && receipt.validationPass === false,
  `${label}: unexpected recovery record ${JSON.stringify(receipt)}`);
  assert(receipt.recordedBootId === fixture.recordedBootId, `${label}: recorded boot id lost`);
  assert(readFileSync(join(destination, "lease")).equals(fixture.leaseBytes), `${label}: lease bytes changed`);
  assert(readFileSync(join(destination, "workers", fixture.tokenSha256, "state.json")).equals(fixture.stateBytes),
    `${label}: worker evidence changed`);
  assert(!existsSync(`${fixture.lockFile}.owner-recovery`), `${label}: inhibition remained active`);
  assert(!existsSync(fixture.lockFile), `${label}: successor did not release its own lease`);
}

for (const resource of ["validation", "shared-test-results"]) {
  await test(`ordinary ${resource} acquisition auto-clears an earlier-boot lease with absent holders`, async () => {
    for (const [label, options] of [
      ["absent-pids", { phase: "running", code: null, omitReaped: true }],
      // A reused PID in the new boot with a different start tick is not the holder.
      ["reused-pid", { phase: "running", code: null, ownerPid: process.pid, ownerStartTicks: "1" }],
    ]) {
      const fixture = createOwnerRecoveryFixture(`auto-${resource}-${label}`, { resource, ...options });
      try {
        const marker = join(fixture.workspaceRoot, "auto.marker");
        assertAutomaticQuarantine(fixture, await acquireFixtureLease(fixture, marker), marker, `${resource} ${label}`);
      } finally {
        rmSync(fixture.workspaceRoot, { recursive: true, force: true });
      }
    }
  });
}

// Interrupt the automatic quarantine helper (SIGKILL, no cleanup) at each
// rename boundary and prove the next ordinary acquisition still recovers.
function interruptionPreload(fixture, mode) {
  const preload = join(fixture.workspaceRoot, `interrupt-${mode}.mjs`);
  writeFileSync(preload, `
    import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
    const rename = fs.renameSync;
    const quarantine = ${JSON.stringify(join(fixture.workspaceRoot, ".local/lock-recovery") + "/")};
    fs.renameSync = (source, target) => {
      const name = String(target).startsWith(quarantine) ? String(target).split("/").pop() : null;
      if (name && ${JSON.stringify(mode)} === "before-workers" && name === "workers") process.kill(process.pid, "SIGKILL");
      rename(source, target);
      if (name && name === ${JSON.stringify(mode.replace("after-", ""))}) process.kill(process.pid, "SIGKILL");
    };
    syncBuiltinESMExports();
  `, { mode: 0o600 });
  return preload;
}

for (const resource of ["validation", "shared-test-results", "codegen"]) {
  await test(`ordinary ${resource} acquisition resumes an interrupted automatic quarantine`, async () => {
    for (const mode of ["before-workers", "after-workers", "after-lease", "after-recovery.json"]) {
      const fixture = createOwnerRecoveryFixture(`auto-interrupt-${resource}-${mode}`, {
        resource, phase: "running", code: null, omitReaped: true,
      });
      try {
        const interrupted = await runProcess(
          process.execPath,
          lockArgs(resource, fixture.lockFile, 5, [process.execPath, "-e", MARK_CODE,
            join(fixture.workspaceRoot, "interrupted.marker"), "ran"]),
          lockEnv(fixture.lockFile, {
            SERIAL_LOCK_QUEUE_DIR: fixture.queueDir,
            OWNED_WORKER_STATE_ROOT: join(fixture.workspaceRoot, ".local", "interrupted-workers"),
            NODE_OPTIONS: `--import=${interruptionPreload(fixture, mode)}`,
          }),
          12000,
        );
        if (mode === "after-recovery.json") {
          // The receipt is complete; the same waiter's retry finalizes the
          // claim (moves only the inhibition) and dispatches normally.
          assertAutomaticQuarantine(fixture, interrupted, join(fixture.workspaceRoot, "interrupted.marker"),
            `${resource} ${mode}`);
          continue;
        }
        assert(interrupted.code !== 0 && !existsSync(join(fixture.workspaceRoot, "interrupted.marker")),
          `${resource} ${mode}: interrupted helper still dispatched: ${interrupted.output}`);
        assert(existsSync(`${fixture.lockFile}.owner-recovery`),
          `${resource} ${mode}: interruption did not leave the automatic claim active`);
        assert(existsSync(fixture.lockFile) === (mode !== "after-lease"),
          `${resource} ${mode}: interruption point was not reached`);
        const marker = join(fixture.workspaceRoot, "auto.marker");
        assertAutomaticQuarantine(fixture, await acquireFixtureLease(fixture, marker), marker,
          `${resource} ${mode}`);
      } finally {
        rmSync(fixture.workspaceRoot, { recursive: true, force: true });
      }
    }
  });
}

await test("automatic recovery treats a stale copied-namespace lease as foreign but never takes live or current-session leases", async () => {
  const currentBoot = testBootId();
  const stale = Math.floor(Date.now() / 1000) - 3600;
  const copied = createOwnerRecoveryFixture("auto-copied-namespace", { recordedBootId: currentBoot });
  try {
    setLeaseState(copied, { pidNamespace: "pid:[copied]", mountNamespace: "mnt:[copied]" }, stale);
    const marker = join(copied.workspaceRoot, "auto.marker");
    assertAutomaticQuarantine(copied, await acquireFixtureLease(copied, marker), marker, "copied namespace");
  } finally {
    rmSync(copied.workspaceRoot, { recursive: true, force: true });
  }

  for (const [label, options, patch, mtime] of [
    // Current-boot lease whose holder is alive: never reclaimed.
    ["current-boot-live-holder", { recordedBootId: currentBoot, ownerPid: process.pid }, null, null],
    // Earlier-boot record whose holder identity is alive: never reclaimed.
    ["prior-boot-live-holder", { ownerPid: process.pid }, null, null],
    // Same-session dead holder without finalization proof keeps today's rule.
    ["current-session-unknown", { recordedBootId: currentBoot }, {
      pidNamespace: readlinkSync("/proc/self/ns/pid"), mountNamespace: readlinkSync("/proc/self/ns/mnt"),
    }, stale],
    // Copied namespace with a fresh heartbeat may still be an active holder.
    ["copied-namespace-fresh-heartbeat", { recordedBootId: currentBoot },
      { pidNamespace: "pid:[copied]", mountNamespace: "mnt:[copied]" }, null],
  ]) {
    const fixture = createOwnerRecoveryFixture(`auto-refused-${label}`, options);
    try {
      if (patch) setLeaseState(fixture, patch, mtime);
      const marker = join(fixture.workspaceRoot, "refused.marker");
      const result = await acquireFixtureLease(fixture, marker, "1500");
      assert(result.code === 3 && !existsSync(marker), `${label}: lease was taken over: ${result.output}`);
      assert(!/AUTO-CLEARED/.test(result.output), `${label}: auto-clear was logged`);
      assert(readFileSync(fixture.lockFile).equals(fixture.leaseBytes), `${label}: lease changed`);
      assert(readFileSync(fixture.workerStatePath).equals(fixture.stateBytes), `${label}: evidence moved`);
      assert(!existsSync(`${fixture.lockFile}.owner-recovery`), `${label}: inhibition left behind`);
      assert(!existsSync(join(fixture.workspaceRoot, ".local/lock-recovery")), `${label}: entered quarantine`);
    } finally {
      rmSync(fixture.workspaceRoot, { recursive: true, force: true });
    }
  }
});

await test("owner recovery blocks a corrupt prior-boot lease without quarantining it", async () => {
  const fixture = createOwnerRecoveryFixture("corrupt-prior-boot");
  try {
    const corrupt = Buffer.from(fixture.leaseBytes.toString().replace(String(fixture.ownerPid), "not-a-pid"));
    writeFileSync(fixture.lockFile, corrupt, { mode: 0o600 });
    const result = await runOwnerRecovery(fixture, {
      leaseSha256: sha256(corrupt), ownerPid: "not-a-pid",
    });
    assert(result.code !== 0, "corrupt lease was recovered");
    assert(readFileSync(fixture.lockFile).equals(corrupt), "corrupt lease bytes changed");
    assert(readFileSync(fixture.workerStatePath).equals(fixture.stateBytes), "corrupt lease moved workers");
    assert(!existsSync(join(fixture.workspaceRoot, ".local/lock-recovery")),
      "corrupt lease entered quarantine");
  } finally {
    rmSync(fixture.workspaceRoot, { recursive: true, force: true });
  }
});

await test("owner recovery rejects malformed unfinished states and mismatched archived exit codes", async () => {
  const cases = [
    { phase: "running", code: 1 },
    { phase: "cleaning", code: null },
    { phase: "cleaning", code: -1 },
    { phase: "cleaning", code: 256 },
    { phase: "cleaning", code: 1.5 },
    { phase: "cleaning", code: "1" },
    { phase: "finished", code: 1 },
    { phase: "invalid-phase", code: 4 },
    { phase: "cleaning", code: 1, reaped: true },
  ];
  for (const [index, options] of cases.entries()) {
    const fixture = createOwnerRecoveryFixture(`invalid-state-${index}`, options);
    try {
      const result = await runOwnerRecovery(fixture);
      assert(result.code !== 0, `invalid state was retired: ${JSON.stringify(options)}`);
      assert(readFileSync(fixture.lockFile).equals(fixture.leaseBytes), "invalid state changed the lease");
      assert(readFileSync(fixture.workerStatePath).equals(fixture.stateBytes), "invalid state changed proof");
      assert(!existsSync(join(`${fixture.lockFile}.recoveries`, `${fixture.leaseSha256}.json`)),
        "invalid state published a successful safety intent");
    } finally {
      rmSync(fixture.workspaceRoot, { recursive: true, force: true });
    }
  }
  const fixture = createOwnerRecoveryFixture("archive-code-mismatch",
    { phase: "cleaning", code: 1, recordedBootId: testBootId() });
  try {
    const result = await runOwnerRecovery(fixture);
    assert(result.code === 4, `unconfirmed cleanup was not denied: ${result.output}`);
    const recordPath = join(`${fixture.lockFile}.recoveries`, `owner-v2-${fixture.leaseSha256}`, "request.json");
    const record = JSON.parse(readFileSync(recordPath, "utf8"));
    record.authorization.reason = "changed authorization";
    writeFileSync(recordPath, `${JSON.stringify(record)}\n`);
    const retry = await runOwnerRecovery(fixture);
    assert(retry.code !== 0, "archive falsely relabelled a failed cleanup as a successful exit");
    assert(readFileSync(fixture.workerStatePath).equals(fixture.stateBytes), "archive rejection changed proof");
    assert(readFileSync(fixture.lockFile).equals(fixture.leaseBytes), "archive rejection removed exclusion");
  } finally {
    rmSync(fixture.workspaceRoot, { recursive: true, force: true });
  }
});

await test("owner recovery rejects same-boot, live-owner, live-worker and uncertain-boundary cases", async () => {
  const cases = [
    {
      label: "same boot despite old mtime",
      options: { recordedBootId: testBootId() },
      prepare: (fixture) => {
        const old = new Date(1);
        utimesSync(fixture.lockFile, old, old);
      },
    },
    { label: "live owner incarnation", options: { ownerPid: process.pid } },
    { label: "same boot live owner", options: { ownerPid: process.pid, recordedBootId: testBootId() } },
    { label: "live worker incarnation", options: { workerPid: process.pid } },
    { label: "same boot cleaning", options: { phase: "cleaning", code: 1, recordedBootId: testBootId() } },
    { label: "live cleaning owner", options: { phase: "cleaning", code: 1, ownerPid: process.pid } },
    { label: "live cleaning worker", options: { phase: "cleaning", code: 1, workerPid: process.pid } },
    { label: "missing owner reason", options: {}, overrides: { reason: "" } },
    { label: "missing environment scope", options: {}, overrides: { environmentEvidence: "" } },
    { label: "wrong workspace boundary", options: {}, overrides: { workspaceRoot: ROOT } },
  ];

  for (const testCase of cases) {
    const fixture = createOwnerRecoveryFixture(testCase.label.replaceAll(" ", "-"), testCase.options);
    try {
      testCase.prepare?.(fixture);
      const beforeLease = readFileSync(fixture.lockFile);
      const beforeState = readFileSync(fixture.workerStatePath);
      const result = await runOwnerRecovery(fixture, testCase.overrides);
      assert(result.code !== 0, `${testCase.label} unexpectedly authorized recovery`);
      assert(readFileSync(fixture.lockFile).equals(beforeLease),
        `${testCase.label} changed the active lease`);
      assert(readFileSync(fixture.workerStatePath).equals(beforeState),
        `${testCase.label} changed the worker evidence`);
      assert(!existsSync(join(dirname(fixture.workerStatePath), "reaped.json")),
        `${testCase.label} created cleanup proof`);
    } finally {
      rmSync(fixture.workspaceRoot, { recursive: true, force: true });
    }
  }
});

await test("owner recovery rejects changed leases and failed evidence publication", async () => {
  for (const [scenario, options] of [
    "changed-lease", "changed-state", "evidence-publication",
  ].flatMap((scenario) => [
    [scenario, { phase: "running", code: null }],
    [scenario, { phase: "cleaning", code: 1 }],
  ])) {
    const fixture = createOwnerRecoveryFixture(scenario, options);
    try {
      if (scenario === "changed-lease") {
        const changed = Buffer.from(fixture.leaseBytes.toString("utf8").replace("\n5\n", "\n6\n"));
        writeFileSync(fixture.lockFile, changed);
      } else if (scenario === "changed-state") {
        writeFileSync(fixture.workerStatePath, Buffer.concat([fixture.stateBytes, Buffer.from("\n")]));
      } else {
        writeFileSync(`${fixture.lockFile}.recoveries`, "not a directory", { mode: 0o600 });
      }
      const beforeLease = readFileSync(fixture.lockFile);
      const beforeState = readFileSync(fixture.workerStatePath);
      const result = await runOwnerRecovery(fixture);
      assert(result.code !== 0, `${scenario} unexpectedly authorized recovery`);
      assert(readFileSync(fixture.lockFile).equals(beforeLease),
        `${scenario} changed the active lease`);
      assert(readFileSync(fixture.workerStatePath).equals(beforeState),
        `${scenario} changed the worker evidence`);
      assert(!existsSync(join(`${fixture.lockFile}.recoveries`, fixture.tokenSha256, "recovery.json")),
        `${scenario} published a successful recovery record`);
    } finally {
      rmSync(fixture.workspaceRoot, { recursive: true, force: true });
    }
  }
});

await test("concurrent owner recovery is guarded and leaves newer lease evidence untouched", async () => {
  const fixture = createOwnerRecoveryFixture("concurrent", { recordedBootId: testBootId() });
  try {
    const [first, second] = await Promise.all([
      runOwnerRecovery(fixture),
      runOwnerRecovery(fixture),
    ]);
    assert(first.code === 4 || second.code === 4,
      `neither guarded denial completed: ${first.output} | ${second.output}`);
    assert([4, 1].includes(first.code) && [4, 1].includes(second.code),
      `concurrent recovery had an unexpected failure: ${first.code}/${second.code}`);
    assert(readFileSync(fixture.lockFile).equals(fixture.leaseBytes), "concurrent recovery removed uncertain lease");
    const recoveryDir = join(`${fixture.lockFile}.recoveries`, `owner-v2-${fixture.leaseSha256}`);
    assert(existsSync(join(recoveryDir, "request.json")), "concurrent recovery did not preserve its record");
    assert(readdirSync(recoveryDir).filter((name) => name === "request.json").length === 1,
      "concurrent recovery published duplicate records");

    const newerLease = Buffer.from(fixture.leaseBytes.toString("utf8").replace("\n5\n", "\n6\n"));
    writeFileSync(fixture.lockFile, newerLease, { mode: 0o600 });
    const beforeNewerLease = readFileSync(fixture.lockFile);
    const staleRetry = await runOwnerRecovery(fixture);
    assert(staleRetry.code !== 0, "old recovery authorization affected a replacement lease");
    assert(readFileSync(fixture.lockFile).equals(beforeNewerLease),
      "old recovery authorization changed the replacement lease");
  } finally {
    rmSync(fixture.workspaceRoot, { recursive: true, force: true });
  }
});

await test("owner recovery CLI accepts canonical prior-boot codegen and shared-results leases", async () => {
  for (const resource of ["codegen", "shared-test-results"]) {
    const fixture = createOwnerRecoveryFixture(`cli-${resource}`, {
      resource, phase: "running", code: null, omitReaped: true,
    });
    try {
      // Exercise the real public CLI, including its resource allowlist, in a
      // disposable workspace. Never replace a canonical live lease with a fixture.
      for (const relative of [
        "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs",
        "scripts/owned-command.mjs", "scripts/owned-worker.py",
        "scripts/validation-steps.mjs", "scripts/lib/owned-worker.mjs",
        "scripts/lib/worker-proof.mjs", "scripts/lib/lease-recovery.mjs",
        "scripts/lib/recovery-evidence.mjs",
        "scripts/lib/proof-retention.mjs",
        "scripts/lib/serial-lock-owner-recovery.mjs",
      ]) {
        const target = join(fixture.workspaceRoot, relative);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(ROOT, relative), target);
      }
      const env = { ...fixtureEnv };
      for (const key of Object.keys(env)) {
        if (key.startsWith("SERIAL_LOCK_") ||
            ["OWNED_WORKER_LEASE", "OWNED_WORKER_TOKEN", "OWNED_WORKER_STALE_MS"].includes(key)) {
          delete env[key];
        }
      }
      const result = await runProcess(process.execPath, [
        join(fixture.workspaceRoot, "scripts/serial-lock.mjs"), "--owner-recover",
        "--resource", resource, "--lease-sha256", fixture.leaseSha256,
        "--task-reference", fixture.taskReference, "--reason", fixture.reason,
        "--environment-evidence", fixture.environmentEvidence,
      ], env, 10000, fixture.workspaceRoot);
      assert(result.code === 0, `${resource} public CLI rejected safe recovery: ${result.output}`);
      const outcome = JSON.parse(result.output.trim());
      assert(outcome.status === "recovered" && outcome.validationPass === false,
        `${resource} CLI did not report recovery separately from validation`);
      assert(!existsSync(fixture.lockFile), `${resource} CLI left the quarantined lease active`);
      assert(readFileSync(join(outcome.quarantinePath, "lease")).equals(fixture.leaseBytes),
        `${resource} CLI lost original lease evidence`);
    } finally {
      rmSync(fixture.workspaceRoot, { recursive: true, force: true });
    }
  }
});

await test("owner recovery CLI rejects custom locks and inherited lock context", async () => {
  const fixture = createOwnerRecoveryFixture("cli-boundary");
  try {
    const values = [
      ["--resource", "validation"],
      ["--lease-sha256", fixture.leaseSha256],
      ["--token-sha256", fixture.tokenSha256],
      ["--state-sha256", fixture.stateSha256],
      ["--owner-pid", String(fixture.ownerPid)],
      ["--owner-start-ticks", fixture.ownerStartTicks],
      ["--worker-pid", String(fixture.workerPid)],
      ["--worker-start-ticks", fixture.workerStartTicks],
      ["--worker-state-path", fixture.workerStatePath],
      ["--recorded-boot-id", fixture.recordedBootId],
      ["--task-reference", fixture.taskReference],
      ["--reason", fixture.reason],
      ["--environment-evidence", fixture.environmentEvidence],
    ].flat();
    const result = await runProcess(
      process.execPath,
      [SERIAL_LOCK, "--owner-recover", ...values],
      {
        ...process.env,
        SERIAL_LOCK_FILE: fixture.lockFile,
        SERIAL_LOCK_QUEUE_DIR: fixture.queueDir,
        SERIAL_LOCK_HELD_PID: "",
        SERIAL_LOCK_HELD_RESOURCES: "",
      },
    );
    assert(result.code === 2, `custom lock recovery was not rejected: ${result.code}: ${result.output}`);
    assert(existsSync(fixture.lockFile), "rejected CLI recovery altered the fixture lease");
  } finally {
    rmSync(fixture.workspaceRoot, { recursive: true, force: true });
  }
});

await runFinalizationTests({ test, assert, testRoot, uniqueName, runProcess, lockArgs, lockEnv,
  criticalArgs, findExecutable, spawnLock, waitFor, delay, isAlive });

await runNestedFinalizationTests({ test, assert, spawnLock, waitFor, delay, isAlive,
  lockEnv, runProcess, lockArgs });

await runRecoveryTests({ test, assert, testRoot, uniqueName, runProcess, lockArgs, lockEnv,
  spawnLock, waitFor });

await runProofRetentionTests({ test, assert, testRoot, findExecutable });

await test("same-boot recovery preserves original proof through isolated runner faults", async () => {
  const result = await runProcess(process.execPath, ["scripts/test/same-boot-recovery.test.mjs"],
    fixtureEnv, 180000);
  assert(result.code === 0, `isolated same-boot recovery failed: ${result.output}`);
});

finishFixtureProofRoot(testRoot);
const failed = results.filter((result) => !result.ok);
console.log(`Port Authority results: ${results.length - failed.length} passed, ${failed.length} failed.`);
process.exit(failed.length === 0 ? 0 : 1);