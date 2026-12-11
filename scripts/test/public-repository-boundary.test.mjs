#!/usr/bin/env node
/**
 * Repository boundary contract.
 *
 * The current tree is the merge-blocking surface. Reachable-history paths are
 * reported as remediation findings because removing them requires an owner-led
 * history rewrite; this check must not imply that such a rewrite happened.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getTierSteps } from "../validation-steps.mjs";
import { createFixtureProofRoot, finishFixtureProofRoot } from "./fixture-proof-lifetime.mjs";
import {
  buildGitHubProtectionSnapshot,
  evaluateGitHubProtectionFreshness,
} from "../lib/github-validation-evidence.mjs";
import {
  HISTORY_CONTENT_LIMITS,
  planHistoryContentBatches,
  scanHistoryContentBatches,
} from "../lib/history-content-batches.mjs";

const ROOT = join(fileURLToPath(new URL("../..", import.meta.url)));
const ALLOWED_ARCHIVES = new Set([
  "artifacts/failure-gate-skill.zip",
  "artifacts/task-triage-skill.zip",
]);
const PUBLIC_LAYOUT_PATH = "data/public/warehouse-zones.csv";
const SECURITY_POLICY_PATH = "SECURITY.md";
const DATA_CLASSIFICATION_PATH = "docs/public-data-classification.md";
const RELEASE_CHECKLIST_PATH = "docs/public-release-checklist.md";
const PROTECTION_STATUS_PATH = "docs/validation/github-protection-status.md";
const SAFE_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "example.test",
  "test.invalid",
  "invalid",
  "localhost",
  "replit.local",
]);
const SAFE_EXAMPLE_VALUES = new Set([
  "dbname",
  "host",
  "__clerk_client_jwt",
  "password",
  "postgres",
  "user",
]);
const PUBLIC_LAYOUT_COLUMNS = [
  "aisle_key",
  "section",
  "is_inventory",
  "svg_x",
  "svg_y",
  "svg_width",
  "svg_height",
  "sort_order",
];
const PUBLIC_DATA_FILES = new Set([
  "data/public/README.md",
  PUBLIC_LAYOUT_PATH,
]);
const MAX_HISTORY_OBJECTS = 50_000;
const MAX_FINDINGS = 200;
const PROVIDER_PULL_REF_PATTERN = /^(?:refs\/pull\/\d+\/(?:head|merge)|refs\/remotes\/pull\/\d+\/(?:head|merge))$/;
const PROTECTION_REPOSITORY = "makerdan/EES-Parts-ID";
const PROTECTION_POLICY = {
  actions: {
    canApprovePullRequestReviews: false,
    defaultWorkflowPermissions: "read",
    shaPinningRequired: true,
  },
  branchProtection: {
    allowDeletions: false,
    allowForcePushes: false,
    enforceAdmins: true,
    requiredConversationResolution: true,
    requiredPullRequestReviews: true,
  },
  selectedActions: {
    githubOwnedAllowed: true,
    patterns: ["pnpm/action-setup@*"],
    policy: "selected",
    verifiedAllowed: false,
  },
  requiredChecks: ["CI / required"],
  strict: true,
};
const PROTECTION_PERMISSIONS = {
  actions: "read",
  contents: "read",
};

function git(args, options = {}) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
}

function gitOptional(args) {
  try {
    return git(args);
  } catch {
    return "";
  }
}

function gitIn(directory, args) {
  return execFileSync("git", args, {
    cwd: directory,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function gitOptionalIn(directory, args) {
  try {
    return gitIn(directory, args);
  } catch {
    return "";
  }
}

function writeGitRaceShim({
  shimDirectory,
  repository,
  raceCommit,
  markerPath,
  targetRef,
  triggerRef,
  environmentPrefix,
  triggerAfterReadCount = 1,
  realGit,
}) {
  const gitShim = join(shimDirectory, "git");
  const envRepository = `${environmentPrefix}_REPO`;
  const envCommit = `${environmentPrefix}_COMMIT`;
  const envMarker = `${environmentPrefix}_MARKER`;
  const readCountPath = `${markerPath}.count`;
  writeFileSync(
    gitShim,
    `#!/usr/bin/env node
const { execFileSync, spawnSync } = require("node:child_process");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");

const realGit = ${JSON.stringify(realGit)};
const repository = ${JSON.stringify(repository)};
const raceCommit = ${JSON.stringify(raceCommit)};
const markerPath = ${JSON.stringify(markerPath)};
const readCountPath = ${JSON.stringify(readCountPath)};
const targetRef = ${JSON.stringify(targetRef)};
const triggerRef = ${JSON.stringify(triggerRef)};
const triggerAfterReadCount = ${JSON.stringify(triggerAfterReadCount)};
const args = process.argv.slice(2);
const result = spawnSync(realGit, args, { stdio: "inherit" });
const status = result.status ?? 1;

if (
  status === 0 &&
  process.env[${JSON.stringify(envRepository)}] === repository &&
  process.env[${JSON.stringify(envCommit)}] === raceCommit &&
  process.env[${JSON.stringify(envMarker)}] === markerPath &&
  !existsSync(markerPath) &&
  args.length === 5 &&
  args[0] === "-C" &&
  args[1] === repository &&
  args[2] === "rev-parse" &&
  args[3] === "--verify" &&
  args[4] === triggerRef
) {
  const readCount = Number.parseInt(existsSync(readCountPath) ? readFileSync(readCountPath, "utf8") : "0", 10) + 1;
  writeFileSync(readCountPath, String(readCount));
  if (readCount >= triggerAfterReadCount && !existsSync(markerPath)) {
    writeFileSync(markerPath, "triggered\\n");
    execFileSync(realGit, ["-C", repository, "update-ref", targetRef, raceCommit], { stdio: "inherit" });
  }
}

process.exit(status);
`,
  );
  chmodSync(gitShim, 0o755);
  return gitShim;
}

function writeGitLockOrderingShim({
  shimDirectory,
  repository,
  lockFile,
  beforeLockMarker,
  afterLockMarker,
  realGit,
}) {
  const gitShim = join(shimDirectory, "git");
  writeFileSync(
    gitShim,
    `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const { existsSync, writeFileSync } = require("node:fs");

const realGit = ${JSON.stringify(realGit)};
const repository = ${JSON.stringify(repository)};
const lockFile = ${JSON.stringify(lockFile)};
const beforeLockMarker = ${JSON.stringify(beforeLockMarker)};
const afterLockMarker = ${JSON.stringify(afterLockMarker)};
const args = process.argv.slice(2);
const result = spawnSync(realGit, args, { stdio: "inherit" });
const status = result.status ?? 1;

if (
  status === 0 &&
  args.length === 5 &&
  args[0] === "-C" &&
  args[1] === repository &&
  args[2] === "rev-parse" &&
  args[3] === "--verify" &&
  args[4] === "HEAD^{commit}"
) {
  writeFileSync(existsSync(lockFile) ? afterLockMarker : beforeLockMarker, "observed\\n");
}

process.exit(status);
`,
  );
  chmodSync(gitShim, 0o755);
  return gitShim;
}

function writeGitHistoryShim({ shimDirectory, repository, counterFile, realGit }) {
  const gitShim = join(shimDirectory, "git");
  writeFileSync(
    gitShim,
    `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");

const realGit = ${JSON.stringify(realGit)};
const repository = ${JSON.stringify(repository)};
const counterFile = ${JSON.stringify(counterFile)};
const args = process.argv.slice(2);
const commandIndex = args[0] === "-C" ? 2 : 0;
const inRepository =
  (args[0] === "-C" && args[1] === repository) ||
  (args[0] !== "-C" && process.cwd() === repository);
const isRevList = inRepository && args[commandIndex] === "rev-list";
let input;

if (inRepository && args[commandIndex] === "for-each-ref" && process.env.BOUNDARY_FIXTURE_FAIL_REFS === "1") {
  process.exit(1);
}

if (isRevList) {
  input = readFileSync(0);
  const refs = input.toString("utf8").trim().split("\\n").filter(Boolean);
  appendFileSync(counterFile, JSON.stringify(refs) + "\\n");
  const failAfter = Number.parseInt(process.env.BOUNDARY_FIXTURE_FAIL_HISTORY_AFTER ?? "", 10);
  const historyCallCount = readFileSync(counterFile, "utf8").trim().split("\\n").filter(Boolean).length;
  if (
    process.env.BOUNDARY_FIXTURE_FAIL_HISTORY === "1" ||
    (Number.isSafeInteger(failAfter) && failAfter > 0 && historyCallCount >= failAfter)
  ) {
    process.exit(1);
  }
}

if (
  inRepository &&
  args[commandIndex] === "cat-file" &&
  args[commandIndex + 1] === "--batch-check" &&
  process.env.BOUNDARY_FIXTURE_EMPTY_METADATA === "1"
) {
  readFileSync(0);
  process.exit(0);
}

if (
  !input &&
  inRepository &&
  args[commandIndex] === "cat-file" &&
  ["--batch-check", "--batch"].includes(args[commandIndex + 1])
) {
  input = readFileSync(0);
}
const result = spawnSync(realGit, args, { input, maxBuffer: 600 * 1024 * 1024 });
if (result.error) {
  process.stderr.write(result.error.message);
  process.exit(1);
}

let output = result.stdout ?? Buffer.alloc(0);
const overflowMarker = process.env.BOUNDARY_FIXTURE_OVER_BOUND_MARKER;
if (isRevList && overflowMarker && !existsSync(overflowMarker)) {
  const additions = [];
  for (let index = 1; index <= 50_001; index += 1) {
    additions.push(index.toString(16).padStart(40, "0") + " history-over-bound-" + index);
  }
  writeFileSync(overflowMarker, "injected\\n");
  output = Buffer.concat([output, Buffer.from(additions.join("\\n") + "\\n")]);
}

if (output.length > 0) process.stdout.write(output);
if (result.stderr?.length > 0) process.stderr.write(result.stderr);
process.exitCode = result.status ?? 1;
`,
  );
  chmodSync(gitShim, 0o755);
  return gitShim;
}

function createHistoryCheckoutFixture() {
  const fixtureRoot = mkdtempSync(join(tmpdir(), "history-completeness-fixture-"));
  const sourceRepository = join(fixtureRoot, "source");
  const shallowCheckout = join(fixtureRoot, "shallow-checkout");
  const completeCheckout = join(fixtureRoot, "complete-checkout");

  try {
    gitIn(fixtureRoot, ["init", "--quiet", sourceRepository]);
    gitIn(sourceRepository, ["config", "user.email", "history-fixture@example.com"]);
    gitIn(sourceRepository, ["config", "user.name", "History Fixture"]);
    writeFileSync(
      join(sourceRepository, "ordinary-source.js"),
      [
        "const API_",
        'KEY = "history-secret-',
        'value-123456";\nexport const revision = "base";\n',
      ].join(""),
    );
    mkdirSync(join(sourceRepository, "exports"), { recursive: true });
    writeFileSync(join(sourceRepository, "exports", "customer.csv"), "customer,email\n1,private@example.test\n");
    gitIn(sourceRepository, ["add", "ordinary-source.js", "exports/customer.csv"]);
    gitIn(sourceRepository, ["commit", "--quiet", "-m", "base fixture revision"]);
    const baseCommit = gitIn(sourceRepository, ["rev-parse", "HEAD"]);
    const branchName = gitIn(sourceRepository, ["branch", "--show-current"]);
    writeFileSync(join(sourceRepository, "ordinary-source.js"), "export const revision = 'approved';\n");
    writeFileSync(
      join(sourceRepository, "branch-only-secret.js"),
      "const API_" + 'KEY = "history-branch-secret-value-123456";\n',
    );
    writeFileSync(join(sourceRepository, "exports", "branch-customer.csv"), "customer,email\n2,branch@example.test\n");
    gitIn(sourceRepository, ["add", "ordinary-source.js", "branch-only-secret.js", "exports/branch-customer.csv"]);
    gitIn(sourceRepository, ["commit", "--quiet", "-m", "approved fixture revision"]);
    const approvedCommit = gitIn(sourceRepository, ["rev-parse", "HEAD"]);
    gitIn(sourceRepository, ["checkout", "--quiet", "-b", "fixture-pull", baseCommit]);
    writeFileSync(
      join(sourceRepository, "pull-only-secret.js"),
      "const API_" + 'KEY = "history-pull-secret-value-123456";\n',
    );
    writeFileSync(join(sourceRepository, "exports", "pull-customer.csv"), "customer,email\n3,pull@example.test\n");
    gitIn(sourceRepository, ["add", "pull-only-secret.js", "exports/pull-customer.csv"]);
    gitIn(sourceRepository, ["commit", "--quiet", "-m", "provider pull fixture revision"]);
    const pullCommit = gitIn(sourceRepository, ["rev-parse", "HEAD"]);
    gitIn(sourceRepository, ["update-ref", "refs/pull/42/head", pullCommit]);
    gitIn(sourceRepository, ["checkout", "--quiet", branchName]);
    gitIn(sourceRepository, ["branch", "-D", "fixture-pull"]);
    gitIn(sourceRepository, ["checkout", "--quiet", "-b", "fixture-pull-two", baseCommit]);
    writeFileSync(
      join(sourceRepository, "pull-second-only-secret.js"),
      "const API_" + 'KEY = "history-pull-second-secret-value-123456";\n',
    );
    writeFileSync(
      join(sourceRepository, "exports", "pull-second-customer.csv"),
      "customer,email\n5,pull-second@example.test\n",
    );
    gitIn(sourceRepository, ["add", "pull-second-only-secret.js", "exports/pull-second-customer.csv"]);
    gitIn(sourceRepository, ["commit", "--quiet", "-m", "second provider pull fixture revision"]);
    const pullSecondCommit = gitIn(sourceRepository, ["rev-parse", "HEAD"]);
    gitIn(sourceRepository, ["update-ref", "refs/pull/43/head", pullSecondCommit]);
    gitIn(sourceRepository, ["checkout", "--quiet", branchName]);
    gitIn(sourceRepository, ["branch", "-D", "fixture-pull-two"]);
    gitIn(sourceRepository, ["checkout", "--quiet", "-b", "fixture-other", baseCommit]);
    writeFileSync(
      join(sourceRepository, "other-only-secret.js"),
      "const API_" + 'KEY = "history-other-secret-value-123456";\n',
    );
    writeFileSync(join(sourceRepository, "exports", "other-customer.csv"), "customer,email\n4,other@example.test\n");
    gitIn(sourceRepository, ["add", "other-only-secret.js", "exports/other-customer.csv"]);
    gitIn(sourceRepository, ["commit", "--quiet", "-m", "other public ref fixture revision"]);
    const otherCommit = gitIn(sourceRepository, ["rev-parse", "HEAD"]);
    gitIn(sourceRepository, ["tag", "archive-v1", otherCommit]);
    gitIn(sourceRepository, ["checkout", "--quiet", branchName]);
    gitIn(sourceRepository, ["branch", "-D", "fixture-other"]);
    const sourceUrl = pathToFileURL(sourceRepository).href;

    execFileSync("git", ["clone", "--quiet", "--depth", "1", sourceUrl, shallowCheckout], {
      cwd: ROOT,
      encoding: "utf8",
    });
    execFileSync("git", ["clone", "--quiet", sourceUrl, completeCheckout], {
      cwd: ROOT,
      encoding: "utf8",
    });
    gitIn(completeCheckout, [
      "fetch",
      "--no-tags",
      "origin",
      "+refs/tags/archive-v1:refs/tags/archive-v1",
    ]);
    gitIn(completeCheckout, ["update-ref", "refs/heads/review/approved", baseCommit]);

    return {
      root: fixtureRoot,
      shallowCheckout,
      completeCheckout,
      branchName,
      baseCommit,
      approvedCommit,
      pullCommit,
      pullSecondCommit,
      otherCommit,
    };
  } catch (error) {
    rmSync(fixtureRoot, { recursive: true, force: true });
    throw error;
  }
}

function runSyncHelper(args, env = {}) {
  const effectiveArgs = [...args];
  if (effectiveArgs.includes("--verify") && !effectiveArgs.includes("--release-record")) {
    const repositoryIndex = effectiveArgs.indexOf("--repo");
    const repository =
      repositoryIndex >= 0 ? effectiveArgs[repositoryIndex + 1] : mkdtempSync(join(tmpdir(), "github-sync-records-"));
    const recordNumber = runSyncHelper.recordNumber++;
    effectiveArgs.push(
      "--release-id",
      `test-release-${recordNumber}`,
      "--release-record",
      join(repository, `.release-record-${recordNumber}.json`),
    );
  }
  const result = spawnSync("bash", [join(ROOT, "scripts/sync-github.sh"), ...effectiveArgs], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}
runSyncHelper.recordNumber = 1;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function withEnvironment(values, callback) {
  const previous = new Map(Object.keys(values).map((name) => [name, process.env[name]]));
  try {
    for (const [name, value] of Object.entries(values)) process.env[name] = value;
    return callback();
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

function trackedPaths() {
  return git(["ls-files", "-z"])
    .split("\0")
    .filter(Boolean)
    .filter((filePath) => existsSync(join(ROOT, filePath)));
}

function isSafeExample(value) {
  const normalized = value.trim();
  return (
    SAFE_EXAMPLE_VALUES.has(normalized.toLowerCase()) ||
    /^(?:x{6,}|fake(?:[-_].*)?|example(?:[-_].*)?|placeholder(?:[-_].*)?|replace(?:[-_]?me)?|your(?:[-_].*)?|test(?:[-_].*)?|jest(?:[-_].*)?|changeme|password)$/i.test(
      normalized,
    ) ||
    /^(?:sk|pk)_test_(?:fake(?:[-_].*)?|configured|abc123|workflow)$/i.test(normalized) ||
    /(?:^|_)x{6,}(?:$|[_-])/i.test(normalized)
  );
}

function pathFinding(filePath) {
  const normalized = filePath.replaceAll("\\", "/").toLowerCase();
  if (ALLOWED_ARCHIVES.has(normalized)) return null;
  if (normalized.startsWith(".agents/skills/.account-projections")) {
    return "generated account skill projection";
  }

  const segments = normalized.split("/");
  const privateDirectories = new Set([
    "attached_assets",
    "uploads",
    "upload",
    "storage",
    "backups",
    "backup",
    "dumps",
    "dump",
  ]);
  if (segments.some((segment) => privateDirectories.has(segment))) {
    return "private upload/storage/export directory";
  }
  if (segments[0] === "exports" || /(^|\/)inventory_export(?:[-_].*)?\./.test(normalized)) {
    return "operational or inventory export";
  }
  if (/(^|\/)warehouse[_-]zones[_-]backup(?:[-_].*)?\./.test(normalized)) {
    return "database-shaped warehouse backup";
  }
  if (/\.(?:sql\.gz|dump|bak|backup|sqlite|sqlite3|db|zip|7z|tar|tgz|gz)$/.test(normalized)) {
    return "database backup or archive";
  }
  if (/\.sql$/.test(normalized) && !normalized.startsWith("lib/db/drizzle/")) {
    return "SQL export outside the migration source directory";
  }
  if (/(?:^|\/)(?:debug|server|request|deployment)[-_].*\.log$/.test(normalized)) {
    return "generated operational log";
  }
  return null;
}

function readableText(filePath, content) {
  if (content !== undefined) return content;
  const bytes = readFileSync(join(ROOT, filePath));
  if (bytes.includes(0)) return null;
  return bytes.toString("utf8");
}

function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      fields.push(field);
      field = "";
    } else {
      field += character;
    }
  }
  if (quoted) return null;
  fields.push(field);
  return fields;
}

function publicDataFindings(filePath, content) {
  const normalized = filePath.replaceAll("\\", "/");
  if (!normalized.toLowerCase().startsWith("data/public/")) return [];
  if (!PUBLIC_DATA_FILES.has(normalized)) return ["unapproved public-data path or file type"];
  if (normalized === "data/public/README.md") return [];

  const text = readableText(filePath, content);
  if (text === null) return ["public layout is not valid UTF-8 CSV"];
  const lines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length < 2) return ["public layout is empty"];

  const header = parseCsvLine(lines[0]);
  if (
    !header ||
    header.length !== PUBLIC_LAYOUT_COLUMNS.length ||
    header.some((column, index) => column !== PUBLIC_LAYOUT_COLUMNS[index])
  ) {
    return ["public layout schema is not approved"];
  }

  const findings = [];
  for (const [lineIndex, line] of lines.slice(1).entries()) {
    const values = parseCsvLine(line);
    if (!values || values.length !== PUBLIC_LAYOUT_COLUMNS.length) {
      findings.push(`public layout row ${lineIndex + 2} has the wrong column count`);
      continue;
    }
    const row = Object.fromEntries(
      PUBLIC_LAYOUT_COLUMNS.map((column, index) => [column, values[index].trim()]),
    );
    if (!/^aisle-\d+$/.test(row.aisle_key)) findings.push("public layout aisle_key has an invalid value type");
    if (row.section !== "" && !/^\d+$/.test(row.section)) {
      findings.push("public layout section has an invalid value type");
    }
    if (!/^[tf]$/.test(row.is_inventory)) {
      findings.push("public layout is_inventory has an invalid value type");
    }
    for (const column of ["svg_x", "svg_y", "svg_width", "svg_height"]) {
      const value = Number(row[column]);
      if (!Number.isFinite(value) || value < 0 || row[column] === "") {
        findings.push(`public layout ${column} has an invalid value type`);
      }
    }
    if (!/^\d+$/.test(row.sort_order)) {
      findings.push("public layout sort_order has an invalid value type");
    }
  }
  return [...new Set(findings)];
}

function contentFindingRecords(filePath, content) {
  const text = readableText(filePath, content);
  if (text === null) return [];

  const findings = [];
  const add = (kind) => findings.push({ filePath, kind });

  if (/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(text)) add("private key material");
  for (const [kind, pattern] of [
    ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
    ["Google API key", /\bAIza[0-9A-Za-z_-]{20,}\b/g],
    ["GitHub token", /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g],
    ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],
    ["Clerk/OpenAI-style key", /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9_-]{20,}\b/g],
  ]) {
    for (const match of text.matchAll(pattern)) {
      const publicClerkKey = kind === "Clerk/OpenAI-style key" && /^pk_(?:test|live)_/.test(match[0]);
      if (!isSafeExample(match[0]) && !publicClerkKey) add(kind);
    }
  }

  for (const match of text.matchAll(/\b(?:postgres(?:ql)?):\/\/([^:\s/]+):([^@\s]+)@/gi)) {
    if (!isSafeExample(match[1]) || !isSafeExample(match[2])) {
      add("database credential in connection URL");
    }
  }

  for (const match of text.matchAll(
    /\b(?:API_KEY|SECRET(?:_KEY)?|PASSWORD|ACCESS_TOKEN|AUTH_TOKEN|DATABASE_URL|(?:CLERK|GITHUB|OPENAI|POE|AWS)_[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD))\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|([a-z0-9][a-z0-9._-]{15,}))/g,
  )) {
    const value = match[1] ?? match[2] ?? match[3] ?? "";
    const assignment = match[0].split(/[:=]/, 1)[0].trim();
    const publicClerkKey = /PUBLISHABLE_KEY$/.test(assignment) && /^pk_(?:test|live)_/.test(value);
    if (
      value &&
      !isSafeExample(value) &&
      !publicClerkKey &&
      !value.startsWith("process.env") &&
      !value.startsWith("$")
    ) {
      add("credential-shaped assignment");
    }
  }

  const packageMetadata = /(?:^|\/)(?:package\.json|pnpm-lock\.yaml)$/.test(filePath);
  if (!packageMetadata) {
    for (const match of text.matchAll(
      /\b[A-Za-z0-9._%+-]+@([A-Za-z](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,})\b/g,
    )) {
      const domain = match[1].toLowerCase();
      const reservedDomain =
        SAFE_EMAIL_DOMAINS.has(domain) ||
        domain.endsWith(".example") ||
        domain.endsWith(".test") ||
        domain.endsWith(".invalid");
      if (!reservedDomain) {
        add("non-synthetic email address");
      }
    }
  }

  if (/(^|\/)(?:fixtures?|seeds?)\//i.test(filePath) && /\b(?:clerk_)?user_[A-Za-z0-9]{15,}\b/.test(text)) {
    add("non-synthetic user fixture identifier");
  }
  return findings;
}

function formatFinding({ filePath, kind }, historical = false) {
  return `${historical ? "historical blob" : filePath}: ${kind}`;
}

function boundedDiagnostics(findings) {
  const lines = [];
  let bytes = 0;
  for (const finding of findings) {
    const line = `  - ${finding}`;
    if (lines.length >= MAX_FINDINGS || bytes + line.length > 12_000) break;
    lines.push(line);
    bytes += line.length;
  }
  if (lines.length < findings.length) {
    lines.push(`  - ${findings.length - lines.length} additional finding(s) omitted.`);
  }
  return lines.join("\n");
}

function contentFindings(filePath, content) {
  return contentFindingRecords(filePath, content).map((finding) => formatFinding(finding));
}

function listValues(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  return String(value ?? "")
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function refObjectMap(refLines) {
  return new Map(
    refLines
      .split("\n")
      .map((line) => line.trim().split(/\s+/, 2))
      .filter(([ref, objectName]) => ref && objectName)
      .map(([ref, objectName]) => [ref, objectName]),
  );
}

function refCandidates(refName) {
  const candidates = [refName];
  if (refName.startsWith("refs/heads/")) {
    candidates.push(`refs/remotes/origin/${refName.slice("refs/heads/".length)}`);
  }
  if (refName.startsWith("refs/pull/")) {
    candidates.push(`refs/remotes/pull/${refName.slice("refs/pull/".length)}`);
  }
  return candidates;
}

function requiredRefObject(refsByName, refName) {
  return refCandidates(refName).map((candidate) => refsByName.get(candidate)).find(Boolean);
}

function historyRefKind(refName) {
  if (PROVIDER_PULL_REF_PATTERN.test(refName)) return "provider-retained pull-request ref";
  if (
    refName.startsWith("refs/heads/") ||
    /^refs\/remotes\/[^/]+\/(?:heads\/)?/.test(refName)
  ) {
    return "branch head";
  }
  return "other public ref";
}

function historyRefNames(repository) {
  return gitIn(repository, ["for-each-ref", "--format=%(refname)"]).split("\n").filter(Boolean);
}

export function fetchProviderPullRefs(repository = ROOT, expectedOrigin) {
  const origin = gitOptionalIn(repository, ["config", "--get", "remote.origin.url"]);
  const trustedOrigin = expectedOrigin
    ? origin === expectedOrigin
    : /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)makerdan\/EES-Parts-ID(?:\.git)?\/?$/.test(origin);
  assert(trustedOrigin, "Public repository history scan is incomplete: origin is not the expected GitHub repository.");
  try {
    execFileSync("git", ["-C", repository, "fetch", "--prune", "--no-tags", "origin", "+refs/pull/*/head:refs/pull/*/head"], {
      encoding: "utf8",
      stdio: "pipe",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    throw new Error("Public repository history scan is incomplete: cannot fetch provider-retained pull-request refs from origin; check GitHub access.");
  }
}

export function historyCompleteness({
  repository = ROOT,
  shallow,
  refs,
  head,
  replaceRefs,
  promisor,
  requiredRefs,
  requiredCommit,
} = {}) {
  const isShallow =
    shallow ?? gitOptionalIn(repository, ["rev-parse", "--is-shallow-repository"]).trim() === "true";
  const refLines =
    refs ?? gitOptionalIn(repository, ["for-each-ref", "--format=%(refname) %(objectname)"]).trim();
  const headOid = head ?? gitOptionalIn(repository, ["rev-parse", "--verify", "HEAD"]).trim();
  const hasReplaceRefs = replaceRefs ?? gitOptionalIn(repository, ["replace", "-l"]).trim();
  const hasPromisor =
    promisor ?? gitOptionalIn(repository, ["config", "--get-regexp", "remote\\..*\\.promisor"]).trim();
  const refsByName = refObjectMap(refLines);
  const requiredRefNames = listValues(requiredRefs ?? process.env.BOUNDARY_REQUIRED_REF);
  const expectedCommit = requiredCommit ?? process.env.BOUNDARY_REQUIRED_COMMIT?.trim();
  const refNames = [...refsByName.keys()];
  const hasBranchHead = refNames.some((refName) => historyRefKind(refName) === "branch head");
  const hasProviderPullRefs = refNames.some((refName) => historyRefKind(refName) === "provider-retained pull-request ref");
  const reasons = [];
  if (isShallow) reasons.push("shallow checkout");
  if (refsByName.size === 0) reasons.push("no complete ref set");
  if (!hasBranchHead) reasons.push("branch heads are absent from the fetched ref set");
  if (!hasProviderPullRefs) reasons.push("provider-retained pull-request refs are absent from the fetched ref set");
  if (!headOid) reasons.push("missing HEAD");
  if (headOid && refsByName.size > 0 && ![...refsByName.values()].includes(headOid)) {
    reasons.push("HEAD is not present in the fetched ref set");
  }
  if (requiredRefNames.some((refName) => !requiredRefObject(refsByName, refName))) {
    reasons.push("required ref is absent");
  }
  if (expectedCommit && headOid !== expectedCommit) {
    reasons.push("required commit does not match HEAD");
  }
  if (
    expectedCommit &&
    requiredRefNames
      .map((refName) => requiredRefObject(refsByName, refName))
      .some((refObject) => refObject && refObject !== expectedCommit)
  ) {
    reasons.push("required ref does not point to the required commit");
  }
  if (hasReplaceRefs) reasons.push("replace refs are active");
  if (hasPromisor) reasons.push("partial clone promises are active");
  return { complete: reasons.length === 0, reasons };
}

export function historyObjects(repository = ROOT) {
  let refNames;
  try {
    refNames = historyRefNames(repository);
  } catch {
    return { bounded: false, reason: "reachable refs could not be completely enumerated", records: [] };
  }

  const refsByKind = new Map();
  for (const refName of refNames) {
    const refKind = historyRefKind(refName);
    const refs = refsByKind.get(refKind) ?? [];
    refs.push(refName);
    refsByKind.set(refKind, refs);
  }

  const recordsByObject = new Map();
  try {
    for (const [refKind, refs] of refsByKind) {
      const output = execFileSync(
        "git",
        ["-C", repository, "rev-list", "--objects", "--stdin"],
        {
          input: `${refs.join("\n")}\n`,
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      for (const line of output.split("\n").filter(Boolean)) {
        const separator = line.indexOf(" ");
        const oid = separator === -1 ? line : line.slice(0, separator);
        const filePath = separator === -1 ? "" : line.slice(separator + 1);
        const existing = recordsByObject.get(oid);
        if (existing) {
          if (!existing.refKinds.includes(refKind)) existing.refKinds.push(refKind);
          if (!existing.filePath && filePath) existing.filePath = filePath;
        } else {
          recordsByObject.set(oid, { oid, filePath, refKinds: [refKind] });
        }
      }
    }
  } catch {
    return { bounded: false, reason: "reachable history objects could not be completely enumerated", records: [] };
  }
  const lines = [...recordsByObject.values()];
  if (lines.length > MAX_HISTORY_OBJECTS) {
    return { bounded: false, reason: "reachable object count exceeds scan limit", records: [] };
  }
  const records = lines;
  if (records.length === 0) return { bounded: true, records: [] };
  let checks;
  try {
    checks = execFileSync("git", ["-C", repository, "cat-file", "--batch-check"], {
      input: `${records.map(({ oid }) => oid).join("\n")}\n`,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return { bounded: false, reason: "reachable object metadata could not be completely read", records: [] };
  }
  const metadata = checks.trimEnd().split("\n").filter(Boolean).map((line) => line.split(" "));
  if (
    metadata.length !== records.length ||
    metadata.some(
      ([oid, type, size, extra], index) =>
        oid !== records[index].oid ||
        !["blob", "tree", "commit", "tag"].includes(type) ||
        !Number.isSafeInteger(Number(size)) ||
        Number(size) < 0 ||
        extra !== undefined,
    )
  ) {
    return { bounded: false, reason: "reachable object metadata could not be completely read", records: [] };
  }
  return {
    bounded: true,
    records: records.map((record, index) => ({
      ...record,
      type: metadata[index]?.[1] ?? "unknown",
      size: Number(metadata[index]?.[2] ?? Number.POSITIVE_INFINITY),
    })),
  };
}

function assertHistoryObjectScanningIsBatched(repository, sharedCommit) {
  for (let index = 0; index < 12; index += 1) {
    gitIn(repository, ["update-ref", `refs/heads/batched/${index}`, sharedCommit]);
    gitIn(repository, ["update-ref", `refs/pull/${100 + index}/head`, sharedCommit]);
    gitIn(repository, ["update-ref", `refs/tags/batched-${index}`, sharedCommit]);
  }

  const refs = historyRefNames(repository);
  const refKinds = [...new Set(refs.map(historyRefKind))];
  assert(refs.length >= 36, "history batching fixture did not include enough duplicate refs");
  const expectedObjects = new Set();
  for (const refName of refs) {
    for (const line of gitIn(repository, ["rev-list", "--objects", refName]).split("\n").filter(Boolean)) {
      expectedObjects.add(line.split(" ", 1)[0]);
    }
  }

  const sharedBlob = gitIn(repository, ["rev-parse", `${sharedCommit}:exports/customer.csv`]);
  const shimDirectory = mkdtempSync(join(tmpdir(), "history-object-batching-"));
  const shimPath = join(shimDirectory, "git");
  const callsPath = join(shimDirectory, "rev-list-calls");
  const previousPath = process.env.PATH;
  const previousRealPath = process.env.PUBLIC_BOUNDARY_TEST_REAL_PATH;
  const previousCallsPath = process.env.PUBLIC_BOUNDARY_TEST_REV_LIST_LOG;
  const previousFailureFlag = process.env.PUBLIC_BOUNDARY_TEST_FAIL_REV_LIST;

  writeFileSync(
    shimPath,
    [
      "#!/bin/sh",
      'for arg in "$@"; do',
      '  if [ "$arg" = "rev-list" ]; then',
      '    printf "rev-list\\n" >> "$PUBLIC_BOUNDARY_TEST_REV_LIST_LOG"',
      '    if [ "${PUBLIC_BOUNDARY_TEST_FAIL_REV_LIST:-0}" = "1" ]; then exit 42; fi',
      "    break",
      "  fi",
      "done",
      'PATH="$PUBLIC_BOUNDARY_TEST_REAL_PATH"',
      "export PATH",
      'exec git "$@"',
      "",
    ].join("\n"),
    { mode: 0o755 },
  );

  try {
    process.env.PATH = `${shimDirectory}:${previousPath ?? ""}`;
    process.env.PUBLIC_BOUNDARY_TEST_REAL_PATH = previousPath ?? "";
    process.env.PUBLIC_BOUNDARY_TEST_REV_LIST_LOG = callsPath;
    process.env.PUBLIC_BOUNDARY_TEST_FAIL_REV_LIST = "0";

    const objects = historyObjects(repository);
    assert(objects.bounded, "batched history-object scan was not complete");
    const actualObjects = new Set(objects.records.map(({ oid }) => oid));
    assert(
      actualObjects.size === expectedObjects.size &&
        [...expectedObjects].every((oid) => actualObjects.has(oid)),
      "batched history-object scan did not preserve the full reachable object set",
    );
    assert(
      readFileSync(callsPath, "utf8").trim().split("\n").filter(Boolean).length === refKinds.length,
      "history-object scan did not use exactly one rev-list traversal per reporting category",
    );

    const sharedRecord = objects.records.find(({ oid }) => oid === sharedBlob);
    assert(sharedRecord, "batched history-object scan omitted an object shared by all refs");
    for (const refKind of refKinds) {
      assert(sharedRecord.refKinds.includes(refKind), `batched history-object scan lost ${refKind} attribution`);
    }

    writeFileSync(callsPath, "");
    process.env.PUBLIC_BOUNDARY_TEST_FAIL_REV_LIST = "1";
    const failed = historyObjects(repository);
    assert(!failed.bounded && failed.records.length === 0, "failed grouped history traversal was accepted");
    assert(
      readFileSync(callsPath, "utf8").trim().split("\n").filter(Boolean).length === 1,
      "failed grouped history traversal continued after the first error",
    );
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    if (previousRealPath === undefined) delete process.env.PUBLIC_BOUNDARY_TEST_REAL_PATH;
    else process.env.PUBLIC_BOUNDARY_TEST_REAL_PATH = previousRealPath;
    if (previousCallsPath === undefined) delete process.env.PUBLIC_BOUNDARY_TEST_REV_LIST_LOG;
    else process.env.PUBLIC_BOUNDARY_TEST_REV_LIST_LOG = previousCallsPath;
    if (previousFailureFlag === undefined) delete process.env.PUBLIC_BOUNDARY_TEST_FAIL_REV_LIST;
    else process.env.PUBLIC_BOUNDARY_TEST_FAIL_REV_LIST = previousFailureFlag;
    rmSync(shimDirectory, { recursive: true, force: true });
  }
}

export function scanHistoricalContentEntries(entries) {
  const findings = [];
  for (const { filePath, content } of entries) {
    for (const finding of contentFindingRecords(filePath, content)) {
      if (findings.length < MAX_FINDINGS) findings.push(formatFinding(finding, true));
    }
  }
  return findings;
}

export function scanHistoricalPathEntries(entries) {
  return [...new Set(entries.map(({ filePath }) => pathFinding(filePath)).filter(Boolean))].sort();
}

export function scanHistoryContents(records, repository = ROOT) {
  return scanHistoryContentBatches(records, {
    readBatch: (batch, maxBuffer) => execFileSync("git", ["-C", repository, "cat-file", "--batch"], {
      input: `${batch.map(({ oid }) => oid).join("\n")}\n`,
      maxBuffer,
    }),
    scanContent: scanHistoricalContentEntries,
    maxFindings: MAX_FINDINGS,
  });
}

export function assertProtectionControlStatuses(document, current) {
  const controlRows = [...document.matchAll(/^\| ([^|\n]+) \| `(verified|stale|unverified|owner-action-required)` \|/gm)];
  assert(controlRows.length === 13, "protection status must classify every provider control");
  if (current) {
    for (const control of ["Secret scanning", "Push protection", "Dependency alerts"]) {
      assert(controlRows.some((row) => row[1] === control && row[2] === "verified"),
        `current protection status must verify ${control}`);
    }
  } else {
    assert(controlRows.every((row) => row[2] === "stale"),
      "stale protection evidence cannot support a current or verified control claim");
    assert(/none of these\s+controls is verified for the current checkout/.test(document),
      "stale protection status must explicitly refuse current release approval");
  }
}

export function assertReleaseDocumentation() {
  const security = readFileSync(join(ROOT, SECURITY_POLICY_PATH), "utf8");
  const classification = readFileSync(join(ROOT, DATA_CLASSIFICATION_PATH), "utf8");
  const checklist = readFileSync(join(ROOT, RELEASE_CHECKLIST_PATH), "utf8");
  const readiness = readFileSync(join(ROOT, "docs/public-repository-readiness.md"), "utf8");
  const protectionStatus = readFileSync(join(ROOT, PROTECTION_STATUS_PATH), "utf8");
  const coverage = readFileSync(join(ROOT, "docs/validation/github-actions-coverage.md"), "utf8");
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");

  for (const phrase of [
    "fetch-depth: 0",
    "fetch-tags: true",
    "refs/pull/*/head:refs/pull/*/head",
    "BOUNDARY_REQUIRED_REF",
    "BOUNDARY_REQUIRED_COMMIT",
  ]) {
    assert(ci.includes(phrase), `CI history checkout is missing "${phrase}"`);
  }

  for (const heading of ["Supported versions", "Reporting a vulnerability", "Secret and credential handling", "Clerk and Replit boundaries"]) {
    assert(security.includes(`## ${heading}`), `security policy is missing "${heading}"`);
  }
  for (const phrase of ["public map/layout data", "Replit Secrets", "database exports", "uploaded files", "Do not commit"]) {
    assert(security.toLowerCase().includes(phrase.toLowerCase()), `security policy is missing "${phrase}"`);
  }

  for (const phrase of ["Public source", "Public layout reference", "Private runtime data", "Private uploaded objects", "Secret material", "Replit-hosted PostgreSQL"]) {
    assert(classification.includes(phrase), `data classification is missing "${phrase}"`);
  }

  for (const phrase of [
    "public-repository-boundary.test.mjs",
    "routeAuthorizationMatrix.integration.test.ts",
    "privateObjectAccess.integration.test.ts",
    "publicWarehouseLayout.integration.test.ts",
    "tracked-tree and history scan",
    "Secret scanning",
    "owner-action-required",
  ]) {
    assert(checklist.includes(phrase), `release checklist is missing "${phrase}"`);
  }
  for (const phrase of [
    "POLICY_REFUSAL",
    "VERIFIED_SYNCHRONIZATION",
    "VERIFICATION_FAILURE",
    "--locked-verify",
    "public-release",
    "coordination lock",
    "--verify",
    "--approved-commit",
    "approved commit ID",
    "--release-id",
    "--release-record",
    "approved_commit_id",
    "verification_status",
  ]) {
    assert(checklist.includes(phrase), `release checklist is missing sync state "${phrase}"`);
    assert(readiness.includes(phrase), `repository readiness is missing sync state "${phrase}"`);
  }

  const statusValues = [...protectionStatus.matchAll(/`(verified|owner-action-required|unverified)`/g)].map((match) => match[1]);
  assert(statusValues.includes("verified"), "protection status does not define verified controls");
  assert(statusValues.includes("unverified"), "protection status does not define unverified evidence");
  for (const control of ["Secret scanning", "Push protection", "Dependency alerts", "Required validation"]) {
    assert(protectionStatus.includes(`| ${control} |`), `protection status is missing "${control}"`);
  }

  const targetRepository = protectionStatus.match(/^\*\*Target repository:\*\*\s+`([^`]+)`\s*$/m)?.[1];
  const targetRevision = protectionStatus.match(/^\*\*Target revision SHA:\*\*\s+`([^`]+)`\s*$/m)?.[1];
  const policyText = protectionStatus.match(/^\*\*Policy context:\*\*\s+`([^`]+)`\s*$/m)?.[1];
  const permissionsText = protectionStatus.match(/^\*\*Permission context:\*\*\s+`([^`]+)`\s*$/m)?.[1];
  const freshnessResult = protectionStatus.match(/^\*\*Freshness result:\*\*\s+`([^`]+)`\s*$/m)?.[1];
  assert(targetRepository, "protection status is missing target repository identity");
  assert(targetRevision, "protection status is missing target revision SHA");
  assert(policyText, "protection status is missing policy context");
  assert(permissionsText, "protection status is missing permission context");
  assert(freshnessResult, "protection status is missing freshness result");

  let policy;
  let permissions;
  try {
    policy = JSON.parse(policyText);
    permissions = JSON.parse(permissionsText);
  } catch {
    throw new Error("protection status policy and permission contexts must be valid JSON");
  }
  const currentContext = {
    repository: PROTECTION_REPOSITORY,
    revisionSha: git(["rev-parse", "--verify", "HEAD^{commit}"]).trim(),
    policy: PROTECTION_POLICY,
    permissions: PROTECTION_PERMISSIONS,
  };
  let snapshot;
  try {
    snapshot = buildGitHubProtectionSnapshot({
      repository: targetRepository,
      revisionSha: targetRevision,
      policy,
      permissions,
      capabilities: {},
      controls: {},
      capturedAt: protectionStatus.match(/^\*\*Assessment date:\*\*\s+([^\s]+)\s*$/m)?.[1],
    });
  } catch (error) {
    throw new Error(`protection status snapshot is incomplete: ${error.message}`);
  }
  const freshness = evaluateGitHubProtectionFreshness(snapshot, currentContext);
  assert(freshnessResult === freshness.status, "protection status freshness result does not match its evidence context");
  assertProtectionControlStatuses(protectionStatus, freshness.current);
  assert(targetRepository === PROTECTION_REPOSITORY, "protection status targets the wrong repository");
  if (freshness.current) {
    assert(targetRevision === currentContext.revisionSha, "protection status targets a stale repository revision");
    assert(JSON.stringify(policy) === JSON.stringify(PROTECTION_POLICY), "protection status policy context is not the release policy");
    assert(JSON.stringify(permissions) === JSON.stringify(PROTECTION_PERMISSIONS),
      "protection status permission context is not the read-only release context");
  }

  const boundaryStep = getTierSteps("fast").find(([name]) => name === "public-repository-boundary");
  assert(boundaryStep?.[1] === "node scripts/test/public-repository-boundary.test.mjs", "boundary guard is not registered in test-fast");
  assert(coverage.includes("| public-repository-boundary | `CI / required` → `pnpm run test-standard-plus:adhoc`"), "boundary guard is not mapped to the existing GitHub validation path");
  assert(ci.split("pnpm run test-standard-plus:adhoc").length - 1 === 1, "CI duplicates or omits the explicit standard-plus ad-hoc command");
}

export function assertSyncHelperFailsClosed({ afterAssertions = () => {} } = {}) {
  // Only Git/shim scratch is disposable. An ancestor can still require the
  // acquiring workers' proof after this function returns or throws.
  const proofRoot = createFixtureProofRoot("github-sync-contract-");
  const scratch = join(proofRoot, "scratch");
  mkdirSync(scratch);
  const repository = join(scratch, "repository");
  mkdirSync(repository);
  return withEnvironment({
    SERIAL_LOCK_FILE: join(proofRoot, "release.lock"),
    SERIAL_LOCK_QUEUE_DIR: join(proofRoot, "queue"),
    SERIAL_LOCK_INHERITED_FILE: "",
    SERIAL_LOCK_HELD_PID: "",
    SERIAL_LOCK_HELD_RESOURCES: "",
    SERIAL_LOCK_HELD_TOKEN: "",
    OWNED_COMMAND_STATE_POINTER: "",
    VALIDATION_STEP_TOKEN: "",
  }, () => assertSyncFixture({ proofRoot, scratch, repository, afterAssertions }));
}

function assertSyncFixture({ proofRoot, scratch, repository, afterAssertions }) {
  try {
    const legacyNoOp = runSyncHelper([]);
    assert(legacyNoOp.status === 2, "legacy no-argument helper call did not return policy-refusal status");
    assert(legacyNoOp.output.includes("POLICY_REFUSAL"), "legacy no-argument refusal was not labeled");

    const directSync = runSyncHelper(["--sync"]);
    assert(directSync.status === 2, "direct GitHub synchronization did not return policy-refusal status");
    assert(directSync.output.includes("POLICY_REFUSAL"), "direct synchronization refusal was not labeled");

    gitIn(repository, ["init", "--quiet"]);
    gitIn(repository, ["config", "user.email", "contract@example.com"]);
    gitIn(repository, ["config", "user.name", "Boundary Contract"]);
    writeFileSync(join(repository, "README.md"), "approved snapshot\n");
    gitIn(repository, ["add", "README.md"]);
    gitIn(repository, ["commit", "--quiet", "-m", "approved snapshot"]);
    const approvedCommit = gitIn(repository, ["rev-parse", "HEAD"]);
    const currentBranch = gitIn(repository, ["branch", "--show-current"]);
    gitIn(repository, ["update-ref", "refs/heads/snapshot/approved", approvedCommit]);

    const lockedReleaseRecordPath = join(repository, "locked-release", "release.json");
    const lockedVerified = runSyncHelper([
      "--locked-verify",
      "--repo",
      repository,
      "--approved-ref",
      "refs/heads/snapshot/approved",
      "--approved-commit",
      approvedCommit,
      "--release-id",
      "locked-release",
      "--release-record",
      lockedReleaseRecordPath,
    ]);
    assert(lockedVerified.status === 0, `locked verification did not pass: ${lockedVerified.output}`);
    assert(lockedVerified.output.includes("VERIFIED_SYNCHRONIZATION"), "locked verification was not labeled");
    assert(existsSync(lockedReleaseRecordPath), "locked verification did not publish its release record");
    assert(
      JSON.parse(readFileSync(lockedReleaseRecordPath, "utf8")).workspace_revision === approvedCommit,
      "locked verification did not capture the immutable workspace revision",
    );

    const orderingRealGit = execFileSync("bash", ["-lc", "command -v git"], { encoding: "utf8" }).trim();
    const orderingShimDirectory = mkdtempSync(join(scratch, "github-sync-lock-ordering-shim-"));
    const orderingLockFile = join(proofRoot, "ordering-release.lock");
    const beforeLockMarker = join(orderingShimDirectory, "head-read-before-lock");
    const afterLockMarker = join(orderingShimDirectory, "head-read-after-lock");
    writeGitLockOrderingShim({
      shimDirectory: orderingShimDirectory,
      repository,
      lockFile: orderingLockFile,
      beforeLockMarker,
      afterLockMarker,
      realGit: orderingRealGit,
    });
    const orderedLockedVerification = runSyncHelper(
      [
        "--locked-verify",
        "--repo",
        repository,
        "--approved-ref",
        "refs/heads/snapshot/approved",
        "--approved-commit",
        approvedCommit,
        "--release-id",
        "ordered-locked-release",
        "--release-record",
        join(repository, "ordered-locked-release", "release.json"),
      ],
      {
        PATH: `${orderingShimDirectory}:${process.env.PATH ?? ""}`,
        SERIAL_LOCK_FILE: orderingLockFile,
      },
    );
    assert(
      orderedLockedVerification.status === 0,
      `ordered locked verification did not pass: ${orderedLockedVerification.output}`,
    );
    assert(!existsSync(beforeLockMarker), "locked verification read HEAD before acquiring the coordination lock");
    assert(existsSync(afterLockMarker), "locked verification did not read HEAD while holding the coordination lock");

    const blockedLockFile = join(proofRoot, "blocked-release.lock");
    const blockedReleaseRecordPath = join(repository, "blocked-release", "release.json");
    const blockedBeforeLockMarker = join(orderingShimDirectory, "blocked-head-read-before-lock");
    const blockedAfterLockMarker = join(orderingShimDirectory, "blocked-head-read-after-lock");
    writeGitLockOrderingShim({
      shimDirectory: orderingShimDirectory,
      repository,
      lockFile: blockedLockFile,
      beforeLockMarker: blockedBeforeLockMarker,
      afterLockMarker: blockedAfterLockMarker,
      realGit: orderingRealGit,
    });
    const blockedVerification = spawnSync(
      "flock",
      [
        "--exclusive",
        `${blockedLockFile}.guard`,
        "bash",
        join(ROOT, "scripts/sync-github.sh"),
        "--locked-verify",
        "--repo",
        repository,
        "--approved-ref",
        "refs/heads/snapshot/approved",
        "--approved-commit",
        approvedCommit,
        "--release-id",
        "blocked-release",
        "--release-record",
        blockedReleaseRecordPath,
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          SERIAL_LOCK_FILE: blockedLockFile,
          SERIAL_LOCK_TIMEOUT_MS: "25",
          SERIAL_LOCK_POLL_MS: "5",
          PATH: `${orderingShimDirectory}:${process.env.PATH ?? ""}`,
        },
      },
    );
    const blockedOutput = `${blockedVerification.stdout ?? ""}${blockedVerification.stderr ?? ""}`;
    assert(blockedVerification.status !== 0, "verification succeeded while repository lock acquisition was blocked");
    assert(
      blockedOutput.includes("[serial-lock]") &&
        blockedOutput.includes("timed out") &&
        blockedOutput.includes("public-release"),
      "lock acquisition failure was not explicit",
    );
    assert(!blockedOutput.includes("VERIFIED_SYNCHRONIZATION"), "blocked verification reported synchronization success");
    assert(!existsSync(blockedReleaseRecordPath), "blocked verification produced release evidence");
    assert(!existsSync(blockedBeforeLockMarker), "blocked verification read HEAD before acquiring the coordination lock");
    assert(!existsSync(blockedAfterLockMarker), "blocked verification read HEAD despite failing to acquire the coordination lock");

    const verified = runSyncHelper([
      "--verify",
      "--repo",
      repository,
      "--expected-revision",
      approvedCommit,
      "--approved-ref",
      "refs/heads/snapshot/approved",
      "--approved-commit",
      approvedCommit,
      "--release-id",
      "release-approval-identity",
      "--release-record",
      join(repository, "release-approval-identity.json"),
    ]);
    assert(verified.status === 0, "exact approved snapshot tree did not verify");
    assert(verified.output.includes("VERIFIED_SYNCHRONIZATION"), "verified synchronization was not labeled");
    assert(verified.output.includes(`approved commit ${approvedCommit}`), "immutable approved commit was not recorded");
    const releaseRecordPath = join(repository, "release-approval-identity.json");
    const releaseRecord = JSON.parse(readFileSync(releaseRecordPath, "utf8"));
    assert(releaseRecord.release_id === "release-approval-identity", "release record is not tied to the reviewed release");
    assert(releaseRecord.approved_ref === "refs/heads/snapshot/approved", "release record lost the approved ref");
    assert(releaseRecord.approved_commit_id === approvedCommit, "release record lost the approved commit identity");
    assert(releaseRecord.workspace_revision === approvedCommit, "release record lost the workspace revision");
    assert(
      releaseRecord.verification_status === "VERIFIED_SYNCHRONIZATION",
      "release record lost the successful verification status",
    );
    assert((statSync(releaseRecordPath).mode & 0o222) === 0, "release record was not made read-only");
    const immutableRecord = readFileSync(releaseRecordPath, "utf8");
    const repeatedVerification = runSyncHelper([
      "--verify",
      "--repo",
      repository,
      "--expected-revision",
      approvedCommit,
      "--approved-ref",
      "refs/heads/snapshot/approved",
      "--approved-commit",
      approvedCommit,
      "--release-id",
      "release-approval-identity",
      "--release-record",
      releaseRecordPath,
    ]);
    assert(repeatedVerification.status === 3, "later verification overwrote an existing release record");
    assert(
      repeatedVerification.output.includes("release record already exists"),
      "existing release record was not protected",
    );
    assert(readFileSync(releaseRecordPath, "utf8") === immutableRecord, "release record changed after later verification");

    writeFileSync(join(repository, "README.md"), "different workspace tree\n");
    gitIn(repository, ["add", "README.md"]);
    gitIn(repository, ["commit", "--quiet", "-m", "different workspace tree"]);
    const mismatchedRevision = gitIn(repository, ["rev-parse", "HEAD"]);
    const mismatch = runSyncHelper([
      "--verify",
      "--repo",
      repository,
      "--expected-revision",
      mismatchedRevision,
      "--approved-ref",
      "refs/heads/snapshot/approved",
      "--approved-commit",
      approvedCommit,
    ]);
    assert(mismatch.status === 3, "mismatched tree did not return verification-failure status");
    assert(mismatch.output.includes("VERIFICATION_FAILURE"), "tree mismatch was not labeled");
    assert(!mismatch.output.includes("VERIFIED_SYNCHRONIZATION"), "tree mismatch was reported as verified");

    const staleExpectedRevision = runSyncHelper([
      "--verify",
      "--repo",
      repository,
      "--expected-revision",
      approvedCommit,
      "--approved-ref",
      "refs/heads/snapshot/approved",
      "--approved-commit",
      approvedCommit,
    ]);
    assert(staleExpectedRevision.status === 3, "stale expected revision did not return verification-failure status");
    assert(staleExpectedRevision.output.includes("expected revision is stale"), "stale expected revision was not classified");
    assert(staleExpectedRevision.output.includes("selected repository workspace"), "stale revision diagnostic did not identify the workspace");
    assert(!staleExpectedRevision.output.includes("VERIFIED_SYNCHRONIZATION"), "stale expected revision was reported as verified");

    gitIn(repository, ["update-ref", `refs/heads/${currentBranch}`, approvedCommit]);
    const mismatchedApproval = runSyncHelper([
      "--verify",
      "--repo",
      repository,
      "--expected-revision",
      approvedCommit,
      "--approved-ref",
      "refs/heads/snapshot/approved",
      "--approved-commit",
      mismatchedRevision,
    ]);
    assert(mismatchedApproval.status === 3, "mismatched approved commit did not return verification-failure status");
    assert(
      mismatchedApproval.output.includes("does not match supplied approved commit"),
      "mismatched approved commit was not classified",
    );
    assert(!mismatchedApproval.output.includes("VERIFIED_SYNCHRONIZATION"), "mismatched approved commit was reported as verified");

    gitIn(repository, ["update-ref", `refs/heads/${currentBranch}`, approvedCommit]);
    const raceCommit = mismatchedRevision;
    const shimDirectory = mkdtempSync(join(scratch, "github-sync-git-shim-"));
    const markerPath = join(shimDirectory, "race-triggered");
    const realGit = execFileSync("bash", ["-lc", "command -v git"], { encoding: "utf8" }).trim();
    writeGitRaceShim({
      shimDirectory,
      repository,
      raceCommit,
      markerPath,
      targetRef: `refs/heads/${currentBranch}`,
      triggerRef: "HEAD^{commit}",
      environmentPrefix: "SYNC_RACE",
      realGit,
    });
    const raced = runSyncHelper(
      [
        "--verify",
        "--repo",
        repository,
        "--expected-revision",
        approvedCommit,
        "--approved-ref",
        "refs/heads/snapshot/approved",
        "--approved-commit",
        approvedCommit,
      ],
      {
        PATH: `${shimDirectory}:${process.env.PATH ?? ""}`,
        SYNC_RACE_REPO: repository,
        SYNC_RACE_COMMIT: raceCommit,
        SYNC_RACE_MARKER: markerPath,
      },
    );
    assert(raced.status === 3, "workspace revision race did not return verification-failure status");
    assert(raced.output.includes("revision changed during verification"), "workspace revision race was not classified");
    assert(!raced.output.includes("VERIFIED_SYNCHRONIZATION"), "workspace revision race was reported as verified");
    rmSync(shimDirectory, { recursive: true, force: true });

    gitIn(repository, ["update-ref", `refs/heads/${currentBranch}`, approvedCommit]);
    const lockedRaceShimDirectory = mkdtempSync(join(scratch, "github-sync-locked-race-shim-"));
    const lockedRaceMarkerPath = join(lockedRaceShimDirectory, "race-triggered");
    const lockedRaceReleaseRecordPath = join(repository, "locked-race-release", "release.json");
    writeGitRaceShim({
      shimDirectory: lockedRaceShimDirectory,
      repository,
      raceCommit,
      markerPath: lockedRaceMarkerPath,
      targetRef: `refs/heads/${currentBranch}`,
      triggerRef: "HEAD^{commit}",
      triggerAfterReadCount: 2,
      environmentPrefix: "SYNC_LOCKED_RACE",
      realGit,
    });
    const lockedRace = runSyncHelper(
      [
        "--locked-verify",
        "--repo",
        repository,
        "--approved-ref",
        "refs/heads/snapshot/approved",
        "--approved-commit",
        approvedCommit,
        "--release-id",
        "locked-race-release",
        "--release-record",
        lockedRaceReleaseRecordPath,
      ],
      {
        PATH: `${lockedRaceShimDirectory}:${process.env.PATH ?? ""}`,
        SYNC_LOCKED_RACE_REPO: repository,
        SYNC_LOCKED_RACE_COMMIT: raceCommit,
        SYNC_LOCKED_RACE_MARKER: lockedRaceMarkerPath,
      },
    );
    assert(lockedRace.status === 3, "locked workspace revision race did not return verification-failure status");
    assert(
      lockedRace.output.includes("revision changed during verification"),
      "locked workspace revision race was not classified",
    );
    assert(!lockedRace.output.includes("VERIFIED_SYNCHRONIZATION"), "locked workspace revision race was reported as verified");
    assert(existsSync(lockedRaceMarkerPath), "locked workspace revision race was not injected");
    assert(!existsSync(lockedRaceReleaseRecordPath), "locked workspace revision race published release evidence");
    assert(
      gitIn(repository, ["rev-parse", "HEAD"]) === raceCommit,
      "locked workspace revision race did not change the workspace revision",
    );
    rmSync(lockedRaceShimDirectory, { recursive: true, force: true });

    gitIn(repository, ["update-ref", `refs/heads/${currentBranch}`, approvedCommit]);
    gitIn(repository, ["update-ref", "refs/heads/snapshot/approved", approvedCommit]);
    const approvedRefShimDirectory = mkdtempSync(join(scratch, "github-sync-approved-ref-shim-"));
    const approvedRefMarkerPath = join(approvedRefShimDirectory, "race-triggered");
    writeGitRaceShim({
      shimDirectory: approvedRefShimDirectory,
      repository,
      raceCommit,
      markerPath: approvedRefMarkerPath,
      targetRef: "refs/heads/snapshot/approved",
      triggerRef: "refs/heads/snapshot/approved^{commit}",
      environmentPrefix: "SYNC_APPROVED_REF_RACE",
      realGit,
    });
    const approvedRefRace = runSyncHelper(
      [
        "--verify",
        "--repo",
        repository,
        "--expected-revision",
        approvedCommit,
        "--approved-ref",
        "refs/heads/snapshot/approved",
        "--approved-commit",
        approvedCommit,
      ],
      {
        PATH: `${approvedRefShimDirectory}:${process.env.PATH ?? ""}`,
        SYNC_APPROVED_REF_RACE_REPO: repository,
        SYNC_APPROVED_REF_RACE_COMMIT: raceCommit,
        SYNC_APPROVED_REF_RACE_MARKER: approvedRefMarkerPath,
      },
    );
    assert(approvedRefRace.status === 3, "approved ref race did not return verification-failure status");
    assert(approvedRefRace.output.includes("approved ref changed during verification"), "approved ref race was not classified");
    assert(!approvedRefRace.output.includes("VERIFIED_SYNCHRONIZATION"), "approved ref race was reported as verified");
    assert(existsSync(approvedRefMarkerPath), "approved ref race was not injected");
    assert(gitIn(repository, ["rev-parse", "HEAD"]) === approvedCommit, "approved ref race changed the workspace revision");
    assert(
      gitIn(repository, ["rev-parse", "refs/heads/snapshot/approved"]) === raceCommit,
      "approved ref race did not move the approved ref",
    );
    rmSync(approvedRefShimDirectory, { recursive: true, force: true });

    gitIn(repository, ["update-ref", `refs/heads/${currentBranch}`, approvedCommit]);
    gitIn(repository, ["update-ref", "refs/pull/1575/head", approvedCommit]);
    const pullRequestRefShimDirectory = mkdtempSync(join(scratch, "github-sync-pull-request-ref-shim-"));
    const pullRequestRefMarkerPath = join(pullRequestRefShimDirectory, "race-triggered");
    writeGitRaceShim({
      shimDirectory: pullRequestRefShimDirectory,
      repository,
      raceCommit,
      markerPath: pullRequestRefMarkerPath,
      targetRef: "refs/pull/1575/head",
      triggerRef: "refs/pull/1575/head^{commit}",
      environmentPrefix: "SYNC_PULL_REQUEST_REF_RACE",
      realGit,
    });
    const pullRequestRefRace = runSyncHelper(
      [
        "--verify",
        "--repo",
        repository,
        "--expected-revision",
        approvedCommit,
        "--approved-ref",
        "refs/pull/1575/head",
        "--approved-commit",
        approvedCommit,
      ],
      {
        PATH: `${pullRequestRefShimDirectory}:${process.env.PATH ?? ""}`,
        SYNC_PULL_REQUEST_REF_RACE_REPO: repository,
        SYNC_PULL_REQUEST_REF_RACE_COMMIT: raceCommit,
        SYNC_PULL_REQUEST_REF_RACE_MARKER: pullRequestRefMarkerPath,
      },
    );
    assert(pullRequestRefRace.status === 3, "pull-request approved ref race did not return verification-failure status");
    assert(
      pullRequestRefRace.output.includes("approved ref changed during verification"),
      "pull-request approved ref race was not classified",
    );
    assert(!pullRequestRefRace.output.includes("VERIFIED_SYNCHRONIZATION"), "pull-request ref race was reported as verified");
    assert(existsSync(pullRequestRefMarkerPath), "pull-request approved ref race was not injected");
    assert(gitIn(repository, ["rev-parse", "HEAD"]) === approvedCommit, "pull-request ref race changed the workspace revision");
    assert(
      gitIn(repository, ["rev-parse", "refs/pull/1575/head"]) === raceCommit,
      "pull-request ref race did not move the approved ref",
    );
    rmSync(pullRequestRefShimDirectory, { recursive: true, force: true });

    const unsupportedRef = runSyncHelper([
      "--verify",
      "--repo",
      repository,
      "--expected-revision",
      approvedCommit,
      "--approved-ref",
      "refs/heads/main",
      "--approved-commit",
      approvedCommit,
    ]);
    assert(unsupportedRef.status === 3, "unsupported approval ref did not fail verification");
    assert(unsupportedRef.output.includes("VERIFICATION_FAILURE"), "unsupported approval ref was not labeled");
    afterAssertions({ proofRoot, repository });
  } finally {
    try {
      rmSync(scratch, { recursive: true, force: true });
    } finally {
      finishFixtureProofRoot(proofRoot);
    }
  }
}

export function scanPaths(paths, contents = new Map()) {
  const findings = [];
  for (const filePath of paths) {
    const pathIssue = pathFinding(filePath);
    if (pathIssue) findings.push(`${filePath}: ${pathIssue}`);
    findings.push(...publicDataFindings(filePath, contents.get(filePath)).map((kind) => `${filePath}: ${kind}`));
    findings.push(...contentFindings(filePath, contents.get(filePath)));
  }
  return findings;
}

export function scanHistoryMetadata(repository = ROOT, objects = historyObjects(repository)) {
  if (!objects.bounded) return [objects.reason];
  const findings = new Set();
  for (const record of objects.records) {
    const pathIssue = pathFinding(record.filePath);
    if (!pathIssue) continue;
    for (const refKind of record.refKinds ?? ["other public ref"]) {
      findings.add(`${refKind}: ${pathIssue}`);
    }
  }
  return [...findings].sort();
}

function assertHistoryContentBatching() {
  const fullBlob = { oid: "a".repeat(40), type: "blob", size: HISTORY_CONTENT_LIMITS.blobBytes };
  const grownHistory = Array.from({ length: 9 }, () => ({ ...fullBlob }));
  const grownPlan = planHistoryContentBatches(grownHistory);
  assert(grownPlan.complete && grownPlan.batches.length === 9,
    "history above the old 512 MiB total must be accepted in bounded batches");
  assert(grownPlan.batches.flat().length === grownHistory.length &&
    grownPlan.batches.every((batch) =>
      batch.reduce((bytes, record) => bytes + record.size, 0) <= HISTORY_CONTENT_LIMITS.batchBytes),
  "history batching omitted records or exceeded its per-read content bound");
  assert(HISTORY_CONTENT_LIMITS.blobBytes === 64 * 1024 * 1024 &&
    HISTORY_CONTENT_LIMITS.totalBytes === 2 * 1024 * 1024 * 1024,
  "history limits must retain the per-blob ceiling and explicit aggregate allowance");
  assert(planHistoryContentBatches(Array.from({ length: 32 }, () => ({ ...fullBlob }))).complete,
    "history exactly at the aggregate bound must be accepted");
  for (const records of [
    [{ ...fullBlob, size: fullBlob.size + 1 }],
    Array.from({ length: 33 }, () => ({ ...fullBlob })),
    [{ ...fullBlob, size: -1 }],
    [{ ...fullBlob, size: 1.5 }],
    [{ ...fullBlob, size: NaN }],
  ]) {
    let dispatched = false;
    const denied = scanHistoryContentBatches(records, {
      readBatch: () => { dispatched = true; throw new Error("must not dispatch"); },
      scanContent: scanHistoricalContentEntries,
      maxFindings: MAX_FINDINGS,
    });
    assert(!denied.complete && !dispatched && denied.scannedBlobs === 0,
      "over-budget or invalid history must fail closed before reading any content");
  }

  const bodies = [
    Buffer.from("ordinary source"),
    Buffer.from("API_" + "KEY=" + "history-secret-value-123456"),
    Buffer.from([0, 1, 2]),
    Buffer.from("API_" + "KEY=" + "history-secret-value-654321"),
    Buffer.from(""),
  ];
  const records = bodies.map((body, index) => ({
    oid: String(index + 1).repeat(40), type: "blob", size: body.length,
    filePath: "private-" + index + ".txt",
    refKinds: [index === 1 ? "provider-retained pull-request ref" : "branch head"],
  }));
  const encode = (batch) => Buffer.concat(batch.flatMap((record) => [
    Buffer.from(`${record.oid} blob ${record.size}\n`),
    bodies[records.indexOf(record)],
    Buffer.from("\n"),
  ]));
  const limits = { batchBytes: 40, blobBytes: 40, totalBytes: 200 };
  const reads = [];
  const scanned = scanHistoryContentBatches(records, {
    limits,
    readBatch: (batch, maxBuffer) => {
      const bytes = batch.reduce((sum, record) => sum + record.size, 0);
      assert(bytes <= limits.batchBytes && maxBuffer === bytes + batch.length * 128,
        "history reader must receive only the bounded batch plus finite header overhead");
      reads.push(batch);
      return encode(batch);
    },
    scanContent: scanHistoricalContentEntries,
    maxFindings: MAX_FINDINGS,
  });
  assert(scanned.complete && scanned.scannedBlobs === records.length && reads.length > 1,
    "multi-batch history must scan every blob including binary and empty bodies");
  assert(scanned.findings.some((finding) => finding.startsWith("provider-retained pull-request ref:")) &&
    scanned.findings.some((finding) => finding.startsWith("branch head:")),
  "later batches must retain findings and their ref categories");
  assert(!scanned.findings.join("\n").includes("history-secret-value") &&
    !scanned.findings.join("\n").includes("private-"),
  "batched history findings must redact values and private paths");
  const cappedReads = [];
  const capped = scanHistoryContentBatches(records, {
    limits,
    readBatch: (batch) => { cappedReads.push(batch); return encode(batch); },
    scanContent: scanHistoricalContentEntries,
    maxFindings: 1,
  });
  assert(capped.complete && capped.findings.length === 1 &&
    capped.scannedBlobs === records.length && cappedReads.length === reads.length,
  "the findings cap must not stop later batches from being scanned");

  const oneRecord = [records[0]];
  const validOutput = encode(oneRecord);
  for (const readBatch of [
    () => Buffer.from("missing header terminator"),
    () => validOutput.subarray(0, validOutput.length - 2),
    () => validOutput.subarray(0, validOutput.length - 1),
    () => Buffer.from(validOutput.toString().replace(" blob 15\n", " blob 14\n")),
    () => Buffer.from(validOutput.toString().replace(records[0].oid, "f".repeat(40))),
    () => Buffer.concat([validOutput, Buffer.from("unexpected")]),
    () => { throw new Error("private path and content must not be echoed"); },
  ]) {
    const failed = scanHistoryContentBatches(oneRecord, {
      limits, readBatch, scanContent: scanHistoricalContentEntries, maxFindings: MAX_FINDINGS,
    });
    assert(!failed.complete && !failed.findings.join("\n").includes("private path"),
      "truncated, inconsistent or unreadable batches must fail closed without exposing Git errors");
  }
  let batchIndex = 0;
  const lateFailure = scanHistoryContentBatches(records, {
    limits,
    readBatch: (batch) => ++batchIndex === 2 ? Buffer.from("truncated") : encode(batch),
    scanContent: scanHistoricalContentEntries,
    maxFindings: MAX_FINDINGS,
  });
  assert(!lateFailure.complete && lateFailure.scannedBlobs > 0,
    "a later-batch failure must invalidate the entire history scan");
}

function runSelfTests() {
  assertHistoryContentBatching();
  assertReleaseDocumentation();
  const protectionStatus = readFileSync(join(ROOT, PROTECTION_STATUS_PATH), "utf8");
  let rejectedStaleClaim = false;
  try {
    assertProtectionControlStatuses(
      protectionStatus.replace("| Secret scanning | `stale` |", "| Secret scanning | `verified` |"),
      false,
    );
  } catch (error) {
    rejectedStaleClaim = /stale protection evidence cannot support/.test(String(error));
  }
  assert(rejectedStaleClaim, "a stale snapshot must reject a verified control");

  const revision = "abcdef0123456789abcdef0123456789abcdef01";
  const context = {
    repository: PROTECTION_REPOSITORY,
    revisionSha: revision,
    policy: PROTECTION_POLICY,
    permissions: PROTECTION_PERMISSIONS,
  };
  const snapshot = buildGitHubProtectionSnapshot({
    ...context,
    capabilities: {},
    controls: {},
  });
  const stale = evaluateGitHubProtectionFreshness(snapshot, {
    ...context,
    revisionSha: "0123456789abcdef0123456789abcdef01234567",
  });
  assert(!stale.current && stale.status === "stale", "stale protection evidence was accepted as current");
  const incomplete = evaluateGitHubProtectionFreshness(snapshot, {
    repository: PROTECTION_REPOSITORY,
    revisionSha: revision,
    policy: PROTECTION_POLICY,
  });
  assert(!incomplete.current && incomplete.status === "stale", "incomplete protection evidence was accepted as current");
  const incompletePolicy = evaluateGitHubProtectionFreshness(snapshot, {
    ...context,
    policy: { requiredChecks: ["CI / required"], strict: true },
  });
  assert(!incompletePolicy.current && incompletePolicy.status === "stale", "incomplete policy evidence was accepted as current");
  assert(incompletePolicy.reasons.includes("policy evidence is incomplete"), "incomplete policy evidence was not reported");
  const wrongRepository = evaluateGitHubProtectionFreshness(snapshot, {
    ...context,
    repository: "another-owner/EES-Parts-ID",
  });
  assert(!wrongRepository.current && wrongRepository.status === "stale", "wrong-repository evidence was accepted as current");

  const policyChanges = [
    ["required pull-request reviews", "branchProtection", { requiredPullRequestReviews: false }],
    ["conversation resolution", "branchProtection", { requiredConversationResolution: false }],
    ["administrator enforcement", "branchProtection", { enforceAdmins: false }],
    ["force-push block", "branchProtection", { allowForcePushes: true }],
    ["branch-deletion block", "branchProtection", { allowDeletions: true }],
    ["default workflow token", "actions", { defaultWorkflowPermissions: "write" }],
    ["workflow-token PR approval", "actions", { canApprovePullRequestReviews: true }],
    ["Actions SHA pinning", "actions", { shaPinningRequired: false }],
    ["selected-actions policy", "selectedActions", { policy: "all" }],
    ["GitHub-owned Actions allowlist", "selectedActions", { githubOwnedAllowed: false }],
    ["verified marketplace Actions allowlist", "selectedActions", { verifiedAllowed: true }],
    ["selected Actions pattern allowlist", "selectedActions", { patterns: ["actions/checkout@*"] }],
  ];
  for (const [label, section, change] of policyChanges) {
    const changedContext = {
      ...context,
      policy: {
        ...context.policy,
        [section]: { ...context.policy[section], ...change },
      },
    };
    const changed = evaluateGitHubProtectionFreshness(snapshot, changedContext);
    assert(!changed.current && changed.status === "stale", `${label} policy change was accepted as current`);
    assert(changed.reasons.includes("policy evidence changed"), `${label} policy change did not report changed policy evidence`);
  }

  assertSyncHelperFailsClosed();

  const synthetic = new Map([
    [
      PUBLIC_LAYOUT_PATH,
      [
        PUBLIC_LAYOUT_COLUMNS.join(","),
        "aisle-1,1,t,0,0,10,10,0",
      ].join("\n"),
    ],
    ["fixtures/synthetic-users.json", '{"email":"worker@example.com","id":"fixture-user-001"}'],
    ["lib/db/drizzle/0040_example.sql", "CREATE TABLE example (id integer);"],
  ]);
  assert(scanPaths([...synthetic.keys()], synthetic).length === 0, "safe examples/layout were rejected");

  const archive = scanPaths(["exports/inventory_export.csv"], new Map([["exports/inventory_export.csv", "vendor,catalog"]]));
  assert(archive.some((finding) => finding.includes("exports/inventory_export.csv")), "export path negative control was not rejected");

  const upload = scanPaths(["attached_assets/customer.pdf"], new Map([["attached_assets/customer.pdf", "not inspected"]]));
  assert(upload.some((finding) => finding.includes("attached_assets/customer.pdf")), "upload path negative control was not rejected");

  const accountProjection = scanPaths(
    [".agents/skills/.account-projections/private-skill/SKILL.md"],
    new Map([[".agents/skills/.account-projections/private-skill/SKILL.md", "# private account skill"]]),
  );
  assert(accountProjection.some((finding) => finding.includes("generated account skill projection")), "account projection negative control was not rejected");

  const credential = ["API_", "KEY=", "not-a-placeholder-secret-value-123456"].join("");
  const credentialFindings = scanPaths(["fixture.txt"], new Map([["fixture.txt", credential]]));
  assert(credentialFindings.some((finding) => finding.includes("fixture.txt")), "credential negative control was not rejected");
  assert(
    !credentialFindings.some((finding) => finding.includes("not-a-placeholder-secret-value-123456")),
    "credential diagnostics exposed a matched value",
  );

  const generatedCredential = [
    ["DATABASE_", "URL="].join(""),
    ["postgresql://", "real-user:real-password", "@", "db.example.com/app"].join(""),
  ].join("");
  const generatedFindings = scanPaths(
    ["artifacts/parts-id/static-build/index.js"],
    new Map([["artifacts/parts-id/static-build/index.js", generatedCredential]]),
  );
  assert(
    generatedFindings.some((finding) => finding.includes("database credential in connection URL")),
    "generated output was not scanned",
  );
  assert(!generatedFindings.some((finding) => finding.includes("real-password")), "generated diagnostics exposed a matched value");

  const generatedContact = ["maintainer@", ["vendor", "co"].join(".")].join("");
  const generatedContactFindings = scanPaths(
    ["artifacts/parts-id/static-build/contact.js"],
    new Map([["artifacts/parts-id/static-build/contact.js", generatedContact]]),
  );
  assert(
    generatedContactFindings.some((finding) => finding.includes("non-synthetic email")),
    "generated bundle contact data was not rejected",
  );

  const versionedPatchPath = "patches/image-size@2.0.4.patch changes compatibility entry points";
  const versionedPatchFindings = scanPaths(
    ["docs/validation/image-size-audit-review.md"],
    new Map([["docs/validation/image-size-audit-review.md", versionedPatchPath]]),
  );
  assert(
    !versionedPatchFindings.some((finding) => finding.includes("non-synthetic email")),
    "a versioned package patch path was misclassified as an email address",
  );

  const userDataFindings = scanPaths(
    ["fixtures/production-users.json"],
    new Map([["fixtures/production-users.json", `{"email":"${["person@", "private.example.com"].join("")}"}`]]),
  );
  assert(userDataFindings.some((finding) => finding.includes("non-synthetic email")), "user-data negative control was not rejected");
  assert(
    !scanPaths(
      ["data/public/unsafe.csv"],
      new Map([["data/public/unsafe.csv", ["id,email\n1,x", "@", "y.com"].join("")]]),
    ).every((finding) => !finding.includes("unapproved public-data")),
    "unapproved public data was accepted",
  );

  const unsafeLayout = "aisle_key,section,is_inventory,secret\naisle-1,1,t,customer";
  assert(
    scanPaths([PUBLIC_LAYOUT_PATH], new Map([[PUBLIC_LAYOUT_PATH, unsafeLayout]])).some((finding) =>
      finding.includes("public layout schema"),
    ),
    "unsafe public layout schema was accepted",
  );
  assert(
    !historyCompleteness({ shallow: true, refs: "refs/heads/main abc", head: "abc" }).complete,
    "shallow history was accepted",
  );
  assert(
    historyCompleteness({
      refs: "refs/remotes/origin/main abc\nrefs/pull/42/head abc",
      head: "abc",
      requiredRefs: ["refs/heads/main"],
      requiredCommit: "abc",
    }).complete,
    "complete required history refs were rejected",
  );
  const missingRequiredRef = historyCompleteness({
    refs: "refs/remotes/origin/main abc",
    head: "abc",
    requiredRefs: ["refs/pull/42/merge"],
    requiredCommit: "abc",
  });
  assert(!missingRequiredRef.complete && missingRequiredRef.reasons.includes("required ref is absent"), "missing required ref was accepted");
  const mismatchedRequiredCommit = historyCompleteness({
    refs: "refs/remotes/origin/main older\nrefs/pull/42/head older",
    head: "abc",
    requiredRefs: ["refs/heads/main"],
    requiredCommit: "abc",
  });
  assert(
    !mismatchedRequiredCommit.complete &&
      mismatchedRequiredCommit.reasons.includes("required ref does not point to the required commit"),
    "required ref commit mismatch was accepted",
  );

  const checkoutFixture = createHistoryCheckoutFixture();
  try {
    const missingProviderRefs = historyCompleteness({
      repository: checkoutFixture.completeCheckout,
      requiredRefs: [`refs/heads/${checkoutFixture.branchName}`],
      requiredCommit: checkoutFixture.approvedCommit,
    });
    assert(
      !missingProviderRefs.complete &&
        missingProviderRefs.reasons.includes("provider-retained pull-request refs are absent from the fetched ref set"),
      "a normal clone without provider refs was accepted",
    );
    let rejectedWrongOrigin = false;
    try {
      fetchProviderPullRefs(checkoutFixture.completeCheckout);
    } catch (error) {
      rejectedWrongOrigin = error.message.includes("origin is not the expected GitHub repository");
    }
    assert(rejectedWrongOrigin, "fetch accepted an untrusted origin");
    const unavailableOrigin = pathToFileURL(join(checkoutFixture.root, "unavailable")).href;
    gitIn(checkoutFixture.completeCheckout, ["remote", "set-url", "origin", unavailableOrigin]);
    let rejectedUnavailableOrigin = false;
    try {
      fetchProviderPullRefs(checkoutFixture.completeCheckout, unavailableOrigin);
    } catch (error) {
      rejectedUnavailableOrigin = error.message.includes("cannot fetch provider-retained pull-request refs");
    }
    assert(rejectedUnavailableOrigin, "failed provider fetch was accepted");
    gitIn(checkoutFixture.completeCheckout, ["remote", "set-url", "origin", pathToFileURL(join(checkoutFixture.root, "source")).href]);
    fetchProviderPullRefs(checkoutFixture.completeCheckout, pathToFileURL(join(checkoutFixture.root, "source")).href);
    assert(
      gitIn(checkoutFixture.completeCheckout, ["rev-parse", "refs/pull/42/head"]) === checkoutFixture.pullCommit,
      "provider pull refs were not fetched into the normal clone",
    );
    assert(
      gitIn(checkoutFixture.completeCheckout, ["rev-parse", "refs/pull/43/head"]) ===
        checkoutFixture.pullSecondCommit,
      "the complete provider pull-ref set was not fetched into the normal clone",
    );
    const shallowCheckout = historyCompleteness({
      repository: checkoutFixture.shallowCheckout,
      requiredRefs: [`refs/heads/${checkoutFixture.branchName}`],
      requiredCommit: checkoutFixture.approvedCommit,
    });
    assert(
      !shallowCheckout.complete && shallowCheckout.reasons.includes("shallow checkout"),
      "real shallow checkout was accepted as complete history",
    );

    const missingCheckoutRef = historyCompleteness({
      repository: checkoutFixture.completeCheckout,
      requiredRefs: ["refs/pull/44/head"],
      requiredCommit: checkoutFixture.approvedCommit,
    });
    assert(
      !missingCheckoutRef.complete && missingCheckoutRef.reasons.includes("required ref is absent"),
      "real checkout with a missing pull-request ref was accepted",
    );

    const mismatchedCheckoutCommit = historyCompleteness({
      repository: checkoutFixture.completeCheckout,
      requiredRefs: ["refs/heads/review/approved"],
      requiredCommit: checkoutFixture.approvedCommit,
    });
    assert(
      !mismatchedCheckoutCommit.complete &&
        mismatchedCheckoutCommit.reasons.includes("required ref does not point to the required commit"),
      "real checkout with a mismatched required ref commit was accepted",
    );

    const completeCheckout = historyCompleteness({
      repository: checkoutFixture.completeCheckout,
      requiredRefs: [`refs/heads/${checkoutFixture.branchName}`],
      requiredCommit: checkoutFixture.approvedCommit,
    });
    assert(completeCheckout.complete, "real complete checkout was rejected");

    const shimDirectory = join(checkoutFixture.root, "git-shim");
    mkdirSync(shimDirectory);
    const historyCallFile = join(checkoutFixture.root, "history-calls.jsonl");
    writeFileSync(historyCallFile, "");
    const realGit = process.env.PATH
      .split(":")
      .map((directory) => join(directory, "git"))
      .find((candidate) => existsSync(candidate) && (statSync(candidate).mode & 0o111) !== 0);
    assert(realGit, "could not find the real Git executable for the history fixture");
    writeGitHistoryShim({
      shimDirectory,
      repository: checkoutFixture.completeCheckout,
      counterFile: historyCallFile,
      realGit,
    });
    const fixturePath = `${shimDirectory}:${process.env.PATH}`;
    const fixtureObjects = withEnvironment({ PATH: fixturePath }, () =>
      historyObjects(checkoutFixture.completeCheckout),
    );
    assert(fixtureObjects.bounded, "real complete checkout history objects were not bounded");
    const expectedFixtureRefs = gitIn(checkoutFixture.completeCheckout, ["for-each-ref", "--format=%(refname)"])
      .split("\n")
      .filter(Boolean);
    const historyWalks = readFileSync(historyCallFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const expectedCategories = new Set(expectedFixtureRefs.map(historyRefKind));
    assert(
      historyWalks.length === expectedCategories.size && historyWalks.length < expectedFixtureRefs.length,
      "history enumeration did not reduce walks to one per finding category",
    );
    assert(
      historyWalks.every((refs) => refs.length > 0 && refs.every((ref) => historyRefKind(ref) === historyRefKind(refs[0]))),
      "a batched history walk mixed finding categories",
    );
    const enumeratedFixtureRefs = historyWalks.flat();
    assert(
      new Set(enumeratedFixtureRefs).size === expectedFixtureRefs.length &&
        JSON.stringify([...enumeratedFixtureRefs].sort()) === JSON.stringify([...expectedFixtureRefs].sort()),
      "batched history enumeration omitted or duplicated a public ref",
    );

    const sharedBlobOid = gitIn(checkoutFixture.completeCheckout, [
      "rev-parse",
      `${checkoutFixture.baseCommit}:ordinary-source.js`,
    ]);
    const sharedBlob = fixtureObjects.records.find(({ oid }) => oid === sharedBlobOid);
    assert(
      sharedBlob &&
        ["branch head", "provider-retained pull-request ref", "other public ref"].every((kind) =>
          sharedBlob.refKinds.includes(kind),
        ),
      "an object shared across ref categories lost its reachability classifications",
    );
    const categoryExclusiveBlobs = [
      {
        oid: gitIn(checkoutFixture.completeCheckout, [
          "rev-parse",
          `${checkoutFixture.approvedCommit}:branch-only-secret.js`,
        ]),
        refKind: "branch head",
      },
      {
        oid: gitIn(checkoutFixture.completeCheckout, [
          "rev-parse",
          `${checkoutFixture.pullCommit}:pull-only-secret.js`,
        ]),
        refKind: "provider-retained pull-request ref",
      },
      {
        oid: gitIn(checkoutFixture.completeCheckout, [
          "rev-parse",
          `${checkoutFixture.otherCommit}:other-only-secret.js`,
        ]),
        refKind: "other public ref",
      },
      {
        oid: gitIn(checkoutFixture.completeCheckout, [
          "rev-parse",
          `${checkoutFixture.pullSecondCommit}:pull-second-only-secret.js`,
        ]),
        refKind: "provider-retained pull-request ref",
      },
    ];
    for (const { oid, refKind } of categoryExclusiveBlobs) {
      const record = fixtureObjects.records.find((entry) => entry.oid === oid);
      assert(
        record?.refKinds.length === 1 && record.refKinds[0] === refKind,
        `category-exclusive history was not preserved for ${refKind}`,
      );
    }
    const fixtureContent = scanHistoryContents(fixtureObjects.records, checkoutFixture.completeCheckout);
    assert(
      fixtureContent.findings.some((finding) => finding.includes("branch head: credential-shaped assignment")),
      "branch-exclusive historical content was not scanned through branch heads",
    );
    assert(
      fixtureContent.findings.some((finding) => finding.includes("provider-retained pull-request ref: credential-shaped assignment")),
      "provider-exclusive historical content was not scanned through pull-request refs",
    );
    assert(
      fixtureContent.findings.some((finding) => finding.includes("other public ref: credential-shaped assignment")),
      "other-public-ref-exclusive historical content was not scanned",
    );
    writeFileSync(historyCallFile, "");
    const fixtureMetadata = withEnvironment({ PATH: fixturePath }, () =>
      scanHistoryMetadata(checkoutFixture.completeCheckout),
    );
    const metadataWalks = readFileSync(historyCallFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert(
      metadataWalks.length === expectedCategories.size &&
        JSON.stringify(metadataWalks.flat().sort()) === JSON.stringify([...expectedFixtureRefs].sort()),
      "metadata scanning did not enumerate every fixture ref in category batches",
    );
    assert(
      fixtureMetadata.includes("branch head: operational or inventory export"),
      "branch-head historical path diagnostics were not classified",
    );
    assert(
      fixtureMetadata.includes("provider-retained pull-request ref: operational or inventory export"),
      "provider-retained pull-request historical path diagnostics were not classified separately",
    );
    assert(
      fixtureMetadata.includes("other public ref: operational or inventory export"),
      "other-public-ref historical path diagnostics were not classified separately",
    );

    const missingRefs = withEnvironment(
      { PATH: fixturePath, BOUNDARY_FIXTURE_FAIL_REFS: "1" },
      () => historyObjects(checkoutFixture.completeCheckout),
    );
    assert(!missingRefs.bounded && missingRefs.records.length === 0, "unreadable public refs were accepted");
    const incompleteHistory = withEnvironment(
      { PATH: fixturePath, BOUNDARY_FIXTURE_FAIL_HISTORY: "1" },
      () => historyObjects(checkoutFixture.completeCheckout),
    );
    assert(!incompleteHistory.bounded && incompleteHistory.records.length === 0, "failed history enumeration was accepted");
    writeFileSync(historyCallFile, "");
    const laterBatchFailure = withEnvironment(
      { PATH: fixturePath, BOUNDARY_FIXTURE_FAIL_HISTORY_AFTER: "2" },
      () => historyObjects(checkoutFixture.completeCheckout),
    );
    const failedBatchCalls = readFileSync(historyCallFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert(
      !laterBatchFailure.bounded &&
        laterBatchFailure.records.length === 0 &&
        failedBatchCalls.length === 2,
      "a later category failure exposed partial history from an earlier category",
    );
    const incompleteMetadata = withEnvironment(
      { PATH: fixturePath, BOUNDARY_FIXTURE_EMPTY_METADATA: "1" },
      () => historyObjects(checkoutFixture.completeCheckout),
    );
    assert(
      !incompleteMetadata.bounded && incompleteMetadata.records.length === 0,
      "incomplete object metadata was accepted",
    );
    const overBoundHistory = withEnvironment(
      {
        PATH: fixturePath,
        BOUNDARY_FIXTURE_OVER_BOUND_MARKER: join(checkoutFixture.root, "over-bound-injected"),
      },
      () => historyObjects(checkoutFixture.completeCheckout),
    );
    assert(
      !overBoundHistory.bounded &&
        overBoundHistory.reason === "reachable object count exceeds scan limit" &&
        overBoundHistory.records.length === 0,
      "history exceeding the object bound was accepted",
    );
    assert(
      !fixtureContent.findings.join("\n").includes("history-secret-value-123456") &&
        !fixtureContent.findings.join("\n").includes("history-branch-secret-value-123456") &&
        !fixtureContent.findings.join("\n").includes("history-pull-secret-value-123456") &&
        !fixtureContent.findings.join("\n").includes("history-pull-second-secret-value-123456") &&
        !fixtureContent.findings.join("\n").includes("history-other-secret-value-123456") &&
        !fixtureContent.findings.join("\n").includes("ordinary-source.js"),
      "historical diagnostics exposed a value or raw path",
    );
    assertHistoryObjectScanningIsBatched(checkoutFixture.completeCheckout, checkoutFixture.baseCommit);
  } finally {
    rmSync(checkoutFixture.root, { recursive: true, force: true });
  }

  const pathOnlyHistory = scanHistoricalPathEntries([
    { filePath: "ordinary-source.js" },
    { filePath: "exports/customer.csv" },
  ]);
  assert(pathOnlyHistory.some((finding) => finding.includes("export")), "history path classification missed the export path");
  assert(
    scanHistoricalPathEntries([{ filePath: "ordinary-source.js" }]).length === 0,
    "path-only history scan reported a content finding",
  );
  const historicalSecret = scanHistoricalContentEntries([
    {
      filePath: ["private-", "customer-export.txt"].join(""),
      content: "API_" + "KEY=" + "history-secret-value-123456",
    },
  ]);
  assert(historicalSecret.length > 0, "historical content negative control was not rejected");
  assert(!historicalSecret.join("\n").includes("history-secret-value-123456"), "historical diagnostics exposed a matched value");
  assert(!historicalSecret.join("\n").includes("private-customer-export.txt"), "historical diagnostics exposed a private path");

  const selfFindings = scanPaths(["scripts/test/public-repository-boundary.test.mjs"]);
  assert(
    !selfFindings.some((finding) => finding.includes("not-a-placeholder-secret-value-123456")),
    "scanner source is exempt from its own content checks",
  );
}

function main() {
  runSelfTests();
  const findings = scanPaths(trackedPaths());
  assert(
    findings.length === 0,
    [
      "Public repository boundary violations detected:",
      boundedDiagnostics(findings),
      "Remove the private file or replace the credential/data with a synthetic example.",
    ].join("\n"),
  );

  fetchProviderPullRefs();
  const completeness = historyCompleteness();
  assert(
    completeness.complete,
    `Public repository history scan is incomplete: ${completeness.reasons.join(", ")}.`,
  );
  const objects = historyObjects();
  assert(objects.bounded, `Public repository history scan is incomplete: ${objects.reason}.`);
  const historyFindings = scanHistoryMetadata(ROOT, objects);
  // Negative control: exceeding the total budget must fail closed, never skip silently.
  const perBlobCount = Math.floor(HISTORY_CONTENT_LIMITS.totalBytes / HISTORY_CONTENT_LIMITS.blobBytes) + 1;
  const overBudget = scanHistoryContents(Array.from({ length: perBlobCount }, (_, index) => ({
    oid: index.toString(16).padStart(40, "0"),
    type: "blob",
    size: HISTORY_CONTENT_LIMITS.blobBytes,
  })));
  assert(
    overBudget.complete === false && overBudget.scannedBlobs === 0 &&
      overBudget.findings.some((finding) => finding.includes("bounded content budget")),
    "history content scan must fail closed when its bounded budget is exceeded",
  );
  const historyContent = scanHistoryContents(objects.records);
  assert(
    historyContent.complete,
    `Public repository history content scan is incomplete: ${historyContent.findings[0]}.`,
  );
  console.log(
    `Public repository boundary: ${trackedPaths().length} tracked paths checked; ` +
      `${historyFindings.length} historical private path category(ies) require owner-led remediation; ` +
      `${historyContent.scannedBlobs} reachable blobs scanned for protected content.`,
  );
  if (historyFindings.length > 0) {
    console.log("Historical remediation includes private path categories; raw historical paths are intentionally redacted.");
  }
  if (historyContent.findings.length > 0) {
    console.log(
      `Historical protected-content findings: ${historyContent.findings.length}` +
        (historyContent.findings.length === MAX_FINDINGS ? " (output capped)." : "."),
    );
  }
}

if (
  process.argv[1] &&
  relative(process.cwd(), process.argv[1]) === relative(process.cwd(), fileURLToPath(import.meta.url))
) {
  // Importing scanner exports must not clear an importing caller's ownership.
  // Only the standalone suite is a private fixture enrollment/result root.
  await import("./private-fixture-root.mjs");
  main();
}