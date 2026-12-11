import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const manifestPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures/canonical-skill-bundle-manifest.json",
);
const { packages, sources, retainedPackages, sourceArchive } = JSON.parse(await readFile(manifestPath, "utf8"));

async function listFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = path.join(directory, entry.name);
    assert.equal(entry.isSymbolicLink(), false, `Unexpected symlink: ${relativePath}`);

    if (entry.isDirectory()) {
      files.push(...(await listFiles(absolutePath, relativePath)));
    } else {
      assert.equal(entry.isFile(), true, `Unexpected filesystem entry: ${relativePath}`);
      files.push(relativePath);
    }
  }

  return files.sort();
}

assert.ok(packages && typeof packages === "object", "Manifest must define packages");
// Nineteen supplied packages plus the unchanged, retained Follow-up Tasks pin.
assert.equal(Object.keys(packages).length, 20, "Manifest must cover all 20 canonical packages");
assert.equal(sources.length, 19);
assert.deepEqual(retainedPackages, ["follow-up-tasks"]);
assert.equal(new Set(sources.map(({ archive }) => archive)).size, 19);
assert.equal(new Set(sources.map(({ destination }) => destination)).size, 19);
assert.deepEqual(
  [...sources.map(({ destination }) => destination), ...retainedPackages].sort(),
  Object.keys(packages).sort(),
);
for (const { archive, sourcePrefix, sha256 } of sources) {
  assert.ok(archive.endsWith(".zip"));
  assert.equal(typeof sourcePrefix, "string");
  assert.match(sha256, /^[a-f0-9]{64}$/);
}
assert.match(sourceArchive.sha256, /^[a-f0-9]{64}$/);
assert.equal(sources.find(({ destination }) => destination === "ux-e2e").sourcePrefix, "ux-confirmation-audit");
assert.equal(sources.find(({ destination }) => destination === "react-render-audit").sourcePrefix, ".agents/skills/react-render-audit");
assert.equal(sources.find(({ destination }) => destination === "follow-up-discovery").sourcePrefix, "");
assert.equal(sources.find(({ destination }) => destination === "failure-gate-unified").sourcePrefix, "main");
await assert.rejects(lstat(path.join(repositoryRoot, ".agents/skills/ux-confirmation-audit")), { code: "ENOENT" });

for (const [slug, expectedFiles] of Object.entries(packages)) {
  const packageDirectory = path.join(repositoryRoot, ".agents/skills", slug);
  const actualPaths = await listFiles(packageDirectory);
  const expectedPaths = Object.keys(expectedFiles).sort();
  for (const relativePath of actualPaths) {
    assert.equal(
      relativePath.split("/").some((part) => part === "__MACOSX" || part === ".DS_Store" || part.startsWith("._")),
      false, `${slug}: archive metadata must not be active`,
    );
    assert.equal(relativePath.endsWith(".zip"), false, `${slug}: nested ZIP must not be active`);
    assert.equal(relativePath.endsWith("/SKILL.md"), false, `${slug}: nested skill tree must not be active`);
  }

  assert.deepEqual(
    actualPaths,
    expectedPaths,
    `${slug}: package file inventory differs from the installed bundle contract`,
  );

  for (const relativePath of expectedPaths) {
    const contents = await readFile(path.join(packageDirectory, relativePath));
    const digest = createHash("sha256").update(contents).digest("hex");
    assert.equal(
      digest,
      expectedFiles[relativePath],
      `${slug}/${relativePath}: content differs from the installed bundle contract`,
    );
  }
}

console.log(`Verified ${Object.keys(packages).length} canonical skill packages byte-for-byte.`);
