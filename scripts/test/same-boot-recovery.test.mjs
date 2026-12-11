#!/usr/bin/env node
// Source-only isolated maintenance fixture. No tier/package/app commands run.
import "./private-fixture-root.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { startTicks } from "../lib/owned-worker.mjs";
import { finalizedProof, workerTerminated } from "../lib/worker-proof.mjs";
import { runOwnerRecoveryTests } from "./owner-recovery-fixtures.mjs";
import { evidenceTree } from "../lib/lease-recovery.mjs";

const root = resolve(import.meta.dirname, "../..");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
async function waitFor(predicate, label, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (predicate()) return;
    await delay(10);
  }
  throw new Error(`timed out: ${label}`);
}
function launch(args, env, cwd = root) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", b => { output += b; });
  child.stderr.on("data", b => { output += b; });
  const result = new Promise((resolveResult, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) => resolveResult({ code, signal, output }));
  });
  return { child, result };
}
const files = [
  "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs",
  "scripts/owned-command.mjs", "scripts/owned-worker.py", "scripts/validation-steps.mjs",
  "scripts/lib/owned-worker.mjs", "scripts/lib/worker-proof.mjs",
  "scripts/lib/lease-recovery.mjs", "scripts/lib/proof-retention.mjs", "scripts/lib/serial-lock-owner-recovery.mjs",
  "scripts/lib/recovery-evidence.mjs",
  "scripts/test/private-fixture-root.mjs", "scripts/test/same-boot-recovery.test.mjs",
  "scripts/test/lease-recovery-fixtures.mjs",
  "scripts/test/cleanup-gap-fixtures.mjs",
  "scripts/test/owner-recovery-fixtures.mjs",
];

if (process.argv[2] !== "--isolated-child") {
  assert.equal(process.argv.length, 2);
  const retained = join(root, ".local/retained-worker-fixtures");
  mkdirSync(retained, { recursive: true, mode: 0o700 });
  const workspace = mkdtempSync(join(retained, "same-boot-isolated-"));
  const manifest = {};
  for (const file of files) {
    const target = join(workspace, file);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    copyFileSync(join(root, file), target);
    manifest[file] = sha(readFileSync(join(root, file)));
    assert.equal(sha(readFileSync(target)), manifest[file]);
  }
  writeFileSync(join(workspace, "source-manifest.json"), JSON.stringify(manifest), { mode: 0o600 });
  // No inherited lease, task, preload, database, secret or output context.
  const env = { PATH: process.env.PATH, HOME: workspace, TMPDIR: workspace,
    LANG: "C.UTF-8", OWNED_WORKER_STATE_ROOT: join(workspace, "supervisors") };
  const active = join(root, ".local/serial-validation.lock");
  const before = existsSync(active) ? readFileSync(active) : null;
  console.log(`ISOLATION: ${workspace}; exact source copy; no packages, database, app or shared outputs`);
  const outcome = await launch(["scripts/owned-command.mjs", "180000", "1000",
    process.execPath, "scripts/test/same-boot-recovery.test.mjs", "--isolated-child"], env, workspace).result;
  process.stdout.write(outcome.output);
  assert.deepEqual(existsSync(active) ? readFileSync(active) : null, before,
    "live validation lease changed during isolated checks");
  assert.equal(outcome.code, 0, `isolated maintenance failed: ${outcome.signal}`);
  console.log("ISOLATED MAINTENANCE PASSED; current-environment recovery NOT performed");
} else {
  assert.equal(realpathSync(process.cwd()), realpathSync(root));
  const manifest = JSON.parse(readFileSync(join(root, "source-manifest.json"), "utf8"));
  for (const file of files) assert.equal(sha(readFileSync(join(root, file))), manifest[file]);
  assert(!existsSync(join(root, "node_modules")) && !existsSync(join(root, "artifacts")));
  const base = { PATH: process.env.PATH, HOME: root, TMPDIR: root, LANG: "C.UTF-8",
    OWNED_WORKER_STATE_ROOT: join(root, "supervisors") };
  let count = 0;
  async function test(name, run) {
    await run();
    console.log(`PASS ${++count}: ${name}`);
  }
  function fixtureEnv(directory, extra = {}) {
    return { ...base, SERIAL_LOCK_FILE: join(directory, "lease"),
      SERIAL_LOCK_QUEUE_DIR: join(directory, "queue"), SERIAL_LOCK_POLL_MS: "10",
      SERIAL_LOCK_TIMEOUT_MS: "5000", SERIAL_LOCK_HEARTBEAT_MS: "1000",
      SERIAL_LOCK_STALE_HEARTBEAT_MS: "60000", SERIAL_LOCK_MAX_HOLD_MS: "60000",
      SERIAL_LOCK_BUDGET_MS: "45000", SERIAL_LOCK_KILL_GRACE_MS: "150", ...extra };
  }
  async function fixture({ fault = "", command = null, exitCode = 7 } = {}) {
    const directory = mkdtempSync(join(root, "case-"));
    const lock = join(directory, "lease"), marker = join(directory, "ready");
    const release = join(directory, "release"), barrier = join(directory, "terminal-barrier");
    let env = fixtureEnv(directory);
    if (fault) {
      const site = join(directory, "python");
      mkdirSync(site, { mode: 0o700 });
      writeFileSync(join(site, "sitecustomize.py"), `
import os, json, time
original = os.replace
def replace(src, dst, *a, **kw):
    if (os.environ.get("OWNED_WORKER_PROOF_LEASE") == ${JSON.stringify(lock)}
            and str(dst).endswith("/state.json")):
        with open(src) as stream:
            record = json.load(stream)
        phase = record.get("phase")
        mode = ${JSON.stringify(fault)}
        if phase == ("running" if mode == "running-once" else "finished"):
            if mode == "running-once":
                while not os.path.exists(${JSON.stringify(release)}): time.sleep(0.01)
            if mode == "terminal-kill":
                with open(${JSON.stringify(barrier)}, "w") as stream: stream.write("ready")
                while True: time.sleep(0.01)
            if mode == "terminal-persistent" or not os.path.exists(${JSON.stringify(barrier)}):
                with open(${JSON.stringify(barrier)}, "w") as stream: stream.write("fault")
                raise OSError("private publication fault")
    return original(src, dst, *a, **kw)
os.replace = replace
`, { mode: 0o600 });
      env = { ...env, PYTHONPATH: site };
    }
    const work = command || `
      const fs=require("node:fs");
      fs.writeFileSync(${JSON.stringify(marker)},"ready");
      const timer=setInterval(()=>{
        if(fs.existsSync(${JSON.stringify(release)})){clearInterval(timer);process.exit(${exitCode});}
      },10);
    `;
    const holder = launch(["scripts/serial-lock.mjs", "--resource", "fixture", "--",
      process.execPath, "-e", work.replaceAll("READY_PATH", JSON.stringify(marker))], env);
    await Promise.race([
      waitFor(() => existsSync(marker), "command dispatch"),
      holder.result.then(result => { throw new Error(`fixture exited before readiness: ${result.code}: ${result.output}`); }),
    ]);
    holder.child.kill("SIGSTOP");
    const lease = readFileSync(lock), lines = lease.toString().split("\n");
    const state = lines[7], reaped = join(dirname(state), "reaped.json");
    assert.equal(JSON.parse(readFileSync(state, "utf8")).pid, Number(lines[5]));
    const request = { version: 1, leaseFile: lock, resource: "fixture",
      leaseSha256: sha(lease), token: lines[4],
      reason: "Isolated original-supervisor-evidence regression",
      authorization: "Owner-approved bounded runner maintenance" };
    const requestPath = join(directory, "request.json");
    writeFileSync(requestPath, JSON.stringify(request), { mode: 0o600 });
    const recover = (extra = {}) => launch(["scripts/serial-lock.mjs", "--resource", "fixture",
      "--recover", requestPath], fixtureEnv(directory, extra)).result;
    async function endOwner() {
      holder.child.kill("SIGKILL");
      await holder.result;
    }
    async function complete() {
      writeFileSync(release, "");
      await waitFor(() => workerTerminated(Number(lines[5]), lines[6]), "original publisher exit");
      await endOwner();
    }
    return { directory, lock, marker, release, barrier, env, holder, lease, lines,
      state, reaped, request, recover, endOwner, complete };
  }
  async function assertRecovered(f, incomplete = false) {
    const state = existsSync(f.state) ? readFileSync(f.state) : null;
    const reaped = readFileSync(f.reaped);
    const result = await f.recover();
    assert.equal(result.code, 0, result.output);
    assert(!existsSync(f.lock));
    const record = JSON.parse(readFileSync(join(`${f.lock}.recoveries`, `${sha(f.lease)}.json`), "utf8"));
    assert.equal(record.validationPass, false);
    assert.equal(record.workloadTerminationConfirmed, true);
    assert.equal(record.originalSupervisorFinalizationComplete, !incomplete);
    assert.equal(record.terminationEvidence.kind, "original-supervisor-ECHILD");
    assert.deepEqual(Buffer.from(record.originalLease, "base64"), f.lease);
    assert.deepEqual(existsSync(f.state) ? readFileSync(f.state) : null, state);
    assert.deepEqual(readFileSync(f.reaped), reaped);
    assert.equal((await f.recover()).code, 0);
    assert.equal(readdirSync(`${f.lock}.recoveries`).length, 2);
    assert(!result.output.includes("PASS"));
  }

  await test("same-boot publisher loss with a detached surviving descendant refuses release", async () => {
    const f = await fixture({ command: `
      const fs=require("node:fs"),{spawn}=require("node:child_process");
      const child=spawn(process.execPath,["-e",
        "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],
        {detached:true,stdio:"ignore"});
      fs.writeFileSync(READY_PATH,JSON.stringify([process.pid,child.pid]));
      setInterval(()=>{},1000);
    ` });
    const pids = JSON.parse(readFileSync(f.marker, "utf8"));
    const incarnations = pids.map(pid => [pid, startTicks(pid)]);
    try {
      process.kill(Number(f.lines[5]), "SIGKILL");
      await waitFor(() => workerTerminated(Number(f.lines[5]), f.lines[6]), "killed publisher");
      await f.endOwner();
      assert(incarnations.every(([pid, ticks]) => !workerTerminated(pid, ticks)));
      const denied = await f.recover();
      assert.notEqual(denied.code, 0);
      assert.deepEqual(readFileSync(f.lock), f.lease);
      assert(!existsSync(f.reaped));
      assert(!existsSync(`${f.lock}.recoveries`));
    } finally {
      for (const [pid, ticks] of incarnations) {
        if (!workerTerminated(pid, ticks)) process.kill(pid, "SIGKILL");
      }
    }
  });
  await test("complete original ECHILD permits exact recovery twice without PASS", async () => {
    for (let sequence = 0; sequence < 2; sequence++) {
      const f = await fixture();
      await f.complete();
      assert.equal(JSON.parse(readFileSync(f.state, "utf8")).code, 7);
      await assertRecovered(f);
    }
  });
  await test("interrupted zero-exit publication recovers without fabricated state or validation PASS", async () => {
    const f = await fixture({ fault: "terminal-kill", exitCode: 0 });
    writeFileSync(f.release, "");
    await waitFor(() => existsSync(f.barrier), "terminal publication barrier");
    assert(existsSync(f.reaped) && !finalizedProof(f.state, {}));
    process.kill(Number(f.lines[5]), "SIGKILL");
    await waitFor(() => workerTerminated(Number(f.lines[5]), f.lines[6]), "publisher interruption");
    await f.endOwner();
    await assertRecovered(f, true);
  });
  await test("transient running and terminal publication faults retry cleanup but preserve failure", async () => {
    for (const fault of ["running-once", "terminal-once"]) {
      const f = await fixture({ fault });
      await f.complete();
      assert(finalizedProof(f.state, {}), "original publisher abandoned terminal proof");
      // Faulted publication is never promoted to workload/validation success.
      await assertRecovered(f);
    }
  });
  await test("a repaired zero-exit publication fault still returns failure through the real wrapper", async () => {
    const f = await fixture({ fault: "terminal-once", exitCode: 0 });
    f.holder.child.kill("SIGCONT");
    writeFileSync(f.release, "");
    const result = await f.holder.result;
    assert.equal(result.code, 4, result.output);
    assert(!existsSync(f.lock), "confirmed normal cleanup did not release");
    assert.equal(JSON.parse(readFileSync(f.reaped, "utf8")).code, 0,
      "retry rewrote the original command outcome");
    assert(finalizedProof(f.state, {}), "retry abandoned original terminal publication");
  });
  await test("registration publication error never dispatches startup work or abandons its publisher", async () => {
    const directory = mkdtempSync(join(root, "startup-"));
    const lock = join(directory, "lease"), marker = join(directory, "dispatched");
    writeFileSync(join(directory, "sitecustomize.py"), `
import os, json
original=os.replace
failed=False
def replace(src,dst,*a,**kw):
    global failed
    if os.environ.get("OWNED_WORKER_PROOF_LEASE")==${JSON.stringify(lock)} and str(dst).endswith("/state.json"):
        with open(src) as stream: record=json.load(stream)
        if not failed and record.get("phase")=="registered":
            failed=True
            raise OSError("private registration publication fault")
    return original(src,dst,*a,**kw)
os.replace=replace
`, { mode: 0o600 });
    const result = await launch(["scripts/serial-lock.mjs", "--resource", "fixture", "--",
      process.execPath, "-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)},"unsafe")`],
    fixtureEnv(directory, { PYTHONPATH: directory })).result;
    assert.notEqual(result.code, 0, result.output);
    assert(!existsSync(marker) && !existsSync(lock));
    const proofRoot = `${lock}.workers`;
    assert.equal(readdirSync(proofRoot).length, 1);
    assert(finalizedProof(join(proofRoot, readdirSync(proofRoot)[0], "state.json"), {}),
      "startup error abandoned authentic publication");
  });
  await test("cooperative cancellation preserves complete descendant cleanup and failure", async () => {
    const f = await fixture();
    f.holder.child.kill("SIGCONT");
    f.holder.child.kill("SIGTERM");
    const result = await f.holder.result;
    assert.notEqual(result.code, 0, result.output);
    assert(!existsSync(f.lock));
    assert(finalizedProof(f.state, {}), "cancellation lost terminal evidence");
  });
  await test("persistent terminal publication failure keeps exclusion with original reaping recoverable", async () => {
    const f = await fixture({ fault: "terminal-persistent" });
    await f.complete();
    assert(existsSync(f.lock) && !finalizedProof(f.state, {}));
    assert.equal(JSON.parse(readFileSync(f.reaped, "utf8")).code, 7);
    await assertRecovered(f, true);
  });
  await test("lease replacement during guarded recovery remains untouched", async () => {
    const f = await fixture();
    await f.complete();
    const replacementLines = f.lines.slice();
    replacementLines[0] = String(process.pid);
    replacementLines[3] = startTicks(process.pid);
    replacementLines[4] = "live-replacement";
    const replacement = replacementLines.join("\n");
    const preload = join(f.directory, "replace.mjs");
    writeFileSync(preload, `
      import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";
      const sync=fs.fsyncSync;
      fs.fsyncSync=fd=>{
        if(fs.readlinkSync("/proc/self/fd/"+fd)===${JSON.stringify(`${f.lock}.recoveries`)})
          fs.writeFileSync(${JSON.stringify(f.lock)},${JSON.stringify(replacement)},{mode:0o600});
        return sync(fd);
      }; syncBuiltinESMExports();
    `, { mode: 0o600 });
    const result = await f.recover({ NODE_OPTIONS: `--import=${preload}` });
    assert.notEqual(result.code, 0);
    assert.equal(readFileSync(f.lock, "utf8"), replacement);
    assert.notEqual((await f.recover()).code, 0);
    assert.equal(readFileSync(f.lock, "utf8"), replacement);
  });
  await test("interrupted recovery sync retains lease and exact retry safely finishes", async () => {
    const f = await fixture();
    await f.complete();
    const preload = join(f.directory, "sync-fault.mjs");
    writeFileSync(preload, `
      import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";
      const sync=fs.fsyncSync;
      fs.fsyncSync=fd=>{
        if(fs.readlinkSync("/proc/self/fd/"+fd)===${JSON.stringify(`${f.lock}.recoveries`)})
          throw new Error("private archive sync interruption");
        return sync(fd);
      }; syncBuiltinESMExports();
    `, { mode: 0o600 });
    assert.notEqual((await f.recover({ NODE_OPTIONS: `--import=${preload}` })).code, 0);
    assert.deepEqual(readFileSync(f.lock), f.lease);
    await assertRecovered(f);
  });
  await test("changed evidence and interrupted archive publication retain exact exclusion", async () => {
    const f = await fixture();
    await f.complete();
    const extra = join(dirname(f.state), "original.pending");
    writeFileSync(extra, Buffer.alloc(50_000, 0xa3), { mode: 0o600 });
    const before = readFileSync(extra);
    const preload = join(f.directory, "evidence-change.mjs");
    writeFileSync(preload, `
      import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";
      const sync=fs.fsyncSync;
      fs.fsyncSync=fd=>{
        if(fs.readlinkSync("/proc/self/fd/"+fd)===${JSON.stringify(`${f.lock}.recoveries`)})
          fs.writeFileSync(${JSON.stringify(extra)},Buffer.alloc(50000,0xb4),{mode:0o600});
        return sync(fd);
      }; syncBuiltinESMExports();
    `, { mode: 0o600 });
    assert.notEqual((await f.recover({ NODE_OPTIONS: `--import=${preload}` })).code, 0);
    assert.deepEqual(readFileSync(f.lock), f.lease);
    writeFileSync(extra, before); // restore only deliberate fixture mutation
    await assertRecovered(f);
    const receipt = JSON.parse(readFileSync(join(`${f.lock}.recoveries`, `${sha(f.lease)}.json`)));
    const archive = join(`${f.lock}.recoveries`, `${sha(f.lease)}.evidence`,
      `${receipt.workerSnapshot.sha256}.json`);
    const archivedBytes = readFileSync(archive);
    writeFileSync(archive, "partial");
    assert.notEqual((await f.recover()).code, 0, "damaged archive accepted on absent-target retry");
    writeFileSync(archive, archivedBytes);
    assert.equal((await f.recover()).code, 0);
  });
  await test("nested shared resources retain all original proof and reject incomplete children", async () => {
    const childScript = `
      const fs=require("node:fs"),{spawn}=require("node:child_process"),path=require("node:path");
      const ready=READY_PATH, dir=path.dirname(ready);
      const child=spawn(process.execPath,["scripts/serial-lock.mjs","--resource","nested","--",
        process.execPath,"-e","process.exit(0)"],
        {stdio:"inherit",env:{...process.env,SERIAL_LOCK_FILE:path.join(dir,"inner"),
          SERIAL_LOCK_QUEUE_DIR:path.join(dir,"inner-queue")}});
      child.on("close",code=>{
        if(code!==0)process.exit(code);
        fs.writeFileSync(ready,"ready");
        const t=setInterval(()=>{if(fs.existsSync(path.join(dir,"release"))){clearInterval(t);process.exit(7)}},10);
      });
    `;
    const f = await fixture({ command: childScript });
    await f.complete();
    const enrollment = JSON.parse(readFileSync(join(`${f.state}.children`,
      readdirSync(`${f.state}.children`).find(n => n.endsWith(".json"))), "utf8"));
    // Both old per-tree snapshots fit, but their duplicated inline serialization
    // exceeds the independent 64-KiB safety archive ceiling.
    const largeNested = join(dirname(enrollment.state), "retained.pending");
    const largeBytes = Buffer.alloc(26_000, 0x8e);
    writeFileSync(largeNested, largeBytes, { mode: 0o600 });
    writeFileSync(join(dirname(f.state), "retained-current.pending"), largeBytes, { mode: 0o600 });
    const legacyArchive = {
      current: evidenceTree(dirname(f.state)), nested: evidenceTree(dirname(enrollment.state)),
    };
    assert(Buffer.byteLength(JSON.stringify(legacyArchive)) > 65_536,
      "independent old serialized-archive bound not reproduced");
    const nestedState = readFileSync(enrollment.state);
    writeFileSync(enrollment.state, JSON.stringify({ ...JSON.parse(nestedState), phase: "running" }), { mode: 0o600 });
    assert.notEqual((await f.recover()).code, 0);
    assert.deepEqual(readFileSync(f.lock), f.lease);
    // Restore only fixture-injected corruption, never create missing proof.
    writeFileSync(enrollment.state, nestedState);
    await assertRecovered(f);
    assert.deepEqual(readFileSync(enrollment.state), nestedState);
    assert.deepEqual(readFileSync(largeNested), largeBytes);
    const receipt = JSON.parse(readFileSync(join(`${f.lock}.recoveries`, `${sha(f.lease)}.json`)));
    const nested = receipt.nestedEvidence[enrollment.state];
    const archive = JSON.parse(readFileSync(join(`${f.lock}.recoveries`, `${sha(f.lease)}.evidence`,
      `${nested.sha256}.json`)));
    assert.deepEqual(Buffer.from(archive.files["retained.pending"], "base64"), largeBytes);
  });
  const { runRecoveryTests } = await import("./lease-recovery-fixtures.mjs");
  const testRoot = join(root, "existing-recovery-controls");
  mkdirSync(testRoot, { mode: 0o700 });
  let sequence = 0;
  const lockEnv = (file, extra = {}) => ({ ...fixtureEnv(dirname(file)),
    SERIAL_LOCK_FILE: file, SERIAL_LOCK_QUEUE_DIR: `${file}.queue`, ...extra });
  const lockArgs = (resource, _file, priority, command) =>
    ["scripts/serial-lock.mjs", "--resource", resource, "--priority", String(priority), "--", ...command];
  await runRecoveryTests({ test, assert, testRoot,
    uniqueName: label => `private-${label}-${++sequence}`,
    lockEnv, lockArgs, waitFor,
    spawnLock: (resource, file, priority, command) => launch(lockArgs(resource, file, priority, command), lockEnv(file)),
    runProcess: (command, args, env) => {
      assert.equal(command, process.execPath, "fixture attempted a non-Node workload");
      return launch(args, env).result;
    },
  });
  const { runCleanupGapTests } = await import("./cleanup-gap-fixtures.mjs");
  await runCleanupGapTests({ root, test, fixtureEnv, launch, waitFor, delay });
  await runOwnerRecoveryTests({ root, launch, base, test, waitFor });
  console.log(`Same-boot recovery: ${count} cases passed (isolated maintenance, not tier PASS)`);
}
