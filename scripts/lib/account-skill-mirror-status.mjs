import { createHash } from "node:crypto";
import { lstat, readFile, readdir, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export const ACCOUNT_SKILLS_REVISION_FILE = ".account-revision";
export const ACCOUNT_SKILL_MIRROR_METADATA_FILE = ".account-skill-metadata.json";

const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

class AccountSkillMetadataError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AccountSkillMetadataError";
    this.code = code;
  }
}

function assertSkillName(name) {
  if (!SKILL_NAME.test(name)) {
    throw new AccountSkillMetadataError("invalid-skill-name", `Invalid account skill name: ${name}`);
  }
}

function assertRelativeFilePath(filePath) {
  if (!filePath || filePath.startsWith("/") || filePath.split("/").some((part) => part === ".." || part === "")) {
    throw new AccountSkillMetadataError("invalid-file-path", `Invalid skill file path: ${filePath}`);
  }
}

async function ensureRegularFile(filePath, description) {
  let fileStat;
  try {
    fileStat = await lstat(filePath);
  } catch {
    throw new AccountSkillMetadataError("invalid-source-entry", `Missing ${description}: ${filePath}`);
  }
  if (!fileStat.isFile()) {
    throw new AccountSkillMetadataError("invalid-source-entry", `${description} is not a regular file: ${filePath}`);
  }
}

async function readRevision(accountSource) {
  const sourceRoot = resolve(accountSource);
  let sourceStat;
  try {
    sourceStat = await stat(sourceRoot);
  } catch {
    throw new AccountSkillMetadataError("source-unavailable", `Account skill source is unavailable: ${sourceRoot}`);
  }
  if (!sourceStat.isDirectory()) {
    throw new AccountSkillMetadataError("source-unavailable", `Account skill source is not a directory: ${sourceRoot}`);
  }

  const revisionPath = join(sourceRoot, ACCOUNT_SKILLS_REVISION_FILE);
  await ensureRegularFile(revisionPath, "account skill revision");
  const revision = (await readFile(revisionPath, "utf8")).trim();
  if (!revision) {
    throw new AccountSkillMetadataError("source-unavailable", `Account skill revision is empty: ${revisionPath}`);
  }
  return { sourceRoot, revision };
}

async function enumerateFiles(root, relativeDirectory = "") {
  const directory = join(root, relativeDirectory);
  const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const filePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new AccountSkillMetadataError("unsupported-source-entry", `Symlinks are not account skill files: ${filePath}`);
    }
    if (entry.isDirectory()) {
      files.push(...(await enumerateFiles(root, filePath)));
    } else if (entry.isFile()) {
      files.push(filePath);
    } else {
      throw new AccountSkillMetadataError("unsupported-source-entry", `Unsupported account skill entry: ${filePath}`);
    }
  }
  return files;
}

async function discoverAccountSkills(sourceRoot) {
  const entries = (await readdir(sourceRoot, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  const skills = [];
  for (const entry of entries) {
    if (entry.name === ACCOUNT_SKILLS_REVISION_FILE) continue;
    if (entry.isSymbolicLink()) {
      throw new AccountSkillMetadataError("unsupported-source-entry", `Symlinks are not account skill directories: ${entry.name}`);
    }
    if (!entry.isDirectory()) {
      throw new AccountSkillMetadataError("invalid-account-source", `Unexpected account source entry: ${entry.name}`);
    }
    assertSkillName(entry.name);
    const skillRoot = join(sourceRoot, entry.name);
    const files = await enumerateFiles(skillRoot);
    if (!files.includes("SKILL.md")) {
      throw new AccountSkillMetadataError("invalid-account-source", `Account skill is missing SKILL.md: ${entry.name}`);
    }
    skills.push({ name: entry.name, files });
  }
  return skills;
}

async function readSourceSnapshot(accountSource) {
  const { sourceRoot, revision } = await readRevision(accountSource);
  const discoveredSkills = await discoverAccountSkills(sourceRoot);
  const skills = {};
  for (const skill of discoveredSkills) {
    skills[skill.name] = {
      files: skill.files,
      fingerprint: await fingerprintDirectory(join(sourceRoot, skill.name), skill.files),
    };
  }
  return { sourceRoot, revision, skills };
}

async function readCanonicalSkillMetadata(accountSource, skillName) {
  assertSkillName(skillName);
  if (!accountSource) {
    throw new AccountSkillMetadataError("source-unavailable", "ACCOUNT_SKILLS_SOURCE is required; refusing to use a fallback source");
  }
  const snapshot = await readSourceSnapshot(accountSource);
  const skill = snapshot.skills[skillName];
  if (!skill) {
    throw new AccountSkillMetadataError("skill-not-found", `Account skill is not published: ${skillName}`);
  }
  const skillRoot = join(snapshot.sourceRoot, skillName);
  const contents = await readDirectoryContents(skillRoot, skill.files, "canonical account skill file");
  if (fingerprintContents(skill.files, contents) !== skill.fingerprint) {
    throw new AccountSkillMetadataError("source-unavailable", "Canonical account skill changed during inspection");
  }
  return {
    metadata: {
      skillId: skillName,
      sourceRevision: snapshot.revision,
      fingerprint: skill.fingerprint,
    },
    files: skill.files,
    contents,
  };
}

export async function inspectAccountSkillMirror({
  accountSource,
  workspaceRoot = process.cwd(),
  skillName,
  mirrorRoot = join(resolve(workspaceRoot), ".local/custom_skills"),
} = {}) {
  let canonical;
  let canonicalFiles;
  let canonicalContents;
  try {
    const snapshot = await readCanonicalSkillMetadata(accountSource, skillName);
    canonical = snapshot.metadata;
    canonicalFiles = snapshot.files;
    canonicalContents = snapshot.contents;
  } catch {
    return { outcome: "unavailable-source", skillId: skillName };
  }

  const metadataPath = join(resolve(mirrorRoot), skillName, ACCOUNT_SKILL_MIRROR_METADATA_FILE);
  const mirrorSkillRoot = dirname(metadataPath);
  let mirror;
  try {
    const mirrorSkillStat = await lstat(mirrorSkillRoot);
    if (!mirrorSkillStat.isDirectory()) {
      return { outcome: "mismatch", ...canonical, reason: "invalid-mirror-metadata" };
    }
    const metadataStat = await lstat(metadataPath);
    if (!metadataStat.isFile()) {
      return { outcome: "mismatch", ...canonical, reason: "invalid-mirror-metadata" };
    }
    mirror = JSON.parse(await readFile(metadataPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      return { outcome: "missing-mirror", ...canonical };
    }
    return { outcome: "mismatch", ...canonical, reason: "invalid-mirror-metadata" };
  }

  if (
    mirror?.format !== 1 ||
    typeof mirror?.skillId !== "string" ||
    typeof mirror?.sourceRevision !== "string" ||
    typeof mirror?.fingerprint !== "string"
  ) {
    return { outcome: "mismatch", ...canonical, reason: "invalid-mirror-metadata" };
  }
  if (mirror.skillId !== canonical.skillId) {
    return { outcome: "mismatch", ...canonical, reason: "identity-mismatch" };
  }
  if (mirror.sourceRevision !== canonical.sourceRevision) {
    return { outcome: "mismatch", ...canonical, reason: "revision-mismatch" };
  }
  if (mirror.fingerprint !== canonical.fingerprint) {
    return { outcome: "mismatch", ...canonical, reason: "fingerprint-mismatch" };
  }

  try {
    const mirrorTree = await enumerateMirrorTree(mirrorSkillRoot);
    const expectedDirectories = expectedDirectoriesForFiles(canonicalFiles);
    if (
      JSON.stringify(mirrorTree.files) !== JSON.stringify(canonicalFiles) ||
      JSON.stringify(mirrorTree.directories) !== JSON.stringify(expectedDirectories)
    ) {
      return { outcome: "mismatch", ...canonical, reason: "mirror-contents-mismatch" };
    }
    const mirrorContents = await readDirectoryContents(mirrorSkillRoot, canonicalFiles, "mirrored account skill file");
    if (canonicalFiles.some((filePath) => !mirrorContents.get(filePath).equals(canonicalContents.get(filePath)))) {
      return { outcome: "mismatch", ...canonical, reason: "mirror-contents-mismatch" };
    }
  } catch {
    return { outcome: "mismatch", ...canonical, reason: "mirror-contents-mismatch" };
  }

  return { outcome: "pass", ...canonical };
}

async function fingerprintDirectory(root, files) {
  const contents = await readDirectoryContents(root, files, "account skill file");
  return fingerprintContents(files, contents);
}

function fingerprintContents(files, contents) {
  const hash = createHash("sha256");
  for (const filePath of files) {
    assertRelativeFilePath(filePath);
    hash.update(filePath);
    hash.update("\0");
    hash.update(contents.get(filePath));
    hash.update("\0");
  }
  return hash.digest("hex");
}

async function readDirectoryContents(root, files, description) {
  const contents = new Map();
  for (const filePath of files) {
    assertRelativeFilePath(filePath);
    const absolutePath = join(root, filePath);
    await ensureRegularFile(absolutePath, `${description} ${filePath}`);
    contents.set(filePath, await readFile(absolutePath));
  }
  return contents;
}

async function enumerateMirrorTree(root, relativeDirectory = "") {
  const directory = join(root, relativeDirectory);
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  const directories = [];
  for (const entry of entries) {
    if (!relativeDirectory && entry.name === ACCOUNT_SKILL_MIRROR_METADATA_FILE) continue;
    const filePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new AccountSkillMetadataError("invalid-mirror-contents", "Mirror contains a symbolic link");
    }
    if (entry.isDirectory()) {
      directories.push(filePath);
      const child = await enumerateMirrorTree(root, filePath);
      files.push(...child.files);
      directories.push(...child.directories);
    } else if (entry.isFile()) {
      files.push(filePath);
    } else {
      throw new AccountSkillMetadataError("invalid-mirror-contents", "Mirror contains an unsupported entry");
    }
  }
  return {
    files: files.sort((a, b) => a.localeCompare(b)),
    directories: directories.sort((a, b) => a.localeCompare(b)),
  };
}

function expectedDirectoriesForFiles(files) {
  const directories = new Set();
  for (const filePath of files) {
    const parts = filePath.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      directories.add(parts.slice(0, index).join("/"));
    }
  }
  return [...directories].sort((a, b) => a.localeCompare(b));
}
