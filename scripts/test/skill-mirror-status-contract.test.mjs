#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, chmod, lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ACCOUNT_SKILL_MIRROR_METADATA_FILE, inspectAccountSkillMirror } from "../lib/account-skill-mirror-status.mjs";
import { getTierSteps } from "../validation-steps.mjs";
import { scanPaths } from "./public-repository-boundary.test.mjs";

const root = await mkdtemp(join(tmpdir(), "account-skill-status-"));
const source = join(root, "source");
const workspace = join(root, "workspace");
const mirror = join(workspace, ".local/custom_skills");
const mirrorSkill = join(mirror, "catalog");
const sidecar = join(mirrorSkill, ACCOUNT_SKILL_MIRROR_METADATA_FILE);
const statusCommand = resolve("scripts/account-skill-status.mjs");
const files = { "references/guide.md": "supporting file\n", "SKILL.md": "# Catalog v1\n" };
const fingerprint = createHash("sha256");
for (const [path, contents] of Object.entries(files)) fingerprint.update(`${path}\0${contents}\0`);
const metadata = { skillId: "catalog", sourceRevision: "account-rev-1", fingerprint: fingerprint.digest("hex") };
const exitCodes = { pass: 0, mismatch: 1, "unavailable-source": 2, "missing-mirror": 3 };
let cases = 0;
let permissionSkips = 0;

async function put(path, contents) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, contents);
}

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

async function snapshotTree(directory) {
  if (!(await exists(directory))) return undefined;
  const entries = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    const mode = (await lstat(path)).mode & 0o777;
    if (entry.isDirectory()) entries.push([entry.name, mode, await snapshotTree(path)]);
    else if (entry.isSymbolicLink()) entries.push([entry.name, mode, await readlink(path)]);
    else {
      try { entries.push([entry.name, mode, (await readFile(path)).toString("base64")]); }
      catch (error) {
        if (error.code !== "EACCES") throw error;
        entries.push([entry.name, mode, "unreadable"]);
      }
    }
  }
  return entries;
}

function runBoundedCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: workspace, encoding: "utf8", env: process.env, timeout: 5_000, killSignal: "SIGKILL", ...options,
  });
  return result;
}

async function check(label, outcome, reason, options = {}) {
  const before = await snapshotTree(root);
  const result = runBoundedCommand(process.execPath, [statusCommand, "--skill", options.skill ?? "catalog"], {
    env: {
      ...process.env,
      ACCOUNT_SKILLS_SOURCE: options.source ?? source,
      ACCOUNT_SKILLS_MIRROR_ROOT: options.mirror ?? mirror,
    },
  });
  assert.equal(result.error, undefined, `${label}: command failed or exceeded its five-second budget`);
  assert.equal(result.status, exitCodes[outcome], `${label}: wrong exit`);
  assert.equal(result.stderr, "", `${label}: stderr must not disclose private errors`);
  assert.deepEqual(JSON.parse(result.stdout), {
    outcome,
    ...(outcome === "unavailable-source" ? { skillId: options.skill ?? "catalog" } : options.metadata ?? metadata),
    ...(reason ? { reason } : {}),
  }, label);
  assert.ok(!result.stdout.includes(root), `${label}: source paths must remain private`);
  assert.doesNotMatch(result.stdout, /private|Catalog v1|supporting file|EACCES|permission denied/);
  assert.deepEqual(await snapshotTree(root), before, `${label}: source, workspace, and mirrors must all remain unchanged`);
  cases++;
}

async function resetMirror() {
  await rm(mirrorSkill, { recursive: true, force: true });
  await put(sidecar, JSON.stringify({ format: 1, ...metadata }));
  for (const [path, contents] of Object.entries(files)) await put(join(mirrorSkill, path), contents);
}

async function deniedFileCase(path, action) {
  const mode = (await lstat(path)).mode & 0o777;
  await chmod(path, 0o000);
  try {
    let denied = false;
    try { await readFile(path); } catch (error) {
      if (error.code !== "EACCES") throw error;
      denied = true;
    }
    if (denied) await action();
    else { permissionSkips++; console.log("SKIP: host cannot enforce this fixture's read-permission boundary"); }
  } finally { await chmod(path, mode); }
}

try {
  await put(join(source, ".account-revision"), `${metadata.sourceRevision}\n`);
  for (const [path, contents] of Object.entries(files)) await put(join(source, "catalog", path), contents);
  await put(join(workspace, ".agents/skills/catalog/SKILL.md"), "# Workspace-authored skill\n");
  // Retired output is private historical state, not a loading fallback or cleanup target.
  await put(join(workspace, ".agents/skills/.account-projections/manifest.json"), '{"historical":true}');

  const stalled = runBoundedCommand(process.execPath, ["-e", "setInterval(() => {}, 60_000)"], { timeout: 100 });
  assert.equal(stalled.error?.code, "ETIMEDOUT");
  assert.equal(stalled.signal, "SIGKILL");

  await check("missing mirror", "missing-mirror");
  const directBefore = await snapshotTree(root);
  assert.deepEqual(await inspectAccountSkillMirror({ accountSource: source, workspaceRoot: workspace, skillName: "catalog" }), {
    outcome: "missing-mirror", ...metadata,
  });
  assert.deepEqual(await snapshotTree(root), directBefore, "direct inspection must remain read-only");
  await put(sidecar, JSON.stringify({ format: 1, ...metadata }));
  await check("sidecar without skill contents", "mismatch", "mirror-contents-mismatch");
  await resetMirror();
  await check("matching recursive contents", "pass");
  // Preserve the CLI's conventional workspace-relative mirror location.
  const conventional = runBoundedCommand(process.execPath, [statusCommand, "--skill", "catalog"], {
    env: { ...process.env, ACCOUNT_SKILLS_SOURCE: source, ACCOUNT_SKILLS_MIRROR_ROOT: "" },
  });
  assert.equal(conventional.status, 0);
  assert.deepEqual(JSON.parse(conventional.stdout), { outcome: "pass", ...metadata });

  for (const [label, mutate] of [
    ["changed contents", () => writeFile(join(mirrorSkill, "SKILL.md"), "private modified contents")],
    ["missing supporting file", () => rm(join(mirrorSkill, "references/guide.md"))],
    ["unexpected file", () => put(join(mirrorSkill, "references/private.txt"), "private contents")],
    ["unexpected empty directory", () => mkdir(join(mirrorSkill, "extra"))],
    ["linked skill file", async () => {
      await put(join(root, "private-target"), "private linked contents");
      await rm(join(mirrorSkill, "SKILL.md"));
      await symlink(join(root, "private-target"), join(mirrorSkill, "SKILL.md"));
    }],
  ]) {
    await resetMirror();
    await mutate();
    await check(label, "mismatch", "mirror-contents-mismatch");
  }

  for (const [label, value, reason] of [
    ["malformed JSON", "{", "invalid-mirror-metadata"],
    ["invalid format", JSON.stringify({ format: 2, ...metadata }), "invalid-mirror-metadata"],
    ["missing metadata fields", "{}", "invalid-mirror-metadata"],
    ["wrong identity", JSON.stringify({ format: 1, ...metadata, skillId: "other" }), "identity-mismatch"],
    ["wrong revision", JSON.stringify({ format: 1, ...metadata, sourceRevision: "old" }), "revision-mismatch"],
    ["wrong fingerprint", JSON.stringify({ format: 1, ...metadata, fingerprint: "old" }), "fingerprint-mismatch"],
  ]) {
    await resetMirror();
    await writeFile(sidecar, value);
    await check(label, "mismatch", reason);
  }

  await resetMirror();
  await rm(sidecar);
  await mkdir(sidecar);
  await put(join(sidecar, "private.txt"), "private metadata");
  await check("directory-shaped metadata", "mismatch", "invalid-mirror-metadata");
  await resetMirror();
  await put(join(root, "private-sidecar.json"), JSON.stringify({ format: 1, ...metadata }));
  await rm(sidecar);
  await symlink(join(root, "private-sidecar.json"), sidecar);
  await check("linked metadata", "mismatch", "invalid-mirror-metadata");
  await resetMirror();
  await deniedFileCase(sidecar, () => check("permission-denied metadata", "mismatch", "invalid-mirror-metadata"));
  await deniedFileCase(join(source, ".account-revision"), () => check("permission-denied source", "unavailable-source"));

  await check("missing source", "unavailable-source", undefined, { source: join(root, "missing-source") });
  await check("unset source", "unavailable-source", undefined, { source: "" });
  await check("invalid skill identity", "unavailable-source", undefined, { skill: "../catalog" });
  await check("unpublished skill", "unavailable-source", undefined, { skill: "absent" });
  const invalidSource = join(root, "invalid-source");
  await put(join(invalidSource, "catalog/SKILL.md"), "# Skill\n");
  await check("missing source revision", "unavailable-source", undefined, { source: invalidSource });
  await put(join(invalidSource, ".account-revision"), "");
  await check("empty source revision", "unavailable-source", undefined, { source: invalidSource });
  await put(join(invalidSource, ".account-revision"), "revision\n");
  await put(join(invalidSource, "private.txt"), "private unexpected entry");
  await check("malformed source", "unavailable-source", undefined, { source: invalidSource });
  await rm(join(invalidSource, "private.txt"));
  await symlink(join(root, "private-target"), join(invalidSource, "catalog/linked"));
  await check("linked source content", "unavailable-source", undefined, { source: invalidSource });

  await writeFile(join(source, ".account-revision"), "account-rev-2\n");
  const nextMetadata = { ...metadata, sourceRevision: "account-rev-2" };
  await check("source revision advanced", "mismatch", "revision-mismatch", { metadata: nextMetadata });
  await writeFile(sidecar, JSON.stringify({ format: 1, ...nextMetadata }));
  await check("updated mirror revision", "pass", undefined, { metadata: nextMetadata });
  await writeFile(join(source, "catalog/SKILL.md"), "# Catalog changed\n");
  const nextFingerprint = createHash("sha256").update("references/guide.md\0supporting file\n\0SKILL.md\0# Catalog changed\n\0").digest("hex");
  const changedMetadata = { ...nextMetadata, fingerprint: nextFingerprint };
  await check("source fingerprint advanced", "mismatch", "fingerprint-mismatch", { metadata: changedMetadata });
  await writeFile(sidecar, JSON.stringify({ format: 1, ...changedMetadata }));
  await writeFile(join(mirrorSkill, "SKILL.md"), "# Catalog changed\n");
  await check("updated mirror fingerprint and contents", "pass", undefined, { metadata: changedMetadata });
  await check("missing platform mirror root", "missing-mirror", undefined, { mirror: join(root, "missing-mirror"), metadata: changedMetadata });
  const platformRoot = join(root, "platform-mirror");
  await put(join(platformRoot, "catalog", ACCOUNT_SKILL_MIRROR_METADATA_FILE), JSON.stringify({ format: 1, ...changedMetadata }));
  await put(join(platformRoot, "catalog/SKILL.md"), "# Catalog changed\n");
  await put(join(platformRoot, "catalog/references/guide.md"), files["references/guide.md"]);
  await writeFile(sidecar, JSON.stringify({ format: 1, ...metadata }));
  await check("explicit platform mirror root", "pass", undefined, { mirror: platformRoot, metadata: changedMetadata });
  await put(join(platformRoot, "catalog", ACCOUNT_SKILL_MIRROR_METADATA_FILE), JSON.stringify({ format: 1, ...metadata }));
  await check("explicit platform mirror mismatch", "mismatch", "revision-mismatch", { mirror: platformRoot, metadata: changedMetadata });

  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  assert.equal(pkg.scripts["account-skills:sync"], undefined, "retired sync command must not remain wired");
  assert.equal(pkg.scripts["account-skill:status"], "node scripts/account-skill-status.mjs");
  assert.equal(await exists("scripts/account-skills-sync.mjs"), false);
  assert.equal(await exists("scripts/lib/account-skill-projection.mjs"), false);
  const implementation = await readFile("scripts/lib/account-skill-mirror-status.mjs", "utf8");
  assert.doesNotMatch(implementation, /\b(writeFile|mkdir|rename|rm|syncAccountSkillProjection|loadAccountSkill|recoverAccountSkillProjection)\b/);
  const contract = await readFile("docs/validation/account-level-skills.md", "utf8");
  const canonical = await readFile(".agents/skills/skill-mirror-sync/SKILL.md", "utf8");
  assert.match(canonical, /^---\nname: skill-mirror-sync\n/);
  // Definition-only installation can intentionally retain a supplied older
  // contract. Test its exact source identity separately from effective project
  // selection; never rewrite supplied bytes to imply runtime adoption.
  const installed = JSON.parse(await readFile(
    "scripts/test/fixtures/canonical-skill-bundle-manifest.json", "utf8"));
  assert.equal(createHash("sha256").update(canonical).digest("hex"),
    installed.packages["skill-mirror-sync"]["SKILL.md"]);
  const guidance = await readFile("replit.md", "utf8");
  assert.match(guidance, /Canonical skill sources — projection retired/);
  assert.match(guidance, /The supplied mirror-sync definition does not supersede\s+the projection retirement/);
  assert.match(guidance, /No account projection, source environment\s+variable, or mirror check is a prerequisite/);
  assert.match(contract, /retired/i);
  assert.match(contract, /account-skill:status/);
  const generatedPath = ".agents/skills/.account-projections/catalog/SKILL.md";
  assert.ok(scanPaths([generatedPath], new Map([[generatedPath, "# private fixture\n"]])).some(finding => finding.includes("generated account skill projection")));
  assert.match(await readFile(".gitignore", "utf8"), /\/\.agents\/skills\/\.account-projections\//);
  assert.ok(getTierSteps("fast").some(([name, command]) => name === "skill-mirror-status-contract" && command === "node scripts/test/skill-mirror-status-contract.test.mjs"));
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log(`Skill mirror status contract passed: ${cases} read-only status cases; ${permissionSkips} unavailable permission boundaries.`);
