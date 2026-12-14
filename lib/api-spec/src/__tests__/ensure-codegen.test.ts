import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

import { disposePrivateFixture, privateFixtureEnvironment } from "./helpers/private-fixture";

type GeneratedManifest = {
  sourceFiles: string[];
  requiredFiles: string[];
  nonEmptyDirectories: string[];
};

const ROOT = resolve(__dirname, "../../../..");
const API_SPEC_SCRIPT = resolve(ROOT, "lib/api-spec/scripts/ensure-codegen.mjs");
const CODEGEN_RUNNER = resolve(ROOT, "lib/api-spec/scripts/run-codegen.mjs");
const SERIAL_LOCK_SCRIPT = resolve(ROOT, "scripts/serial-lock.mjs");
const MANIFEST = JSON.parse(
  readFileSync(resolve(ROOT, "lib/api-spec/generated-output-manifest.json"), "utf8"),
) as GeneratedManifest;

const activeRoots: string[] = [];

function wait(ms: number): Promise<void> {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms));
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 5000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await wait(10);
  }
}

type SerialLockRun = {
  child: ChildProcess;
  result: Promise<{ code: number; output: string }>;
};

async function waitForRun(
  run: SerialLockRun,
  label: string,
  timeoutMs = 5000,
): Promise<{ code: number; output: string }> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run.result,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`timed out waiting for ${label}`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function stopSerialLockRun(run: SerialLockRun, label: string): Promise<void> {
  if (run.child.exitCode === null && run.child.signalCode === null) {
    run.child.kill("SIGCONT");
    run.child.kill("SIGTERM");
  }
  try {
    await waitForRun(run, label, 2000);
  } catch {
    run.child.kill("SIGKILL");
    await waitForRun(run, `${label} after forced termination`, 1000);
  }
}

function processGroupIsAlive(groupPid: number): boolean {
  try {
    for (const entry of readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
        const closeParen = stat.lastIndexOf(")");
        if (closeParen < 0) continue;
        const fields = stat.slice(closeParen + 2).trim().split(/\s+/);
        if (fields[0] !== "Z" && fields[2] === String(groupPid)) return true;
      } catch {
        // The process may exit between listing /proc and reading its stat.
      }
    }
  } catch {
    // The serial-lock implementation itself requires /proc on this host.
  }
  return false;
}

function createRetainedFixture(prefix: string): string {
  // The real serial wrapper enrolls these proof paths with its ancestors.
  // Jest finishing is too early to remove them: the enclosing tier still
  // needs each nested worker's immutable state and reaping record.
  const retainedRoot = join(ROOT, ".local", "retained-worker-fixtures");
  mkdirSync(retainedRoot, { recursive: true, mode: 0o700 });
  const root = mkdtempSync(join(retainedRoot, prefix));
  activeRoots.push(root);
  return root;
}

function createGeneratedFixture(): string {
  const root = createRetainedFixture("ensure-codegen-");
  const apiSpecDir = join(root, "lib/api-spec");
  mkdirSync(apiSpecDir, { recursive: true });
  writeFileSync(
    join(apiSpecDir, "package.json"),
    JSON.stringify({
      name: "@workspace/api-spec",
      version: "0.0.0",
      scripts: {
        codegen: "node ../../scripts/serial-lock.mjs --resource codegen -- node ./scripts/run-codegen.mjs",
      },
      devDependencies: { orval: "8.22.0" },
    }),
  );
  writeFileSync(join(apiSpecDir, "openapi.yaml"), "openapi: 3.0.0\ninfo:\n  title: Fixture\n");
  writeFileSync(join(apiSpecDir, "orval.config.ts"), "export default {};\n");
  writeFileSync(join(apiSpecDir, "post-codegen.mjs"), "export {};\n");
  writeFileSync(
    join(root, "pnpm-lock.yaml"),
    [
      "lockfileVersion: '9.0'",
      "",
      "importers:",
      "  lib/api-spec:",
      "    devDependencies:",
      "      orval:",
      "        specifier: 8.22.0",
      "        version: 8.22.0",
      "",
      "packages:",
      "  orval@8.22.0:",
      "    resolution: {integrity: sha512-fixture-orval}",
      "  toolchain-leaf@1.0.0:",
      "    resolution: {integrity: sha512-fixture-leaf}",
      "",
      "snapshots:",
      "  orval@8.22.0:",
      "    dependencies:",
      "      toolchain-leaf: 1.0.0",
      "  toolchain-leaf@1.0.0: {}",
      "",
    ].join("\n"),
  );

  for (const path of new Set([...MANIFEST.sourceFiles, ...MANIFEST.requiredFiles])) {
    const absolutePath = join(root, path);
    mkdirSync(resolve(absolutePath, ".."), { recursive: true });
    writeFileSync(absolutePath, "export const generated = true;\n");
  }
  for (const path of MANIFEST.nonEmptyDirectories) {
    mkdirSync(join(root, path), { recursive: true });
  }
  return root;
}

function createFakePnpm(root: string): string {
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "pnpm"),
    [
      "#!/usr/bin/env node",
      "const fs = require('node:fs');",
      "const args = process.argv.slice(2);",
      "if (args[0] === '--version') { console.log('10.26.1'); process.exit(0); }",
      "if ((args[0] === 'run' && args[1] === 'dependency:check') || (args[0] === 'exec' && args[1] === 'orval')) { fs.appendFileSync(process.env.CODEGEN_COMMANDS, args.join(' ') + '\\n'); }",
      "if ((args[0] === 'exec' && args[1] === 'orval') || (args[0] === 'run' && args[1] === 'codegen')) {",
      "  fs.appendFileSync(process.env.CODEGEN_COUNTER, process.pid + '\\n');",
      "  let activeFd;",
      "  try { activeFd = fs.openSync(process.env.CODEGEN_ACTIVE, 'wx'); }",
      "  catch { fs.appendFileSync(process.env.CODEGEN_EVENTS, 'OVERLAP\\n'); process.exit(9); }",
      "  fs.appendFileSync(process.env.CODEGEN_EVENTS, 'boot:start\\n');",
      "  setTimeout(() => { fs.closeSync(activeFd); fs.rmSync(process.env.CODEGEN_ACTIVE, { force: true }); fs.appendFileSync(process.env.CODEGEN_EVENTS, 'boot:end\\n'); process.exit(0); }, Number(process.env.CODEGEN_HOLD_MS || 0));",
      "  return;",
      "}",
      "process.exit(0);",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  return bin;
}

function ensureEnv(root: string, bin: string, lockFile: string) {
  return privateFixtureEnvironment({
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    CODEGEN_WORKSPACE_ROOT: root,
    CODEGEN_API_SPEC_DIR: join(root, "lib/api-spec"),
    CODEGEN_COUNTER: join(root, "codegen-count"),
    CODEGEN_COMMANDS: join(root, "codegen-commands"),
    CODEGEN_ACTIVE: join(root, "codegen-active"),
    CODEGEN_EVENTS: join(root, "codegen-events"),
    SERIAL_LOCK_FILE: lockFile,
    SERIAL_LOCK_QUEUE_DIR: join(root, "queue"),
    SERIAL_LOCK_POLL_MS: "10",
    SERIAL_LOCK_TIMEOUT_MS: "5000",
    SERIAL_LOCK_STALE_HEARTBEAT_MS: "5000",
    SERIAL_LOCK_MAX_HOLD_MS: "5000",
    SERIAL_LOCK_HEARTBEAT_MS: "20",
    SERIAL_LOCK_HELD_PID: "",
    SERIAL_LOCK_HELD_RESOURCES: "",
  });
}

function runEnsure(root: string, bin: string, lockFile: string, holdMs = 0) {
  return new Promise<{ code: number; output: string }>((resolveRun) => {
    const child = spawn(process.execPath, [API_SPEC_SCRIPT], {
      cwd: ROOT,
      env: { ...ensureEnv(root, bin, lockFile), CODEGEN_HOLD_MS: String(holdMs) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("close", (code) => resolveRun({ code: code ?? 1, output }));
  });
}

function runSerialLock(
  lockFile: string,
  queueDir: string,
  command: string,
  overrides: Record<string, string> = {},
) : SerialLockRun {
  let resolveRun!: (result: { code: number; output: string }) => void;
  const result = new Promise<{ code: number; output: string }>((resolveResult) => {
    resolveRun = resolveResult;
  });
  const child = spawn(
    process.execPath,
    [
      SERIAL_LOCK_SCRIPT,
      "--resource",
      "codegen",
      "--priority",
      "2",
      "--",
      process.execPath,
      "-e",
      command,
    ],
    {
      cwd: ROOT,
      env: privateFixtureEnvironment({
        ...process.env,
        SERIAL_LOCK_FILE: lockFile,
        SERIAL_LOCK_QUEUE_DIR: queueDir,
        SERIAL_LOCK_POLL_MS: "10",
        SERIAL_LOCK_TIMEOUT_MS: "5000",
        SERIAL_LOCK_STALE_HEARTBEAT_MS: "5000",
        SERIAL_LOCK_MAX_HOLD_MS: "5000",
        SERIAL_LOCK_HEARTBEAT_MS: "1000",
        SERIAL_LOCK_HELD_PID: "",
        SERIAL_LOCK_HELD_RESOURCES: "",
        ...overrides,
      }),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  child.on("close", (code) => resolveRun({ code: code ?? 1, output }));
  return { child, result };
}

function retainGeneratedFixtures(): void {
  for (const root of activeRoots.splice(0)) {
    console.info(`retained API codegen fixture and ownership evidence: ${root}`);
  }
}

afterEach(retainGeneratedFixtures);

describe("codegen ownership and cache identity", () => {
  it("retains authentic worker proof after fixture teardown for enclosing supervisors", async () => {
    const root = createGeneratedFixture();
    const bin = createFakePnpm(root);
    const lockFile = join(root, "codegen.lock");
    expect((await runEnsure(root, bin, lockFile)).code).toBe(0);
    const workersRoot = `${lockFile}.workers`;
    const snapshots = readdirSync(workersRoot).map(token => {
      const statePath = join(workersRoot, token, "state.json");
      const reapedPath = join(workersRoot, token, "reaped.json");
      const state = readFileSync(statePath, "utf8");
      const reaped = readFileSync(reapedPath, "utf8");
      const proof = JSON.parse(state);
      expect(proof).toMatchObject({ phase: "finished", reaped: true, code: 0 });
      expect(JSON.parse(reaped)).toEqual({ ...proof, phase: "reaped" });
      return { statePath, reapedPath, state, reaped };
    });
    expect(snapshots.length).toBeGreaterThan(0);

    retainGeneratedFixtures();

    for (const proof of snapshots) {
      expect(readFileSync(proof.statePath, "utf8")).toBe(proof.state);
      expect(readFileSync(proof.reapedPath, "utf8")).toBe(proof.reaped);
    }
    expect(root.startsWith(join(ROOT, ".local", "retained-worker-fixtures") + "/")).toBe(true);
  });

  it("isolates private workers without mutating the enclosing ownership context", async () => {
    const root = createGeneratedFixture();
    const parentState = join(root, "enclosing-state.json");
    writeFileSync(parentState, "enclosing publisher sentinel\n");
    const ownership = {
      OWNED_WORKER_PARENT_STATE: parentState,
      OWNED_COMMAND_STATE_POINTER: join(root, "enclosing-pointer"),
      VALIDATION_STEP_TOKEN: "enclosing-step",
      VALIDATION_FILE_DIRECTORY: join(root, "enclosing-files"),
      VALIDATION_FILE_FINGERPRINT: "enclosing-fingerprint",
      VALIDATION_FILE_GROUP: "enclosing-group",
    };
    const outer = { ...process.env, ...ownership };
    const isolated = privateFixtureEnvironment(outer);
    for (const key of Object.keys(ownership)) expect(isolated[key]).toBeUndefined();
    expect(outer.OWNED_WORKER_PARENT_STATE).toBe(parentState);
    const run = runSerialLock(join(root, "codegen.lock"), join(root, "queue"),
      "process.stdout.write('private workload ran\\n')", ownership);
    const result = await waitForRun(run, "isolated private publisher");
    expect(result.code).toBe(0);
    expect(result.output).toContain("private workload ran");
    expect(existsSync(`${parentState}.children`)).toBe(false);
    expect(readFileSync(parentState, "utf8")).toBe("enclosing publisher sentinel\n");
  });

  it("retains private worker and lock evidence after teardown", () => {
    const root = createGeneratedFixture();
    const proof = join(root, "codegen.lock.workers", "unfinished");
    mkdirSync(proof, { recursive: true });
    writeFileSync(join(proof, "state.json"), "unfinished publisher sentinel\n");
    expect(disposePrivateFixture(root)).toBe("retained");
    expect(readFileSync(join(proof, "state.json"), "utf8")).toBe("unfinished publisher sentinel\n");
    expect(existsSync(join(proof, "reaped.json"))).toBe(false);
  });

  it("removes ordinary fixture scratch without ownership evidence", () => {
    const root = createGeneratedFixture();
    expect(disposePrivateFixture(root)).toBe("removed");
    expect(existsSync(root)).toBe(false);
  });

  it("rejects direct invocation of the internal generator runner", async () => {
    const result = await new Promise<{ code: number; output: string }>((resolveRun) => {
      const child = spawn(process.execPath, [CODEGEN_RUNNER], {
        cwd: ROOT,
        env: privateFixtureEnvironment({
          ...process.env,
          SERIAL_LOCK_HELD_PID: "",
          SERIAL_LOCK_HELD_RESOURCES: "",
          SERIAL_LOCK_HELD_TOKEN: "",
          SERIAL_LOCK_FILE: "",
        }),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let output = "";
      child.stdout.on("data", (chunk) => { output += chunk; });
      child.stderr.on("data", (chunk) => { output += chunk; });
      child.on("close", (code) => resolveRun({ code: code ?? 1, output }));
    });

    expect(result.code).toBe(2);
    expect(result.output).toContain("refusing to run without the live shared codegen lock");
  });

  it("refuses to start codegen when the lock token is replaced before runner startup", async () => {
    const root = createGeneratedFixture();
    const bin = createFakePnpm(root);
    const lockFile = join(root, "codegen.lock");
    const queueDir = join(root, "queue");
    const run = runSerialLock(
      lockFile,
      queueDir,
      "const fs = require('node:fs'); const { spawnSync } = require('node:child_process'); const sleep = ms => { const shared = new Int32Array(new SharedArrayBuffer(4)); Atomics.wait(shared, 0, 0, ms); }; let lines; do { lines = fs.readFileSync(process.env.SERIAL_LOCK_FILE, 'utf8').split('\\n'); if (lines[5]?.trim()) break; sleep(10); } while (true); lines[4] = 'successor-token'; const replacement = process.env.SERIAL_LOCK_FILE + '.replacement'; fs.writeFileSync(replacement, lines.join('\\n')); fs.renameSync(replacement, process.env.SERIAL_LOCK_FILE); const runner = spawnSync(process.execPath, [process.env.CODEGEN_RUNNER], { cwd: process.cwd(), env: process.env, encoding: 'utf8' }); process.stdout.write(runner.stdout || ''); process.stderr.write(runner.stderr || ''); process.exit(runner.status ?? 1)",
      {
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        CODEGEN_RUNNER: CODEGEN_RUNNER,
        CODEGEN_COMMANDS: join(root, "codegen-commands"),
      },
    );
    const result = await waitForRun(run, "token-replacement check");

    // Either the runner's guard or its independent watchdog can observe the
    // replacement first. Accept only the exact failure/diagnostic pair for
    // that observer, never an arbitrary nonzero exit.
    if (result.code === 1) {
      expect(result.output).toContain("owned-worker: cleanup reason=lease-lost");
    } else {
      expect(result.code).toBe(2);
      expect(result.output).toContain(
        "[api-spec codegen] refusing to run without the live shared codegen lock",
      );
    }
    expect(existsSync(join(root, "codegen-commands"))).toBe(false);
    expect(readFileSync(lockFile, "utf8").split("\n")[4]).toBe("successor-token");
  });

  it("serializes concurrent ensure runs on the shared codegen resource", async () => {
    const root = createGeneratedFixture();
    const bin = createFakePnpm(root);
    const lockFile = join(root, "codegen.lock");

    const [first, second] = await Promise.all([
      runEnsure(root, bin, lockFile, 250),
      runEnsure(root, bin, lockFile, 250),
    ]);

    expect(first.code).toBe(0);
    expect(second.code).toBe(0);
    expect(readFileSync(join(root, "codegen-count"), "utf8").trim().split("\n")).toHaveLength(1);
  });

  it("serializes boot ensure against a post-merge codegen owner", async () => {
    const root = createGeneratedFixture();
    const bin = createFakePnpm(root);
    const lockFile = join(root, "codegen.lock");
    const queueDir = join(root, "queue");
    const postMerge = runSerialLock(
      lockFile,
      queueDir,
      "const fs = require('node:fs'); fs.appendFileSync(process.env.CODEGEN_EVENTS, 'post:start\\n'); setTimeout(() => { fs.appendFileSync(process.env.CODEGEN_EVENTS, 'post:end\\n'); process.exit(0); }, 250)",
      {
        CODEGEN_ACTIVE: join(root, "codegen-active"),
        CODEGEN_EVENTS: join(root, "codegen-events"),
      },
    );
    await waitFor(() => existsSync(lockFile), "post-merge codegen lock");
    const boot = runEnsure(root, bin, lockFile, 100);

    expect((await waitForRun(postMerge, "post-merge codegen owner")).code).toBe(0);
    expect((await boot).code).toBe(0);
    expect(readFileSync(join(root, "codegen-events"), "utf8")).not.toContain("OVERLAP");
  });

  it("regenerates for a resolved Orval change but ignores unrelated lockfile changes", async () => {
    const root = createGeneratedFixture();
    const bin = createFakePnpm(root);
    const lockFile = join(root, "codegen.lock");
    const lockfile = join(root, "pnpm-lock.yaml");

    expect((await runEnsure(root, bin, lockFile)).code).toBe(0);
    const unchangedCount = readFileSync(join(root, "codegen-count"), "utf8").trim().split("\n").length;

    writeFileSync(lockfile, `${readFileSync(lockfile, "utf8")}\n# unrelated workspace change\n`);
    expect((await runEnsure(root, bin, lockFile)).code).toBe(0);
    expect(readFileSync(join(root, "codegen-count"), "utf8").trim().split("\n")).toHaveLength(unchangedCount);

    writeFileSync(
      lockfile,
      readFileSync(lockfile, "utf8").replace("fixture-leaf", "fixture-leaf-updated"),
    );
    expect((await runEnsure(root, bin, lockFile)).code).toBe(0);
    expect(readFileSync(join(root, "codegen-count"), "utf8").trim().split("\n")).toHaveLength(
      unchangedCount + 1,
    );

    writeFileSync(
      lockfile,
      readFileSync(lockfile, "utf8")
        .replaceAll("8.22.0", "8.23.0")
        .replace("fixture-orval", "fixture-orval-updated"),
    );
    expect((await runEnsure(root, bin, lockFile)).code).toBe(0);
    expect(readFileSync(join(root, "codegen-count"), "utf8").trim().split("\n")).toHaveLength(
      unchangedCount + 2,
    );
  });

  it("does not let a stale owner release a successor's lock", async () => {
    const root = createRetainedFixture("serial-lock-replacement-");
    const lockFile = join(root, "codegen.lock");
    const queueDir = join(root, "queue");
    const ownerReadyFile = join(root, "owner-ready");
    const ownerReleaseFile = join(root, "owner-release");
    const successorReadyFile = join(root, "successor-ready");
    const successorReleaseFile = join(root, "successor-release");
    const staleHeartbeatMs = 2000;
    const waitForRelease = [
      "const fs = require('node:fs');",
      "fs.writeFileSync(process.env.TEST_READY_FILE, 'ready');",
      "const interval = setInterval(() => {",
      "  if (!fs.existsSync(process.env.TEST_RELEASE_FILE)) return;",
      "  clearInterval(interval);",
      "  process.exit(fs.existsSync(process.env.SERIAL_LOCK_FILE) ? 0 : 8);",
      "}, 10);",
    ].join("\n");
    const staleOwner = runSerialLock(
      lockFile,
      queueDir,
      waitForRelease,
      {
        SERIAL_LOCK_STALE_HEARTBEAT_MS: String(staleHeartbeatMs),
        SERIAL_LOCK_HEARTBEAT_MS: "1000",
        SERIAL_LOCK_KILL_GRACE_MS: "250",
        SERIAL_LOCK_GROUP_POLL_MS: "10",
        TEST_READY_FILE: ownerReadyFile,
        TEST_RELEASE_FILE: ownerReleaseFile,
      },
    );
    let successor: SerialLockRun | undefined;
    try {
      await waitFor(
        () => existsSync(ownerReadyFile) && existsSync(lockFile) &&
          Number(readFileSync(lockFile, "utf8").split("\n")[5]) > 0,
        "attached stale owner",
      );
      const oldLockLines = readFileSync(lockFile, "utf8").split("\n");
      const oldOwnerPid = Number(oldLockLines[0]?.trim());
      const oldWorkerPid = Number(oldLockLines[5]?.trim());
      const oldToken = oldLockLines[4]?.trim();
      expect(oldOwnerPid).toBe(staleOwner.child.pid);
      expect(oldWorkerPid).toBeGreaterThan(0);
      expect(oldToken).toBeTruthy();

      const successorRun = runSerialLock(
        lockFile,
        queueDir,
        waitForRelease,
        {
          SERIAL_LOCK_STALE_HEARTBEAT_MS: String(staleHeartbeatMs),
          SERIAL_LOCK_HEARTBEAT_MS: "1000",
          SERIAL_LOCK_KILL_GRACE_MS: "250",
          SERIAL_LOCK_GROUP_POLL_MS: "10",
          TEST_READY_FILE: successorReadyFile,
          TEST_RELEASE_FILE: successorReleaseFile,
        },
      );
      successor = successorRun;
      await waitFor(
        () => existsSync(join(queueDir, `${successorRun.child.pid}.json`)),
        "queued stale-lock successor",
      );
      const staleTimestamp = new Date(Date.now() - staleHeartbeatMs - 1);
      utimesSync(lockFile, staleTimestamp, staleTimestamp);
      await waitFor(
        () => existsSync(successorReadyFile) && existsSync(lockFile) &&
          Number(readFileSync(lockFile, "utf8").split("\n")[0]) === successorRun.child.pid &&
          Number(readFileSync(lockFile, "utf8").split("\n")[5]) > 0,
        "attached successor lock",
      );
      const successorLockLines = readFileSync(lockFile, "utf8").split("\n");
      const successorToken = successorLockLines[4]?.trim();
      const successorWorkerPid = Number(successorLockLines[5]?.trim());
      expect(successorToken).toBeTruthy();
      expect(successorToken).not.toBe(oldToken);
      expect(successorWorkerPid).toBeGreaterThan(0);
      await waitFor(
        () => !processGroupIsAlive(oldWorkerPid),
        "reclaimed owner's worker group shutdown",
      );
      expect(processGroupIsAlive(successorWorkerPid)).toBe(true);
      expect(readFileSync(lockFile, "utf8").split("\n")[4]?.trim()).toBe(successorToken);

      // Once the successor owns the lock, the old owner's next heartbeat must
      // observe the token mismatch and exit without deleting the new token.
      expect(await waitForRun(staleOwner, "stale owner rejection")).toMatchObject({ code: 1 });
      expect(readFileSync(lockFile, "utf8").split("\n")[4]?.trim()).toBe(successorToken);
      expect(processGroupIsAlive(successorWorkerPid)).toBe(true);

      writeFileSync(successorReleaseFile, "release");
      expect(await waitForRun(successorRun, "successor completion")).toMatchObject({ code: 0 });
      expect(existsSync(lockFile)).toBe(false);
      await waitFor(
        () => !processGroupIsAlive(successorWorkerPid),
        "successor worker group shutdown",
      );
      expect(readdirSync(queueDir)).toEqual([]);
    } finally {
      writeFileSync(ownerReleaseFile, "release");
      writeFileSync(successorReleaseFile, "release");
      await stopSerialLockRun(staleOwner, "stale owner cleanup");
      if (successor) await stopSerialLockRun(successor, "successor cleanup");
    }
  }, 15_000);
});
