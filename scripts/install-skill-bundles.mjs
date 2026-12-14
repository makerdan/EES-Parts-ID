#!/usr/bin/env node
/**
 * Install explicitly selected ZIP bundles as canonical .agents/skills packages.
 *
 * Manifest paths are workspace-relative:
 * {
 *   "format": 1,
 *   "packages": [
 *     { "archive": "attached_assets/example.zip", "destination": "example-skill" },
 *     {
 *       "archive": "attached_assets/nested.zip",
 *       "destination": "canonical-name",
 *       "sourcePrefix": ".agents/skills/source-name"
 *     }
 *   ]
 * }
 *
 * All selected archives are fully validated and staged before any destination
 * package is changed. Runtime mirrors under .local/custom_skills are never read
 * or written.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 256 * 1024 * 1024;
const PACKAGE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function fail(message) {
  throw new Error(`[skill-bundle-installer] ${message}`);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeFilename(buffer, context) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    fail(`${context}: archive filename is not valid UTF-8`);
  }
}

function normalizeArchivePath(rawPath, { directory = false, context = "archive entry" } = {}) {
  if (
    typeof rawPath !== "string" ||
    rawPath.length === 0 ||
    rawPath.startsWith("/") ||
    rawPath.includes("\\") ||
    rawPath.includes("\0") ||
    /^[a-zA-Z]:/.test(rawPath)
  ) {
    fail(`${context}: unsafe archive path`);
  }

  const withoutTrailingSlash = directory && rawPath.endsWith("/")
    ? rawPath.slice(0, -1)
    : rawPath;
  const parts = withoutTrailingSlash.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    fail(`${context}: unsafe archive path`);
  }
  return parts.join("/");
}

function isArchiveMetadata(relativePath) {
  return relativePath.split("/").some((part) => part === "__MACOSX") ||
    relativePath.split("/").some((part) => part === ".DS_Store" || part.startsWith("._"));
}

function lstatIfExists(target) {
  try {
    return lstatSync(target);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

function readZipEntries(archivePath) {
  const archiveStat = lstatSync(archivePath);
  if (!archiveStat.isFile() || archiveStat.isSymbolicLink()) {
    fail(`selected archive is not a regular file: ${path.basename(archivePath)}`);
  }
  if (archiveStat.size > MAX_ARCHIVE_BYTES) {
    fail("selected archive exceeds the 64 MiB size limit");
  }
  const bytes = readFileSync(archivePath);
  const minimumEocd = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= minimumEocd; offset -= 1) {
    if (
      bytes.readUInt32LE(offset) === 0x06054b50 &&
      offset + 22 + bytes.readUInt16LE(offset + 20) === bytes.length
    ) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) fail("selected file is not a complete ZIP archive");

  const disk = bytes.readUInt16LE(eocd + 4);
  const centralDisk = bytes.readUInt16LE(eocd + 6);
  const entriesOnDisk = bytes.readUInt16LE(eocd + 8);
  const entryCount = bytes.readUInt16LE(eocd + 10);
  const centralSize = bytes.readUInt32LE(eocd + 12);
  const centralOffset = bytes.readUInt32LE(eocd + 16);
  if (
    disk !== 0 ||
    centralDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff
  ) {
    fail("multi-disk and ZIP64 archives are not supported");
  }
  if (centralOffset + centralSize !== eocd) {
    fail("ZIP central directory bounds are invalid");
  }

  const entries = [];
  const names = new Set();
  const files = new Set();
  let offset = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > eocd || bytes.readUInt32LE(offset) !== 0x02014b50) {
      fail("ZIP central directory entry is malformed");
    }
    const creatorSystem = bytes.readUInt16LE(offset + 4) >>> 8;
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const expectedCrc = bytes.readUInt32LE(offset + 16);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const filenameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const startDisk = bytes.readUInt16LE(offset + 34);
    const externalAttributes = bytes.readUInt32LE(offset + 38);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const recordEnd = offset + 46 + filenameLength + extraLength + commentLength;
    if (recordEnd > eocd || startDisk !== 0) fail("ZIP central directory entry is out of bounds");

    const filename = decodeFilename(
      bytes.subarray(offset + 46, offset + 46 + filenameLength),
      `entry ${index + 1}`,
    );
    const trailingSlash = filename.endsWith("/");
    const normalizedPath = normalizeArchivePath(filename, {
      directory: trailingSlash,
      context: `entry ${index + 1}`,
    });
    if (names.has(normalizedPath)) fail(`duplicate archive path: ${normalizedPath}`);
    names.add(normalizedPath);

    const unixMode = creatorSystem === 3 ? externalAttributes >>> 16 : 0;
    const unixType = unixMode & 0o170000;
    if (unixType === 0o120000) fail(`symbolic links are not allowed: ${normalizedPath}`);
    if (unixType !== 0 && unixType !== 0o100000 && unixType !== 0o040000) {
      fail(`special files are not allowed: ${normalizedPath}`);
    }
    if ((externalAttributes & 0x400) !== 0) {
      fail(`reparse-point entries are not allowed: ${normalizedPath}`);
    }
    const isDirectory = trailingSlash || unixType === 0o040000 ||
      (externalAttributes & 0x10) !== 0;
    if (isDirectory !== trailingSlash) {
      fail(`directory entry has an inconsistent name: ${normalizedPath}`);
    }
    if ((flags & 0x1) !== 0) fail(`encrypted archive entries are not allowed: ${normalizedPath}`);
    if (method !== 0 && method !== 8) {
      fail(`unsupported compression method for ${normalizedPath}`);
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      fail("ZIP64 entries are not supported");
    }

    const entry = {
      path: normalizedPath,
      directory: isDirectory,
      method,
      flags,
      expectedCrc,
      compressedSize,
      uncompressedSize,
      localOffset,
    };
    if (!isDirectory) files.add(normalizedPath);
    if (!isDirectory && !isArchiveMetadata(normalizedPath)) {
      if (uncompressedSize > MAX_FILE_BYTES) fail(`archive file exceeds size limit: ${normalizedPath}`);
      totalUncompressed += uncompressedSize;
      if (totalUncompressed > MAX_PACKAGE_BYTES) fail("archive contents exceed the 256 MiB size limit");
      entry.bytes = extractZipEntry(bytes, entry);
    }
    entries.push(entry);
    offset = recordEnd;
  }
  if (offset !== centralOffset + centralSize) fail("ZIP central directory size is inconsistent");

  for (const entry of entries) {
    if (entry.directory) continue;
    const components = entry.path.split("/");
    for (let index = 1; index < components.length; index += 1) {
      const parent = components.slice(0, index).join("/");
      if (files.has(parent)) fail(`file blocks an archive directory: ${parent}`);
    }
  }
  return entries;
}

function extractZipEntry(archive, entry) {
  const offset = entry.localOffset;
  if (offset + 30 > archive.length || archive.readUInt32LE(offset) !== 0x04034b50) {
    fail(`local header is malformed: ${entry.path}`);
  }
  const localFlags = archive.readUInt16LE(offset + 6);
  const localMethod = archive.readUInt16LE(offset + 8);
  const filenameLength = archive.readUInt16LE(offset + 26);
  const extraLength = archive.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + filenameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (
    dataEnd > archive.length ||
    localFlags !== entry.flags ||
    localMethod !== entry.method
  ) {
    fail(`local header does not match central directory: ${entry.path}`);
  }
  const localName = decodeFilename(archive.subarray(offset + 30, offset + 30 + filenameLength), entry.path);
  const localPath = normalizeArchivePath(localName, {
    directory: localName.endsWith("/"),
    context: entry.path,
  });
  if (localPath !== entry.path) fail(`local filename mismatch: ${entry.path}`);

  const compressed = archive.subarray(dataStart, dataEnd);
  let contents;
  try {
    contents = entry.method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: MAX_FILE_BYTES });
  } catch {
    fail(`could not decompress archive file: ${entry.path}`);
  }
  if (
    contents.length !== entry.uncompressedSize ||
    crc32(contents) !== entry.expectedCrc
  ) {
    fail(`archive file integrity check failed: ${entry.path}`);
  }
  return contents;
}

function safeWorkspacePath(root, relativePath, description) {
  if (
    typeof relativePath !== "string" ||
    relativePath.length === 0 ||
    relativePath.startsWith("/") ||
    relativePath.includes("\\") ||
    relativePath.includes("\0") ||
    /^[a-zA-Z]:/.test(relativePath)
  ) {
    fail(`${description} must be a safe workspace-relative path`);
  }
  const parts = relativePath.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    fail(`${description} must be a safe workspace-relative path`);
  }
  let current = root;
  const target = path.join(root, ...parts);
  for (const part of parts) {
    current = path.join(current, part);
    const stat = lstatIfExists(current);
    if (!stat) continue;
    if (stat.isSymbolicLink()) fail(`${description} must not pass through a symlink`);
    if (current !== target && !stat.isDirectory()) {
      fail(`${description} has a non-directory parent`);
    }
  }
  return current;
}

function findSourcePrefix(entries, destination, explicitPrefix) {
  const filePaths = new Set(entries.filter((entry) => !entry.directory && entry.bytes).map((entry) => entry.path));
  if (explicitPrefix !== undefined) {
    if (explicitPrefix === "") return "";
    const prefix = normalizeArchivePath(explicitPrefix, { context: "sourcePrefix" });
    if (!filePaths.has(`${prefix}/SKILL.md`)) {
      fail(`sourcePrefix does not contain SKILL.md for ${destination}`);
    }
    return prefix;
  }
  if (filePaths.has("SKILL.md")) return "";

  const canonicalPrefix = `.agents/skills/${destination}`;
  if (filePaths.has(`${canonicalPrefix}/SKILL.md`)) return canonicalPrefix;

  const candidates = new Set();
  for (const filePath of filePaths) {
    const marker = filePath.indexOf("/SKILL.md");
    if (marker < 0 || marker + "/SKILL.md".length !== filePath.length) continue;
    const prefix = filePath.slice(0, marker);
    if (!prefix.includes("/")) candidates.add(prefix);
  }
  if (candidates.size === 1) {
    const prefix = [...candidates][0];
    if (filePaths.has(`${prefix}/SKILL.md`)) return prefix;
  }
  fail(`could not determine one package root for ${destination}; set sourcePrefix`);
}

function selectedPackageFiles(entries, destination, sourcePrefix) {
  const selected = new Map();
  const prefix = findSourcePrefix(entries, destination, sourcePrefix);
  for (const entry of entries) {
    if (entry.directory || !entry.bytes || isArchiveMetadata(entry.path)) continue;
    let relativePath;
    if (prefix === "") {
      relativePath = entry.path;
    } else if (entry.path.startsWith(`${prefix}/`)) {
      relativePath = entry.path.slice(prefix.length + 1);
    } else {
      continue;
    }
    if (!relativePath) continue;
    normalizeArchivePath(relativePath, { context: `package file in ${destination}` });
    if (selected.has(relativePath)) fail(`duplicate package file in ${destination}: ${relativePath}`);
    selected.set(relativePath, entry.bytes);
  }
  if (!selected.has("SKILL.md")) fail(`selected package is missing SKILL.md: ${destination}`);
  return selected;
}

function assertSafeDestination(skillsRoot, destination) {
  const packageDirectory = path.join(skillsRoot, destination);
  const stat = lstatIfExists(packageDirectory);
  if (!stat) return;
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail(`destination is not a regular directory: ${destination}`);
  }
}

function writePackage(directory, files) {
  mkdirSync(directory, { recursive: true });
  for (const [relativePath, contents] of files) {
    const target = path.join(directory, ...relativePath.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents, { mode: 0o644, flag: "wx" });
  }
}

/**
 * Install the selected packages named by a workspace-relative manifest.
 * @param {{ root?: string, manifestPath: string }} options
 */
export function installSkillBundles({ root = process.cwd(), manifestPath }) {
  if (typeof manifestPath !== "string" || manifestPath.length === 0) {
    fail("provide a manifestPath");
  }
  const workspaceRoot = realpathSync(root);
  const resolvedManifestPath = safeWorkspacePath(workspaceRoot, manifestPath, "manifest path");
  const manifestStat = lstatSync(resolvedManifestPath);
  if (!manifestStat.isFile()) fail("manifest path must name a regular file");

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(resolvedManifestPath, "utf8"));
  } catch {
    fail("manifest is not valid JSON");
  }
  if (
    manifest?.format !== 1 ||
    !Array.isArray(manifest.packages) ||
    manifest.packages.length === 0
  ) {
    fail("manifest must use format 1 and select at least one package");
  }

  const selected = [];
  const destinations = new Set();
  for (const [index, item] of manifest.packages.entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      fail(`package selection ${index + 1} is malformed`);
    }
    const destination = item.destination;
    if (typeof destination !== "string" || !PACKAGE_SLUG.test(destination)) {
      fail(`package selection ${index + 1} has an invalid destination`);
    }
    if (destinations.has(destination)) fail(`destination selected more than once: ${destination}`);
    destinations.add(destination);
    const archivePath = safeWorkspacePath(workspaceRoot, item.archive, "archive source");
    const entries = readZipEntries(archivePath);
    const files = selectedPackageFiles(entries, destination, item.sourcePrefix);
    selected.push({ destination, files });
  }

  const agentsDirectory = safeWorkspacePath(workspaceRoot, ".agents", "canonical skills parent");
  const skillsRoot = safeWorkspacePath(workspaceRoot, ".agents/skills", "canonical skills parent");
  const stageRoot = mkdtempSync(path.join(tmpdir(), "skill-bundle-install-"));
  const skillsRootExisted = existsSync(skillsRoot);
  const packageStageRoot = path.join(stageRoot, "packages");
  mkdirSync(packageStageRoot);
  const installToken = randomUUID();
  const changes = [];
  let installStage;
  let installed = false;
  try {
    for (const item of selected) {
      const payload = path.join(packageStageRoot, item.destination);
      writePackage(payload, item.files);
      const digest = createHash("sha256");
      for (const [relativePath, contents] of [...item.files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        digest.update(relativePath).update("\0").update(contents);
      }
      item.digest = digest.digest("hex");
    }

    const agentsStat = lstatIfExists(agentsDirectory);
    if (agentsStat && (!agentsStat.isDirectory() || agentsStat.isSymbolicLink())) {
      fail(".agents is not a regular directory");
    }
    if (!agentsStat) mkdirSync(agentsDirectory);
    const skillsStat = lstatIfExists(skillsRoot);
    if (skillsStat && (!skillsStat.isDirectory() || skillsStat.isSymbolicLink())) {
      fail("canonical skills parent must not be a symlink");
    }
    if (!skillsStat) mkdirSync(skillsRoot);

    installStage = path.join(skillsRoot, `.bundle-install-${installToken}`);
    mkdirSync(installStage);
    for (const item of selected) {
      assertSafeDestination(skillsRoot, item.destination);
      const destinationStage = path.join(installStage, item.destination);
      mkdirSync(destinationStage);
      for (const [relativePath] of item.files) {
        const source = path.join(packageStageRoot, item.destination, ...relativePath.split("/"));
        const target = path.join(destinationStage, ...relativePath.split("/"));
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(source, target);
      }
      changes.push({
        destination: path.join(skillsRoot, item.destination),
        backup: path.join(skillsRoot, `.bundle-backup-${item.destination}-${installToken}`),
        staged: destinationStage,
        hadOriginal: existsSync(path.join(skillsRoot, item.destination)),
        backedUp: false,
        installed: false,
      });
    }

    try {
      for (const change of changes) {
        if (change.hadOriginal) {
          if (existsSync(change.backup)) fail(`backup path already exists for ${path.basename(change.destination)}`);
          renameSync(change.destination, change.backup);
          change.backedUp = true;
        }
        renameSync(change.staged, change.destination);
        change.installed = true;
      }
      installed = true;
    } catch (error) {
      const rollbackErrors = [];
      for (const change of [...changes].reverse()) {
        try {
          if (change.installed && existsSync(change.destination)) {
            rmSync(change.destination, { recursive: true, force: true });
          }
          if (change.backedUp && existsSync(change.backup)) {
            renameSync(change.backup, change.destination);
          }
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError.message);
        }
      }
      if (rollbackErrors.length) {
        fail(`installation failed and rollback needs attention: ${rollbackErrors.join("; ")}`);
      }
      throw error;
    }

    for (const change of changes) {
      if (!change.backedUp) continue;
      try {
        rmSync(change.backup, { recursive: true, force: true });
      } catch {
        console.error(
          `[skill-bundle-installer] installed ${path.basename(change.destination)} but retained its owned backup`,
        );
      }
    }
  } finally {
    if (installStage) rmSync(installStage, { recursive: true, force: true });
    rmSync(stageRoot, { recursive: true, force: true });
    if (!installed && !skillsRootExisted && existsSync(skillsRoot) && readdirSync(skillsRoot).length === 0) {
      rmSync(skillsRoot, { recursive: true, force: true });
    }
    if (
      !installed &&
      !skillsRootExisted &&
      existsSync(agentsDirectory) &&
      readdirSync(agentsDirectory).length === 0
    ) {
      rmSync(agentsDirectory, { recursive: true, force: true });
    }
  }

  const summary = selected.map(({ destination, digest }) => ({ destination, sha256: digest }));
  console.log(`[skill-bundle-installer] installed ${summary.length} selected package(s).`);
  return summary;
}

function main(argv) {
  let manifestPath;
  let root = process.cwd();
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--manifest" && argv[index + 1]) {
      manifestPath = argv[++index];
    } else if (argv[index] === "--root" && argv[index + 1]) {
      root = argv[++index];
    } else {
      fail("usage: node scripts/install-skill-bundles.mjs --manifest <workspace-relative-json> [--root <workspace>]");
    }
  }
  if (!manifestPath) {
    fail("usage: node scripts/install-skill-bundles.mjs --manifest <workspace-relative-json> [--root <workspace>]");
  }
  return installSkillBundles({ root, manifestPath });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
