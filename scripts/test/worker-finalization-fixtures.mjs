// Private black-box fixtures. Faults are injected through Python's ordinary
// sitecustomize loader, never through a production recovery/test override.
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { finalizedProof, proofDirectory } from "../lib/worker-proof.mjs";

const proofLifetime = new URL("./fixture-proof-lifetime.mjs", import.meta.url).href;

export async function runFinalizationTests(harness) {
  const { test, assert, testRoot, uniqueName, runProcess, lockArgs, lockEnv,
    criticalArgs, findExecutable, spawnLock, waitFor, delay, isAlive } = harness;
  const flock = findExecutable("flock");
  const retainedRoot = join(process.cwd(), ".local", "retained-worker-fixtures");
  mkdirSync(retainedRoot, { recursive: true, mode: 0o700 });
  const bounded = (promise, label) => Promise.race([
    promise, delay(7000).then(() => { throw new Error(`${label} did not finish`); }),
  ]);
  const successor = (resource, lockFile, marker, uncertain = true) => runProcess(process.execPath,
    lockArgs(resource, lockFile, 2, [process.execPath, "-e",
      `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "successor");`]),
    lockEnv(lockFile, { ...(uncertain ? { SERIAL_LOCK_TIMEOUT_MS: "350" } : {}),
      SERIAL_LOCK_KILL_GRACE_MS: "100" }));
  const readProof = (lockFile, token) =>
    readFileSync(join(proofDirectory(lockFile, token), "state.json"), "utf8");

  await test("slow cleanup publication retains the existing finalizer allowance", async () => {
    const result = await runProcess(process.execPath,
      ["scripts/test/timeout-cleanup-latency.test.mjs"],
      lockEnv(join(retainedRoot, "unused-latency-lock")), 20000);
    assert(result.code === 0, `delayed timeout finalization failed: ${result.output}`);
  });

  await test("nested private fixtures isolate enrollment without losing kernel containment", async () => {
    const source = join(process.cwd(), "scripts/test/private-fixture-root.mjs");
    const result = await runProcess(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import { pathToFileURL } from "node:url";
      const pid = process.pid, ppid = process.ppid;
      const keys = ["OWNED_WORKER_PARENT_STATE", "OWNED_COMMAND_STATE_POINTER", "VALIDATION_STEP_TOKEN"];
      for (const key of keys) process.env[key] = "deliberate-private-fixture-value";
      process.env.OWNED_WORKER_LEASE = "must-remain-protected";
      await import(pathToFileURL(${JSON.stringify(source)}).href);
      assert(keys.every(key => !(key in process.env)));
      assert.equal(process.pid, pid); assert.equal(process.ppid, ppid);
      assert.equal(process.env.OWNED_WORKER_LEASE, "must-remain-protected");
    `], lockEnv(join(retainedRoot, "unused-isolation-lock")) );
    assert(result.code === 0, `fixture isolation changed containment/lease protection: ${result.output}`);
    for (const [file, statement] of [
      ["scripts/test-port-authority.mjs", 'import "./test/private-fixture-root.mjs";'],
      ["scripts/test/validation-runtime-contract.test.mjs", 'import "./private-fixture-root.mjs";'],
      ["scripts/test/failure-gate-contract.test.mjs", 'import "./private-fixture-root.mjs";'],
    ]) {
      assert(readFileSync(join(process.cwd(), file), "utf8").includes(statement),
        `${file} can borrow an enclosing fixture publisher/result pointer`);
    }
  });

  await test("nested suite teardown retains proof after normal and failed assertions", async () => {
    const suite = readFileSync(join(process.cwd(), "scripts/test-port-authority.mjs"), "utf8");
    assert(suite.includes("finishFixtureProofRoot(testRoot)") && !suite.includes("rmSync(testRoot"),
      "suite replaced proof retention with destructive scratch teardown");
    for (const [outcome, deleteProof] of [[0, false], [7, false], [7, true]]) {
      const directory = mkdtempSync(join(retainedRoot, "suite-lifetime-"));
      const pointer = join(directory, "pointer");
      const result = await runProcess(process.execPath, [
        "scripts/owned-command.mjs", "10000", "300", process.execPath, "--input-type=module", "-e", `
          import { spawnSync } from "node:child_process";
          import assert from "node:assert/strict";
          import { join } from "node:path";
          import { rmSync } from "node:fs";
          import { createFixtureProofRoot, finishFixtureProofRoot } from ${JSON.stringify(proofLifetime)};
          const root = createFixtureProofRoot("suite-child-");
          try {
            const result = spawnSync(process.execPath, ["scripts/serial-lock.mjs",
              "--resource", "suite-lifetime", "--", process.execPath, "-e", "process.exit(0)"],
              {stdio:"inherit", env:{...process.env, SERIAL_LOCK_FILE:join(root,"lock"),
                SERIAL_LOCK_QUEUE_DIR:join(root,"queue"),
                OWNED_COMMAND_STATE_POINTER:"", VALIDATION_STEP_TOKEN:""}});
            assert.equal(result.status, 0);
            assert.equal(${outcome}, 0, "deliberate private assertion failure");
          } catch (error) { console.error(error.message); process.exitCode = 7; }
          finally {
            finishFixtureProofRoot(root);
            // Old-behavior negative control: all workload has exited, but
            // this proof is still required by the enclosing publisher.
            if (${deleteProof}) rmSync(root, {recursive:true, force:true});
          }
        `,
      ], lockEnv(join(directory, "unused"), {
        OWNED_COMMAND_STATE_POINTER: pointer, VALIDATION_STEP_TOKEN: "",
      }), 12000);
      assert(result.code === (deleteProof ? 4 : outcome),
        `suite teardown masked ${outcome}: ${result.code}: ${result.output}`);
      const statePath = readFileSync(pointer, "utf8");
      const proof = JSON.parse(readFileSync(statePath, "utf8"));
      if (deleteProof) {
        assert(!finalizedProof(statePath, { pid: proof.pid }) && result.output.includes("FileNotFoundError"),
          "proof-deletion negative control manufactured enclosing finalization");
      } else {
        assert(finalizedProof(statePath, { pid: proof.pid, code: outcome }),
          "enclosing supervisor could not validate retained nested suite proof");
      }
    }
  });

  for (const mode of ["success", "assertion-error", "deleted-proof", "mismatched-proof"]) {
    await test(`nested boundary fixture teardown preserves authentic completion: ${mode}`, async () => {
      const directory = mkdtempSync(join(retainedRoot, "boundary-lifetime-"));
      const lock = join(directory, "outer.lock"), pointer = join(directory, "pointer");
      const ready = join(directory, "ready"), release = join(directory, "release");
      const marker = join(directory, "successor"), resource = uniqueName("boundary-lifetime");
      const boundary = new URL("./public-repository-boundary.test.mjs", import.meta.url).href;
      const holder = spawnLock(resource, lock, 1, [
        "env", `OWNED_COMMAND_STATE_POINTER=${pointer}`, "VALIDATION_STEP_TOKEN=",
        process.execPath, "scripts/owned-command.mjs", "45000", "300",
        process.execPath, "--input-type=module", "-e", `
          import assert from "node:assert/strict";
          import * as fs from "node:fs";
          import {join} from "node:path";
          import {assertSyncHelperFailsClosed} from ${JSON.stringify(boundary)};
          let fixture, code = 0;
          try {
            assertSyncHelperFailsClosed({afterAssertions(value) {
              fixture = value;
              assert.notEqual(${JSON.stringify(mode)}, "assertion-error", "deliberate boundary assertion");
            }});
          } catch (error) {
            console.error(error.message);
            code = 7;
          }
          assert(fixture, "actual GitHub-sync assertions did not reach teardown");
          assert(!fs.existsSync(fixture.repository), "repository scratch was not removed");
          fs.writeFileSync(${JSON.stringify(`${ready}.tmp`)}, JSON.stringify({...fixture, code}));
          fs.renameSync(${JSON.stringify(`${ready}.tmp`)}, ${JSON.stringify(ready)});
          const deadline = Date.now() + 7000;
          const timer = setInterval(() => {
            if (fs.existsSync(${JSON.stringify(release)})) {
              clearInterval(timer);
              if (${JSON.stringify(mode)} === "deleted-proof")
                fs.rmSync(fixture.proofRoot, {recursive:true, force:true});
              if (${JSON.stringify(mode)} === "mismatched-proof") {
                const root = fixture.proofRoot + "/ordering-release.lock.workers";
                const path = join(root, fs.readdirSync(root)[0], "reaped.json");
                const record = JSON.parse(fs.readFileSync(path, "utf8"));
                fs.writeFileSync(path, JSON.stringify({...record, leaseToken:"deliberate-mismatch"}));
              }
              process.exit(code);
            }
            if (Date.now() > deadline) process.exit(9);
          }, 10);
        `,
      ], { SERIAL_LOCK_BUDGET_MS: "50000", SERIAL_LOCK_KILL_GRACE_MS: "300" });
      let snapshots, outerPath, outer, originalLease, observationError;
      try {
        await waitFor(() => existsSync(ready), "actual boundary fixture teardown", 40000);
        const fixture = JSON.parse(readFileSync(ready, "utf8"));
        assert(fixture.code === (mode === "assertion-error" ? 7 : 0), "fixture raw outcome changed");
        originalLease = readFileSync(lock, "utf8");
        outerPath = originalLease.split("\n")[7];
        outer = JSON.parse(readFileSync(outerPath, "utf8"));
        assert(outer.phase !== "finished", "ancestor finished before fixture observation");
        const innerPath = readFileSync(pointer, "utf8");
        const enrollmentRoot = `${innerPath}.children`;
        const enrollments = readdirSync(enrollmentRoot).filter(name => name.endsWith(".json"))
          .map(name => JSON.parse(readFileSync(join(enrollmentRoot, name), "utf8")));
        assert(enrollments.some(record => record.leaseFile === join(fixture.proofRoot, "ordering-release.lock")),
          "actual ordering worker did not enroll under its immediate supervisor");
        snapshots = enrollments.flatMap(record => {
          assert(finalizedProof(record.state, {pid:record.pid, startTicks:record.startTicks,
            ownerPid:record.ownerPid, ownerStartTicks:record.ownerStartTicks,
            leaseFile:record.leaseFile, leaseToken:record.leaseToken}),
          "fixture teardown erased or mismatched authentic nested terminal/reaped proof");
          return [record.state, join(record.state, "..", "reaped.json")]
            .map(path => [path, readFileSync(path, "utf8")]);
        });
        assert(!existsSync(join(fixture.proofRoot, "scratch")), "shim scratch outlived fixture teardown");
      } catch (error) { observationError = error; }
      finally { writeFileSync(release, ""); }
      const result = await holder.result;
      if (observationError) throw observationError;
      const uncertain = mode.endsWith("proof");
      const expected = uncertain ? 4 : mode === "assertion-error" ? 7 : 0;
      assert(result.code === expected, `boundary ${mode} lost its outcome: ${result.code}: ${result.output}`);
      if (uncertain) {
        assert(!finalizedProof(outerPath, {pid:outer.pid}) &&
          !existsSync(join(outerPath, "..", "reaped.json")),
        "ancestor fabricated finalization after missing/mismatched nested proof");
        assert(readFileSync(lock, "utf8") === originalLease, "uncertain fixture replaced exclusion");
        const stateBefore = readFileSync(outerPath, "utf8");
        const next = await successor(resource, lock, marker);
        assert(next.code === 3 && !existsSync(marker), "uncertain boundary dispatched successor");
        assert(readFileSync(lock, "utf8") === originalLease &&
          readFileSync(outerPath, "utf8") === stateBefore, "blocked successor rewrote original evidence");
        if (mode === "deleted-proof") assert(result.output.includes("FileNotFoundError"),
          "old destructive teardown did not reproduce the missing-proof failure");
      } else {
        assert(!existsSync(lock) && finalizedProof(outerPath, {pid:outer.pid, code:expected}),
          "matching nested proof did not allow authentic ancestor completion");
        for (const [path, bytes] of snapshots) assert(readFileSync(path, "utf8") === bytes,
          "ancestor completion removed or rewrote nested evidence");
        const next = await successor(resource, lock, marker, false);
        assert(next.code === 0 && existsSync(marker), "finalized boundary blocked safe successor");
      }
      console.log(`  retained boundary lifetime fixture: ${directory}`);
    });
  }

  await test("nested escalation sends TERM before KILL to each new incarnation", async () => {
    const result = await runProcess("python3", ["-c", `
import ast, signal, types
source = "scripts/owned-worker.py"
tree = ast.parse(open(source).read())
function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "signal_work")
events = []
current = {42: ("S", 1, "100")}
scope = {"descendants": lambda: current, "nested_boundaries": lambda tree: [],
         "stat": lambda pid: current[pid], "signal": signal,
         "os": types.SimpleNamespace(kill=lambda pid, sig: events.append((pid, sig))),
         "term_signalled": set()}
exec(compile(ast.Module(body=[function], type_ignores=[]), source, "exec"), scope)
send = lambda: scope["signal_work"](signal.SIGKILL, 0, 1)
send(); send()
assert events == [(42, signal.SIGTERM), (42, signal.SIGKILL)], events
current[42] = ("S", 1, "101")
send(); send()
assert events[-2:] == [(42, signal.SIGTERM), (42, signal.SIGKILL)], events
print("TERM/KILL incarnation ordering passed")
`]);
    assert(result.code === 0, `escalation skipped TERM or confused PID reuse: ${result.output}`);
  });

  await test("ancestor proof validation rejects every mismatched nested identity", async () => {
    // Pure negative-record boundary test of the actual Python function. These
    // disposable records never attach to a lease or authorize real release.
    const directory = mkdtempSync(join(testRoot, "nested-proof-"));
    const result = await runProcess("python3", ["-c", `
import ast, json, os, sys
root, source = sys.argv[1:]
tree = ast.parse(open(source).read())
function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "nested_finalized")
keys = ["version", "proofVersion", "pid", "startTicks", "ownerPid", "ownerStartTicks",
        "leaseFile", "leaseToken", "bootId", "pidNamespace", "mountNamespace"]
identity = dict.fromkeys(keys, "fixture")
identity.update(version=1, proofVersion=1)
state = os.path.join(root, "state")
os.mkdir(state + ".children")
child = os.path.join(root, "child.json")
record = {**identity, "state": child}
json.dump(record, open(state + ".children/entry.json", "w"))
scope = {"os": os, "json": json, "state": state, "identity": identity}
exec(compile(ast.Module(body=[function], type_ignores=[]), source, "exec"), scope)
def check(proof):
    json.dump(proof, open(child, "w"))
    json.dump({**proof, "phase": "reaped"}, open(os.path.join(root, "reaped.json"), "w"))
    return scope["nested_finalized"]()
good = {**identity, "phase": "finished", "reaped": True, "code": 1}
assert check(good)
for key in keys:
    assert not check({**good, key: "wrong"}), key
for value in [True, -1, 256, "1", None]:
    assert not check({**good, "code": value}), value
print("nested proof identity/code controls passed")
`, directory, join(process.cwd(), "scripts/owned-worker.py")]);
    assert(result.code === 0, `ancestor accepted invalid nested proof: ${result.output}`);
  });

  await test("harness scratch removal cannot erase a nested finalizer's proof", async () => {
    const directory = mkdtempSync(join(retainedRoot, "scratch-"));
    const lockFile = join(directory, "lock"), scratch = join(directory, "scratch");
    const resource = uniqueName("nested-scratch");
    const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1,
      [process.execPath, "-e", `
        const fs = require("node:fs"), cp = require("node:child_process");
        const result = cp.spawnSync(process.execPath, [
          "scripts/owned-command.mjs", "2000", "100", process.execPath, "-e", "process.exit(7)"
        ], {stdio:"inherit", env:{...process.env, OWNED_WORKER_STATE_ROOT:${JSON.stringify(scratch)}}});
        fs.rmSync(${JSON.stringify(scratch)}, {recursive:true, force:true});
        process.exit(result.status ?? 1);
      `]), lockEnv(lockFile, { SERIAL_LOCK_KILL_GRACE_MS: "100" }));
    assert(result.code === 7 && !existsSync(lockFile), `scratch cleanup stranded nested evidence: ${result.output}`);
    const next = await successor(resource, lockFile, join(directory, "successor"), false);
    assert(next.code === 0, "scratch cleanup prevented a safe successor");
  });

  for (const mode of ["missing", "non-executable"]) {
    await test(`${mode} command finalizes authentic failure and admits a safe successor`, async () => {
      const directory = mkdtempSync(join(retainedRoot, "launch-"));
      const lockFile = join(directory, "lock"), command = join(directory, "command");
      const resource = uniqueName(`launch-${mode}`);
      if (mode === "non-executable") writeFileSync(command, "#!/bin/sh\nexit 0\n", { mode: 0o600 });
      const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1, [command]),
        lockEnv(lockFile, { SERIAL_LOCK_KILL_GRACE_MS: "100" }));
      const expected = mode === "missing" ? 127 : 126;
      assert(result.code === expected, `launch failure lost its result: ${result.code}: ${result.output}`);
      assert(!existsSync(lockFile), "proven launch failure stranded its lease");
      const root = `${lockFile}.workers`;
      const statePath = join(root, readdirSync(root)[0], "state.json");
      const state = JSON.parse(readFileSync(statePath, "utf8"));
      const reaped = JSON.parse(readFileSync(join(statePath, "..", "reaped.json"), "utf8"));
      assert(state.phase === "finished" && state.reaped && state.code === expected &&
        JSON.stringify(reaped) === JSON.stringify({ ...state, phase: "reaped" }),
      "launch failure lacks matching durable ECHILD proof");
      const marker = join(directory, "successor");
      const next = await successor(resource, lockFile, marker, false);
      assert(next.code === 0 && existsSync(marker), `launch successor blocked: ${next.output}`);
    });
  }

  for (const fault of ["storage", "reaping"]) {
  await test(`failed launch with unavailable ${fault} retains exclusion`, async () => {
    const directory = mkdtempSync(join(retainedRoot, "launch-storage-"));
    const lockFile = join(directory, "lock"), marker = join(directory, "successor");
    const resource = uniqueName("launch-storage");
    writeFileSync(join(directory, "sitecustomize.py"), `
import os
if os.environ.get("OWNED_WORKER_PROOF_LEASE") == ${JSON.stringify(lockFile)}:
    replace = os.replace
    waitpid = os.waitpid
    def intercepted(source, target):
        if target.endswith("reaped.json"):
            raise OSError("private launch fixture storage unavailable")
        return replace(source, target)
    def unavailable(*args):
        raise OSError("private launch fixture reaping unavailable")
    ${fault === "storage" ? "os.replace = intercepted" : "os.waitpid = unavailable"}
`);
    const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1,
      [join(directory, "missing-command")]), lockEnv(lockFile, {
      PYTHONPATH: directory, SERIAL_LOCK_KILL_GRACE_MS: "100",
    }));
    assert(result.code === 4 && existsSync(lockFile), "failed proof publication released a failed launch");
    const lease = readFileSync(lockFile, "utf8");
    const next = await successor(resource, lockFile, marker);
    assert(next.code === 3 && !existsSync(marker), "launch storage fault allowed successor");
    assert(readFileSync(lockFile, "utf8") === lease, "launch storage fault lost ownership evidence");
  });
  }

  await test("finalization proof remains private and discoverable after normal guarded release", async () => {
    const resource = uniqueName("durable-proof");
    const lockFile = join(testRoot, `${resource}.lock`);
    const result = await runProcess(process.execPath, lockArgs(resource, lockFile, 1,
      [process.execPath, "-e", "process.exit(0)"]), lockEnv(lockFile));
    assert(result.code === 0 && !existsSync(lockFile), `normal release failed: ${result.output}`);
    const root = `${lockFile}.workers`;
    const directories = readdirSync(root);
    assert(directories.length === 1, "helpers published as the lease worker");
    const directory = join(root, directories[0]);
    const state = JSON.parse(readFileSync(join(directory, "state.json"), "utf8"));
    const reaped = JSON.parse(readFileSync(join(directory, "reaped.json"), "utf8"));
    assert(directory === proofDirectory(lockFile, state.leaseToken), "token cannot locate retained proof");
    assert(state.phase === "finished" && state.reaped === true && reaped.phase === "reaped",
      "normal release lacks kernel-reaping proof");
    for (const key of ["pid", "startTicks", "bootId", "leaseToken", "leaseFile", "ownerPid", "ownerStartTicks"]) {
      assert(state[key] && state[key] === reaped[key], `missing exact ${key} identity`);
    }
    for (const path of [root, directory, join(directory, "state.json"), join(directory, "reaped.json")]) {
      assert((statSync(path).mode & 0o077) === 0, "retained proof is not private");
    }
    const originalProof = readProof(lockFile, state.leaseToken);
    const absent = await runProcess(flock, criticalArgs(lockFile, resource, "release", state.leaseToken));
    assert(absent.code === 6 && !absent.output.includes('"operation":"released"'),
      "missing lease impersonated a confirmed release");
    assert(readProof(lockFile, state.leaseToken) === originalProof, "absent release erased proof");
  });

  await test("invalid finalization never authorizes release or successor dispatch", async () => {
    // Synthetic negative controls only: these identities never authorize
    // successful recovery and do not describe any live or historical worker.
    for (const variant of ["missing", "malformed", "truncated", "legacy", "incompatible",
      "unfinished", "wrong-pid", "wrong-ticks", "wrong-token", "wrong-owner", "wrong-boot",
      "missing-reaped", "mismatched-reaped", "invalid-code", "unreadable", "symlink"]) {
      const resource = uniqueName(`proof-${variant}`);
      const lockFile = join(testRoot, `${resource}.lock`);
      const token = `synthetic-negative-${variant}`;
      const directory = proofDirectory(lockFile, token);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const statePath = join(directory, "state.json");
      const reapedPath = join(directory, "reaped.json");
      const marker = join(directory, "successor");
      const state = { version: 1, proofVersion: 1, pid: 987654321, startTicks: "1",
        bootId: readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
        ownerPid: 987654322, ownerStartTicks: "2", leaseFile: lockFile, leaseToken: token,
        phase: "finished", reaped: true, code: 0 };
      writeFileSync(lockFile, `${state.ownerPid}\n1\n1\n2\n${token}\n${state.pid}\n1\n${statePath}\n`);
      const originalLease = readFileSync(lockFile, "utf8");
      const reaped = { ...state, phase: "reaped" };
      if (variant === "legacy") delete state.proofVersion;
      if (variant === "incompatible") state.proofVersion = 999;
      if (variant === "unfinished") state.phase = "cleaning";
      if (variant === "wrong-pid") state.pid++;
      if (variant === "wrong-ticks") state.startTicks = "2";
      if (variant === "wrong-token") state.leaseToken = "other-token";
      if (variant === "wrong-owner") state.ownerPid++;
      if (variant === "wrong-boot") state.bootId = "other-boot";
      if (variant === "invalid-code") state.code = "0";
      // Keep both documents consistent for identity negatives; the lease, not
      // agreement between two forged documents, must detect the mismatch.
      if (variant.startsWith("wrong-")) Object.assign(reaped, state, { phase: "reaped" });
      if (variant === "mismatched-reaped") reaped.startTicks = "2";
      if (variant !== "missing-reaped") writeFileSync(reapedPath, JSON.stringify(reaped), { mode: 0o600 });
      if (variant !== "missing") writeFileSync(statePath,
        variant === "malformed" ? "not-json" : variant === "truncated" ? '{"version":1' : JSON.stringify(state),
        { mode: 0o600 });
      if (variant === "unreadable") chmodSync(statePath, 0);
      if (variant === "symlink") {
        // Never follow even an otherwise valid-looking negative fixture.
        symlinkSync(reapedPath, join(directory, "link"));
        writeFileSync(lockFile, originalLease.replace(statePath, join(directory, "link")));
      }
      const retainedLease = readFileSync(lockFile, "utf8");
      const args = criticalArgs(lockFile, resource, "release", token);
      args[args.indexOf("release") - 4] = "987654322";
      args[args.indexOf("release") - 3] = "2";
      const released = await runProcess(flock, args);
      assert(released.code === 4, `${variant} authorized release or missed the proof check: ${released.code}`);
      const result = await successor(resource, lockFile, marker);
      assert(result.code === 3 && !existsSync(marker), `${variant} dispatched successor: ${result.output}`);
      assert(readFileSync(lockFile, "utf8") === retainedLease, `${variant} lost exclusion/identity`);
      assert(variant === "missing" || existsSync(statePath), `${variant} erased evidence`);
    }
  });

  await test("unacknowledged release cannot turn zero into success or erase a raw failure", async () => {
    for (const [helperCode, commandCode] of [[0, 0], [42, 7]]) {
      const resource = uniqueName(`unacknowledged-${helperCode}`);
      const directory = join(testRoot, resource);
      const lockFile = join(directory, "lock");
      const marker = join(directory, "successor");
      mkdirSync(directory);
      const bin = join(directory, "bin");
      mkdirSync(bin);
      writeFileSync(join(bin, "flock"), `#!/bin/sh
        for arg in "$@"; do
          if [ "$arg" = release ]; then exit ${helperCode}; fi
        done
        exec ${JSON.stringify(flock)} "$@"
      `, { mode: 0o755 });
      const holder = await runProcess(process.execPath, lockArgs(resource, lockFile, 1,
        [process.execPath, "-e", `process.exit(${commandCode})`]),
      lockEnv(lockFile, { PATH: `${bin}:${process.env.PATH}` }));
      assert(holder.code === (commandCode || 4), "helper result masked uncertainty or raw nonzero");
      const lease = readFileSync(lockFile, "utf8").split("\n");
      const proof = readFileSync(lease[7], "utf8");
      assert(JSON.parse(proof).code === commandCode, "raw command outcome was not retained");
      const recovered = await successor(resource, lockFile, marker, false);
      assert(recovered.code === 0 && existsSync(marker), "authentic failed-release proof did not recover");
      assert(readFileSync(lease[7], "utf8") === proof, "recovery deleted proof after failed receipt");
    }
  });

  const customization = `
import json, os, time, stat
root = os.environ.get("PROOF_FIXTURE_ROOT")
if root and os.environ.get("OWNED_WORKER_PROOF_LEASE") == os.path.join(root, "lock"):
    mode = os.environ["PROOF_FIXTURE_MODE"]
    replace, fsync = os.replace, os.fsync
    reaped_replaced = False
    def dispatched():
        return os.path.exists(os.path.join(root, "dispatched"))
    def barrier():
        with open(os.path.join(root, "barrier"), "w") as stream:
            stream.write(str(os.getpid()))
        deadline = time.monotonic() + 6
        while not os.path.exists(os.path.join(root, "continue")):
            if time.monotonic() > deadline:
                raise RuntimeError("fixture barrier deadline")
            time.sleep(0.01)
    def intercepted_replace(source, target):
        global reaped_replaced
        terminal = False
        if target.endswith("state.json"):
            with open(source) as stream:
                terminal = json.load(stream).get("phase") == "finished"
        if target.endswith("reaped.json") and mode == "before-reaped" and dispatched():
            barrier()
        if target.endswith("reaped.json") and mode == "rename-failure" and dispatched():
            raise OSError("private fixture atomic replace failure")
        replace(source, target)
        if target.endswith("reaped.json"):
            reaped_replaced = True
            if mode == "after-reaped" and dispatched():
                barrier()
        if terminal and mode == "after-finished" and dispatched():
            barrier()
    def intercepted_fsync(fd):
        if mode == "file-sync-failure" and dispatched():
            target = os.readlink("/proc/self/fd/" + str(fd))
            if target.endswith("reaped.json.tmp"):
                raise OSError("private fixture file sync failure")
        if mode == "storage-failure" and dispatched() and reaped_replaced and stat.S_ISDIR(os.fstat(fd).st_mode):
            raise OSError("private fixture directory sync failure")
        return fsync(fd)
    os.replace, os.fsync = intercepted_replace, intercepted_fsync
`;

  for (const mode of ["before-reaped", "after-reaped", "file-sync-failure",
    "rename-failure", "storage-failure", "after-finished"]) {
    await test(`publication boundary ${mode} preserves proof and exclusion`, async () => {
      // Outside the disposable suite root: genuinely uncertain artifacts are
      // retained even though the fixture's exact children are terminated.
      const directory = mkdtempSync(join(retainedRoot, "finalization-"));
      const lockFile = join(directory, "lock");
      const marker = join(directory, "successor");
      const resource = uniqueName(`publication-${mode}`);
      writeFileSync(join(directory, "sitecustomize.py"), customization);
      const holder = spawnLock(resource, lockFile, 1,
        [process.execPath, "-e",
          `require("node:fs").writeFileSync(${JSON.stringify(join(directory, "dispatched"))}, "");`], {
          PYTHONPATH: directory, PROOF_FIXTURE_ROOT: directory, PROOF_FIXTURE_MODE: mode,
          SERIAL_LOCK_KILL_GRACE_MS: "100",
        });
      let lease;
      try {
        const storageFailure = mode.endsWith("failure");
        if (storageFailure) {
          const result = await bounded(holder.result, mode);
          assert(result.code === 4, `failed storage reported success: ${result.output}`);
        } else {
          await waitFor(() => existsSync(join(directory, "barrier")), "publication barrier", 4000);
        }
        assert(existsSync(join(directory, "dispatched")), "fault fixture did not dispatch its command");
        lease = readFileSync(lockFile, "utf8").split("\n");
        const stateBefore = readFileSync(lease[7], "utf8");
        if (mode === "after-finished") {
          const args = criticalArgs(lockFile, resource, "release", lease[4]);
          args[args.indexOf("release") - 4] = lease[0];
          args[args.indexOf("release") - 3] = lease[3];
          const early = await runProcess(flock, args);
          assert(early.code === 4 && existsSync(lockFile), "finished proof released a still-live worker");
        }
        const blocked = await successor(resource, lockFile, marker);
        assert(blocked.code === 3 && !existsSync(marker), "successor crossed uncertain/live publication");
        assert(readFileSync(lockFile, "utf8").split("\n")[4] === lease[4], "ownership changed at barrier");
        if (!storageFailure) {
          // This is our own exact subreaper, paused after all children were
          // reaped. Killing it exercises worker exit separately from proof.
          assert(Number(readFileSync(join(directory, "barrier"), "utf8")) === Number(lease[5]),
            "barrier did not belong to registered worker");
          process.kill(Number(lease[5]), "SIGKILL");
          const result = await bounded(holder.result, mode);
          assert(result.code !== 0, "interrupted worker became success");
        }
        assert(readFileSync(lease[7], "utf8") === stateBefore, "wrapper erased or rewrote worker evidence");
        if (mode === "after-finished") {
          assert(JSON.parse(stateBefore).phase === "finished", "final rename was not exercised");
          // If the wrapper already released, proof must still survive. If
          // interrupted before release, use only the existing guarded path.
          const recovered = await successor(resource, lockFile, marker, false);
          assert(recovered.code === 0 && existsSync(marker), `complete proof could not recover: ${recovered.output}`);
        } else {
          const retained = await successor(resource, lockFile, marker);
          assert(retained.code === 3 && !existsSync(marker), "incomplete proof recovered after worker exit");
          assert(existsSync(lockFile), "uncertain transition removed original lease");
        }
      } finally {
        writeFileSync(join(directory, "continue"), "");
        if (holder.child.exitCode === null && holder.child.signalCode === null) {
          holder.child.kill("SIGTERM");
          await bounded(holder.result, "fixture teardown");
        }
        console.log(`  retained publication fixture: ${directory}`);
      }
    });
  }

  for (const transition of ["before-unlink", "after-unlink", "wrapper-loss"]) {
  await test(`guarded release ${transition} retains proof without overlapping a successor`, async () => {
    const directory = mkdtempSync(join(retainedRoot, "release-"));
    const lockFile = join(directory, "lock");
    const resource = uniqueName("interrupted-release");
    const marker = join(directory, "successor");
    // Pause the actual helper at unlink, after it validated/stabilized proof
    // under flock. Kill the helper only; flock's kernel guard must be released.
    const preload = join(directory, "interrupt.cjs");
    writeFileSync(preload, `
      const fs = require("node:fs"), {syncBuiltinESMExports} = require("node:module");
      if (process.argv.includes("release") && process.argv.includes(${JSON.stringify(lockFile)})) {
        const unlink = fs.unlinkSync;
        fs.unlinkSync = function(path) {
          if (path === ${JSON.stringify(lockFile)}) {
            ${transition === "after-unlink" ? "unlink(path);" : ""}
            fs.writeFileSync(${JSON.stringify(join(directory, "barrier"))}, String(process.pid));
            const end = Date.now() + 6000;
            while (Date.now() < end && !fs.existsSync(${JSON.stringify(join(directory, "continue"))}))
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
            throw new Error("fixture deadline");
          }
          return unlink(path);
        };
        syncBuiltinESMExports();
      }
    `);
    const holder = spawnLock(resource, lockFile, 1, [process.execPath, "-e", "process.exit(0)"], {
      NODE_OPTIONS: `--require=${preload}`, SERIAL_LOCK_KILL_GRACE_MS: "100",
    });
    try {
      await waitFor(() => existsSync(join(directory, "barrier")), "guarded unlink barrier", 4000);
      const proofRoot = `${lockFile}.workers`;
      const statePath = join(proofRoot, readdirSync(proofRoot)[0], "state.json");
      const proof = readFileSync(statePath, "utf8");
      assert(JSON.parse(proof).phase === "finished", "release preceded finalization");
      const interruptedPid = transition === "wrapper-loss" ? holder.child.pid :
        Number(readFileSync(join(directory, "barrier"), "utf8"));
      process.kill(interruptedPid, "SIGKILL");
      const result = await bounded(holder.result, "interrupted helper");
      assert(result.code !== 0, "helper interruption impersonated release");
      assert(existsSync(lockFile) === (transition !== "after-unlink"), "wrong interrupted lease disposition");
      assert(readFileSync(statePath, "utf8") === proof, "interrupted helper lost proof");
      if (transition === "wrapper-loss") {
        // The synchronous helper has its own supervisor. Losing the wrapper
        // does not imply that helper has exited or released the kernel guard.
        writeFileSync(join(directory, "continue"), "");
        const helperPid = Number(readFileSync(join(directory, "barrier"), "utf8"));
        await waitFor(() => !isAlive(helperPid), "owned helper termination", 4000);
      }
      const recovered = await successor(resource, lockFile, marker, false);
      assert(recovered.code === 0 && existsSync(marker), `guarded recovery failed: ${recovered.output}`);
      assert(readFileSync(statePath, "utf8") === proof, "guarded recovery erased proof");
    } finally {
      writeFileSync(join(directory, "continue"), "");
      if (holder.child.exitCode === null && holder.child.signalCode === null) {
        holder.child.kill("SIGTERM");
        await bounded(holder.result, "release fixture teardown");
      }
      console.log(`  retained release fixture: ${directory}`);
    }
  });
  }

  await test("closed output readers report failure without discarding authentic finalization", async () => {
    const directory = mkdtempSync(join(retainedRoot, "output-"));
    const lockFile = join(directory, "lock");
    const ready = join(directory, "ready");
    const go = join(directory, "go");
    const marker = join(directory, "successor");
    const resource = uniqueName("output-proof");
    const holder = spawn(process.execPath, lockArgs(resource, lockFile, 1, [
      process.execPath, "-e", `
        const fs = require("node:fs");
        fs.writeFileSync(${JSON.stringify(ready)}, "");
        const timer = setInterval(() => {
          if (fs.existsSync(${JSON.stringify(go)})) {
            clearInterval(timer); process.stdout.write("output after reader closed\\n");
          }
        }, 10);
      `,
    ]), { env: lockEnv(lockFile, { SERIAL_LOCK_KILL_GRACE_MS: "100" }), stdio: ["ignore", "pipe", "pipe"] });
    holder.stderr.resume();
    const result = new Promise((resolve) => holder.once("close", (code, signal) => resolve({ code, signal })));
    try {
      await waitFor(() => existsSync(ready), "output fixture ready", 4000);
      const lease = readFileSync(lockFile, "utf8").split("\n");
      holder.stdout.destroy();
      writeFileSync(go, "");
      const outcome = await bounded(result, "closed output");
      assert(outcome.code !== 0 || outcome.signal, "closed reader reported success");
      await waitFor(() => {
        try { return JSON.parse(readFileSync(lease[7], "utf8")).phase === "finished"; } catch { return false; }
      }, "worker independent finalization", 4000);
      const proof = readFileSync(lease[7], "utf8");
      const recovered = await successor(resource, lockFile, marker, false);
      assert(recovered.code === 0 && existsSync(marker), `output failure blocked valid recovery: ${recovered.output}`);
      assert(readFileSync(lease[7], "utf8") === proof, "closed reader erased proof");
    } finally {
      writeFileSync(go, "");
      if (holder.exitCode === null && holder.signalCode === null) holder.kill("SIGTERM");
      await bounded(result, "output teardown");
      console.log(`  retained output fixture: ${directory}`);
    }
  });
}
