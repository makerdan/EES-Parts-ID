// Private cooperative evidence, not an authorization service. No historical log
// can be imported here. All writes are exclusive and synced before publication.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, readdirSync, readlinkSync, realpathSync, unlinkSync, writeFileSync,
} from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { finalizedProof, proofDirectory, readPrivateJson, syncDirectory, workerTerminated } from "./worker-proof.mjs";
import fileEvidence from "./validation-files.cjs";

export const REUSABLE_STEPS = new Map([
  ["audio-playback-worklet-contract", "node scripts/test/audio-playback-worklet-contract.test.mjs"],
  ["api-fixture-ownership-contract", "node scripts/test/api-fixture-ownership-contract.test.mjs"],
]);
export const ATTEMPT_ROOT = resolve(".local/validation-attempts");
const UUID = /^[a-f0-9-]{36}$/;
const hash = (value) => createHash("sha256").update(value).digest("hex");

function privateDirectory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const st = lstatSync(path);
  if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) {
    throw new Error("attempt storage must be a private directory");
  }
}

export function publishEvidence(path, value, maxBytes = 60_000) {
  const bytes = JSON.stringify(value);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 4 * 1024 * 1024 ||
      Buffer.byteLength(bytes) > maxBytes) throw new Error("attempt evidence exceeds bounded record size");
  const pending = `${path}.pending`;
  const pendingFd = openSync(pending, "wx", 0o600);
  try { fsyncSync(pendingFd); } finally { closeSync(pendingFd); }
  syncDirectory(resolve(path, ".."));
  try {
    const fd = openSync(path, "wx", 0o600);
    try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
    syncDirectory(resolve(path, ".."));
    unlinkSync(pending);
    syncDirectory(resolve(path, ".."));
  } catch (error) {
    // Keep interruption/publication uncertainty explicit. A readable candidate
    // left by a failed fsync is not a committed successful checkpoint.
    try {
      if (!existsSync(pending)) {
        const fd = openSync(pending, "wx", 0o600);
        try { fsyncSync(fd); } finally { closeSync(fd); }
        syncDirectory(resolve(path, ".."));
      }
    } catch {
      try { unlinkSync(path); } catch { /* unreadable storage remains ineligible */ }
    }
    throw error;
  }
}

function directory(id) {
  if (!UUID.test(id ?? "")) throw new Error("invalid recorded attempt ID");
  return join(ATTEMPT_ROOT, id);
}

export function assertAttemptStorageReady() {
  let pending = false;
  try { lstatSync(join(ATTEMPT_ROOT, "archive.pending")); pending = true; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (pending) {
    throw new Error("attempt archival is incomplete or uncertain; preserve all evidence");
  }
  const archives = join(ATTEMPT_ROOT, "archive");
  if (!existsSync(archives)) return;
  const root = lstatSync(archives);
  if (!root.isDirectory() || root.uid !== process.getuid() || (root.mode & 0o077)) {
    throw new Error("unsafe attempt archive storage");
  }
  const ids = readdirSync(archives);
  if (ids.length > 4096) throw new Error("archive inventory bound exceeded");
  for (const id of ids) {
    const path = join(archives, id);
    const st = lstatSync(path);
    if (!UUID.test(id) || !st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077) ||
        readdirSync(path).some((name) => name.endsWith(".pending"))) {
      throw new Error("attempt archival is incomplete or uncertain");
    }
    try {
      const complete = readPrivateJson(join(path, "complete.json"));
      const manifest = readPrivateJson(join(path, "manifest.json"), 4 * 1024 * 1024);
      if (complete.lineage !== id || complete.manifestHash !== hash(JSON.stringify(manifest))) {
        throw new Error("conflicting archival commit");
      }
    } catch {
      throw new Error("attempt archival is incomplete or uncertain");
    }
  }
}

export function readAttempt(id) {
  assertAttemptStorageReady();
  const path = directory(id);
  if (readdirSync(path).some((name) => name.endsWith(".pending"))) {
    throw new Error("attempt publication is incomplete or uncertain");
  }
  const start = readPrivateJson(join(path, "start.json"));
  if (start.version !== 1 || start.id !== id || !["full", "diagnostic"].includes(start.mode) ||
      !UUID.test(start.lineage ?? "") || (start.parent !== null && !UUID.test(start.parent ?? "")) ||
      !/^[a-f0-9]{64}$/.test(start.applicability ?? "") ||
      !UUID.test(start.task?.id ?? "") || !Number.isSafeInteger(start.task?.revision) ||
      !Number.isSafeInteger(start.coordinator?.pid) || !/^\d+$/.test(start.coordinator?.ticks ?? "") ||
      typeof start.owner?.state !== "string" || !Number.isSafeInteger(start.owner?.expected?.pid) ||
      !/^\d+$/.test(start.owner?.expected?.startTicks ?? "") ||
      typeof start.owner?.expected?.leaseFile !== "string" || typeof start.owner?.expected?.leaseToken !== "string" ||
      !Array.isArray(start.steps) || !start.steps.length ||
      start.steps.some((step) => !Array.isArray(step) || step.length !== 2 ||
        step.some((part) => typeof part !== "string" || !part)) ||
      new Set(start.steps.map(([name]) => name)).size !== start.steps.length) {
    throw new Error("invalid attempt record");
  }
  const terminalPath = join(path, "terminal.json");
  const terminal = existsSync(terminalPath) ? readPrivateJson(terminalPath) : null;
  if (terminal && (terminal.id !== id || !["PASSED", "FAILED"].includes(terminal.status))) {
    throw new Error("invalid terminal evidence");
  }
  const results = start.steps.map(([name], index) => {
    const intentPath = join(path, `step-${index}.json`);
    const resultPath = join(path, `result-${index}.json`);
    const result = existsSync(resultPath) ? readPrivateJson(resultPath) : null;
    if (result && (!["executed", "reused"].includes(result.kind) ||
        !Number.isSafeInteger(result.code) || result.code < 0 || result.code > 255)) {
      throw new Error("invalid full-step evidence");
    }
    return {
      name, intent: existsSync(intentPath) ? readPrivateJson(intentPath) : null,
      result,
      pointer: join(path, `worker-${index}`),
    };
  });
  return { path, start, terminal, results };
}

function proofAt(path, expected) {
  const proof = finalizedProof(path, expected);
  if (!proof || !workerTerminated(proof.pid, proof.startTicks)) {
    throw new Error("owned work has missing, corrupt, live or unfinalized cleanup proof");
  }
  return proof;
}

function stepProof(attempt, entry) {
  if (!entry.intent || entry.intent.name !== entry.name ||
      !UUID.test(entry.intent.token ?? "") || entry.intent.applicability !== attempt.start.applicability) {
    throw new Error("missing or conflicting dispatch evidence");
  }
  const binding = readPrivateJson(`${entry.pointer}.binding.json`);
  if (binding.token !== entry.intent?.token || binding.coordinatorPid !== attempt.start.coordinator.pid ||
      readFileSync(entry.pointer, "utf8") !== binding.state) {
    throw new Error("step ownership binding is missing or conflicting");
  }
  const expected = { pid: binding.pid, startTicks: binding.startTicks, ownerPid: binding.ownerPid,
    ownerStartTicks: binding.ownerStartTicks, leaseFile: null, leaseToken: null };
  const proof = proofAt(binding.state, expected);
  if (entry.result && (entry.result.code !== proof.code ||
      JSON.stringify(entry.result.worker) !== JSON.stringify(expected))) {
    throw new Error("step result conflicts with finalized worker identity");
  }
  if (entry.result && entry.result.outputHash !== hash(readFileSync(`${entry.pointer}.output.json`))) {
    throw new Error("step output evidence is unavailable or conflicting");
  }
  if (entry.result) readPrivateJson(`${entry.pointer}.output.json`);
  return { proof, expected };
}

export function assertAttemptStopped(attempt) {
  const { owner } = attempt.start;
  proofAt(owner.state, owner.expected);
  for (const entry of attempt.results) {
    if (entry.result?.kind === "reused") {
      if (entry.intent) throw new Error("reused evidence conflicts with a dispatch intent");
      continue;
    }
    if (!entry.intent) {
      if (entry.result) throw new Error("successful result is missing dispatch evidence");
      continue;
    }
    // Intent published before dispatch: even a missing pointer is uncertain.
    stepProof(attempt, entry);
  }
}

function allAttempts() {
  assertAttemptStorageReady();
  if (!existsSync(ATTEMPT_ROOT)) return [];
  const ids = readdirSync(ATTEMPT_ROOT).filter((id) => UUID.test(id));
  if (ids.length > 256) throw new Error("attempt retention capacity reached; preserve referenced evidence");
  return ids.map(readAttempt);
}

export function assertNoActiveTaskAttempt(id) {
  assertAttemptStorageReady();
  if (!existsSync(ATTEMPT_ROOT)) return;
  const ids = readdirSync(ATTEMPT_ROOT).filter((name) => UUID.test(name));
  if (ids.length > 256) throw new Error("attempt retention capacity reached");
  for (const attemptId of ids) {
    // Check ownership independently of corrupt per-file/result checkpoints:
    // those invalidate reuse, not an otherwise safe fresh full rerun.
    const start = readPrivateJson(join(directory(attemptId), "start.json"));
    if (start.task?.id !== id) continue;
    // Refuse a known live duplicate before queueing. Absent supervisors do NOT
    // establish cleanup: the existing serial lease still blocks all dispatch
    // until positive finalization or the separately authorized recovery route.
    const expected = start.owner?.expected;
    if (!Number.isSafeInteger(expected?.pid) || !/^\d+$/.test(expected?.startTicks ?? "")) {
      throw new Error("same-task supervisor identity is unavailable");
    }
    // A PID/start-tick pair can repeat after reboot. This only establishes
    // owner death; the independent serial lease still requires cleanup proof.
    const previousBoot = typeof expected.bootId === "string" && expected.bootId.length > 0 &&
      expected.bootId !== readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    if (!previousBoot && !workerTerminated(expected.pid, expected.startTicks)) {
      throw new Error("same-task supervisor is live or unreadable");
    }
  }
}

export function assertDiagnosticBudget(attempts, parentId, stepName) {
  if (attempts.filter((a) => a.start.mode === "diagnostic" &&
      a.start.parent === parentId && a.start.selection.step === stepName).length >= 3) {
    throw new Error("three diagnostic retries already reserved for this original failed step");
  }
}

export function resolveDiagnosticStep(steps, selection, parsePartsIdSelection) {
  const { step, file, fullName } = selection;
  const registered = steps.find(([name]) => name === step);
  if (!registered) throw new Error("unknown registered retry step");
  if (!file && !fullName) return registered;
  if (step !== "test") throw new Error("individual-test selection is supported only for Parts ID in test");
  parsePartsIdSelection(["--retry-test-file", file, "--retry-test-name", fullName]);
  const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'";
  return [step, "node scripts/serial-lock.mjs --resource shared-test-results --priority 2 -- " +
    "pnpm --filter @workspace/parts-id run test -- --retry-test-file " + quote(file) +
    " --retry-test-name " + quote(fullName)];
}

export function inspectRecovery(parentId, lock, steps, applicability, mode, stepName) {
  const parent = readAttempt(parentId);
  if (parent.start.mode !== "full") throw new Error("diagnostics cannot supply resume or completion evidence");
  if (!lock.id || parent.start.task.id !== lock.id ||
      parent.start.task.revision !== lock.revision || parent.start.task.tier !== lock.tier ||
      JSON.stringify(parent.start.task.contracts) !== JSON.stringify(lock.contracts) ||
      JSON.stringify(parent.start.steps) !== JSON.stringify(steps)) {
    throw new Error("task, revision, contracts or bound workload changed; start a fresh full tier");
  }
  const attempts = allAttempts();
  const lineage = attempts.filter((a) => a.start.lineage === parent.start.lineage);
  // Missing ancestors, including pruned records, never become trusted history.
  for (const item of lineage) {
    if (item.start.parent && !attempts.some((a) => a.start.id === item.start.parent)) {
      throw new Error("lineage evidence is missing; start a fresh full tier");
    }
    assertAttemptStopped(item);
    if (item.start.mode === "full" && item.terminal?.status === "PASSED") {
      throw new Error("passing lineage cannot be reopened; use supported amendment/recovery");
    }
  }
  if (mode === "full" && parent.start.applicability !== applicability) {
    throw new Error("source/configuration/environment/toolchain changed; start a fresh full tier");
  }
  if (mode === "diagnostic") {
    const failed = parent.results.find((entry) =>
      entry.name === stepName && entry.result?.kind === "executed" && entry.result.code !== 0);
    if (!failed) throw new Error("retry requires a recorded failed registered step");
    assertDiagnosticBudget(lineage, parentId, stepName);
  }
  if (mode === "full") {
    // A corrupt file checkpoint invalidates the whole reuse candidate, not
    // merely whichever allowlisted file happens to be visited first.
    for (const ancestor of lineage) {
      for (const [index, entry] of ancestor.results.entries()) {
        if (entry.result?.kind !== "executed" || entry.result.code !== 0 || !entry.result.files) continue;
        try {
          const actual = fileEvidence.summary(join(ancestor.path, `files-${index}`), ancestor.start.applicability);
          if (JSON.stringify(actual) !== JSON.stringify(entry.result.files)) parent.reuseDisabled = true;
        } catch { parent.reuseDisabled = true; }
      }
    }
  }
  return parent;
}

/** Diagnostic source identities only; never persists source or environment values. */
export function captureValidationSourceInputs() {
  const opts = { timeout: 10_000, maxBuffer: 128 * 1024 * 1024 };
  const inventory = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], opts)
    .toString().split("\0").filter(Boolean);
  if (inventory.length > 30_000) throw new Error("source inventory exceeds fingerprint bound");
  let size = 0;
  const files = new Map();
  for (const path of [...new Set(inventory)].sort()) {
    if (!existsSync(path)) { files.set(path, { missing: true }); continue; }
    const stat = lstatSync(path);
    if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error("unsupported source inventory entry");
    size += stat.isFile() ? stat.size : 0;
    if (size > 128 * 1024 * 1024) throw new Error("source bytes exceed fingerprint bound");
    files.set(path, { mode: stat.mode, hash: hash(stat.isSymbolicLink() ? readlinkSync(path) : readFileSync(path)) });
  }
  return { head: execFileSync("git", ["rev-parse", "HEAD"], opts).toString().trim(), files };
}

export function describeValidationSourceChanges(before, after) {
  const changes = [];
  if (before.head !== after.head) changes.push({ path: "HEAD", change: "revision" });
  for (const path of [...new Set([...before.files.keys(), ...after.files.keys()])].sort()) {
    const old = before.files.get(path);
    const next = after.files.get(path);
    if (JSON.stringify(old) === JSON.stringify(next)) continue;
    const change = !old ? "added" : !next ? "removed" :
      old.missing !== next.missing ? "presence" :
      old.hash !== next.hash ? "content" : "mode";
    changes.push({ path, change });
  }
  return changes;
}

export function currentApplicability(lock, steps) {
  const opts = { timeout: 10_000, maxBuffer: 128 * 1024 * 1024 };
  const digest = createHash("sha256");
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], opts)
    .toString().split("\0").filter(Boolean);
  if (files.length > 30_000) throw new Error("source inventory exceeds fingerprint bound");
  let size = 0;
  for (const file of [...new Set(files)].sort()) {
    digest.update(file).update("\0");
    if (!existsSync(file)) { digest.update("missing"); continue; }
    const st = lstatSync(file);
    digest.update(String(st.mode));
    if (st.isSymbolicLink()) digest.update(readlinkSync(file));
    else if (st.isFile()) {
      size += st.size;
      if (size > 128 * 1024 * 1024) throw new Error("source bytes exceed fingerprint bound");
      digest.update(readFileSync(file));
    } else throw new Error("unsupported source inventory entry");
  }
  digest.update(execFileSync("git", ["rev-parse", "HEAD"], opts));
  for (const file of ["node_modules/.modules.yaml", "node_modules/.pnpm/lock.yaml"]) {
    if (!existsSync(file)) throw new Error("installed dependency identity unavailable");
    digest.update(readFileSync(file));
  }
  // Reused steps use only Node builtins and source files, no installed packages,
  // network, database or generated prerequisite. Hash actual interpreter bytes.
  digest.update(readFileSync(realpathSync(process.execPath)));
  for (const tool of ["node", "bash", "python3", "git", "flock"]) {
    const executable = process.env.PATH?.split(delimiter).map((path) => join(path, tool))
      .find((path) => existsSync(path) && lstatSync(realpathSync(path)).isFile());
    if (!executable) throw new Error("relevant executable identity unavailable");
    digest.update(realpathSync(executable)).update(readFileSync(realpathSync(executable)));
    digest.update(execFileSync(executable, [tool === "flock" ? "--help" : "--version"], opts));
  }
  digest.update(readFileSync("/proc/sys/kernel/random/boot_id"));
  digest.update(realpathSync("."));
  digest.update(JSON.stringify({ node: process.versions, platform: process.platform, arch: process.arch,
    task: [lock.id, lock.revision, lock.tier, lock.contracts], steps }));
  const ignored = /^(?:TASK_|SERIAL_LOCK_|OWNED_|npm_|PNPM_|INIT_CWD$|SHLVL$|_$|VALIDATION_(?:FILE_.*|SETUP_REPORT_FILE|STEP_TOKEN|RESUME_ATTEMPT)$)/;
  // Salted hashes only; never persist raw environment values (including secrets).
  const salt = readPrivateJson(join(ATTEMPT_ROOT, "identity.json")).salt;
  const environment = Object.entries(process.env).filter(([key]) => !ignored.test(key)).sort();
  digest.update(hash(salt + JSON.stringify(environment)));
  return digest.digest("hex");
}

export function prepareAttemptStorage() {
  assertAttemptStorageReady();
  privateDirectory(ATTEMPT_ROOT);
  const identity = join(ATTEMPT_ROOT, "identity.json");
  if (!existsSync(identity)) publishEvidence(identity, { salt: randomUUID() });
}

export function beginAttempt(lock, steps, applicability, parent, selection) {
  assertAttemptStorageReady();
  if (readdirSync(ATTEMPT_ROOT).filter((name) => UUID.test(name)).length >= 256) {
    throw new Error("attempt retention capacity reached; preserve referenced evidence");
  }
  const ownerFile = process.env.OWNED_WORKER_LEASE;
  const ownerToken = process.env.OWNED_WORKER_TOKEN;
  if (!ownerFile || !ownerToken || !process.env.SERIAL_LOCK_HELD_RESOURCES?.split(",").includes("validation")) {
    throw new Error("recorded attempts require the existing guarded validation dispatch");
  }
  const ownerState = join(proofDirectory(ownerFile, ownerToken), "state.json");
  const state = readPrivateJson(ownerState);
  if (!["registered", "running"].includes(state.phase) || state.leaseFile !== ownerFile || state.leaseToken !== ownerToken) {
    throw new Error("validation owner identity is unavailable");
  }
  const id = randomUUID();
  privateDirectory(directory(id));
  syncDirectory(ATTEMPT_ROOT);
  const raw = readFileSync(`/proc/${process.pid}/stat`, "utf8");
  const ticks = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
  const start = {
    version: 1, id, lineage: parent?.start.lineage ?? id, parent: parent?.start.id ?? null,
    mode: selection ? "diagnostic" : "full", selection: selection ?? null,
    task: { id: lock.id, revision: lock.revision, tier: lock.tier, contracts: lock.contracts },
    applicability, steps, coordinator: { pid: process.pid, ticks },
    owner: { state: ownerState, expected: { pid: state.pid, startTicks: state.startTicks,
      bootId: state.bootId,
      leaseFile: ownerFile, leaseToken: ownerToken } },
    createdAt: new Date().toISOString(),
  };
  publishEvidence(join(directory(id), "start.json"), start);
  return readAttempt(id);
}

// Retention inspects the same authentic proof/output boundary as reuse.
export function assertArchivableAttempt(attempt) {
  assertAttemptStopped(attempt);
  if (!attempt.terminal || attempt.terminal.applicability !== attempt.start.applicability) {
    throw new Error("attempt has incomplete terminal evidence");
  }
  for (const [index, entry] of attempt.results.entries()) {
    if (entry.intent && !entry.result) throw new Error("dispatched result is incomplete");
    if (entry.result?.kind === "executed") {
      if (entry.result.applicability !== attempt.start.applicability) {
        throw new Error("result applicability conflicts");
      }
      stepProof(attempt, entry);
      if (entry.result.files) {
        const actual = fileEvidence.summary(join(attempt.path, `files-${index}`), attempt.start.applicability);
        if (JSON.stringify(actual) !== JSON.stringify(entry.result.files)) {
          throw new Error("incomplete file evidence");
        }
      }
    } else if (entry.result?.kind === "reused") {
      const origin = readAttempt(entry.result.from);
      if (origin.start.lineage !== attempt.start.lineage ||
          JSON.stringify(origin.start.task) !== JSON.stringify(attempt.start.task) ||
          JSON.stringify(origin.start.steps) !== JSON.stringify(attempt.start.steps) ||
          !verifyReusable(origin, index, attempt.start.applicability)) {
        throw new Error("reused provenance conflicts");
      }
    }
  }
  if (attempt.terminal.status === "PASSED" &&
      (attempt.start.mode !== "full" || attempt.results.some(({ result }) => !result || result.code !== 0))) {
    throw new Error("passing terminal has missing coverage");
  }
  if (attempt.terminal.status === "FAILED" && attempt.start.mode === "full" &&
      !attempt.results.some(({ result }) => result?.code > 0)) {
    throw new Error("failed terminal has incomplete evidence");
  }
}

export function verifyReusable(parent, index, applicability, seen = new Set()) {
  if (parent.reuseDisabled) return null;
  if (seen.has(parent.start.id)) throw new Error("cyclic checkpoint provenance");
  seen.add(parent.start.id);
  if (parent.start.applicability !== applicability) return null;
  const entry = parent.results[index];
  if (!entry?.result || entry.result.code !== 0 ||
      REUSABLE_STEPS.get(entry.name) !== parent.start.steps[index][1]) return null;
  if (parent.start.mode !== "full" || parent.start.applicability !== applicability) {
    throw new Error("checkpoint applicability differs");
  }
  if (entry.result.kind === "reused") {
    const origin = readAttempt(entry.result.from);
    if (origin.start.lineage !== parent.start.lineage ||
        JSON.stringify(origin.start.task) !== JSON.stringify(parent.start.task) ||
        JSON.stringify(origin.start.steps) !== JSON.stringify(parent.start.steps)) {
      throw new Error("checkpoint ancestry conflicts with bound attempt");
    }
    assertAttemptStopped(origin);
    return verifyReusable(origin, index, applicability, seen);
  }
  if (entry.result.kind !== "executed" || entry.result.applicability !== applicability) {
    throw new Error("incomplete checkpoint result");
  }
  stepProof(parent, entry);
  assertAttemptStopped(parent);
  // Old checkpoints without complete-file evidence are not upgraded in place.
  if (!entry.result.files) return null;
  try {
    const actual = fileEvidence.summary(join(parent.path, `files-${index}`), applicability);
    if (JSON.stringify(actual) !== JSON.stringify(entry.result.files)) return null;
  } catch { return null; } // Safe full-group rerun after confirmed ownership.
  return { from: parent.start.id, code: 0, kind: "reused", files: entry.result.files,
    reason: "verified stateless complete-file checkpoint" };
}

export function finishStep(attempt, index, code, applicability) {
  const current = readAttempt(attempt.start.id);
  const { proof, expected: worker } = stepProof(current, current.results[index]);
  if (proof.code !== code) {
    throw new Error("step result lacks matching finalized ownership evidence");
  }
  let files = null;
  const [name, command] = attempt.start.steps[index];
  const knownEntrypoint = {
    "validation-parser-tests": "scripts/test/validation-parsers.test.ts",
    "static-validation-boundaries": "scripts/test/static-validation-boundaries.test.mjs",
    "serve-proxy-smoke": "artifacts/parts-id/scripts/test-serve-proxy.mjs",
    "port-authority-contract": "scripts/test-port-authority.mjs",
  }[name];
  const single = knownEntrypoint ? [command, knownEntrypoint] :
    /^node (scripts\/test\/[A-Za-z0-9/_.-]+\.mjs)$/.exec(command);
  const directory = join(attempt.path, `files-${index}`);
  if (single) {
    const old = { ...process.env };
    try {
      Object.assign(process.env, { VALIDATION_FILE_DIRECTORY: directory,
        VALIDATION_FILE_FINGERPRINT: applicability, VALIDATION_FILE_GROUP: name });
      fileEvidence.record(single[1], code === 0 ? "passed" : "incomplete");
      fileEvidence.complete([single[1]], code === 0);
    } finally {
      for (const key of ["VALIDATION_FILE_DIRECTORY", "VALIDATION_FILE_FINGERPRINT", "VALIDATION_FILE_GROUP"]) {
        if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key];
      }
    }
  }
  const producesFrameworkFiles = ["spec-check-tests", "protected-map-authorization",
    "api-server-coverage", "protected-map-concurrency"].includes(name);
  if (code === 0 && (single || producesFrameworkFiles || (name === "test" && command.includes("pnpm test")))) {
    files = fileEvidence.summary(directory, applicability);
  }
  publishEvidence(join(attempt.path, `result-${index}.json`), {
    kind: "executed", code, applicability, worker,
    files,
    outputHash: hash(readFileSync(`${current.results[index].pointer}.output.json`)),
  });
}

export function finishAttempt(attempt, status, applicability) {
  const current = readAttempt(attempt.start.id);
  if (status === "PASSED" && applicability !== attempt.start.applicability) throw new Error("final inputs changed; full tier must restart");
  if (status === "PASSED" && (current.start.mode !== "full" ||
      current.results.some(({ result }) => !result || result.code !== 0))) {
    throw new Error("diagnostic or missing step evidence cannot satisfy full-tier completion");
  }
  let reusedFiles = 0;
  let rerunFiles = 0;
  for (const [index, entry] of current.results.entries()) {
    if (entry.result?.kind === "reused") {
      const origin = readAttempt(entry.result.from);
      assertAttemptStopped(origin);
      const verified = verifyReusable(origin, index, applicability);
      if (!verified) throw new Error("required reused coverage unavailable");
      reusedFiles += verified.files.files;
    } else if (entry.result) {
      stepProof(current, entry);
      if (status === "PASSED" && entry.result.files) {
        const actual = fileEvidence.summary(join(attempt.path, `files-${index}`), applicability);
        if (JSON.stringify(actual) !== JSON.stringify(entry.result.files)) throw new Error("complete file coverage changed");
        rerunFiles += actual.files;
      }
    }
  }
  publishEvidence(join(attempt.path, "terminal.json"), {
    id: attempt.start.id, status, applicability, finishedAt: new Date().toISOString(),
    fileCounts: { reused: reusedFiles, rerun: rerunFiles },
    ...(current.start.mode === "diagnostic" ? {
      observation: current.results.find((entry) => entry.name === current.start.selection.step)?.result?.code === 0
        ? "successful-diagnostic" : "failed-diagnostic", completionEligible: false,
    } : {}),
  });
  console.log(`[run-tier] complete-file report: reused=${reusedFiles} rerun=${rerunFiles}`);
}
