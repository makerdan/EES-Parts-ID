#!/usr/bin/env node
// Execute package lint against raw staged bytes, not checkout filters or the
// working tree. Only installed dependencies are borrowed from the live workspace.
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync,
  openSync, readdirSync, readlinkSync, readSync, rmSync,
  symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const commands = {
  "parts-id": ["--filter", "@workspace/parts-id", "run", "lint"],
  "api-server": ["--filter", "@workspace/api-server", "run", "lint"],
  "mockup-sandbox": ["--filter", "@workspace/mockup-sandbox", "run", "lint"],
  libs: ["run", "lint:libs"],
};
const selected = process.argv.slice(2);
let scratch;
let child;
let interrupted = 0;
let killTimer;

function signalChild(signal) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}
for (const [signal, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(signal, () => {
    interrupted ||= code;
    signalChild(signal);
    // A lint command that ignores TERM must not retain the temporary checkout.
    killTimer ??= setTimeout(() => signalChild("SIGKILL"), 1000);
  });
}

function git(args) {
  const result = spawnSync("git", ["--no-optional-locks", ...args], {
    encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Cannot read staged snapshot: ${result.error?.message || result.stderr}`);
  }
  return result.stdout;
}

function inside(root, path) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}

function exportIndex(destination) {
  const entries = git(["ls-files", "--stage", "-z"]).split("\0").filter(Boolean).map((line) => {
    const match = /^(\d+) ([a-f0-9]+) (\d)\t([\s\S]+)$/.exec(line);
    if (!match || match[3] !== "0") throw new Error("Unmerged or unreadable Git index.");
    const [, mode, oid, , path] = match;
    if (!["100644", "100755", "120000"].includes(mode)) {
      throw new Error(`Unsupported staged file mode ${mode}; cannot safely lint this snapshot.`);
    }
    if (!inside(destination, resolve(destination, path)) || path.split("/").includes("node_modules")) {
      throw new Error("Unsafe staged path in lint snapshot.");
    }
    return { mode, oid, path };
  });
  // Spool the batch outside the checkout: bounded memory, no archive attributes,
  // smudge filters, index refresh, write-tree, or mutation of the real Git index.
  const blobFile = join(scratch, "blobs");
  const output = openSync(blobFile, "w");
  try {
    const result = spawnSync("git", ["cat-file", "--batch"], {
      input: entries.map(({ oid }) => `${oid}\n`).join(""),
      stdio: ["pipe", output, "pipe"],
    });
    if (result.error || result.status !== 0) throw new Error("Cannot export staged Git blobs.");
  } finally { closeSync(output); }
  const input = openSync(blobFile, "r");
  try {
    const byte = Buffer.alloc(1);
    function readExact(size) {
      const data = Buffer.alloc(size);
      let offset = 0;
      while (offset < size) {
        const count = readSync(input, data, offset, size - offset, null);
        if (!count) throw new Error("Truncated staged Git blob.");
        offset += count;
      }
      return data;
    }
    for (const { mode, oid, path } of entries) {
      let header = "";
      while (readSync(input, byte, 0, 1, null) && byte[0] !== 10) header += byte.toString();
      const match = /^([a-f0-9]+) blob (\d+)$/.exec(header);
      if (!match || match[1] !== oid) throw new Error("Invalid staged Git blob.");
      const data = readExact(Number(match[2]));
      if (readExact(1)[0] !== 10) throw new Error("Invalid staged Git blob separator.");
      const target = join(destination, path);
      mkdirSync(dirname(target), { recursive: true });
      if (mode === "120000") symlinkSync(data.toString(), target);
      else writeFileSync(target, data, { mode: mode === "100755" ? 0o755 : 0o644 });
    }
  } finally { closeSync(input); }
  rmSync(blobFile);
}

function linkDependencies(sourceRoot, snapshot) {
  // Recreate the shallow node_modules layout. Workspace links point into the
  // snapshot; registry packages/store remain linked to the installed toolchain.
  // Copy bin wrappers so their relative basedir is the snapshot, not live source.
  function mirror(source, target) {
    mkdirSync(target, { recursive: true });
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      const from = join(source, entry.name);
      const to = join(target, entry.name);
      if (existsSync(to)) throw new Error("Staged files conflict with installed dependencies.");
      if (entry.isDirectory() && (entry.name.startsWith("@") || entry.name === ".bin")) {
        mirror(from, to);
      } else if (entry.isSymbolicLink()) {
        const resolved = resolve(dirname(from), readlinkSync(from));
        const rel = relative(sourceRoot, resolved);
        const workspaceLink = inside(sourceRoot, resolved) && !rel.split(sep).includes("node_modules");
        const destination = workspaceLink ? join(snapshot, rel) : resolved;
        symlinkSync(destination, to);
      } else if (entry.isFile()) copyFileSync(from, to);
      else symlinkSync(from, to);
    }
  }
  // Discover dependency locations from staged package manifests, not unstaged
  // package lists/configuration, and never descend through tracked symlinks.
  function walk(path) {
    if (existsSync(join(path, "package.json"))) {
      const rel = relative(snapshot, path);
      const modules = join(sourceRoot, rel, "node_modules");
      if (existsSync(modules)) mirror(modules, join(path, "node_modules"));
    }
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== "node_modules") walk(join(path, entry.name));
    }
  }
  walk(snapshot);
}

async function main() {
  if (selected.some((name) => !Object.hasOwn(commands, name))) throw new Error("Unknown lint target.");
  const root = git(["rev-parse", "--show-toplevel"]).trim();
  scratch = mkdtempSync(join(tmpdir(), "pre-commit-snapshot-"));
  const snapshot = join(scratch, "workspace");
  mkdirSync(snapshot);
  exportIndex(snapshot);
  linkDependencies(root, snapshot);
  // Git's hook variables must not route commands back into the user's index.
  const env = { ...process.env, INIT_CWD: snapshot, PWD: snapshot };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  let failed = 0;
  for (const name of selected) {
    if (interrupted) break;
    console.log(`[pre-commit] Linting ${name === "libs" ? "lib/" : `artifacts/${name}`} (staged snapshot)...`);
    const status = await new Promise((resolveStatus, reject) => {
      child = spawn("pnpm", commands[name], { cwd: snapshot, env, stdio: "inherit", detached: true });
      child.once("error", reject);
      child.once("close", (code) => resolveStatus(code ?? 1));
    });
    // Also terminate descendants left behind by a command on an interrupted run.
    if (interrupted) signalChild("SIGKILL");
    child = undefined;
    if (status !== 0) failed = 1;
  }
  return interrupted || failed;
}

let status = 1;
try { status = await main(); } catch (error) {
  console.error(`[pre-commit] ERROR: ${error.message}`);
} finally {
  clearTimeout(killTimer);
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}
process.exitCode = interrupted || status;
