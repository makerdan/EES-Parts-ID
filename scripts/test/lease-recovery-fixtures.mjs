import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync,
  statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workerTerminated } from "../lib/worker-proof.mjs";
import { evidenceTree } from "../lib/lease-recovery.mjs";
import { captureRecoveryEvidence, evidenceBudget, RECOVERY_EVIDENCE_LIMITS } from "../lib/recovery-evidence.mjs";

export async function runRecoveryTests(h) {
  const { test, assert, testRoot, uniqueName, spawnLock, lockEnv, lockArgs, runProcess, waitFor } = h;
  const script = join(process.cwd(), "scripts/serial-lock.mjs");
  await test("large evidence has finite entry, byte, depth, file and storage bounds", async () => {
    const directory = join(testRoot, uniqueName("evidence-boundaries"));
    mkdirSync(directory, { mode: 0o700 });
    const proof = join(directory, "proof"), store = join(directory, "store");
    mkdirSync(proof, { mode: 0o700 });
    // Empty entries hit exactly 4096, including the proof root.
    for (let i = 0; i < RECOVERY_EVIDENCE_LIMITS.entries - 1; i++) {
      writeFileSync(join(proof, `f${i}`), "", { mode: 0o600 });
    }
    const reference = captureRecoveryEvidence(proof, store);
    assert(reference.entries === 4096 && reference.bytes === 0, "entry boundary not assessed completely");
    writeFileSync(join(proof, "over"), "", { mode: 0o600 });
    let denied = false;
    try { captureRecoveryEvidence(proof, store); } catch { denied = true; }
    assert(denied, "over-entry evidence accepted");
    // These are only fixture-created files; no live or uncertain proof is removed.
    rmSync(proof, { recursive: true });
    mkdirSync(proof, { mode: 0o700 });
    const block = Buffer.alloc(65_536, 0x71);
    for (let i = 0; i < 64; i++) writeFileSync(join(proof, `b${i}`), block, { mode: 0o600 });
    const full = captureRecoveryEvidence(proof, store);
    assert(full.bytes === 4 * 1024 * 1024, "byte boundary lost original content");
    writeFileSync(join(proof, "extra"), "x", { mode: 0o600 });
    denied = false;
    try { captureRecoveryEvidence(proof, store); } catch { denied = true; }
    assert(denied, "over-byte evidence accepted");
    rmSync(proof, { recursive: true }); mkdirSync(proof, { mode: 0o700 });
    let child = proof;
    for (let i = 0; i < 16; i++) { child = join(child, "d"); mkdirSync(child, { mode: 0o700 }); }
    writeFileSync(join(child, "deepest"), "retained", { mode: 0o600 });
    captureRecoveryEvidence(proof, store);
    mkdirSync(join(child, "over"), { mode: 0o700 });
    denied = false;
    try { captureRecoveryEvidence(proof, store); } catch { denied = true; }
    assert(denied, "over-depth evidence accepted");
    rmSync(proof, { recursive: true }); mkdirSync(proof, { mode: 0o700 });
    const file = join(proof, "unsafe");
    for (const variant of ["oversized", "symlink", "unreadable"]) {
      if (variant === "symlink") symlinkSync(join(directory, "store"), file);
      else writeFileSync(file, Buffer.alloc(variant === "oversized" ? 65_537 : 1), { mode: 0o600 });
      if (variant === "unreadable") chmodSync(file, 0);
      denied = false;
      try { captureRecoveryEvidence(proof, store); } catch { denied = true; }
      assert(denied, `${variant} evidence accepted`);
      if (variant !== "symlink") chmodSync(file, 0o600);
      unlinkSync(file);
    }
    const expired = evidenceBudget();
    expired.deadline = 0;
    denied = false;
    try { captureRecoveryEvidence(proof, store, expired); }
    catch (error) { denied = /assessment deadline/.test(error.message); }
    assert(denied, "expired assessment continued");
    const longDirectory = join(proof, "p".repeat(120));
    mkdirSync(longDirectory, { mode: 0o700 });
    for (let i = 0; i < 2200; i++) writeFileSync(join(longDirectory, `f${i}`), "", { mode: 0o600 });
    denied = false;
    try { captureRecoveryEvidence(proof, store); }
    catch (error) { denied = /path bytes/.test(error.message); }
    assert(denied, "aggregate path metadata was not bounded");
    rmSync(proof, { recursive: true }); mkdirSync(proof, { mode: 0o700 });
    for (let i = 0; i < 64; i++) writeFileSync(join(proof, `b${i}`), block, { mode: 0o600 });
    // Escaped path metadata can exceed serialized storage without exceeding
    // source bytes, entry count or raw path-byte bounds.
    for (let i = 0; i < 3000; i++) {
      writeFileSync(join(proof, `${"\x01".repeat(50)}${i}`), "", { mode: 0o600 });
    }
    denied = false;
    try { captureRecoveryEvidence(proof, store); }
    catch (error) { denied = /serialized archive bytes/.test(error.message); }
    assert(denied, "serialized storage bound not enforced");
  });
  await test("normal locking does not interpret a wrapped command recovery argument", async () => {
    const resource = uniqueName("command-recover-argument");
    const file = join(testRoot, `${resource}.lock`);
    const result = await runProcess(process.execPath, lockArgs(resource, file, 1,
      [process.execPath, "-e", "if(process.argv[1] !== '--recover') process.exit(7)", "--", "--recover"]),
    lockEnv(file));
    assert(result.code === 0 && !existsSync(file), `wrapped argument changed locking: ${result.output}`);
  });
  async function fixture() {
    const resource = uniqueName("explicit-recovery");
    const directory = join(testRoot, resource);
    mkdirSync(directory, { mode: 0o700 });
    const lockFile = join(directory, "lease");
    const marker = join(directory, "started");
    const holder = spawnLock(resource, lockFile, 1, [process.execPath, "-e",
      `require("node:fs").writeFileSync(${JSON.stringify(marker)},"ready");setTimeout(()=>process.exit(7),500);`]);
    try {
      await waitFor(() => existsSync(marker), "recovery command dispatch", 5000);
      holder.child.kill("SIGSTOP");
      const lease = readFileSync(lockFile, "utf8");
      const lines = lease.split("\n");
      await waitFor(() => {
        try { return JSON.parse(readFileSync(lines[7], "utf8")).phase === "finished" &&
          workerTerminated(Number(lines[5]), lines[6]); } catch { return false; }
      }, "authentic worker finalization", 5000);
      holder.child.kill("SIGKILL");
      await holder.result;
      const request = { version: 1, leaseFile: lockFile, resource, token: lines[4],
        leaseSha256: createHash("sha256").update(lease).digest("hex"),
        reason: "Disposable interrupted-release fixture",
        authorization: "Owner-directed maintenance; private fixture only" };
      const requestPath = join(directory, "request.json");
      const publish = () => writeFileSync(requestPath, JSON.stringify(request), { mode: 0o600 });
      publish();
      const recover = (overrides = {}) => runProcess(process.execPath,
        [script, "--resource", resource, "--recover", requestPath], lockEnv(lockFile, overrides));
      return { resource, directory, lockFile, lines, lease, request, requestPath, publish, recover };
    } finally {
      if (holder.child.exitCode === null && holder.child.signalCode === null) {
        holder.child.kill("SIGCONT");
        holder.child.kill("SIGTERM");
        await holder.result;
      }
    }
  }
  await test("large authentic proof exceeds both old bounds and releases only after immutable preservation", async () => {
    const f = await fixture();
    const proof = join(f.lines[7], "..");
    const originals = new Map();
    for (let i = 0; i < 140; i++) {
      const name = `partial-${i}.pending`;
      const content = Buffer.alloc(512, i);
      writeFileSync(join(proof, name), content, { mode: 0o600 });
      originals.set(name, content);
    }
    let oldRejected = false;
    try { evidenceTree(proof); } catch (error) { oldRejected = /unbounded evidence/.test(error.message); }
    assert(oldRejected, "old snapshot negative control did not reject legitimate large evidence");
    const inline = { files: Object.fromEntries([...originals].map(([n, b]) => [n, b.toString("base64")])) };
    assert(Buffer.byteLength(JSON.stringify(inline)) > 65_536, "old archive negative control not exercised");
    const reaped = join(proof, "reaped.json"), authentic = readFileSync(reaped);
    rmSync(reaped);
    assert((await f.recover()).code !== 0 && existsSync(f.lockFile), "large digest replaced authentic ECHILD proof");
    writeFileSync(reaped, authentic, { mode: 0o600 }); // restore only fixture corruption
    const invalidName = Buffer.concat([Buffer.from(`${proof}/`), Buffer.from([0xff])]);
    const decodedName = join(proof, "\uFFFD");
    writeFileSync(invalidName, "original undecodable-name bytes", { mode: 0o600 });
    writeFileSync(decodedName, "different valid-name bytes", { mode: 0o600 });
    const collision = await f.recover();
    assert(collision.code !== 0 && /duplicate decoded recovery evidence path/.test(collision.output) &&
      readFileSync(f.lockFile, "utf8") === f.lease, "decoded filename collision omitted evidence and released exclusion");
    assert(readFileSync(invalidName, "utf8") === "original undecodable-name bytes" &&
      readFileSync(decodedName, "utf8") === "different valid-name bytes", "collision denial changed originals");
    // Remove only the two synthetic unsafe entries, not original worker proof.
    unlinkSync(invalidName); unlinkSync(decodedName);
    const fault = join(f.directory, "archive-fault.mjs");
    writeFileSync(fault, `
      import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";
      const sync=fs.fsyncSync;
      fs.fsyncSync=fd=>{
        const path=fs.readlinkSync("/proc/self/fd/"+fd);
        if(path.includes(".evidence/") && path.endsWith(".pending"))
          throw new Error("private large archive sync interruption");
        return sync(fd);
      }; syncBuiltinESMExports();
    `, { mode: 0o600 });
    const interrupted = await f.recover({ NODE_OPTIONS: `--import=${fault}` });
    assert(interrupted.code !== 0 && existsSync(f.lockFile), "interrupted evidence publication released lease");
    const store = join(`${f.lockFile}.recoveries`, `${f.request.leaseSha256}.evidence`);
    const pending = readdirSync(store).find(name => name.endsWith(".pending"));
    assert(Boolean(pending), "interrupted evidence candidate was discarded");
    const pendingBytes = readFileSync(join(store, pending));
    writeFileSync(join(store, pending), "partial");
    assert((await f.recover()).code !== 0 && existsSync(f.lockFile),
      "partial retained archive authorized release");
    assert(readFileSync(join(store, pending), "utf8") === "partial", "partial candidate overwritten");
    writeFileSync(join(store, pending), pendingBytes); // restore only injected fixture damage
    assert((await f.recover()).code === 0, "large authentic evidence did not recover");
    const receipt = JSON.parse(readFileSync(join(`${f.lockFile}.recoveries`, `${f.request.leaseSha256}.json`)));
    assert(Buffer.byteLength(JSON.stringify(receipt)) < 65_536 && receipt.validationPass === false,
      "large evidence still embedded or promoted into PASS");
    const archive = join(`${f.lockFile}.recoveries`, `${f.request.leaseSha256}.evidence`,
      `${receipt.workerSnapshot.sha256}.json`);
    const retainedBytes = readFileSync(archive);
    assert(retainedBytes.equals(pendingBytes), "pending archive retry changed original bytes");
    const retained = JSON.parse(retainedBytes);
    assert(createHash("sha256").update(retainedBytes).digest("hex") === receipt.workerSnapshot.sha256,
      "archive not bound to exact bytes");
    for (const [name, content] of originals) {
      assert(Buffer.from(retained.files[name], "base64").equals(content) &&
        readFileSync(join(proof, name)).equals(content), "original or archived partial publication changed");
    }
    assert((await f.recover()).code === 0, "large-evidence exact retry failed");
    assert(readFileSync(archive).equals(retainedBytes), "retry rewrote archive");
    chmodSync(archive, 0);
    assert((await f.recover()).code !== 0, "absent-target retry accepted unreadable preserved bytes");
    chmodSync(archive, 0o600);
    assert((await f.recover()).code === 0, "restored archive did not reconcile");
  });
  await test("explicit recovery preserves authentic evidence, serializes repeats and allows normal successors", async () => {
    const f = await fixture();
    const state = readFileSync(f.lines[7], "utf8");
    assert(JSON.parse(state).code === 7, "failed command outcome was not retained");
    const guard = `${f.lockFile}.guard`;
    const inode = statSync(guard).ino;
    const outcomes = await Promise.all([f.recover(), f.recover()]);
    assert(outcomes.some((r) => r.code === 0), "concurrent recovery never completed");
    assert(!existsSync(f.lockFile), "verified obsolete lease remained");
    assert(statSync(guard).ino === inode, "persistent guard replaced");
    const records = readdirSync(`${f.lockFile}.recoveries`);
     assert(records.length === 2, "recovery history not singular with separate evidence");
     const record = JSON.parse(readFileSync(join(`${f.lockFile}.recoveries`, `${f.request.leaseSha256}.json`), "utf8"));
    assert(Buffer.from(record.originalLease, "base64").toString() === f.lease, "original lease lost");
     const retained = JSON.parse(readFileSync(join(`${f.lockFile}.recoveries`,
       `${f.request.leaseSha256}.evidence`, `${record.workerSnapshot.sha256}.json`), "utf8"));
     assert(retained.files["state.json"] === Buffer.from(state).toString("base64"), "worker snapshot lost");
    assert(readFileSync(f.lines[7], "utf8") === state, "original proof changed");
    assert(record.operation === "obsolete-lease-recovery" && !("code" in record), "recovery fabricated completion");
    assert((await f.recover()).code === 0, "identical absent-target retry was not idempotent");
    const next = await runProcess(process.execPath,
      lockArgs(f.resource, f.lockFile, 1, [process.execPath, "-e", "process.exit(0)"]), lockEnv(f.lockFile));
    assert(next.code === 0 && !existsSync(f.lockFile), `normal successor failed: ${next.output}`);
    const replacement = f.lease.replace(f.lines[4], "replacement-token");
    writeFileSync(f.lockFile, replacement, { mode: 0o600 });
    assert((await f.recover()).code !== 0 && readFileSync(f.lockFile, "utf8") === replacement,
      "repeat removed replacement");
    const sameTokenReplacement = f.lease.replace(f.lines[1], String(Number(f.lines[1]) + 1));
    writeFileSync(f.lockFile, sameTokenReplacement, { mode: 0o600 });
    assert((await f.recover()).code !== 0 && readFileSync(f.lockFile, "utf8") === sameTokenReplacement,
      "same-token changed identity escaped whole-lease comparison");
  });

  await test("explicit recovery rejects unknown, prior-boot, live, unreadable and incomplete evidence", async () => {
    const f = await fixture();
    const statePath = f.lines[7];
    const reapedPath = join(statePath, "..", "reaped.json");
    const originalState = readFileSync(statePath, "utf8");
    const originalReaped = readFileSync(reapedPath, "utf8");
    for (const variant of ["prior-boot", "copied-namespace", "legacy", "unfinished", "missing-proof",
      "unreadable", "symlink", "live-owner", "live-worker", "missing-reason", "missing-authorization", "wrong-hash", "wrong-token"]) {
      const state = JSON.parse(originalState);
      const reaped = JSON.parse(originalReaped);
      let lease = f.lease;
      const savedRequest = { ...f.request };
      if (variant === "prior-boot") state.bootId = reaped.bootId = "obsolete-boot";
      if (variant === "copied-namespace") state.pidNamespace = reaped.pidNamespace = "pid:[other]";
      if (variant === "legacy") { delete state.pidNamespace; delete reaped.pidNamespace; }
      if (variant === "unfinished") { state.phase = "uncertain"; delete state.reaped; }
      if (variant.startsWith("live-")) {
        const raw = readFileSync(`/proc/${process.pid}/stat`, "utf8");
        const ticks = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
        const lines = f.lines.slice();
        if (variant === "live-owner") {
          lines[0] = String(process.pid); lines[3] = ticks;
          state.ownerPid = reaped.ownerPid = process.pid;
          state.ownerStartTicks = reaped.ownerStartTicks = ticks;
        } else {
          lines[5] = String(process.pid); lines[6] = ticks;
          state.pid = reaped.pid = process.pid; state.startTicks = reaped.startTicks = ticks;
        }
        lease = lines.join("\n");
        f.request.leaseSha256 = createHash("sha256").update(lease).digest("hex");
      }
      if (variant === "missing-reason") f.request.reason = "";
      if (variant === "missing-authorization") f.request.authorization = "";
      if (variant === "wrong-hash") f.request.leaseSha256 = "0".repeat(64);
      if (variant === "wrong-token") f.request.token = "other-token";
      writeFileSync(f.lockFile, lease, { mode: 0o600 });
      writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 });
      writeFileSync(reapedPath, JSON.stringify(reaped), { mode: 0o600 });
      const before = readFileSync(statePath);
      if (variant === "missing-proof" || variant === "unfinished") rmSync(reapedPath);
      if (variant === "unreadable") chmodSync(statePath, 0);
      if (variant === "symlink") { rmSync(reapedPath); symlinkSync(statePath, reapedPath); }
      f.publish();
      const result = await f.recover();
      assert(result.code !== 0 && !result.output.includes('"operation":"recovered"'),
        `${variant} authorized recovery: ${result.output}`);
      assert(readFileSync(f.lockFile, "utf8") === lease, `${variant} removed exclusion`);
      chmodSync(statePath, 0o600);
      assert(readFileSync(statePath).equals(before), `${variant} fabricated finalization`);
      assert(!existsSync(`${f.lockFile}.recoveries`), `${variant} published recovery authorization`);
      if (variant === "missing-proof") assert(!existsSync(reapedPath), "recovery fabricated reaped.json");
      chmodSync(statePath, 0o600);
      rmSync(reapedPath, { force: true });
      writeFileSync(statePath, originalState, { mode: 0o600 });
      writeFileSync(reapedPath, originalReaped, { mode: 0o600 });
      Object.assign(f.request, savedRequest);
    }
    writeFileSync(f.lockFile, f.lease, { mode: 0o600 });
    f.publish();
    // Storage failure at evidence creation must keep exclusion, even with
    // authentic finalization and authorization. Partial records are immutable.
    mkdirSync(`${f.lockFile}.recoveries`, { mode: 0o700 });
    const recordPath = join(`${f.lockFile}.recoveries`, `${f.request.leaseSha256}.json`);
    writeFileSync(recordPath, "partial-write", { mode: 0o600 });
    const denied = await f.recover();
    assert(denied.code !== 0 && readFileSync(f.lockFile, "utf8") === f.lease, "evidence fault released lease");
    assert(readFileSync(recordPath, "utf8") === "partial-write", "partial evidence overwritten");
    rmSync(recordPath);
    chmodSync(`${f.lockFile}.recoveries`, 0o500);
    assert((await f.recover()).code !== 0 && existsSync(f.lockFile), "record write failure released lease");
    chmodSync(`${f.lockFile}.recoveries`, 0o700);
    // Ordinary Node preload fault injection, private to the fixture. No
    // production environment switch can bypass proof or simulate success.
    const preload = join(f.directory, "fsync-fault.mjs");
    writeFileSync(preload, `
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const original = fs.fsyncSync;
      let parentSyncs = 0;
      fs.fsyncSync = (fd) => {
        const path = fs.readlinkSync("/proc/self/fd/" + fd);
        if (path === ${JSON.stringify(f.directory)} && ++parentSyncs === 2)
          throw new Error("private fixture post-unlink sync fault");
        return original(fd);
      };
      syncBuiltinESMExports();
    `, { mode: 0o600 });
    const syncFailure = await f.recover({ NODE_OPTIONS: `--import=${preload}` });
    assert(syncFailure.code !== 0 && readFileSync(f.lockFile, "utf8") === f.lease,
      `post-unlink sync failure lost exclusion: ${syncFailure.output}`);
    assert((await f.recover()).code === 0, "fault restoration did not permit exact recovery");
  });
}
