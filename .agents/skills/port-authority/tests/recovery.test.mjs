import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync, copyFileSync, readFileSync, writeFileSync, existsSync, mkdirSync,
  readdirSync, realpathSync, rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const timeout = 15000;
const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
function incarnation(pid) {
  const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1).split(/\s+/);
  return { pid, startTime: f[19] };
}

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "port-authority-recovery-")));
  for (const n of ["recover-lock.mjs", "validation-lock.mjs", "runtime-environment.mjs", "host-capabilities.mjs"]) {
    copyFileSync(join(root, "scripts", n), join(dir, n));
  }
  const lock = join(dir, "lease");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !k.startsWith("VALIDATION_LOCK_") &&
    !["NODE_ENV", "REPLIT_ENVIRONMENT", "REPLIT_DEPLOYMENT", "REPLIT_DEV_DOMAIN"].includes(k)));
  Object.assign(env, { NODE_ENV: "test" });
  const children = [];
  function run(args, overrides = {}) {
    return new Promise((res, rej) => {
      const child = spawn(process.execPath, [join(dir, "recover-lock.mjs"), ...args],
        { env: { ...env, ...overrides }, stdio: ["ignore", "pipe", "pipe"] });
      let text = "";
      child.stdout.on("data", d => { text += d; }); child.stderr.on("data", d => { text += d; });
      child.once("error", rej);
      child.once("close", code => {
        let result = null;
        try { result = JSON.parse(text.trim().split("\n").at(-1)); } catch { /* raw text kept */ }
        res({ code, text, result });
      });
    });
  }
  const recover = (extra = []) => run(["--lock", lock, "--reason", "standing authorization: proven quiescent", ...extra]);
  function writeLease(fields = {}) {
    const lease = { version: 2, bootId: "previous-boot-id", token: randomUUID(),
      owner: { pid: 999999, startTime: "1" }, baseFile: lock, resource: "global",
      acquiredAt: Date.now(), heartbeatAt: Date.now(), phase: "running", group: 999999,
      observed: [{ pid: 999999, startTime: "1" }], recoveryRequired: true, ...fields };
    writeFileSync(lock, JSON.stringify(lease), { mode: 0o600 });
    return lease;
  }
  function hold(name = "validation-lock.mjs", lockFile = lock) {
    const fakeDir = join(dir, `fake-${randomUUID()}`);
    mkdirSync(fakeDir);
    writeFileSync(join(fakeDir, name), "setInterval(() => {}, 1000);");
    const child = spawn(process.execPath, [join(fakeDir, name)],
      { env: { ...env, VALIDATION_LOCK_FILE: lockFile }, stdio: "ignore" });
    children.push(child);
    return child;
  }
  const quarantines = () => existsSync(join(dir, "lock-recovery")) ? readdirSync(join(dir, "lock-recovery")) : [];
  t.after(async () => {
    for (const c of children) c.kill("SIGKILL");
    await sleep(50);
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, lock, env, run, recover, writeLease, hold, quarantines };
}

test("previous-boot unfinished lease is moved to quarantine with an audit record", { timeout }, async t => {
  const s = fixture(t);
  const lease = s.writeLease();
  const r = await s.recover();
  assert.equal(r.code, 0, r.text);
  assert.equal(r.result.state, "RECOVERED");
  assert.equal(r.result.proof, "previous-boot");
  assert(!existsSync(s.lock));
  const [q] = s.quarantines();
  const record = JSON.parse(readFileSync(join(s.dir, "lock-recovery", q, "recovery.json"), "utf8"));
  assert.equal(record.lease.token, lease.token);
  assert.match(record.reason, /standing authorization/);
  assert.equal(JSON.parse(readFileSync(join(s.dir, "lock-recovery", q, "lease.json"), "utf8")).token, lease.token);
  assert(!existsSync(`${s.lock}.transition`));
});

test("lock is usable by validation-lock.mjs after recovery", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  assert.equal((await s.recover()).code, 0);
  const result = await new Promise(res => {
    const child = spawn(process.execPath, [join(s.dir, "validation-lock.mjs"), "--", process.execPath, "-e", "0"], {
      env: { ...s.env, VALIDATION_LOCK_FILE: s.lock, VALIDATION_LOCK_WAITERS_DIR: join(s.dir, "waiters"),
        VALIDATION_LOCK_TIMEOUT_MS: "3000", VALIDATION_LOCK_MAX_HOLD_MS: "5000",
        VALIDATION_LOCK_STOP_GRACE_MS: "100", VALIDATION_LOCK_STOP_KILL_MS: "1000" },
      stdio: ["ignore", "pipe", "pipe"] });
    let text = ""; child.stdout.on("data", d => { text += d; }); child.stderr.on("data", d => { text += d; });
    child.once("close", code => res({ code, text }));
  });
  assert.equal(result.code, 0, result.text);
  assert.match(result.text, /FINISHED/);
});

test("previous-boot lease with ownerless transition mutex recovers both", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  mkdirSync(`${s.lock}.transition`, { mode: 0o700 });
  const r = await s.recover();
  assert.equal(r.code, 0, r.text);
  assert(!existsSync(`${s.lock}.transition`));
  assert(existsSync(join(s.dir, "lock-recovery", s.quarantines()[0], "transition")));
});

test("same-boot lease with a live owner is blocked and untouched", { timeout }, async t => {
  const s = fixture(t);
  const owner = s.hold("owner.mjs");
  await sleep(100);
  s.writeLease({ bootId, owner: incarnation(owner.pid), group: null, observed: [] });
  const r = await s.recover();
  assert.equal(r.code, 4, r.text);
  assert.match(r.result.reason, /owner is alive/);
  assert(existsSync(s.lock));
  assert.deepEqual(s.quarantines(), []);
});

test("same-boot lease with a live observed workload is blocked", { timeout }, async t => {
  const s = fixture(t);
  const work = s.hold("work.mjs");
  await sleep(100);
  s.writeLease({ bootId, group: null, observed: [incarnation(work.pid)] });
  const r = await s.recover();
  assert.equal(r.code, 4, r.text);
  assert.match(r.result.reason, /workload process is alive/);
  assert(existsSync(s.lock));
});

test("same-boot lease with dead owner and workload recovers", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease({ bootId, group: null, observed: [] });
  const r = await s.recover();
  assert.equal(r.code, 0, r.text);
  assert.equal(r.result.proof, "same-boot-owner-and-workload-dead");
});

test("same-boot interrupted launch with unknown child is blocked", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease({ bootId, phase: "launching", group: null, observed: [] });
  const r = await s.recover();
  assert.equal(r.code, 4, r.text);
  assert.match(r.result.reason, /interrupted launch/);
});

test("live validation-lock contender on this lock blocks recovery", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  s.hold();
  await sleep(150);
  const r = await s.recover();
  assert.equal(r.code, 4, r.text);
  assert.match(r.result.reason, /may be using this lock/);
  assert(existsSync(s.lock));
});

test("validation-lock process for a different lock does not block", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  s.hold("validation-lock.mjs", join(s.dir, "other-lease"));
  await sleep(150);
  const r = await s.recover();
  assert.equal(r.code, 0, r.text);
});

test("corrupt lease is blocked and untouched", { timeout }, async t => {
  const s = fixture(t);
  writeFileSync(s.lock, "{not json", { mode: 0o600 });
  const r = await s.recover();
  assert.equal(r.code, 4, r.text);
  assert.match(r.result.reason, /corrupt/);
  assert.equal(readFileSync(s.lock, "utf8"), "{not json");
});

test("nested reentry lease blocks core recovery", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  writeFileSync(`${s.lock}.nested-${randomUUID()}`, "{}", { mode: 0o600 });
  const r = await s.recover();
  assert.equal(r.code, 4, r.text);
  assert.match(r.result.reason, /nested/);
  assert(existsSync(s.lock));
});

test("dry run reports without changing anything", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  const r = await s.run(["--lock", s.lock, "--dry-run"]);
  assert.equal(r.code, 0, r.text);
  assert.equal(r.result.state, "WOULD_RECOVER");
  assert(existsSync(s.lock));
  assert.deepEqual(s.quarantines(), []);
});

test("missing reason and production markers are rejected", { timeout }, async t => {
  const s = fixture(t);
  s.writeLease();
  assert.equal((await s.run(["--lock", s.lock])).code, 2);
  assert.equal((await s.run(["--lock", s.lock, "--reason", "standing authorization ok"], { REPLIT_DEPLOYMENT: "1" })).code, 2);
  assert.equal((await s.run(["--lock", s.lock, "--reason", "standing authorization ok"], { NODE_ENV: "production" })).code, 2);
  assert(existsSync(s.lock));
});

test("absent lease reports nothing to recover", { timeout }, async t => {
  const s = fixture(t);
  const r = await s.recover();
  assert.equal(r.code, 0, r.text);
  assert.equal(r.result.state, "NOTHING_TO_RECOVER");
});
