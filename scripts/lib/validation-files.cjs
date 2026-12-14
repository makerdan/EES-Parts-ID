// Durable per-file evidence. Cooperative private checkpoints, never authorization.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const bytes = JSON.stringify(value);
  const fd = fs.openSync(file, "wx", 0o600);
  try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const directory = fs.openSync(path.dirname(file), "r");
  try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
}
function settings() {
  const directory = process.env.VALIDATION_FILE_DIRECTORY;
  const fingerprint = process.env.VALIDATION_FILE_FINGERPRINT;
  const group = process.env.VALIDATION_FILE_GROUP;
  if (!directory) return null;
  if (!path.isAbsolute(directory) || !/^[a-f0-9]{64}$/.test(fingerprint || "") || !group) {
    throw new Error("invalid per-file recording context");
  }
  return { directory, fingerprint, group };
}
function record(file, outcome) {
  const context = settings();
  if (!context) return;
  const name = path.resolve(file);
  const entry = { version: 1, file: name, outcome, fingerprint: context.fingerprint, group: context.group };
  write(path.join(context.directory, hash(context.group + "\0" + name) + ".json"), entry);
}
function complete(files, passed) {
  const context = settings();
  if (!context) return;
  const names = files.map((file) => path.resolve(file));
  if (!names.length || new Set(names).size !== names.length) throw new Error("invalid discovered file inventory");
  write(path.join(context.directory, "group-" + hash(context.group) + ".json"),
    { version: 1, group: context.group, fingerprint: context.fingerprint, files: names, passed });
}
function summary(directory, fingerprint) {
  if (!fs.existsSync(directory)) throw new Error("missing per-file checkpoint");
  const records = fs.readdirSync(directory).map((name) => {
    const p = path.join(directory, name);
    const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.uid !== process.getuid() || (st.mode & 0o077) || st.size > 2_000_000) {
        throw new Error("unsafe per-file checkpoint");
      }
      const entry = JSON.parse(fs.readFileSync(fd, "utf8"));
      if (entry.version !== 1 || entry.fingerprint !== fingerprint || typeof entry.group !== "string") {
        throw new Error("per-file fingerprint mismatch");
      }
      return entry;
    } finally { fs.closeSync(fd); }
  });
  const inventories = records.filter((entry) => Array.isArray(entry.files));
  const outcomes = records.filter((entry) => typeof entry.file === "string");
  if (!inventories.length) throw new Error("missing discovered file inventory");
  const seen = new Set();
  for (const inventory of inventories) {
    if (!inventory.passed || !inventory.files.length || new Set(inventory.files).size !== inventory.files.length) {
      throw new Error("incomplete shared-state group");
    }
    for (const file of inventory.files) {
      const key = inventory.group + "\0" + file;
      if (seen.has(key)) throw new Error("duplicate discovered file");
      seen.add(key);
      const matches = outcomes.filter((entry) => entry.group === inventory.group && entry.file === file);
      if (matches.length !== 1 || !["passed", "excluded"].includes(matches[0].outcome)) throw new Error("missing or nonpassing file");
    }
  }
  if (seen.size !== outcomes.length) throw new Error("file inventory differs from actual results");
  return { files: seen.size, fingerprint, digest: hash(JSON.stringify(records.sort((a,b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b))))) };
}
module.exports = { record, complete, summary };
