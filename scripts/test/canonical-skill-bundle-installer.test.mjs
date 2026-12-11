import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installSkillBundles } from "../install-skill-bundles.mjs";

const installerPath = fileURLToPath(new URL("../install-skill-bundles.mjs", import.meta.url));
const CRC_TABLE = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const localRecords = [];
  const centralRecords = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const contents = Buffer.from(entry.contents ?? "");
    const checksum = crc32(contents);
    const mode = entry.mode ?? (entry.name.endsWith("/") ? 0o040755 : 0o100644);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(contents.length, 18);
    local.writeUInt32LE(contents.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localRecords.push(local, name, contents);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(contents.length, 20);
    central.writeUInt32LE(contents.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((mode << 16) >>> 0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralRecords.push(central, name);
    localOffset += local.length + name.length + contents.length;
  }

  const centralDirectory = Buffer.concat(centralRecords);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localRecords, centralDirectory, eocd]);
}

function createWorkspace() {
  const root = mkdtempSync(path.join(os.tmpdir(), "skill-bundle-installer-test-"));
  mkdirSync(path.join(root, "archives"), { recursive: true });
  return root;
}

function writeArchive(root, relativePath, entries) {
  const archivePath = path.join(root, relativePath);
  mkdirSync(path.dirname(archivePath), { recursive: true });
  writeFileSync(archivePath, makeZip(entries));
}

function writeManifest(root, packages) {
  writeFileSync(
    path.join(root, "selected.json"),
    JSON.stringify({ format: 1, packages }, null, 2),
  );
}

function packagePath(root, destination, ...parts) {
  return path.join(root, ".agents", "skills", destination, ...parts);
}

function readText(filePath) {
  return readFileSync(filePath, "utf8");
}

function expectFailure(action, pattern) {
  assert.throws(action, pattern);
}

// Only manifest-selected sources are read. A wrapper directory is stripped,
// files land in the explicitly mapped destination, metadata is omitted, and
// only the selected package directory is replaced.
{
  const root = createWorkspace();
  try {
    writeArchive(root, "archives/selected.zip", [
      { name: "source-name/SKILL.md", contents: "new canonical skill\n" },
      { name: "source-name/references/guide.md", contents: "package reference\n" },
      { name: "__MACOSX/source-name/._SKILL.md", contents: "finder metadata\n" },
      { name: "source-name/._notes", contents: "appledouble metadata\n" },
      { name: ".DS_Store", contents: "finder metadata\n" },
    ]);
    // If source selection accidentally widens, this malformed unused archive
    // makes the operation fail.
    writeFileSync(path.join(root, "archives/not-selected.zip"), "not a ZIP");
    mkdirSync(packagePath(root, "mapped-skill"), { recursive: true });
    writeFileSync(packagePath(root, "mapped-skill", "stale.md"), "remove this selected-package file");
    mkdirSync(packagePath(root, "unrelated-skill"), { recursive: true });
    writeFileSync(packagePath(root, "unrelated-skill", "SKILL.md"), "unrelated canonical skill");
    mkdirSync(path.join(root, ".local", "custom_skills", "mapped-skill"), { recursive: true });
    writeFileSync(path.join(root, ".local", "custom_skills", "mapped-skill", "SKILL.md"), "platform mirror");
    writeManifest(root, [{ archive: "archives/selected.zip", destination: "mapped-skill" }]);

    const result = spawnSync(
      process.execPath,
      [installerPath, "--root", root, "--manifest", "selected.json"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /installed 1 selected package/);
    assert.equal(readText(packagePath(root, "mapped-skill", "SKILL.md")), "new canonical skill\n");
    assert.equal(readText(packagePath(root, "mapped-skill", "references", "guide.md")), "package reference\n");
    assert.equal(readText(packagePath(root, "unrelated-skill", "SKILL.md")), "unrelated canonical skill");
    assert.equal(
      readText(path.join(root, ".local", "custom_skills", "mapped-skill", "SKILL.md")),
      "platform mirror",
    );
    for (const name of ["stale.md", "._notes", ".DS_Store"]) {
      assert.equal(existsSync(packagePath(root, "mapped-skill", name)), false, `${name} should be absent`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Explicit prefixes support bundles that include unrelated top-level files.
{
  const root = createWorkspace();
  try {
    writeArchive(root, "archives/mixed.zip", [
      { name: ".agents/skills/source-skill/SKILL.md", contents: "mapped bundle\n" },
      { name: ".agents/skills/source-skill/reference.md", contents: "keep this package file\n" },
      { name: "artifacts/release-notes.md", contents: "not a skill package\n" },
    ]);
    writeManifest(root, [{
      archive: "archives/mixed.zip",
      destination: "different-destination",
      sourcePrefix: ".agents/skills/source-skill",
    }]);
    installSkillBundles({ root, manifestPath: "selected.json" });
    assert.equal(readText(packagePath(root, "different-destination", "SKILL.md")), "mapped bundle\n");
    assert.equal(readText(packagePath(root, "different-destination", "reference.md")), "keep this package file\n");
    assert.equal(
      existsSync(packagePath(root, "different-destination", "artifacts", "release-notes.md")),
      false,
      "files outside the selected source prefix must not be installed",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Main wrappers, bare new packages and the UX alias share the same transactional
// replacement route. A retained companion and runtime mirror stay untouched.
{
  const root = createWorkspace();
  try {
    writeArchive(root, "archives/support.zip", [
      { name: "main/SKILL.md", contents: "support core\n" },
      { name: "main/references/guide.md", contents: "complete support reference\n" },
      { name: "main/.DS_Store", contents: "omit\n" },
    ]);
    writeArchive(root, "archives/discovery.zip", [
      { name: "SKILL.md", contents: "discovery core\n" },
      { name: "tests/policy.test.mjs", contents: "supporting test\n" },
    ]);
    writeArchive(root, "archives/ux.zip", [
      { name: "ux-confirmation-audit/SKILL.md", contents: "UX core\n" },
    ]);
    mkdirSync(packagePath(root, "ux-e2e", "old-reference"), { recursive: true });
    writeFileSync(packagePath(root, "ux-e2e", "old-reference", "stale.md"), "remove\n");
    mkdirSync(packagePath(root, "follow-up-tasks"), { recursive: true });
    writeFileSync(packagePath(root, "follow-up-tasks", "SKILL.md"), "retain companion\n");
    writeManifest(root, [
      { archive: "archives/support.zip", destination: "app-support-ops", sourcePrefix: "main" },
      { archive: "archives/discovery.zip", destination: "follow-up-discovery", sourcePrefix: "" },
      { archive: "archives/ux.zip", destination: "ux-e2e", sourcePrefix: "ux-confirmation-audit" },
    ]);
    installSkillBundles({ root, manifestPath: "selected.json" });
    assert.equal(readText(packagePath(root, "app-support-ops", "references", "guide.md")), "complete support reference\n");
    assert.equal(existsSync(packagePath(root, "app-support-ops", "main")), false);
    assert.equal(existsSync(packagePath(root, "app-support-ops", ".DS_Store")), false);
    assert.equal(readText(packagePath(root, "follow-up-discovery", "tests", "policy.test.mjs")), "supporting test\n");
    assert.equal(readText(packagePath(root, "follow-up-tasks", "SKILL.md")), "retain companion\n");
    assert.equal(readText(packagePath(root, "ux-e2e", "SKILL.md")), "UX core\n");
    assert.equal(existsSync(packagePath(root, "ux-e2e", "old-reference")), false);
    assert.equal(existsSync(packagePath(root, "ux-confirmation-audit")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// A traversal path in any selected archive aborts before replacing any selected
// destination, including earlier entries in a multi-package manifest.
{
  const root = createWorkspace();
  try {
    writeArchive(root, "archives/good.zip", [
      { name: "good/SKILL.md", contents: "should not be installed\n" },
    ]);
    writeArchive(root, "archives/traversal.zip", [
      { name: "bad/SKILL.md", contents: "bad package\n" },
      { name: "../outside.txt", contents: "escaped\n" },
    ]);
    mkdirSync(packagePath(root, "good"), { recursive: true });
    writeFileSync(packagePath(root, "good", "SKILL.md"), "original good\n");
    mkdirSync(packagePath(root, "bad"), { recursive: true });
    writeFileSync(packagePath(root, "bad", "SKILL.md"), "original bad\n");
    writeManifest(root, [
      { archive: "archives/good.zip", destination: "good" },
      { archive: "archives/traversal.zip", destination: "bad" },
    ]);

    expectFailure(
      () => installSkillBundles({ root, manifestPath: "selected.json" }),
      /unsafe archive path/,
    );
    assert.equal(readText(packagePath(root, "good", "SKILL.md")), "original good\n");
    assert.equal(readText(packagePath(root, "bad", "SKILL.md")), "original bad\n");
    assert.equal(existsSync(path.join(root, "outside.txt")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Existing canonical destinations must not redirect writes through symlinks.
{
  const root = createWorkspace();
  try {
    writeArchive(root, "archives/redirect.zip", [
      { name: "bundle/SKILL.md", contents: "replacement\n" },
    ]);
    mkdirSync(path.join(root, "outside-target"), { recursive: true });
    writeFileSync(path.join(root, "outside-target", "SKILL.md"), "outside target\n");
    mkdirSync(path.join(root, ".agents", "skills"), { recursive: true });
    symlinkSync(path.join(root, "outside-target"), packagePath(root, "linked-skill"), "dir");
    writeManifest(root, [{ archive: "archives/redirect.zip", destination: "linked-skill" }]);

    expectFailure(
      () => installSkillBundles({ root, manifestPath: "selected.json" }),
      /destination is not a regular directory/,
    );
    assert.equal(readText(path.join(root, "outside-target", "SKILL.md")), "outside target\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Unix-mode symbolic links are rejected before destination changes.
{
  const root = createWorkspace();
  try {
    writeArchive(root, "archives/symlink.zip", [
      { name: "bundle/SKILL.md", contents: "replacement\n" },
      { name: "bundle/link", contents: "SKILL.md", mode: 0o120777 },
    ]);
    mkdirSync(packagePath(root, "existing"), { recursive: true });
    writeFileSync(packagePath(root, "existing", "SKILL.md"), "preserve existing\n");
    writeManifest(root, [{ archive: "archives/symlink.zip", destination: "existing" }]);

    expectFailure(
      () => installSkillBundles({ root, manifestPath: "selected.json" }),
      /symbolic links are not allowed/,
    );
    assert.equal(readText(packagePath(root, "existing", "SKILL.md")), "preserve existing\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

console.log("Verified canonical skill bundle installer selection, mapping, staging, and preservation.");
