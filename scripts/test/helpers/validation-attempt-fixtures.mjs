// Real guarded runners in a disposable repository; never touches live admission.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CONTRACT_FILES } from "../../lib/task-admission.mjs";
import { exerciseAttemptRetention } from "./attempt-retention-fixtures.mjs";

export async function exerciseValidationAttempts() {
  const root = resolve(".");
  const fixture = mkdtempSync(join(tmpdir(), "validation-attempt-contract-"));
  const files = [
    "scripts/run-tier.mjs", "scripts/run-locked-tier.mjs", "scripts/task-admission.mjs",
    "scripts/validation-steps.mjs", "scripts/check-failure-gate.mjs", "scripts/check-regression-guard.mjs",
    "scripts/lib/task-admission.mjs", "scripts/lib/tier-lock-check.mjs", "scripts/lib/failure-baseline.mjs",
    "scripts/lib/validation-attempts.mjs", "scripts/lib/disposable-postgres.mjs",
    "scripts/lib/attempt-retention.mjs", "scripts/retain-validation-attempts.mjs",
    "scripts/lib/validation-files.cjs",
    "scripts/validation-file-bootstrap.cjs",
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
    "scripts/owned-command.mjs", "scripts/owned-worker.py", "scripts/lib/owned-worker.mjs",
    "scripts/lib/worker-proof.mjs", "scripts/lib/lease-recovery.mjs", "scripts/lib/proof-retention.mjs",
    "scripts/lib/recovery-evidence.mjs",
    "scripts/lib/serial-lock-owner-recovery.mjs",
    "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs",
    "docs/validation/admission-contracts.json", "docs/validation/failure-baseline.json",
    ...Object.values(CONTRACT_FILES).flat(),
  ];
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(?:TASK_|SERIAL_LOCK_|OWNED_|VALIDATION_)/.test(key)) delete env[key];
  }
  Object.assign(env, { SERIAL_LOCK_FILE: join(fixture, ".local/fixture.lock"),
    SERIAL_LOCK_QUEUE_DIR: join(fixture, ".local/queue"), SERIAL_LOCK_POLL_MS: "25",
    SERIAL_LOCK_TIMEOUT_MS: "10000", SERIAL_LOCK_BUDGET_MS: "30000" });
  let child;
  const execute = (command, args, extra = {}) => spawnSync(command, args, {
    cwd: fixture, env: { ...env, ...extra }, encoding: "utf8", timeout: 50_000,
  });
  const ok = (result) => {
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result;
  };
  const output = (result) => result.stdout + result.stderr;
  try {
    for (const file of files) {
      const target = join(fixture, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(root, file), target);
    }
    copyFileSync(join(fixture, "scripts/validation-steps.mjs"), join(fixture, "scripts/validation-original.mjs"));
    writeFileSync(join(fixture, "scripts/validation-steps.mjs"), `
      export * from "./validation-original.mjs";
      export function getTierSteps() { return [
        ["audio-playback-worklet-contract", "node scripts/test/audio-playback-worklet-contract.test.mjs"],
        ["env-check", "node fixture.mjs mutable"],
        ["test", "node fixture.mjs package"]
      ]; }
    `);
    mkdirSync(join(fixture, "scripts/test"), { recursive: true });
    writeFileSync(join(fixture, "scripts/test/audio-playback-worklet-contract.test.mjs"),
      'process.argv[2] = "static"; await import("../../fixture.mjs");');
    writeFileSync(join(fixture, "fixture.mjs"), `
      import {appendFileSync, existsSync, writeFileSync} from "node:fs";
      const name = process.argv[2];
      appendFileSync(".local/counters", name + "\\n");
      if (name === "mutable" && existsSync(".local/barrier")) {
        writeFileSync(".local/ready", "ready");
        setInterval(()=>{},1000);
      } else if (name === "mutable" && existsSync(".local/fail")) process.exit(7);
    `);
    mkdirSync(join(fixture, ".local/tasks"), { recursive: true });
    mkdirSync(join(fixture, "node_modules/.pnpm"), { recursive: true });
    writeFileSync(join(fixture, "node_modules/.modules.yaml"), "fixture modules");
    writeFileSync(join(fixture, "node_modules/.pnpm/lock.yaml"), "fixture lock");
    writeFileSync(join(fixture, ".gitignore"), ".local/\nnode_modules/\n");
    ok(execute("git", ["init", "-q"]));
    ok(execute("git", ["add", "."]));
    ok(execute("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]));
    const draft = `# Guarded resume fixture
**Status:** UNADMITTED_NATIVE_DRAFT
## What & Why
Exercise real supervised recovery in an isolated repository.
## Steps
1. Prove source-only reuse, mutable reruns and diagnostic exclusion.
## Pre-existing failures to ignore
None known at plan time. Treat every failure as a potential regression.
## Validation
**Command:** \`test-standard\`
**Why:** Disposable registered fixture exercises dispatch and completion.
**Coverage evidence:** scripts/validation-steps.mjs and real owned workers.
**Do not switch tiers:** Keep standard.
## Validation tier
standard
## Regression Guard
**Covers:** Interrupted or stale evidence must not permit incorrect reuse.
**Test location:** scripts/test/validation-runtime-contract.test.mjs
**What it checks:** Execution counters, exact selections and terminal evidence.
`;
    writeFileSync(join(fixture, ".local/tasks/draft.md"), draft);
    const provision = ok(execute(process.execPath, ["scripts/task-admission.mjs", "provision",
      ".local/tasks/draft.md", "--key", "resume-fixture"]));
    const admitted = JSON.parse(provision.stdout.trim().split("\n").at(-1));
    Object.assign(env, { TASK_PLAN_FILE: admitted.planPath, TASK_LOCAL_ID: admitted.id, TASK_PLAN_REVISION: "1" });
    const argv = (args = []) => ["scripts/serial-lock.mjs", "--resource", "validation", "--priority", "2", "--",
      process.execPath, "scripts/run-tier.mjs", "standard", ...args];
    const run = (args = [], extra = {}) => execute(process.execPath, argv(args), extra);
    const attempts = () => readdirSync(join(fixture, ".local/validation-attempts")).filter((name) => /^[a-f0-9-]{36}$/.test(name));
    const record = (id, file) => JSON.parse(readFileSync(join(fixture, ".local/validation-attempts", id, file), "utf8"));
    const counts = (name) => readFileSync(join(fixture, ".local/counters"), "utf8").split("\n").filter((v) => v === name).length;
    const rejected = (result, pattern) => {
      assert.notEqual(result.status, 0, output(result));
      assert.match(output(result), pattern);
    };
    writeFileSync(join(fixture, ".local/fail"), "");
    const failed = run();
    rejected(failed, /FAILED at step "env-check"/);
    const original = attempts()[0];
    const terminalBytes = readFileSync(join(fixture, ".local/validation-attempts", original, "terminal.json"));
    assert.equal(record(original, "result-0.json").code, 0);
    assert.equal(record(original, "result-1.json").code, 7);
    assert.equal(counts("static"), 1);
    // R2: actual working bytes and relevant environment, not HEAD/filenames.
    const fixtureSource = readFileSync(join(fixture, "fixture.mjs"), "utf8");
    writeFileSync(join(fixture, "fixture.mjs"), fixtureSource + "\n// changed working source\n");
    rejected(run(["--resume", original]), /changed; start a fresh full tier/);
    writeFileSync(join(fixture, "fixture.mjs"), fixtureSource);
    rejected(run(["--resume", original], { NODE_OPTIONS: "--no-warnings" }), /changed; start a fresh full tier/);
    rejected(run(["--resume", original], { TASK_PLAN_REVISION: "2" }), /TASK_LOCAL_ID \/ TASK_PLAN_REVISION/);
    assert.equal(counts("static"), 1, "rejections must not dispatch");
    // R1: conflicting, missing and truncated owned proof cannot authorize work.
    const pointer = join(fixture, ".local/validation-attempts", original, "worker-0");
    const state = readFileSync(pointer, "utf8");
    const proofBytes = readFileSync(state);
    rmSync(state);
    rejected(run(["--resume", original]), /cleanup proof/);
    writeFileSync(state, proofBytes, { mode: 0o600 });
    writeFileSync(state, "{");
    rejected(run(["--resume", original]), /cleanup proof/);
    writeFileSync(state, proofBytes);
    const bindingPath = `${pointer}.binding.json`;
    const bindingBytes = readFileSync(bindingPath);
    const wrongBinding = JSON.parse(bindingBytes);
    wrongBinding.pid += 1;
    writeFileSync(bindingPath, JSON.stringify(wrongBinding));
    rejected(run(["--resume", original]), /cleanup proof/);
    writeFileSync(bindingPath, bindingBytes);
    const resultPath = join(fixture, ".local/validation-attempts", original, "result-0.json");
    const resultBytes = readFileSync(resultPath);
    const intentPath = join(fixture, ".local/validation-attempts", original, "step-0.json");
    const intentBytes = readFileSync(intentPath);
    rmSync(intentPath);
    rejected(run(["--resume", original]), /missing dispatch evidence/);
    writeFileSync(intentPath, intentBytes, { mode: 0o600 });
    writeFileSync(`${resultPath}.pending`, "", { mode: 0o600 });
    rejected(run(["--resume", original]), /publication is incomplete or uncertain/);
    rmSync(`${resultPath}.pending`);
    writeFileSync(resultPath, "{}");
    rejected(run(["--resume", original]), /invalid full-step evidence/);
    writeFileSync(resultPath, resultBytes);
    rejected(run(["--retry-attempt", original, "--retry-step", "unknown"]), /recorded failed registered step/);
    rejected(run(["--retry-attempt", original, "--retry-step", "env-check",
      "--retry-test-file", "x", "--retry-test-name", "x"]), /only for Parts ID/);
    rejected(run(["--resume", original, "--testNamePattern", "anything"]), /unsupported/);
    // R3: diagnostics stay separate, bounded, and cannot fill the full workload.
    rmSync(join(fixture, ".local/fail"));
    for (let i = 0; i < 3; i++) {
      const retry = run(["--retry-attempt", original, "--retry-step", "env-check"]);
      rejected(retry, /DIAGNOSTIC ONLY: successful observation/);
      assert.doesNotMatch(output(retry), /tier standard PASSED/);
    }
    const beforeCap = counts("mutable");
    rejected(run(["--retry-attempt", original, "--retry-step", "env-check"]), /three diagnostic retries/);
    assert.equal(counts("mutable"), beforeCap);
    assert.deepEqual(readFileSync(join(fixture, ".local/validation-attempts", original, "terminal.json")), terminalBytes);
    const diagnosticId = attempts().find((id) => record(id, "start.json").mode === "diagnostic");
    const diagnosticTerminal = record(diagnosticId, "terminal.json");
    assert.equal(diagnosticTerminal.completionEligible, false);
    assert.equal(diagnosticTerminal.observation, "successful-diagnostic");
    rejected(run(["--resume", diagnosticId]), /diagnostics cannot supply/);
    const resumed = ok(run(["--resume", original]));
    assert.match(output(resumed), /REUSED audio-playback-worklet-contract/);
    assert.match(output(resumed), /tier standard PASSED \(3\/3 steps\)/);
    assert.equal(counts("static"), 1, "verified reuse must avoid actual execution");
    assert.equal(counts("mutable"), beforeCap + 1, "mutable target always reruns");
    assert.equal(counts("package"), 1, "missing full-tier coverage must execute");
    rejected(run(["--resume", original]), /passing lineage cannot be reopened/);
    // R1/R4: kill only the coordinator after a real second-step readiness
    // barrier. The independent supervisor must finalize before successor work.
    writeFileSync(join(fixture, ".local/barrier"), "");
    const previous = new Set(attempts());
    child = spawn(process.execPath, argv(), { cwd: fixture, env, stdio: ["ignore", "pipe", "pipe"] });
    let interruptedOutput = "";
    child.stdout.on("data", (b) => { interruptedOutput += b; });
    child.stderr.on("data", (b) => { interruptedOutput += b; });
    const deadline = Date.now() + 20_000;
    while (!existsSync(join(fixture, ".local/ready")) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(existsSync(join(fixture, ".local/ready")), interruptedOutput);
    const interrupted = attempts().find((id) => !previous.has(id));
    rejected(execute(process.execPath, ["scripts/run-locked-tier.mjs", admitted.planPath]),
      /duplicate or uncertain prior launch/);
    rejected(run(["--resume", interrupted]), /timed out.*waiting for validation|live|cleanup proof/);
    process.kill(record(interrupted, "start.json").coordinator.pid, "SIGKILL");
    const exit = await Promise.race([
      new Promise((r) => child.once("close", (code) => r(code))),
      new Promise((_, reject) => { const t = setTimeout(() => reject(new Error("interrupted owner did not finalize")), 15_000); t.unref(); }),
    ]);
    assert.notEqual(exit, 0, interruptedOutput);
    child = null;
    assert.equal(existsSync(join(fixture, ".local/validation-attempts", interrupted, "terminal.json")), false);
    assert.equal(existsSync(join(fixture, ".local/validation-attempts", interrupted, "result-1.json")), false);
    rmSync(join(fixture, ".local/barrier"));
    const afterInterruption = ok(run(["--resume", interrupted]));
    assert.match(output(afterInterruption), /REUSED audio-playback-worklet-contract/);
    assert.equal(counts("static"), 2, "between-step checkpoint survives coordinator loss");
    assert.equal(counts("package"), 2);
    // R4: final working-tree mutation cannot be published as a passing tier.
    writeFileSync(join(fixture, "fixture.mjs"), fixtureSource + `
      if (name === "package") {
        const {appendFileSync} = await import("node:fs");
        appendFileSync("fixture.mjs", "\\n// mutation during execution\\n");
      }
    `);
    const drifting = run();
    rejected(drifting, /inputs changed during step execution/);
    assert.match(output(drifting), /input drift: {"path":"fixture\.mjs","change":"content"}/);
    assert.match(output(drifting), /FAILED at step "test"/);
    assert.doesNotMatch(output(drifting), /FAILED at step "disposable-database-setup"/);
    assert.doesNotMatch(output(drifting), /tier standard PASSED/);
    // The failure names the step that was running, not the heavy-only setup phase,
    // and the report shows that step as failed rather than skipped.
    assert.match(output(drifting), /FAILED at step "test"/);
    assert.match(output(drifting), /FAILED +test /);
    assert.doesNotMatch(output(drifting), /SKIPPED test/);
    assert.doesNotMatch(output(drifting), /disposable-database-setup/);
    // Read/write permission changes remain fingerprinted, even without a Git diff.
    writeFileSync(join(fixture, "fixture.mjs"), fixtureSource + `
      if (name === "package") {
        const {chmodSync} = await import("node:fs");
        chmodSync("fixture.mjs", 0o600);
      }
    `);
    chmodSync(join(fixture, "fixture.mjs"), 0o644);
    const permissionDrift = run();
    rejected(permissionDrift, /inputs changed during step execution/);
    assert.match(output(permissionDrift), /input drift: {"path":"fixture\.mjs","change":"mode"}/);
    assert.match(output(permissionDrift), /FAILED at step "test"/);
    assert.doesNotMatch(output(permissionDrift), /tier standard PASSED/);
    writeFileSync(join(fixture, "fixture.mjs"), fixtureSource + "\n// new fingerprint requires full execution\n");
    const beforeRestart = counts("static");
    const restarted = ok(run());
    assert.doesNotMatch(output(restarted), /REUSED/);
    assert.equal(counts("static"), beforeRestart + 1, "fresh full tier reruns passed files after fingerprint change");
    // A new failed attempt with a damaged file journal supplies no reuse at all.
    writeFileSync(join(fixture, "fixture.mjs"), fixtureSource + "\n// corrupt checkpoint fixture\n");
    writeFileSync(join(fixture, ".local/fail"), "");
    const beforeCorrupt = new Set(attempts());
    rejected(run(), /FAILED at step "env-check"/);
    const damaged = attempts().find((id) => !beforeCorrupt.has(id));
    const journal = join(fixture, ".local/validation-attempts", damaged, "files-0");
    writeFileSync(join(journal, readdirSync(journal).find((name) => !name.startsWith("group-"))), "{");
    const beforeCorruptRestart = counts("static");
    const fullAfterCorrupt = run(["--resume", damaged]);
    rejected(fullAfterCorrupt, /FAILED at step "env-check"/);
    assert.doesNotMatch(output(fullAfterCorrupt), /REUSED/);
    assert.equal(counts("static"), beforeCorruptRestart + 1, "corrupt checkpoint forces fresh execution");
    await exerciseAttemptRetention({ fixture, execute, ok, rejected, original, run });
    console.log("PASS attempt recovery: real cleanup, stale-input rejection, bounded diagnostics, between-step reuse and full coverage");
  } finally {
    if (child) {
      child.kill("SIGTERM");
      await new Promise((r) => child.once("close", r));
    }
    rmSync(fixture, { recursive: true, force: true });
  }
}
