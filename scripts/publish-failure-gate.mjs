#!/usr/bin/env node
/**
 * Rebuild or verify the tracked Failure Gate distribution.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const DISTRIBUTION_FILES = [
  "docs/validation/failure-gate-package-selection.json",
  "docs/validation/failure-gate-package-reconciliation.md",
  "docs/validation/standard-completion-selection-repair.md",
  "scripts/reconcile-failure-gate-package.mjs",
  ...["SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
    "references/resumable-validation.md", "README.md", "REVISION-NOTES.md",
    "PACKAGE-MANIFEST.json"].map((file) =>
    `.agents/history/failure-gate/a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93/${file}`),
  "docs/validation/admission-contracts.json",
  "scripts/task-admission.mjs",
  "scripts/lib/task-admission.mjs",
  "scripts/test/task-admission.test.mjs",
  "scripts/test/task-admission-history.test.mjs",
  "scripts/test/helpers/completion-handoff-ordering.mjs",
  "scripts/test/helpers/gate-owner-identity.mjs",
  "scripts/test/fixtures/canonical-skill-bundle-manifest.json",
  ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
  ".agents/skills/failure-gate-unified/README.md",
  ".agents/skills/failure-gate-unified/REVISION-NOTES.md",
  ...["SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
    "references/resumable-validation.md", "README.md", "REVISION-NOTES.md",
    "PACKAGE-MANIFEST.json"].map((file) =>
    `.agents/history/failure-gate/3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a/${file}`),
  ...["SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
    "references/resumable-validation.md", "README.md", "REVISION-NOTES.md",
    "PACKAGE-MANIFEST.json"].map((file) =>
    `.agents/history/failure-gate/aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d/${file}`),
  ...["SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
    "references/resumable-validation.md", "README.md", "REVISION-NOTES.md",
    "PACKAGE-MANIFEST.json"].map((file) =>
    `.agents/history/failure-gate/a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93/${file}`),
  ...["SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
    "README.md", "REVISION-NOTES.md", "PACKAGE-MANIFEST.json"].map((file) =>
    `.agents/history/failure-gate/cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135/${file}`),
  ".agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/SKILL.md",
  ".agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/references/gate-maintenance.md",
  ".agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/references/planning-and-publication.md",
  ".agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/PACKAGE-MANIFEST.json",
  ".agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/README.md",
  ".agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/REVISION-NOTES.md",
  ".agents/history/failure-gate/018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687/SKILL.md",
  ".agents/history/failure-gate/018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687/references/gate-maintenance.md",
  ".agents/history/failure-gate/018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687/references/planning-and-publication.md",
  ".agents/history/failure-gate/018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687/PACKAGE-MANIFEST.json",
  ".agents/history/failure-gate/018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687/README.md",
  ".agents/history/failure-gate/018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687/REVISION-NOTES.md",
  ".agents/skills/failure-gate-unified/references/gate-maintenance.md",
  ".agents/skills/failure-gate-unified/references/planning-and-publication.md",
  ".agents/skills/failure-gate-unified/references/resumable-validation.md",
  ".agents/skills/failure-gate-unified/SKILL.md",
  ".agents/skills/regression-guard/SKILL.md",
  ".agents/skills/regression-guard/reference/enforcement-contract.md",
  ".agents/skills/regression-guard/reference/delivery-handoff.md",
  "docs/validation/task-admission.md",
  "docs/validation/resumable-validation-adoption.md",
  "docs/validation/stale-lease-recovery.md",
  "docs/validation/owner-authorized-lock-recovery.md",
  "docs/validation/same-boot-recovery-maintenance.md",
  "docs/validation/failure-baseline.json",
  "docs/validation/failure-baseline.md",
  "scripts/check-failure-gate.mjs",
  "scripts/check-regression-guard.mjs",
  "scripts/lib/failure-baseline.mjs",
  "scripts/lib/tier-lock-check.mjs",
  "scripts/lib/disposable-postgres.mjs",
  "scripts/maintain-validation-baseline.mjs",
  "scripts/new-plan.mjs",
  "scripts/new-task-plan.mjs",
  "scripts/publish-failure-gate.mjs",
  "scripts/run-locked-tier.mjs",
  "scripts/run-tier.mjs",
  "scripts/owned-worker.py",
  "scripts/owned-command.mjs",
  "scripts/test-all.sh",
  "scripts/test/ci-validation-parity-contract.test.mjs",
  "scripts/test/nested-finalization-fixtures.mjs",
  "scripts/test/same-boot-recovery.test.mjs",
  "scripts/test-port-authority.mjs",
  "scripts/test/worker-finalization-fixtures.mjs",
  "scripts/test/fixture-proof-lifetime.mjs",
  "scripts/test/cleanup-gap-fixtures.mjs",
  "scripts/test/lease-recovery-fixtures.mjs",
  "scripts/test/proof-retention-fixtures.mjs",
  "scripts/test/owner-recovery-fixtures.mjs",
  "scripts/lib/owned-worker.mjs",
  "scripts/lib/worker-proof.mjs",
  "scripts/lib/lease-recovery.mjs",
  "scripts/lib/recovery-evidence.mjs",
  "scripts/lib/proof-retention.mjs",
  "scripts/lib/serial-lock-owner-recovery.mjs",
  "scripts/lib/validation-attempts.mjs",
  "scripts/lib/attempt-retention.mjs",
  "scripts/retain-validation-attempts.mjs",
  "scripts/lib/validation-files.cjs",
  "scripts/validation-file-reporter.cjs",
  "scripts/validation-file-bootstrap.cjs",
  "scripts/validation-vitest-reporter.mjs",
  "scripts/validation-reattach.mjs",
  "scripts/record-validation-file.mjs",
  "scripts/test/resumable-validation.test.mjs",
  "docs/validation/parts-id-bounded-retry-and-recovery.md",
  "docs/validation/attempt-history-archival.md",
  "scripts/test/validation-runtime-contract.test.mjs",
  "scripts/test/api-suite-floor-contract.test.mjs",
  "scripts/test/validation-evidence-integrity.test.mjs",
  "scripts/test/private-fixture-root.mjs",
  "scripts/test/helpers/validation-attempt-fixtures.mjs",
  "scripts/test/helpers/attempt-retention-fixtures.mjs",
  "scripts/test/helpers/completion-handoff-ordering.mjs",
  "scripts/test/helpers/completion-handoff-status.mjs",
  "scripts/serial-lock.mjs",
  "scripts/serial-lock-critical.mjs",
  "scripts/test/failure-gate-contract.test.mjs",
  "scripts/test-heavy-serial.mjs",
  "scripts/validation-steps.mjs",
];
const archive = resolve("artifacts/failure-gate-skill.zip");

function archiveEntries(archivePath = archive) {
  if (!existsSync(archivePath)) return [];
  const result = spawnSync("unzip", ["-Z1", archivePath], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim().split(/\r?\n/).filter(Boolean) : [];
}

function verify(archivePath = archive) {
  const entries = new Set(archiveEntries(archivePath));
  const expected = ["SKILL.md", ...DISTRIBUTION_FILES];
  const missing = expected.filter((path) => !entries.has(path));
  if ([...entries].some((path) => path.startsWith(".agents/skills/failure-gate/"))) {
    console.error("[failure-gate-package] obsolete active gate directory in distribution");
    return false;
  }
  if (missing.length) {
    console.error(`[failure-gate-package] missing entries: ${missing.join(", ")}`);
    return false;
  }
  const skill = spawnSync("unzip", ["-p", archivePath, "SKILL.md"], { encoding: "utf8" });
  const canonical = readFileSync(".agents/skills/failure-gate-unified/SKILL.md", "utf8");
  if (skill.status !== 0 || skill.stdout !== canonical) {
    console.error("[failure-gate-package] SKILL.md does not match the tracked canonical skill.");
    return false;
  }
  for (const path of DISTRIBUTION_FILES) {
    const archived = spawnSync("unzip", ["-p", archivePath, path], { encoding: "buffer" });
    const current = readFileSync(path);
    if (archived.status !== 0 || !Buffer.from(archived.stdout).equals(current)) {
      console.error(`[failure-gate-package] packaged content is stale: ${path}`);
      return false;
    }
  }
  console.log(`[failure-gate-package] verified ${expected.length} required entries.`);
  return true;
}

function publish(archivePath = archive) {
  const staging = mkdtempSync(join(tmpdir(), "failure-gate-package-"));
  try {
    copyFileSync(".agents/skills/failure-gate-unified/SKILL.md", join(staging, "SKILL.md"));
    for (const path of DISTRIBUTION_FILES) {
      const target = join(staging, path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(path, target);
    }
    writeFileSync(
      join(staging, "manifest.json"),
      JSON.stringify({ format: 1, source: ".agents/skills/failure-gate-unified/SKILL.md", files: DISTRIBUTION_FILES }, null, 2) + "\n",
    );
    const temporaryArchive = `${archivePath}.tmp`;
    rmSync(temporaryArchive, { force: true });
    const result = spawnSync("zip", ["-q", "-X", "-r", temporaryArchive, "."], {
      cwd: staging,
      encoding: "utf8",
    });
    if (result.status !== 0) {
      console.error(result.stderr || "[failure-gate-package] zip failed");
      return false;
    }
    mkdirSync(dirname(archivePath), { recursive: true });
    copyFileSync(temporaryArchive, archivePath);
    rmSync(temporaryArchive, { force: true });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  if (!verify(archivePath)) return false;
  console.log(`[failure-gate-package] published ${archivePath}`);
  return true;
}

function sync(archivePath = archive) {
  if (verify(archivePath)) {
    console.log(`[failure-gate-package] already current: ${archivePath}`);
    return true;
  }
  console.log(`[failure-gate-package] refreshing stale distribution: ${archivePath}`);
  return publish(archivePath);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const action = process.argv[2];
  if (action && !["--check", "--sync"].includes(action)) {
    console.error("Usage: node scripts/publish-failure-gate.mjs [--check|--sync]");
    process.exit(2);
  }
  const successful =
    action === "--check"
      ? verify()
      : action === "--sync"
        ? sync()
        : publish();
  if (action === "--check" && !successful) {
    console.error("[failure-gate-package] Preparation required: run node scripts/publish-failure-gate.mjs --sync before starting validation. Check mode does not rewrite the archive.");
  }
  process.exit(successful ? 0 : 1);
}

export { publish, sync, verify };