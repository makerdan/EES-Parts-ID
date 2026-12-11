// Whole-lineage regression fixtures, called by validation-runtime-contract.
// All mutations (including crash injection/fixture restoration) are disposable.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";

export async function exerciseAttemptRetention({ fixture, execute, ok, rejected, original, run }) {
  const root = join(fixture, ".local/validation-attempts");
  const command = (args = []) => execute(process.execPath, ["scripts/retain-validation-attempts.mjs", ...args]);
  const report = () => JSON.parse(ok(command()).stdout);
  const path = (id, name) => join(root, id, name);
  const record = (id, name) => JSON.parse(readFileSync(path(id, name), "utf8"));
  const ids = () => readdirSync(root).filter((name) => /^[a-f0-9-]{36}$/.test(name));
  const digestTree = (dir) => {
    const hash = createHash("sha256");
    const visit = (base) => {
      for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        hash.update(entry.name);
        if (entry.isDirectory()) visit(join(base, entry.name));
        else hash.update(readFileSync(join(base, entry.name)));
      }
    };
    visit(dir);
    return hash.digest("hex");
  };
  const initial = digestTree(root);
  const firstReport = report();
  assert.ok(firstReport.eligible.some((item) => item.id === original), "resolved failed + diagnostic + passing lineage is eligible");
  assert.equal(digestTree(root), initial, "default report changes no bytes");
  rejected(command(["--owned-archive", original]), /guarded validation exclusion|owner unavailable|ownership conflicts/);
  assert.equal(digestTree(root), initial, "unguarded archive cannot move evidence");
  const selected = firstReport.eligible.find((item) => item.id === original);
  assert.ok(selected.members.length >= 5, "full ancestry includes original, diagnostics and resume");
  const other = ids().find((id) => !selected.members.includes(id));
  const otherBytes = readFileSync(path(other, "start.json"));
  const edit = (id, file, transform) => {
    const originalBytes = readFileSync(path(id, file));
    const value = JSON.parse(originalBytes);
    transform(value);
    writeFileSync(path(id, file), JSON.stringify(value));
    return () => writeFileSync(path(id, file), originalBytes);
  };
  // Reference from recoverable work prevents archival of the whole target.
  let restore = edit(other, "start.json", (start) => { start.parent = original; });
  assert.ok(!report().eligible.some((item) => item.id === original));
  rejected(command(["--archive", original]), /not archivable/);
  restore();
  const completionPath = join(fixture, ".local/failure-gate/completion-context.json");
  writeFileSync(completionPath, JSON.stringify({ resume: original }), { mode: 0o600 });
  assert.ok(!report().eligible.some((item) => item.id === original), "pending completion reference is preserved");
  rmSync(completionPath);
  for (const mutate of [
    (start) => { start.parent = randomUUID(); },
    (start) => { start.owner.expected.pid = process.pid; },
    (start) => { start.lineage = randomUUID(); },
  ]) {
    restore = edit(original, "start.json", mutate);
    assert.ok(!report().eligible.some((item) => item.id === original), "missing ancestry/unknown identity cannot qualify");
    restore();
  }
  const passing = selected.members.find((id) => record(id, "terminal.json").status === "PASSED");
  const terminal = readFileSync(path(passing, "terminal.json"));
  rmSync(path(passing, "terminal.json"));
  assert.ok(!report().eligible.some((item) => item.id === original), "a recoverable failed lineage remains retained");
  writeFileSync(path(passing, "terminal.json"), terminal, { mode: 0o600 });
  symlinkSync(path(original, "start.json"), path(original, "untrusted-link"));
  assert.ok(!report().eligible.some((item) => item.id === original), "symlink entries are never archived");
  rmSync(path(original, "untrusted-link"));
  writeFileSync(path(original, "unknown.pending"), "", { mode: 0o600 });
  rejected(command(), /publication is incomplete/);
  rmSync(path(original, "unknown.pending"));
  assert.equal(digestTree(root), initial, "all eligibility denials preserve recoverable history byte-for-byte");

  // Fill the actual 256-reservation boundary with intact but incomplete history.
  const reservations = [];
  const start = record(original, "start.json");
  while (ids().length < 256) {
    const id = randomUUID();
    mkdirSync(join(root, id), { mode: 0o700 });
    writeFileSync(path(id, "start.json"), JSON.stringify({ ...start, id, lineage: id, parent: null }), { mode: 0o600 });
    reservations.push(id);
  }
  assert.equal(report().reserved, 256);
  rejected(run(), /retention capacity reached/);
  const recoverableBytes = new Map(ids().filter((id) => !selected.members.includes(id))
    .map((id) => [id, digestTree(join(root, id))]));
  // Real full tiers have manifests larger than an individual worker record.
  // Preserve the small default record bound while exercising the archive-only
  // larger bound and round-trip accounting for prefix directories/metadata.
  for (let index = 0; index < 320; index++) {
    writeFileSync(path(original, `retained-output-${index}.txt`), `private fixture output ${index}`, { mode: 0o600 });
  }

  // Fault the real archival operation immediately after a move, and at
  // publication. No success, new reservation or completion may leak through.
  const faultScript = join(fixture, ".local/archive-fault.mjs");
  writeFileSync(faultScript, `
    import * as fs from "node:fs";
    import {syncBuiltinESMExports} from "node:module";
    const mutable = (await import("node:module")).createRequire(import.meta.url)("node:fs");
    const rename = fs.renameSync;
    const open = fs.openSync;
    const mode = process.argv[3];
    mutable.openSync = (path, ...args) => {
      if (mode === "commit" && String(path).endsWith("complete.json.pending")) throw new Error("injected archive interruption");
      return open(path, ...args);
    };
    mutable.renameSync = (from, to) => {
      if (mode === "publication" && String(from).endsWith("archive.pending")) throw new Error("injected archive interruption");
      rename(from, to);
      if (mode === "move" && String(to).includes("archive.pending/attempts/")) throw new Error("injected archive interruption");
    };
    syncBuiltinESMExports();
    const {archiveAttemptLineage} = await import("../scripts/lib/attempt-retention.mjs");
    archiveAttemptLineage(process.argv[2]);
  `, { mode: 0o600 });
  const pending = join(root, "archive.pending");
  for (const mode of ["move", "publication", "commit"]) {
    const result = execute(process.execPath, ["scripts/serial-lock.mjs", "--resource", "validation", "--",
      process.execPath, faultScript, original, mode]);
    rejected(result, /injected archive interruption/);
    const partial = existsSync(pending) ? pending : join(root, "archive", original);
    assert.ok(existsSync(partial));
    rejected(command(), /archival is incomplete or uncertain/);
    rejected(run(), /archival is incomplete or uncertain/);
    rejected(command(["show", original]), /ENOENT|commit|uncertain/);
    for (const [id, digest] of recoverableBytes) assert.equal(digestTree(join(root, id)), digest);
    // Fixture reset only: production deliberately has no automatic rollback
    // or resume for an uncertain archival transaction.
    for (const id of readdirSync(join(partial, "attempts"))) renameSync(join(partial, "attempts", id), join(root, id));
    rmSync(partial, { recursive: true });
    assert.equal(report().reserved, 256, "partial archival never grants capacity");
  }
  const archived = ok(command(["--archive", original]));
  assert.match(archived.stdout, /"completionEvidence":false/);
  const after = report();
  assert.equal(after.reserved, 256 - selected.members.length, "only whole committed lineage frees reservations");
  const archive = JSON.parse(ok(command(["show", original])).stdout);
  assert.ok(readFileSync(join(archive.path, "manifest.json")).length > 65_536,
    "large full-tier archive manifests remain retrievable without relaxing worker record defaults");
  assert.equal(archive.resumeSupported, false);
  assert.deepEqual(archive.members, selected.members);
  assert.ok(archive.inventory.some((entry) => entry.path.startsWith("proofs/")));
  assert.ok(archive.inventory.some((entry) => entry.path.endsWith(".output.json")));
  assert.deepEqual(readFileSync(join(archive.path, "attempts", passing, "terminal.json")), terminal);
  for (const file of archive.inventory) {
    if (file.path.startsWith("proofs/")) {
      assert.deepEqual(readFileSync(join(archive.path, file.path)), readFileSync(file.source), "original proof remains byte-identical");
    }
  }
  for (const [id, digest] of recoverableBytes) assert.equal(digestTree(join(root, id)), digest);
  assert.deepEqual(readFileSync(path(other, "start.json")), otherBytes);
  rejected(run(["--resume", original]), /ENOENT|archived/);
  // Hash validation detects partial/lost archive storage; it never reconstructs.
  const evidence = join(archive.path, archive.inventory[0].path);
  const originalEvidence = readFileSync(evidence);
  writeFileSync(evidence, "corrupt");
  rejected(command(["show", original]), /missing or conflicting/);
  writeFileSync(evidence, originalEvidence);
  ok(command(["show", original]));
  // Recording works again only after a complete archive (workload still fails).
  rejected(run(), /FAILED at step "env-check"/);
  assert.equal(report().reserved, after.reserved + 1);
  for (const id of reservations) rmSync(join(root, id), { recursive: true });
  console.log("PASS attempt retention: 256 boundary, whole-lineage archive, read-only retrieval, referenced-history preservation, interrupted publication blocks capacity");
}
