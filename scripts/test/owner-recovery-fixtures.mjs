// Runs only inside the exact-source, private same-boot maintenance harness.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  writeFileSync, unlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { workerTerminated } from "../lib/worker-proof.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");

export async function runOwnerRecoveryTests({ root, launch, base, test, waitFor }) {
  function setup(label) {
    const workspace = mkdtempSync(join(root, `owner-${label}-`));
    const lock = join(workspace, ".local/serial-validation.lock");
    mkdirSync(dirname(lock), { mode: 0o700 });
    return { workspace, lock, queue: join(workspace, ".local/serial-lock-queues/validation") };
  }
  function env(f) {
    return { ...base, SERIAL_LOCK_FILE: f.lock, SERIAL_LOCK_QUEUE_DIR: f.queue,
      SERIAL_LOCK_TIMEOUT_MS: "1000", SERIAL_LOCK_POLL_MS: "10",
      SERIAL_LOCK_HEARTBEAT_MS: "1000", SERIAL_LOCK_STALE_HEARTBEAT_MS: "60000",
      SERIAL_LOCK_BUDGET_MS: "20000", SERIAL_LOCK_KILL_GRACE_MS: "150" };
  }
  function capture(f) {
    f.original = readFileSync(f.lock);
    f.lines = f.original.toString().split("\n");
    f.hash = sha(f.original);
    f.record = join(`${f.lock}.recoveries`, `owner-v2-${f.hash}`);
    return f;
  }
  function recover(f, overrides = {}, extraEnv = {}) {
    const v = { ...f, ...overrides };
    return launch(["scripts/owned-command.mjs", "5000", "500", "flock",
      "--no-fork", "--exclusive", "--nonblock", `${v.lock}.guard`,
      process.execPath, join(root, "scripts/serial-lock-critical.mjs"),
      v.lock, "validation", "0", "", "", "0", "0", "owner-recover", "",
      "", "", "", v.hash, "", "", "", "#2400",
      "Owner-directed exact private workload recovery", "Private enrolled workload only",
      v.workspace, v.queue,
    ], { ...base, ...extraEnv }).result;
  }
  const successor = (f, marker) => launch(["scripts/serial-lock.mjs",
    "--resource", "validation", "--", process.execPath, "-e",
    `require("node:fs").writeFileSync(${JSON.stringify(marker)},"successor")`], env(f)).result;
  function synthetic(label, options = {}) {
    const f = setup(label), token = `private-${label}`;
    const state = join(`${f.lock}.workers`, sha(token), "state.json");
    mkdirSync(dirname(state), { recursive: true, mode: 0o700 });
    writeFileSync(f.lock, `987654321\n1\n5\n1\n${token}\n987654322\n2\n${state}\nvalidation\n`, { mode: 0o600 });
    if (!options.absent) writeFileSync(state, JSON.stringify({
      version: 1, proofVersion: 1, phase: "running", code: null,
      bootId: "different-environment", pidNamespace: "different-namespace",
    }), { mode: 0o600 });
    return capture(f);
  }
  for (const absent of [false, true]) await test(`owner request retains ${absent ? "missing" : "foreign"} historical evidence with capability denial`, async () => {
    const f = synthetic(`unknown-${absent}`, { absent });
    const response = await recover(f);
    assert.equal(response.code, 4, response.output);
    const outcome = JSON.parse(response.output.trim());
    assert.equal(outcome.status, "capability-denied");
    assert.equal(outcome.validationPass, false);
    assert.equal(outcome.workerCleanupConfirmed, false);
    assert.deepEqual(readFileSync(f.lock), f.original);
    assert(existsSync(`${f.lock}.owner-recovery`));
    const request = readFileSync(join(f.record, "request.json"));
    assert.deepEqual(Buffer.from(JSON.parse(request).originalLease, "base64"), f.original);
    const marker = join(f.workspace, "successor");
    assert.notEqual((await successor(f, marker)).code, 0);
    assert(!existsSync(marker));
    const retry = await recover(f);
    assert.equal(retry.code, 4, retry.output);
    assert.deepEqual(readFileSync(join(f.record, "request.json")), request);
    // Negative control: the guard and marker assertions detect an actually
    // dispatchable private resource, not a perpetually failing command.
    const control = setup("negative-control");
    const controlMarker = join(control.workspace, "successor");
    assert.equal((await successor(control, controlMarker)).code, 0);
    assert(existsSync(controlMarker));
  });

  await test("owner claim inhibits attach, dispatch, heartbeat, release, stale reclaim and inherited reentry", async () => {
    const f = synthetic("all-mutators");
    assert.equal((await recover(f)).code, 4);
    for (const operation of ["acquire", "attach", "attach-dispatch", "dispatch", "dispatch-nested", "heartbeat", "release"]) {
      const result = await launch(["scripts/owned-command.mjs", "5000", "500", "flock",
        "--no-fork", "--exclusive", `${f.lock}.guard`, process.execPath,
        "scripts/serial-lock-critical.mjs", f.lock, "validation", "1",
        f.lines[0], f.lines[3], "1", "1", operation, f.lines[4],
        f.lines[5], f.lines[6], f.lines[7]], base).result;
      assert.equal(result.code, 4, `${operation}: ${result.output}`);
    }
    const marker = join(f.workspace, "reentry");
    const result = await launch(["scripts/serial-lock.mjs", "--resource", "validation", "--",
      process.execPath, "-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)},"bad")`],
    { ...env(f), SERIAL_LOCK_HELD_PID: String(process.pid), SERIAL_LOCK_HELD_RESOURCES: "validation",
      SERIAL_LOCK_HELD_TOKEN: f.lines[4], SERIAL_LOCK_INHERITED_FILE: f.lock }).result;
    assert.equal(result.code, 4, result.output);
    assert(!existsSync(marker));
    assert.deepEqual(readFileSync(f.lock), f.original);
  });

  await test("owner claims serialize, preserve replacement bytes and fail closed on damaged storage", async () => {
    const f = synthetic("concurrent");
    const results = await Promise.all([recover(f), recover(f)]);
    assert(results.some(result => result.code === 4));
    assert(results.every(result => [1, 4].includes(result.code)));
    const archived = readFileSync(join(f.record, "request.json"));
    const replacement = Buffer.from(f.original.toString().replace("\n5\n", "\n6\n"));
    writeFileSync(f.lock, replacement);
    assert.notEqual((await recover(f)).code, 0);
    assert.deepEqual(readFileSync(f.lock), replacement);
    assert.deepEqual(readFileSync(join(f.record, "request.json")), archived);
    const broken = synthetic("storage");
    writeFileSync(`${broken.lock}.recoveries`, "blocked", { mode: 0o600 });
    assert.notEqual((await recover(broken)).code, 0);
    assert.deepEqual(readFileSync(broken.lock), broken.original);
    // An interrupted inhibition publication is never interpreted as no claim.
    const partial = synthetic("partial");
    writeFileSync(`${partial.lock}.owner-recovery`, "{", { mode: 0o600 });
    const marker = join(partial.workspace, "successor");
    assert.notEqual((await recover(partial)).code, 0);
    assert.notEqual((await successor(partial, marker)).code, 0);
    assert(!existsSync(marker));
  });

  for (const mode of ["normal", "large", "absent-state", "before-unlink", "after-unlink", "inhibit-sync"]) await test(`original supervisor stops detached work before exact recovery: ${mode}`, async () => {
    const f = setup("live");
    const marker = join(f.workspace, "writer");
    const leafMarker = join(f.workspace, "leaf");
    const holder = launch(["scripts/serial-lock.mjs", "--resource", "validation", "--",
      process.execPath, "-e", `
        const {spawn}=require("node:child_process");
        const code='const fs=require("node:fs");fs.writeFileSync(${JSON.stringify(leafMarker)},"ready");setInterval(()=>fs.appendFileSync(${JSON.stringify(marker)},"x"),10)';
        spawn(process.execPath,["-e",code],{detached:true,stdio:"ignore"}).unref();
        setInterval(()=>{},1000);
      `], env(f));
    try {
      await waitFor(() => existsSync(marker) && readFileSync(marker).length > 1, "detached protected writer");
      holder.child.kill("SIGSTOP");
      capture(f);
      const stateBefore = readFileSync(f.lines[7]);
      const large = Buffer.alloc(512, 0x9a);
      if (mode === "large") {
        for (let i = 0; i < 140; i++) {
          writeFileSync(join(dirname(f.lines[7]), `retained-${i}.pending`), large, { mode: 0o600 });
        }
      }
      const claim = await recover(f);
      assert.equal(claim.code, 4, claim.output);
      assert.equal(JSON.parse(claim.output.trim()).status, "cleanup-pending");
      const next = join(f.workspace, "successor");
      assert.notEqual((await successor(f, next)).code, 0);
      assert(!existsSync(next));
      await waitFor(() => workerTerminated(Number(f.lines[5]), f.lines[6]), "original enrolled supervisor terminal");
      assert.deepEqual(readFileSync(f.lock), f.original, "owner is still alive; release must remain blocked");
      const bytes = readFileSync(marker);
      assert(bytes.length > 1, "write assertion never observed the former workload");
      holder.child.kill("SIGCONT");
      const holderResult = await holder.result;
      assert.notEqual(holderResult.code, 0, "recovery cannot turn interrupted work into validation success");
      if (mode === "absent-state") unlinkSync(f.lines[7]); // retained original ECHILD remains authoritative
      if (["before-unlink", "after-unlink", "inhibit-sync"].includes(mode)) {
        const preload = join(f.workspace, "private-fault.mjs");
        writeFileSync(preload, `
          import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";
          const unlink=fs.unlinkSync, sync=fs.fsyncSync;
          let failed=false;
          fs.unlinkSync=path=>{
            if(!failed && path===${JSON.stringify(f.lock)} && ${JSON.stringify(mode)}!=="inhibit-sync"){
              failed=true;
              if(${JSON.stringify(mode)}==="after-unlink") unlink(path);
              throw new Error("private exact release interruption");
            }
            return unlink(path);
          };
          fs.fsyncSync=fd=>{
            if(!failed && ${JSON.stringify(mode)}==="inhibit-sync" &&
                fs.readlinkSync("/proc/self/fd/"+fd)===${JSON.stringify(dirname(f.lock))} &&
                !fs.existsSync(${JSON.stringify(f.lock)}) &&
                !fs.existsSync(${JSON.stringify(`${f.lock}.owner-recovery`)})){
              failed=true; throw new Error("private inhibition sync failure");
            }
            return sync(fd);
          }; syncBuiltinESMExports();
        `, { mode: 0o600 });
        const interrupted = await recover(f, {}, { NODE_OPTIONS: `--import=${preload}` });
        assert.notEqual(interrupted.code, 0, interrupted.output);
        assert(existsSync(`${f.lock}.owner-recovery`), "interrupted release lost dispatch inhibition");
        assert.notEqual((await successor(f, next)).code, 0);
        assert(!existsSync(next), "interrupted release admitted a successor");
      }
      let released;
      if (mode === "large") {
        // The public CLI resolves its own canonical workspace root. Copy the
        // already fingerprinted isolated source, never retarget a live CLI.
        const manifest = JSON.parse(readFileSync(join(root, "source-manifest.json")));
        for (const file of Object.keys(manifest)) {
          assert.equal(sha(readFileSync(join(root, file))), manifest[file]);
          const target = join(f.workspace, file);
          mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
          copyFileSync(join(root, file), target);
        }
        released = await launch([join(f.workspace, "scripts/serial-lock.mjs"),
          "--owner-recover", "--resource", "validation", "--lease-sha256", f.hash,
          "--task-reference", "#2400", "--reason", "Owner-directed exact private workload recovery",
          "--environment-evidence", "Private enrolled workload only"], base, f.workspace).result;
      } else released = await recover(f);
      assert.equal(released.code, 0, released.output);
      assert.equal(JSON.parse(released.output.trim()).workerCleanupConfirmed, true);
      assert(!existsSync(f.lock) && !existsSync(`${f.lock}.owner-recovery`));
      const snapshot = JSON.parse(readFileSync(join(f.record, "request.json"))).originalWorkerEvidence;
      const retained = JSON.parse(readFileSync(join(f.record, "evidence", `${snapshot.sha256}.json`)));
      assert.deepEqual(Buffer.from(retained.files["state.json"], "base64"), stateBefore);
      if (mode === "large") {
        assert(snapshot.entries > 128 && snapshot.bytes > 40_000);
        for (let i = 0; i < 140; i++) {
          assert.deepEqual(Buffer.from(retained.files[`retained-${i}.pending`], "base64"), large);
          assert.deepEqual(readFileSync(join(dirname(f.lines[7]), `retained-${i}.pending`)), large);
        }
      }
      assert.equal((await recover(f)).code, 0, "exact completed retry must reconcile without manual cleanup");
      assert.equal((await successor(f, next)).code, 0, "normal acquisition must work after safe release");
      assert.deepEqual(readFileSync(marker), bytes, "former workload wrote after successor dispatch");
      // All original snapshots stay private, immutable and separate from
      // admissions, bindings, task seals and validation completion records.
      assert(readdirSync(f.record).some(name => name === "released.json"));
      assert(!existsSync(join(f.workspace, ".local/failure-gate")));
    } finally {
      holder.child.kill("SIGCONT");
      holder.child.kill("SIGTERM");
      await holder.result;
      // Real uncertain leases/evidence are retained by the harness, never erased.
    }
  });
}
