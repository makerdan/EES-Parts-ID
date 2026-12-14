// Real acquiring wrappers, private resources, and readiness/escalation barriers.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { finalizedProof, workerTerminated } from "../lib/worker-proof.mjs";

// Readiness PID files are polled with existsSync. A direct write creates the
// file before its bytes land, so a loaded poller can read "" (PID 0): that was
// the intermittent "invalid fixture owner" and, via process.kill(0, 0) in the
// successor, "nested successor blocked". Publish through a rename instead.
export function publishPidJs(path, pidExpression = "process.pid") {
  const target = JSON.stringify(path);
  return `fs.writeFileSync(${target} + ".tmp", String(${pidExpression})); ` +
    `fs.renameSync(${target} + ".tmp", ${target});`;
}

export function publishPidPy(path, pidExpression, indent = "") {
  const target = JSON.stringify(path);
  return [
    `with open(${target} + ".tmp", "w") as published:`,
    `    published.write(str(${pidExpression}))`,
    `os.replace(${target} + ".tmp", ${target})`,
  ].map(line => indent + line).join("\n");
}

export function readPublishedPid(path) {
  const text = readFileSync(path, "utf8");
  const pid = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(pid) || pid <= 0) {
    throw new Error(`readiness PID published partially or invalidly: ${JSON.stringify(text)}`);
  }
  return pid;
}

export async function runNestedFinalizationTests(h) {
  const { test, assert, spawnLock, waitFor, delay, isAlive, lockEnv, runProcess, lockArgs } = h;
  const retained = resolve(".local/retained-worker-fixtures");
  mkdirSync(retained, { recursive: true, mode: 0o700 });
  const serial = resolve("scripts/serial-lock.mjs");
  const bounded = async (promise, label) => {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} exceeded independent 14s bound`)), 14000);
      })]);
    } finally { clearTimeout(timer); }
  };
  await test("nested fixture readiness PIDs are never observed partially published", async () => {
    // Recurrence guard for the load-dependent empty-read race. The poller is
    // deliberately a tight synchronous loop so it observes the earliest
    // visible state of the exact publication snippets used below.
    const dir = mkdtempSync(join(retained, "readiness-publication-"));
    const publishers = {
      node: (path) => [process.execPath, ["-e",
        `const fs = require("node:fs"); ${publishPidJs(path)} setTimeout(()=>{},100);`]],
      python: (path) => ["python3", ["-c",
        `import os, time\n${publishPidPy(path, "os.getpid()")}\ntime.sleep(0.1)\n`]],
    };
    try {
      for (const [kind, publisher] of Object.entries(publishers)) {
        for (let attempt = 0; attempt < 20; attempt++) {
          const path = join(dir, `${kind}-${attempt}`);
          const [command, args] = publisher(path);
          const child = spawn(command, args, { stdio: "ignore" });
          const closed = new Promise(done => child.on("close", done).on("error", done));
          const deadline = Date.now() + 5000;
          while (!existsSync(path) && Date.now() < deadline) { /* earliest visibility */ }
          assert(existsSync(path), `${kind} publisher never published readiness`);
          assert(readPublishedPid(path) === child.pid, `${kind} readiness PID is not the publisher`);
          await closed;
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    await test(`nested ${signal} before registration preserves finalization twice`, async () => {
      for (let sequence = 0; sequence < 2; sequence++) {
        const dir = mkdtempSync(join(retained, "startup-cancel-"));
        const lock = join(dir, "outer.lock");
        const ready = join(dir, "python-starting");
        const release = join(dir, "allow-registration");
        const marker = join(dir, "must-not-dispatch");
        writeFileSync(join(dir, "sitecustomize.py"), `
import os, sys, time
if (sys.argv[0].endswith("owned-worker.py")
        and ${JSON.stringify(marker)} in " ".join(sys.argv)
        and not os.environ.get("OWNED_WORKER_PROOF_LEASE")):
${publishPidPy(ready, "os.getppid()", "    ")}
    deadline = time.monotonic() + 5
    while not os.path.exists(${JSON.stringify(release)}):
        if time.monotonic() >= deadline:
            raise RuntimeError("registration fixture barrier expired")
        time.sleep(0.01)
`);
        const holder = spawnLock("startup-cancel", lock, 1, [
          process.execPath, resolve("scripts/owned-command.mjs"), "10000", "300",
          process.execPath, "-e",
          `require("node:fs").writeFileSync(${JSON.stringify(marker)},"dispatched")`,
        ], { PYTHONPATH: dir, SERIAL_LOCK_BUDGET_MS: "12000",
          SERIAL_LOCK_KILL_GRACE_MS: "300" });
        try {
          await waitFor(() => existsSync(ready), "pre-registration barrier", 5000);
          const wrapper = readPublishedPid(ready);
          assert(Number.isSafeInteger(wrapper) && wrapper > 0, "invalid fixture owner");
          process.kill(wrapper, signal);
          // Release only after cancellation has had an opportunity to run.
          // On the old implementation TERM killed the unregistered publisher;
          // matching nested proof and outer release below would be impossible.
          await delay(100);
        } finally {
          writeFileSync(release, "");
        }
        const result = await bounded(holder.result, "startup cancellation");
        assert(result.code === 1, `cancellation lost its failure outcome: ${result.output}`);
        assert(!existsSync(marker), "cancelled startup dispatched a workload");
        assert(!existsSync(lock), `cancelled startup stranded exclusion: ${result.output}`);
        const root = `${lock}.workers`;
        const states = readdirSync(root, { recursive: true })
          .filter((name) => name.endsWith("state.json"));
        assert(states.length >= 2, "nested proof was not preserved");
        for (const name of states) {
          const path = join(root, name);
          const state = JSON.parse(readFileSync(path, "utf8"));
          assert(finalizedProof(path, { pid: state.pid, startTicks: state.startTicks }) &&
            workerTerminated(state.pid, state.startTicks),
          `startup cancellation lacks actual finalization: ${name}`);
        }
      }
    });
  }
  await test("nested binding collisions finalize startup without dispatch or evidence replacement", async () => {
    const dir = mkdtempSync(join(retained, "binding-collision-"));
    const lock = join(dir, "outer.lock");
    const pointer = join(dir, "pointer");
    const binding = `${pointer}.binding.json`;
    const marker = join(dir, "must-not-run");
    writeFileSync(pointer, "previous-command-state", { mode: 0o600 });
    writeFileSync(binding, "previous-command-binding", { mode: 0o600 });
    // The acquiring supervisor must finalize successfully even though its
    // command fails setup. In particular, the enrolled child needs real
    // registered/finished/reaped evidence, not an inferred absent PID.
    const holder = spawnLock("binding-collision", lock, 1, [
      "env", "VALIDATION_STEP_TOKEN=fixture-binding-token",
      `OWNED_COMMAND_STATE_POINTER=${pointer}`,
      process.execPath, resolve("scripts/owned-command.mjs"), "10000", "300",
      process.execPath, "-e",
      `require("node:fs").writeFileSync(${JSON.stringify(marker)},"dispatched")`,
    ], {
      SERIAL_LOCK_KILL_GRACE_MS: "300",
      SERIAL_LOCK_BUDGET_MS: "12000",
    });
    const result = await bounded(holder.result, "binding collision finalization");
    assert(result.code === 1 && result.output.includes("EEXIST"),
      `setup failure lost its nonzero result: ${result.output}`);
    assert(!existsSync(marker), "a command with failed binding was dispatched");
    assert(!existsSync(lock), `startup failure stranded outer exclusion: ${result.output}`);
    assert(readFileSync(pointer, "utf8") === "previous-command-state",
      "collision replaced the previous ownership pointer");
    assert(readFileSync(binding, "utf8") === "previous-command-binding",
      "collision replaced the previous binding");
    assert(!existsSync(`${pointer}.output.json`), "failed setup published unrelated output evidence");
    console.log(`  retained binding-collision fixture: ${dir}`);
  });
  for (const mode of ["normal", "failure", "old-pointer"]) {
    await test(`nested harness command evidence survives parent finalization: ${mode}`, async () => {
      const dir = mkdtempSync(join(retained, "harness-proof-"));
      const lock = join(dir, "outer.lock");
      const ready = join(dir, "ready"), release = join(dir, "release");
      const location = join(dir, "ownership-directory");
      const source = readFileSync(resolve("scripts/test-all.sh"), "utf8");
      // Exercise the actual harness lifecycle/helpers without application suites.
      let helpers = source.slice(0, source.indexOf("# Ensure generated API clients"));
      helpers = helpers.replace(
        'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
        `SCRIPT_DIR=${JSON.stringify(resolve("scripts"))}`,
      );
      if (mode === "old-pointer") helpers = helpers.replace(
        '"${OWNERSHIP_DIR}/command-${OWNED_COMMAND_SEQUENCE}"',
        '"${OWNERSHIP_DIR}/command"',
      );
      const script = join(dir, "harness.sh");
      writeFileSync(script, helpers + `
printf '%s' "$OWNERSHIP_DIR" > ${JSON.stringify(location)}
run_owned first node -e 'console.log("first-stage")'
run_owned second node -e 'console.log("second-stage"); process.exit(${mode === "failure" ? 7 : 0})'
result=$?
run_owned report node -e 'console.log("report-stage")'
exit "$result"
`);
      const parent = join(dir, "parent.cjs");
      writeFileSync(parent, `
const fs = require("node:fs");
const result = require("node:child_process").spawnSync("bash", [${JSON.stringify(script)}], {stdio:"inherit"});
fs.writeFileSync(${JSON.stringify(`${ready}.tmp`)}, String(result.status));
fs.renameSync(${JSON.stringify(`${ready}.tmp`)}, ${JSON.stringify(ready)});
const deadline = Date.now() + 5000;
const timer = setInterval(() => {
  if (fs.existsSync(${JSON.stringify(release)})) { clearInterval(timer); process.exit(result.status ?? 1); }
  if (Date.now() > deadline) process.exit(9);
}, 10);
`);
      const holder = spawnLock("shared-test-results", lock, 1, [process.execPath, parent], {
        VALIDATION_STEP_TOKEN: "fixture-harness-proof-token",
        TEST_ALL_DIAGNOSTICS_ROOT: dir,
        TEST_ALL_TOTAL_BUDGET_SECONDS: "10",
        TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
        SERIAL_LOCK_BUDGET_MS: "12000",
        SERIAL_LOCK_KILL_GRACE_MS: "300",
      });
      let snapshots, assertionError;
      try {
        await waitFor(() => existsSync(ready), "harness exited before parent finalization", 8000);
        const expected = mode === "failure" ? 7 : mode === "old-pointer" ? 1 : 0;
        assert(Number(readFileSync(ready, "utf8")) === expected, "harness exit changed");
        const ownership = readFileSync(location, "utf8");
        const bindings = readdirSync(ownership).filter(name => name.endsWith(".binding.json"));
        assert(bindings.length === (mode === "old-pointer" ? 1 : 3), "command binding count changed");
        snapshots = bindings.flatMap(name => {
          const pointer = join(ownership, name.replace(".binding.json", ""));
          const binding = JSON.parse(readFileSync(`${pointer}.binding.json`, "utf8"));
          assert(finalizedProof(binding.state, { pid: binding.pid, startTicks: binding.startTicks,
            ownerPid: binding.ownerPid, ownerStartTicks: binding.ownerStartTicks }),
          "runtime cleanup removed nested finalization");
          return [pointer, `${pointer}.binding.json`, `${pointer}.output.json`, binding.state,
            join(resolve(binding.state, ".."), "reaped.json")].map(path => [path, readFileSync(path, "utf8")]);
        });
        assert(existsSync(lock), "parent released before its own finalization");
        const state = JSON.parse(readFileSync(readFileSync(lock, "utf8").split("\n")[7], "utf8"));
        assert(state.phase !== "finished", "fixture did not observe the live parent");
      } catch (error) {
        assertionError = error;
      } finally {
        writeFileSync(release, "");
      }
      const result = await bounded(holder.result, "harness evidence finalization");
      if (assertionError) throw assertionError;
      assert(result.code === (mode === "failure" ? 7 : mode === "old-pointer" ? 1 : 0),
        `parent lost raw harness outcome: ${result.output}`);
      assert(!existsSync(lock), `parent could not finalize: ${result.output}`);
      for (const [path, bytes] of snapshots) assert(readFileSync(path, "utf8") === bytes,
        "parent finalization overwrote or removed command evidence");
      if (mode === "old-pointer") {
        assert(result.output.includes("EEXIST"), "negative control did not reproduce the collision");
        assert(!result.output.includes("second-stage") && !result.output.includes("report-stage"),
          "colliding commands dispatched");
      } else assert(result.output.includes("report-stage"), "report stage did not execute");
      console.log(`  retained harness evidence fixture: ${dir}`);
    });
  }
  // Two consecutive sequences use the same resources, with no manual release.
  for (const mode of ["cancel-equal", "cancel-unequal", "timeout", "normal", "failure",
    "wrapper-loss", "wrapper-loss-delayed", "inner-wrapper-loss", "supervisor-loss"]) {
    await test(mode === "supervisor-loss" ? "nested supervisor loss retains every uncertain lease" :
      `nested acquiring finalizers survive ${mode} twice without manual cleanup`, async () => {
      const dir = mkdtempSync(join(retained, "nested-"));
      const locks = [join(dir, "outer.lock"), join(dir, "inner.lock")];
      const resources = ["nested-outer", "nested-inner"];
      const unrelated = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
      try {
        for (let sequence = 0; sequence < (mode === "supervisor-loss" ? 1 : 2); sequence++) {
          const run = join(dir, String(sequence));
          mkdirSync(run);
          const ready = join(run, "ready"), release = join(run, "release");
          const term = join(run, "term"), escalation = join(run, "escalation");
          const leaf = join(run, "leaf.cjs"), parent = join(run, "parent.cjs");
          // The TERM barrier prevents a passing test from merely observing
          // readiness before the leaf installs its signal-ignoring handler.
          writeFileSync(leaf, `
            const fs = require("node:fs");
            process.on("SIGTERM", () => fs.writeFileSync(${JSON.stringify(term)}, ""));
            ${publishPidJs(ready)}
            setInterval(()=>{},10);
          `);
          writeFileSync(parent, `
            const fs = require("node:fs"), cp = require("node:child_process");
            const inner = cp.spawn(process.execPath, [
              ${JSON.stringify(serial)}, "--resource", "${resources[1]}", "--",
              process.execPath, ${JSON.stringify(leaf)}
            ], {stdio:"inherit", env:{...process.env,
              SERIAL_LOCK_FILE:${JSON.stringify(locks[1])},
              SERIAL_LOCK_QUEUE_DIR:${JSON.stringify(join(dir, "inner.queue"))},
              SERIAL_LOCK_KILL_GRACE_MS:"${mode === "cancel-unequal" ? 2000 : 300}",
              SERIAL_LOCK_BUDGET_MS:"10000"}});
            inner.on("close", code => process.exit(code || 1));
            process.on("SIGTERM", () => {});
            setInterval(() => {
              if (fs.existsSync(${JSON.stringify(release)})) process.exit(${mode === "failure" ? 7 : 0});
            }, 10);
          `);
          // Pause the inner supervisor at its first KILL, proving the parent
          // preserves the finalizer after the parent's own escalation time.
          writeFileSync(join(run, "sitecustomize.py"), `
import json, os, signal, time
if os.environ.get("OWNED_WORKER_PROOF_LEASE") == ${JSON.stringify(locks[1])}:
    load = json.load
    delayed = False
    def delayed_request(stream, *args, **kwargs):
        global delayed
        record = load(stream, *args, **kwargs)
        if ${mode === "wrapper-loss-delayed" ? "True" : "False"} and stream.name.endswith(".stop") and not delayed:
            delayed = True
            # Controlled late observation, not an assumed CPU/startup delay.
            while time.monotonic() <= record["killBy"] + 0.05:
                time.sleep(0.01)
            open(${JSON.stringify(join(run, "late-request"))}, "w").close()
        return record
    json.load = delayed_request
    kill = os.kill
    paused = False
    def intercepted(pid, sig):
        global paused
        result = None
        if sig == signal.SIGTERM and ${mode === "wrapper-loss-delayed" ? "True" : "False"}:
            result = kill(pid, sig)
            # Observe the leaf's handler, not merely a successful kill syscall.
            end = time.monotonic() + 1
            while not os.path.exists(${JSON.stringify(term)}):
                if time.monotonic() > end: raise RuntimeError("TERM observation expired")
                time.sleep(0.01)
            return result
        if sig == signal.SIGKILL and not paused:
            paused = True
            open(${JSON.stringify(escalation)}, "w").close()
            end = time.monotonic() + 3
            while not os.path.exists(${JSON.stringify(join(run, "continue"))}):
                if time.monotonic() > end: raise RuntimeError("escalation barrier expired")
                time.sleep(0.01)
        return kill(pid, sig)
    os.kill = intercepted
`);
          const holder = spawnLock(resources[0], locks[0], 1, [
            process.execPath, resolve("scripts/owned-command.mjs"), "10000", "800",
            process.execPath, parent,
          ], {
            SERIAL_LOCK_KILL_GRACE_MS: "300",
            SERIAL_LOCK_BUDGET_MS: mode === "timeout" ? "2000" : "10000",
            PYTHONPATH: run,
          });
          let leases;
          let successors = [];
          try {
            await waitFor(() => existsSync(ready), "nested leaf readiness", 5000);
            leases = locks.map(lock => readFileSync(lock, "utf8").split("\n"));
            // A partial read would make the successor probe PID 0, its own group.
            const leafPid = readPublishedPid(ready);
            const markers = locks.map((_, i) => join(run, `successor-${i}`));
            successors = locks.map((lock, i) => runProcess(process.execPath,
              lockArgs(resources[i], lock, 2, [process.execPath, "-e", `
                try { process.kill(${leafPid},0); process.exit(9); } catch {}
                require("node:fs").writeFileSync(${JSON.stringify(markers[i])},"safe");
              `]), lockEnv(lock, { SERIAL_LOCK_TIMEOUT_MS: mode === "supervisor-loss" ? "5000" : "12000",
                SERIAL_LOCK_KILL_GRACE_MS: "300" }), 14000));
            if (mode === "normal" || mode === "failure") writeFileSync(release, "");
            else if (mode.startsWith("wrapper-loss")) holder.child.kill("SIGKILL");
            else if (mode === "inner-wrapper-loss") process.kill(Number(leases[1][0]), "SIGKILL");
            else if (mode !== "timeout") holder.child.kill("SIGTERM");
            await waitFor(() => existsSync(escalation), "inner escalation barrier", 5000);
            await delay(400); // beyond outer grace, while inner cannot yet reap
            if (mode === "wrapper-loss-delayed") assert(existsSync(join(run, "late-request")),
              "delayed request did not cross the inherited escalation deadline");
            assert(existsSync(term), "leaf did not exercise TERM before escalation");
            assert(markers.every(marker => !existsSync(marker)), "successor crossed incomplete cleanup");
            assert(leases.every(lease => isAlive(Number(lease[5]))), "ancestor killed a proof publisher");
            if (mode === "supervisor-loss") process.kill(Number(leases[1][5]), "SIGKILL");
            writeFileSync(join(run, "continue"), "");
            const result = await bounded(holder.result, mode);
            if (mode === "supervisor-loss") {
              // The initiating cancellation remains 1; uncertainty must not
              // erase that failure or authorize release, not mandate code 4.
              assert(result.code !== 0, `unknown nested cleanup became success: ${result.output}`);
              const outcomes = await bounded(Promise.all(successors), "uncertain successors");
              assert(outcomes.every(r => r.code === 3) && markers.every(m => !existsSync(m)),
                "uncertain nested cleanup authorized a successor");
              assert(locks.every(lock => existsSync(lock)), "uncertain nested lease was released");
              assert(!isAlive(leafPid) && isAlive(unrelated.pid), "uncertain teardown lost exact process ownership");
              for (const lease of leases) assert(JSON.parse(readFileSync(lease[7], "utf8")).phase !== "finished",
                "ancestor reconstructed a killed supervisor's proof");
              continue;
            }
            assert(mode.startsWith("wrapper-loss") ? result.signal === "SIGKILL" :
              result.code === (mode === "timeout" ? 124 : mode === "failure" ? 7 : 1),
            `original ${mode} result changed: ${result.code}: ${result.output}`);
            const outcomes = await bounded(Promise.all(successors), "nested successors");
            assert(outcomes.every(result => result.code === 0), `nested successor blocked: ${JSON.stringify(outcomes.map(r => r.output))}`);
            assert(!isAlive(leafPid), "signal-ignoring leaf survived");
            assert(isAlive(unrelated.pid), "unrelated fixture was terminated");
            for (let i = 0; i < leases.length; i++) {
              const lease = leases[i];
              const proof = finalizedProof(lease[7], { pid: Number(lease[5]), startTicks: lease[6],
                ownerPid: Number(lease[0]), ownerStartTicks: lease[3], leaseFile: locks[i], leaseToken: lease[4] });
              assert(proof && proof.code !== 0, "missing authentic nonzero per-resource finalization");
              assert(!existsSync(locks[i]), "successor did not release its resource");
            }
          } finally {
            writeFileSync(join(run, "continue"), "");
            // Cooperative teardown only. Unknown evidence remains in retained.
            if (holder.child.exitCode === null && holder.child.signalCode === null) holder.child.kill("SIGTERM");
            await bounded(holder.result, "fixture owner teardown");
            // A killed wrapper closes before its independent publishers. Drain
            // all started callers even when a barrier/assertion failed.
            await bounded(Promise.allSettled(successors), "fixture successor teardown");
            if (leases) await waitFor(() => leases.every(lease =>
              workerTerminated(Number(lease[5]), lease[6])), "nested publisher teardown", 12000);
          }
        }
      } finally {
        unrelated.kill("SIGTERM");
        console.log(`  retained nested fixture: ${dir}`);
      }
    });
  }
}
