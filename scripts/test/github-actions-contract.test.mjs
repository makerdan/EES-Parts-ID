#!/usr/bin/env node
/**
 * Deterministic repository contract for the GitHub Actions installation.
 *
 * This deliberately validates the tracked workflow text rather than querying
 * GitHub. Remote activation, required-check settings, and live run evidence
 * belong to the dependent activation task.
 */
import nodeAssert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { getTierSteps } from "../validation-steps.mjs";
import {
  buildGitHubProtectionSnapshot,
  buildGitHubCapabilityReport,
  buildGitHubSecurityControlReport,
  buildGitHubValidationEvidenceBundle,
  collectGitHubValidationEvidence,
  evaluateGitHubValidationEvidence,
  evaluateGitHubProtectionFreshness,
  inspectOptionalRuntimeSkillMirror,
  MAX_PAGINATION_FAILURES,
} from "../lib/github-validation-evidence.mjs";

const root = join(fileURLToPath(new URL("../..", import.meta.url)));
const canonicalSkillDir = join(root, ".agents", "skills", "install-github-actions");
const canonicalSkillPath = join(canonicalSkillDir, "SKILL.md");
const runtimeSkillDir = join(root, ".local", "custom_skills", "install-github-actions");
const workflowDir = join(root, ".github", "workflows");
const actionPath = join(root, ".github", "actions", "setup-node-pnpm", "action.yml");
const immutableArrayToStringSqlPath = join(root, "lib", "db", "drizzle", "immutable_array_to_string.sql");
const inventoryChipTextSqlPath = join(root, "lib", "db", "drizzle", "inventory_chip_text.sql");
const coveragePath = join(root, "docs", "validation", "github-actions-coverage.md");
const parityReportPath = join(root, "docs", "validation", "ci-validation-parity.md");
const replitConfigPath = join(root, ".replit");
const postMergeScriptPath = join(root, "scripts", "post-merge.sh");
const protectionStatusPath = join(root, "docs", "validation", "github-protection-status.md");
const installationPath = join(root, "docs", "validation", "github-actions-installation.md");
const workflowRoleManifest = Object.freeze({
  ciAggregator: {
    path: "ci.yml",
    required: true,
    requiredStatuses: ["CI / required"],
  },
  reusableNative: {
    path: "lidar-measure-tests.yml",
    required: false,
    requiredStatuses: [],
  },
  scheduledAudit: {
    path: "scheduled-audit.yml",
    required: true,
    requiredStatuses: [],
  },
  readmeMaintenanceWriter: {
    path: "sync-readme.yml",
    required: true,
    requiredStatuses: [],
  },
});
const fastContractChecks = new Map([
  ["audio-playback-worklet-contract", "node scripts/test/audio-playback-worklet-contract.test.mjs"],
  ["api-suite-floor-contract", "node scripts/test/api-suite-floor-contract.test.mjs"],
  ["api-fixture-ownership-contract", "node scripts/test/api-fixture-ownership-contract.test.mjs"],
  ["ci-validation-parity-contract", "node scripts/test/ci-validation-parity-contract.test.mjs"],
  [
    "ci-validation-parity-revision-contract",
    "node scripts/test/ci-validation-parity-revision-contract.test.mjs",
  ],
  ["protected-map-timeout-contract", "node scripts/test/protected-map-timeout-contract.test.mjs"],
  ["api-spec-typecheck-contract", "node scripts/test/api-spec-typecheck-contract.test.mjs"],
  ["github-actions-contract", "node scripts/test/github-actions-contract.test.mjs"],
  ["api-route-authorization-contract", "node scripts/test/api-route-authorization-contract.test.mjs"],
  ["ai-provider-startup-export-contract", "node scripts/test/ai-provider-startup-export-contract.test.mjs"],
  ["poe-setup-targeted-correction-contract", "node skill-previews/poe-setup/targeted-correction-contract.test.mjs"],
  ["skill-mirror-status-contract", "node scripts/test/skill-mirror-status-contract.test.mjs"],
  [
    "canonical-skill-bundle-contract",
    "node scripts/test/canonical-skill-bundle-contract.test.mjs",
  ],
  ["dependency-security-contract", "node scripts/test/dependency-security-contract.test.mjs"],
  ["parts-id-dependency-contract", "node scripts/test/parts-id-dependency-contract.test.mjs"],
  ["browser-bundle-contract", "node scripts/test/browser-bundle-dependency-contract.test.mjs"],
  ["browser-bundle-dependency-contract", "node scripts/check-browser-bundles.mjs"],
  ["dead-exports-contract", "node scripts/test/dead-exports-contract.test.mjs"],
  ["dead-code-policy-contract", "node scripts/test/dead-code-policy-contract.test.mjs"],
  ["patched-dependencies-contract", "node scripts/test/patched-dependencies.test.mjs"],
  ["port-authority-contract", "node scripts/test-port-authority.mjs"],
  ["replit-config-contract", "node scripts/test/replit-config-contract.test.mjs"],
  ["validation-runtime-contract", "node scripts/test/validation-runtime-contract.test.mjs"],
  ["validation-parity-contract", "node scripts/test/validation-parity-contract.test.mjs"],
]);
const protectionReportBuilders = new Set([
  "buildGitHubCapabilityReport",
  "buildGitHubSecurityControlReport",
]);
const incompleteProtectionEvidenceMarker = "github-protection-freshness: allow-incomplete";

function read(path) {
  return readFileSync(path, "utf8");
}

function assertRegularFile(path, description) {
  assert(statSync(path).isFile(), `${description} must be a regular file`);
}

function workflow(name) {
  return read(join(workflowDir, name));
}

function trackedWorkflowNames() {
  const prefix = ".github/workflows/";
  const paths = execFileSync("git", ["ls-files", "-z", "--", ".github/workflows"], {
    cwd: root,
    encoding: "utf8",
  }).split("\0").filter(Boolean);
  assert(paths.length > 0, "tracked workflow inventory is empty");
  for (const path of paths) {
    assert(path.startsWith(prefix), `tracked workflow path escaped ${prefix}: ${path}`);
  }
  return paths
    .filter((path) => existsSync(join(root, path)))
    .map((path) => path.slice(prefix.length));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function protectionReportCallSites(files) {
  const callSites = [];
  for (const [path, source] of Object.entries(files)) {
    const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    const lines = source.split(/\r?\n/);
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const builderName = ts.isIdentifier(node.expression)
          ? node.expression.text
          : ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : undefined;
        if (protectionReportBuilders.has(builderName)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
          const options = node.arguments[1];
          const propertyNames = new Set(
            options && ts.isObjectLiteralExpression(options)
              ? options.properties
                .filter((property) => ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property))
                .map((property) => property.name.getText(sourceFile).replace(/^['"]|['"]$/g, ""))
              : [],
          );
          callSites.push({
            path,
            line: line + 1,
            builderName,
            hasSnapshot: propertyNames.has("snapshot"),
            hasCurrentContext: propertyNames.has("currentContext"),
            allowIncomplete: lines.slice(Math.max(0, line - 2), line + 1)
              .some((text) => text.includes(incompleteProtectionEvidenceMarker)),
          });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sourceFile);
  }
  return callSites;
}

function validateProtectionReportCallSites(files) {
  return protectionReportCallSites(files).filter(
    (call) => !call.allowIncomplete && (!call.hasSnapshot || !call.hasCurrentContext),
  );
}

function trackedProtectionReportSources() {
  const paths = execFileSync(
    "git",
    ["ls-files", "-z", "--", "*.js", "*.jsx", "*.mjs", "*.cjs", "*.ts", "*.tsx"],
    { cwd: root, encoding: "utf8" },
  ).split("\0").filter(Boolean);
  return Object.fromEntries(
    paths
      // A tracked source file may be intentionally deleted in the working
      // tree while a generated contract is being migrated. Do not make this
      // read-only inventory fail before it can inspect the remaining sources.
      .filter((path) => existsSync(join(root, path)))
      .filter((path) => path !== "scripts/lib/github-validation-evidence.mjs")
      .map((path) => [path, read(join(root, path))]),
  );
}

function validateProtectionReportFreshnessContract() {
  const callSites = protectionReportCallSites(trackedProtectionReportSources());
  nodeAssert.equal(callSites.length, 6, "tracked protection-report builder call-site inventory drifted");
  nodeAssert.deepEqual(
    callSites.filter((call) => call.allowIncomplete).map(({ path, builderName }) => ({ path, builderName })),
    [{
      path: "scripts/test/github-actions-contract.test.mjs",
      builderName: "buildGitHubCapabilityReport",
    }],
    "only the intentional stale-result fixture may omit freshness evidence",
  );
  nodeAssert.deepEqual(
    validateProtectionReportCallSites(trackedProtectionReportSources()),
    [],
    "protection-report builder calls must pass both snapshot and currentContext",
  );

  const unsafe = {
    "future-consumer.mjs": [
      "buildGitHubSecurityControlReport(evidence);",
      "buildGitHubCapabilityReport(evidence, { snapshot });",
      "buildGitHubSecurityControlReport(evidence, { currentContext });",
    ].join("\n"),
  };
  const unsafeCalls = validateProtectionReportCallSites(unsafe);
  nodeAssert.equal(unsafeCalls.length, 3, "negative control must detect every incomplete freshness call");
  nodeAssert.equal(unsafeCalls[0].hasSnapshot, false);
  nodeAssert.equal(unsafeCalls[0].hasCurrentContext, false);
  nodeAssert.equal(unsafeCalls[1].hasSnapshot, true);
  nodeAssert.equal(unsafeCalls[1].hasCurrentContext, false);
  nodeAssert.equal(unsafeCalls[2].hasSnapshot, false);
  nodeAssert.equal(unsafeCalls[2].hasCurrentContext, true);
}

function jobBlocks(text) {
  const jobsStart = text.indexOf("\njobs:");
  assert(jobsStart >= 0, "workflow is missing jobs:");
  const body = text.slice(jobsStart).split("\n").slice(1);
  const blocks = [];
  let current = null;
  for (const line of body) {
    const match = line.match(/^  ([A-Za-z0-9_-]+):\s*$/);
    if (match) {
      current = { name: match[1], text: "" };
      blocks.push(current);
    }
    if (current) current.text += `${line}\n`;
  }
  return blocks;
}

const README_DEFAULT_REF_GUARD =
  "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

function validateReadmeDefaultRefPolicy(text) {
  const errors = [];
  const syncJob = jobBlocks(text).find((block) => block.name === "sync");
  const guard = syncJob?.text.match(/^\s+if:\s*(.+?)\s*$/m)?.[1];
  if (guard !== README_DEFAULT_REF_GUARD) {
    errors.push("sync-readme.yml: writer eligibility must require schedule/default-branch dispatch");
  }

  const checkoutIndex = text.indexOf("      - name: Checkout default branch for maintenance");
  const copyIndex = text.indexOf("      - name: Copy replit.md to README.md");
  const checkoutStep = checkoutIndex >= 0 && copyIndex > checkoutIndex
    ? text.slice(checkoutIndex, copyIndex)
    : "";
  if (!/^\s+ref:\s*\$\{\{\s*github\.event\.repository\.default_branch\s*\}\}\s*$/m.test(checkoutStep)) {
    errors.push("sync-readme.yml: checkout must explicitly select the repository default branch before copying");
  }

  return errors;
}

function evaluateReadmeWriterFixture(text, { eventName, ref, defaultBranch }) {
  const syncJob = jobBlocks(text).find((block) => block.name === "sync");
  const guard = syncJob?.text.match(/^\s+if:\s*(.+?)\s*$/m)?.[1];
  const selectsDefaultBranch =
    /^\s+ref:\s*\$\{\{\s*github\.event\.repository\.default_branch\s*\}\}\s*$/m.test(text);
  const eligible =
    guard === README_DEFAULT_REF_GUARD
    && ["schedule", "workflow_dispatch"].includes(eventName)
    && ref === `refs/heads/${defaultBranch}`;
  return {
    eligible,
    checkoutRef: eligible && selectsDefaultBranch ? defaultBranch : null,
  };
}

function validateReadmeWriterFixtures(text) {
  const fixtures = [
    {
      name: "manual dispatch on the default branch",
      eventName: "workflow_dispatch",
      ref: "refs/heads/main",
      defaultBranch: "main",
      eligible: true,
      checkoutRef: "main",
    },
    {
      name: "manual dispatch on a feature branch",
      eventName: "workflow_dispatch",
      ref: "refs/heads/feature/readme-edit",
      defaultBranch: "main",
      eligible: false,
      checkoutRef: null,
    },
    {
      name: "scheduled run on a non-main default branch",
      eventName: "schedule",
      ref: "refs/heads/trunk",
      defaultBranch: "trunk",
      eligible: true,
      checkoutRef: "trunk",
    },
    {
      name: "unexpected event on the default branch",
      eventName: "push",
      ref: "refs/heads/main",
      defaultBranch: "main",
      eligible: false,
      checkoutRef: null,
    },
  ];

  for (const fixture of fixtures) {
    const result = evaluateReadmeWriterFixture(text, fixture);
    nodeAssert.equal(result.eligible, fixture.eligible, `${fixture.name}: writer eligibility`);
    nodeAssert.equal(result.checkoutRef, fixture.checkoutRef, `${fixture.name}: selected checkout ref`);
  }

  const withoutGuard = text.replace(/^    if:.*\n/m, "");
  nodeAssert(
    validateReadmeDefaultRefPolicy(withoutGuard).some((error) =>
      error.includes("writer eligibility must require schedule/default-branch dispatch")),
    "negative fixture without the job guard must fail",
  );

  const withoutCheckoutRef = text.replace(/^\s+ref:\s*\$\{\{[^}\n]+\}\}\s*\n/m, "");
  nodeAssert(
    validateReadmeDefaultRefPolicy(withoutCheckoutRef).some((error) =>
      error.includes("checkout must explicitly select the repository default branch")),
    "negative fixture without an explicit checkout ref must fail",
  );
}

function actionReferences(text) {
  return [...text.matchAll(/^\s+uses:\s+([^\s#]+)\s*$/gm)].map((match) => match[1]);
}

function requiredStatusNames(text) {
  return jobBlocks(text)
    .flatMap((block) => [...block.text.matchAll(/^\s+name:\s+(.+?)\s*$/gm)].map((match) => match[1].trim()))
    .filter((name) => /\brequired\b|\bmerge gate\b/i.test(name));
}

function validateWorkflowRoleManifest(files) {
  const errors = [];
  const rolesByPath = new Map();

  for (const [role, contract] of Object.entries(workflowRoleManifest)) {
    if (rolesByPath.has(contract.path)) {
      errors.push(`workflow role manifest maps ${contract.path} to multiple roles`);
    }
    rolesByPath.set(contract.path, role);

    if (!files[contract.path]) {
      if (contract.required) {
        errors.push(`workflow role ${role} is missing its required path ${contract.path}`);
      }
      continue;
    }

    if (role === "reusableNative") {
      const text = files[contract.path];
      if (!/^  workflow_call:/m.test(text)) {
        errors.push(`${contract.path}: reusable-native role must expose workflow_call`);
      }
      if (/^\s{2}(pull_request|merge_group|push|workflow_dispatch):/m.test(text)) {
        errors.push(`${contract.path}: reusable-native role must not bypass the CI aggregator`);
      }
    }
  }

  for (const name of Object.keys(files)) {
    if (!rolesByPath.has(name)) {
      errors.push(`${name}: workflow is not assigned to a declared role`);
    }
  }

  const statusOccurrences = new Map();
  for (const [name, text] of Object.entries(files)) {
    const role = rolesByPath.get(name);
    for (const status of requiredStatusNames(text)) {
      const occurrences = statusOccurrences.get(status) ?? [];
      occurrences.push({ name, role });
      statusOccurrences.set(status, occurrences);

      if (!role) {
        errors.push(`${name}: unclassified workflow introduces required-looking status ${status}`);
      } else if (role !== "ciAggregator") {
        errors.push(`${name}: non-aggregator role ${role} introduces required-looking status ${status}`);
      } else if (!workflowRoleManifest.ciAggregator.requiredStatuses.includes(status)) {
        errors.push(`${name}: aggregator introduces undeclared required-looking status ${status}`);
      }
    }
  }

  for (const status of workflowRoleManifest.ciAggregator.requiredStatuses) {
    const occurrences = statusOccurrences.get(status) ?? [];
    if (!occurrences.some(({ role }) => role === "ciAggregator")) {
      errors.push(`workflow role ciAggregator is missing required status ${status}`);
    }
  }

  for (const [status, occurrences] of statusOccurrences) {
    if (occurrences.length > 1) {
      errors.push(
        `required-looking status ${status} is declared by multiple workflow jobs: ${
          occurrences.map(({ name }) => name).join(", ")
        }`,
      );
    }
  }

  return errors;
}

function validateWorkflowContract(files, coverage) {
  const errors = [];
  const ci = files[workflowRoleManifest.ciAggregator.path];
  const audit = files[workflowRoleManifest.scheduledAudit.path];
  errors.push(...validateScheduledAuditPolicy(audit));
  const readme = files[workflowRoleManifest.readmeMaintenanceWriter.path];
  errors.push(...validateReadmeWriterSafety(readme));
  assertRegularFile(immutableArrayToStringSqlPath, "immutable_array_to_string provisioning SQL");
  assertRegularFile(inventoryChipTextSqlPath, "inventory_chip_text provisioning SQL");
  errors.push(...validateReadmeDefaultRefPolicy(readme));

  const immutableArrayToStringSql = read(immutableArrayToStringSqlPath);
  nodeAssert.match(
    immutableArrayToStringSql,
    /CREATE OR REPLACE FUNCTION public\.immutable_array_to_string\s*\(\s*arr text\[\],\s*sep text\s*\)/s,
    "immutable_array_to_string provisioning SQL has the wrong argument contract",
  );
  nodeAssert.match(
    immutableArrayToStringSql,
    /RETURNS text[\s\S]*LANGUAGE sql[\s\S]*IMMUTABLE[\s\S]*PARALLEL SAFE/,
    "immutable_array_to_string provisioning SQL must define an immutable parallel-safe SQL function",
  );

  const inventoryChipTextSql = read(inventoryChipTextSqlPath);
  nodeAssert.match(
    inventoryChipTextSql,
    /CREATE OR REPLACE FUNCTION public\.inventory_chip_text\s*\(\s*vendor text,\s*catalog text,\s*description text,\s*ai_keywords text\[\]\s*\)/s,
    "inventory_chip_text provisioning SQL has the wrong argument contract",
  );
  nodeAssert.match(
    inventoryChipTextSql,
    /RETURNS text[\s\S]*LANGUAGE sql[\s\S]*IMMUTABLE/,
    "inventory_chip_text provisioning SQL must define an immutable SQL function",
  );

  for (const [name, text] of Object.entries(files)) {
    if (!/^permissions:\s*$/m.test(text)) errors.push(`${name}: missing top-level permissions`);
    if (!/^concurrency:\s*$/m.test(text)) errors.push(`${name}: missing concurrency`);
    const hasWritePermission = /^permissions:\s+write-all\s*$/m.test(text)
      || /^\s+[A-Za-z0-9_-]+:\s+write\s*$/m.test(text);
    if (hasWritePermission && name !== "sync-readme.yml") {
      errors.push(`${name}: write permissions are restricted to the README maintenance workflow`);
    }
    if (/^  pull_request_target:/m.test(text)) {
      errors.push(`${name}: untrusted pull-request target trigger is not allowed`);
    }
    if (/^  pull_request:/m.test(text) && hasWritePermission) {
      errors.push(`${name}: pull-request workflows must not grant contents write`);
    }
    for (const block of jobBlocks(text)) {
      const callsReusableWorkflow = /^\s+uses:\s+\.\/\.github\/workflows\//m.test(block.text);
      if (!callsReusableWorkflow && !/^\s+timeout-minutes:\s*[1-9]\d*\s*$/m.test(block.text)) {
        errors.push(`${name}/${block.name}: missing finite timeout-minutes`);
      }
    }
    for (const reference of actionReferences(text)) {
      if (reference.startsWith("./")) continue;
      if (!/@[0-9a-f]{40}$/.test(reference)) {
        errors.push(`${name}: mutable or malformed action reference ${reference}`);
      }
    }
  }

  const setupReferences = actionReferences(read(actionPath));
  const setupAction = read(actionPath);
  assert(/node-version-file:\s*\.node-version/.test(setupAction), "setup-node-pnpm: Node must come from .node-version");
  assert(/same exact runtime contract/.test(setupAction), "setup-node-pnpm: exact runtime contract must be documented");
  for (const reference of setupReferences) {
    if (!/@[0-9a-f]{40}$/.test(reference)) {
      errors.push(`setup-node-pnpm: mutable or malformed action reference ${reference}`);
    }
  }
  if (setupReferences.some((reference) => reference.startsWith("actions/checkout@"))) {
    errors.push("setup-node-pnpm: local composite action cannot perform the initial checkout");
  }

  for (const role of ["ciAggregator", "reusableNative", "scheduledAudit"]) {
    const name = workflowRoleManifest[role].path;
    const text = files[name];
    if (!text) continue;
    const checkoutIndex = text.indexOf("uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683");
    const setupIndex = text.indexOf("uses: ./.github/actions/setup-node-pnpm");
    if (checkoutIndex < 0 || setupIndex < 0 || checkoutIndex > setupIndex) {
      errors.push(`${name}: pinned checkout must run before the local setup action`);
    }
  }

  for (const event of ["pull_request:", "merge_group:", "push:", "workflow_dispatch:"]) {
    if (!new RegExp(`^  ${event.replace(":", "\\:")}`, "m").test(ci)) {
      errors.push(`ci.yml: missing ${event.replace(":", "")} event`);
    }
  }
  if (!/^    branches:\s*\[main\]\s*$/m.test(ci)) errors.push("ci.yml: push is not limited to main");
  if (/pull_request:/.test(audit) || /pull_request:/.test(readme)) {
    errors.push("maintenance workflows must not execute untrusted pull-request code");
  }
  if (!/^  schedule:/m.test(audit) || !/^  workflow_dispatch:/m.test(audit)) errors.push("scheduled-audit.yml: missing schedule/manual events");
  if (!/^  schedule:/m.test(readme) || !/^  workflow_dispatch:/m.test(readme)) errors.push("sync-readme.yml: missing schedule/manual events");
  if (!/branch="automation\/sync-readme"/.test(readme) || !/compare\/main\.\.\.\$\{branch\}\?expand=1/.test(readme)) {
    errors.push("sync-readme.yml: protected-branch maintenance must publish a reviewable automation branch");
  }
  if (/git push origin "HEAD:\$\{GITHUB_REF_NAME\}"/.test(readme)) {
    errors.push("sync-readme.yml: must not push maintenance changes directly to the protected default branch");
  }

  if (!/^permissions:\n\s+contents:\s+read\s*$/m.test(ci)) errors.push("ci.yml: must default to read-only contents");
  if (/contents:\s+write/.test(ci) || /contents:\s+write/.test(audit)) {
    errors.push("validation workflows must not grant contents write");
  }
  if (/(^|\n)\s*(secrets|environment|production|DEPLOY|PUBLISH)/i.test(ci)) {
    errors.push("pull-request validation contains a production/write credential boundary");
  }

  const ciJobs = jobBlocks(ci);
  const validate = ciJobs.find((block) => block.name === "validate");
  const required = ciJobs.find((block) => block.name === "required");
  if (!validate) errors.push("ci.yml: missing validate job");
  if (!required) errors.push("ci.yml: missing stable required job");
  if (validate && !/uses:\s+\.\.\/?\.github\/actions\/setup-node-pnpm|uses:\s+\.\/\.github\/actions\/setup-node-pnpm/.test(validate.text)) {
    errors.push("ci.yml/validate: does not use the repository setup component");
  }
  if (validate && !/run:\s+pnpm --filter @workspace\/db run push-force/.test(validate.text)) {
    errors.push("ci.yml/validate: missing explicit database schema preparation");
  }
  if (validate) {
    const readinessIndex = validate.text.indexOf("name: Wait for PostgreSQL readiness");
    const trigramIndex = validate.text.indexOf("name: Enable PostgreSQL trigram extension");
    const immutableArrayProvisionIndex = validate.text.indexOf("name: Provision immutable_array_to_string function");
    const immutableArrayVerificationIndex = validate.text.indexOf("name: Verify immutable_array_to_string function");
    const schemaPreparationIndex = validate.text.indexOf("name: Prepare isolated PostgreSQL schema");
    const functionProvisionIndex = validate.text.indexOf("name: Provision inventory_chip_text function");
    const functionVerificationIndex = validate.text.indexOf("name: Verify inventory_chip_text function");
    const canonicalValidationIndex = validate.text.indexOf("name: Run the canonical standard-plus validation tier");
    const trigramCommands = validate.text.match(
      /run:\s+psql "\$DATABASE_URL" --set=ON_ERROR_STOP=1 --command="CREATE EXTENSION IF NOT EXISTS pg_trgm;"/g,
    ) ?? [];
    const immutableArrayProvisionCommands = validate.text.match(
      /run:\s+psql "\$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=lib\/db\/drizzle\/immutable_array_to_string\.sql/g,
    ) ?? [];
    const functionProvisionCommands = validate.text.match(
      /run:\s+psql "\$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=lib\/db\/drizzle\/inventory_chip_text\.sql/g,
    ) ?? [];

    if (trigramCommands.length !== 1) {
      errors.push("ci.yml/validate: must enable pg_trgm exactly once with fail-closed psql");
    }
    if (immutableArrayProvisionCommands.length !== 1) {
      errors.push(
        "ci.yml/validate: immutable_array_to_string must be provisioned exactly once with fail-closed psql",
      );
    }
    if (!/to_regprocedure\('immutable_array_to_string\(text\[\],text\)'\)/.test(validate.text)) {
      errors.push("ci.yml/validate: immutable_array_to_string signature verification is missing");
    }
    if (functionProvisionCommands.length !== 1) {
      errors.push(
        "ci.yml/validate: inventory_chip_text must be provisioned exactly once with fail-closed psql",
      );
    }
    if (!/to_regprocedure\('inventory_chip_text\(text,text,text,text\[\]\)'\)/.test(validate.text)) {
      errors.push("ci.yml/validate: inventory_chip_text signature verification is missing");
    }
    if (
      readinessIndex < 0
      || trigramIndex < 0
      || immutableArrayProvisionIndex < 0
      || immutableArrayVerificationIndex < 0
      || schemaPreparationIndex < 0
      || functionProvisionIndex < 0
      || functionVerificationIndex < 0
      || canonicalValidationIndex < 0
      || readinessIndex > trigramIndex
      || trigramIndex > immutableArrayProvisionIndex
      || immutableArrayProvisionIndex > immutableArrayVerificationIndex
      || immutableArrayVerificationIndex > schemaPreparationIndex
      || schemaPreparationIndex > functionProvisionIndex
      || functionProvisionIndex > functionVerificationIndex
      || functionVerificationIndex > canonicalValidationIndex
    ) {
      errors.push(
        "ci.yml/validate: database prerequisites and both SQL function setups must precede canonical validation",
      );
    }
  }
  if (validate && (validate.text.match(/run:\s+pnpm run test-standard-plus:adhoc\b/g) ?? []).length !== 1) {
    errors.push("ci.yml/validate: explicit standard-plus ad-hoc command is not run exactly once");
  }
  if (validate && /run:\s+pnpm run test-standard-plus(?:\s|$)/m.test(validate.text)) {
    errors.push("ci.yml/validate: registered standard-plus command must not be used without task context");
  }
  if (validate && !/artifacts\/api-server\/coverage/.test(validate.text)) {
    errors.push("ci.yml/validate: coverage diagnostics are not retained");
  }
  if (validate && !/^\s+image:\s+postgres:\d+\.\d+\s*$/m.test(validate.text)) {
    errors.push("ci.yml/validate: PostgreSQL service is not pinned to a major and minor version");
  }
  if (required && !/if:\s+always\(\)/.test(required.text)) errors.push("ci.yml/required: aggregator is not unconditional");
  if (required && !/needs:\s+\[validate\]/.test(required.text)) errors.push("ci.yml/required: portable dependency is not explicit");
  if (required && !/VALIDATE_RESULT: \$\{\{ needs\.validate\.result \}\}/.test(required.text)) errors.push("ci.yml/required: aggregator does not inspect validate result");
  if (required && /NATIVE_RESULT|needs\.native/.test(required.text)) errors.push("ci.yml/required: aggregator still depends on removed native validation");
  if (required && !/failure\|cancelled\|skipped\|""/.test(required.text)) errors.push("ci.yml/required: aggregator does not fail closed");
  if (!/retention-days:\s+7/.test(ci)) errors.push("ci.yml: diagnostic retention is not bounded");

  const coverageRows = [...coverage.matchAll(/^\|\s*`?([^|`]+?)`?\s*\|/gm)].map((match) => match[1].trim());
  const expected = [...new Set(getTierSteps("standard-plus").map(([name]) => name))];
  for (const name of expected) {
    const occurrences = coverageRows.filter((row) => row === name).length;
    if (occurrences !== 1) errors.push(`coverage: ${name} must have exactly one matrix row (found ${occurrences})`);
  }
  if (!/intentional gap|local-only|duplicate|not applicable/i.test(coverage)) {
    errors.push("coverage: table must document non-remote classifications");
  }
  if (!/pnpm run test-standard-plus:adhoc/.test(coverage)) errors.push("coverage: portable owner ad-hoc command is undocumented");

  return errors;
}

function validateReadmeWriterSafety(readme) {
  const errors = [];
  const commitMessage = readme.match(/^\s+git commit -m "([^"]+)"\s*$/m)?.[1];
  if (!commitMessage) {
    errors.push("sync-readme.yml: generated README commit message is missing");
  } else if (/\[(?:skip ci|ci skip|no ci|skip actions|actions skip)\]/i.test(commitMessage)) {
    errors.push("sync-readme.yml: generated README commit message suppresses CI");
  }
  if (/^  (?:push|pull_request):/m.test(readme)) {
    errors.push("sync-readme.yml: README writer must not trigger on push or pull_request events");
  }
  return errors;
}

// The reviewed exception set is empty: upstream image-size 2.0.3 resolved
// both parser advisories. A future exception needs a deliberate contract change,
// not just a new date or a broader ignore list in workflow/package metadata.
function validateScheduledAuditPolicy(text) {
  const errors = [];
  const runBlocks = [...text.matchAll(/^        run: \|\n((?:          .*(?:\n|$)|\n)*)/gm)];
  const commands = runBlocks[0]?.[1].split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  if (runBlocks.length !== 1
      || JSON.stringify(commands) !== JSON.stringify(["set -euo pipefail", "pnpm audit --audit-level=low"])) {
    errors.push("scheduled-audit.yml: must execute the unfiltered low+ audit directly and fail closed");
  }
  if (/\b(?:AUDIT_EXCEPTION|continue-on-error|ignoreRegistryErrors|ignoreCves|ignoreGhsas)\b|AUDIT_EXCEPTION_|--ignore|\bif:|\benv:/i.test(text)) {
    errors.push("scheduled-audit.yml: no reviewed audit exceptions or conditional bypasses are allowed");
  }
  return errors;
}

function validateScheduledAuditExecution(text) {
  nodeAssert.deepEqual(validateScheduledAuditPolicy(text), []);
  const script = text.match(/^        run: \|\n((?:          .*(?:\n|$)|\n)*)/m)[1]
    .replace(/^          /gm, "");
  const directory = mkdtempSync(join(tmpdir(), "scheduled-audit-contract-"));
  try {
    // Run the real tracked shell block offline. The shim verifies the exact
    // arguments and simulates pnpm's exit status, never invoking a remote run.
    writeFileSync(join(directory, "pnpm"), [
      "#!/bin/bash",
      'printf "%s\\n" "$@" > "$AUDIT_ARGUMENTS"',
      'exit "$AUDIT_STATUS"',
      "",
    ].join("\n"), { mode: 0o755 });
    const argumentsPath = join(directory, "arguments");
    for (const [severity, status] of [["clean", 0], ["low", 1], ["moderate", 1], ["high", 1], ["critical", 1], ["registry error", 2]]) {
      const result = spawnSync("bash", ["-c", script], {
        encoding: "utf8",
        timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, AUDIT_ARGUMENTS: argumentsPath, AUDIT_STATUS: String(status) },
      });
      nodeAssert.equal(result.status, status, `${severity}: audit failure must propagate`);
      nodeAssert.equal(read(argumentsPath), "audit\n--audit-level=low\n",
        `${severity}: scheduled audit must reach pnpm without any ignores`);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const auditCommand = "pnpm audit --audit-level=low";
  for (const unsafe of [
    text.replace(auditCommand, `${auditCommand} --ignore GHSA-w3rx-r6r6-pgpr`),
    text.replace(auditCommand, `${auditCommand} --ignore GHSA-5p2g-fcmc-qvqq`),
    text.replace(auditCommand, `${auditCommand} --ignore GHSA-xxxx-yyyy-zzzz`),
    text.replace(auditCommand, "pnpm audit --audit-level=high"),
    text.replace(auditCommand, `${auditCommand} --prod`),
    text.replace(auditCommand, `${auditCommand} || true`),
    text.replace(auditCommand, `exit 0\n          ${auditCommand}`),
    text.replace("        shell: bash", "        continue-on-error: true\n        shell: bash"),
    text.replace("        shell: bash", "        if: false\n        shell: bash"),
    text.replace("        run: |", "        env:\n          AUDIT_EXCEPTION_EXPIRES: '2026-10-08'\n        run: |"),
    text.replace("        run: |", "        env:\n          AUDIT_EXCEPTION_EXPIRES: '2099-01-01'\n        run: |"),
  ]) {
    nodeAssert.ok(validateScheduledAuditPolicy(unsafe).length > 0,
      "negative control must reject stale, extended, broadened, or bypassed exceptions");
  }
}

function validatePostMergeParityContract() {
  const report = read(parityReportPath);
  const replitConfig = read(replitConfigPath);
  const configuredHook = replitConfig.match(
    /\[postMerge\][\s\S]*?\npath\s*=\s*"([^"]+)"/,
  )?.[1];
  nodeAssert.ok(configuredHook, "Replit post-merge hook path must be configured");

  const hookSource = read(join(root, configuredHook));
  nodeAssert.equal(
    configuredHook,
    "scripts/post-merge.sh",
    "the parity contract must inspect the configured post-merge hook",
  );
  nodeAssert.equal(
    resolve(join(root, configuredHook)),
    resolve(postMergeScriptPath),
    "the configured post-merge hook must resolve to the inspected script",
  );

  const rows = report
    .split(/\r?\n/)
    .filter((line) => /^\|\s*`?post-merge-health-test`?\s*\|/.test(line));
  nodeAssert.equal(rows.length, 1, "parity report must contain exactly one post-merge-health-test row");

  const [row] = rows;
  const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
  nodeAssert.equal(cells.at(-1), "inferred", "post-merge parity confidence must remain inferred");
  nodeAssert.match(
    row,
    /contract coverage/i,
    "post-merge parity row must identify contract coverage",
  );
  nodeAssert.match(
    row,
    /does not execute the `\.replit`-configured `postMerge` hook/i,
    "post-merge parity row must exclude live .replit hook execution",
  );
  nodeAssert.match(
    row,
    /live service-health behavior/i,
    "post-merge parity row must exclude live service-health behavior",
  );
  nodeAssert.doesNotMatch(
    row,
    /\|\s*direct(?:\s+composite)?\s*\|/i,
    "post-merge parity row must not classify platform-owned behavior as direct parity",
  );

  const hookEvidenceHeading = "## Platform-owned post-merge hook evidence";
  const hookEvidenceStart = report.indexOf(hookEvidenceHeading);
  nodeAssert.ok(
    hookEvidenceStart >= 0,
    `parity report must contain "${hookEvidenceHeading}"`,
  );
  const hookEvidence = report.slice(hookEvidenceStart);
  nodeAssert.match(
    hookEvidence,
    new RegExp(`configured hook:\\s*\\\`${configuredHook.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\\``),
    "hook evidence must identify the configured hook path",
  );
  nodeAssert.match(
    hookEvidence,
    /(?:not executed by portable CI|portable CI does not execute)/i,
    "hook evidence must explicitly separate live hook execution from portable CI",
  );

  // These are the platform-owned actions performed by the configured hook.
  // Keep the source fingerprints here so adding a new hook responsibility
  // requires a corresponding parity row instead of silently overstating CI.
  const responsibilities = [
    ["dependency-install", /pnpm install --frozen-lockfile/, "dependency installation"],
    ["schema-sync", /pnpm --filter db push --force/, "database schema synchronization"],
    ["fts-verification", /run verify-fts|verify-fts/, "full-text-search verification"],
    ["codegen", /api-spec run codegen:fix/, "API client code generation"],
    ["failure-gate-refresh", /publish-failure-gate\.mjs --sync/, "Failure Gate package refresh"],
    ["protected-sync", /run_github_sync/, "protected GitHub synchronization"],
    ["api-health", /check_api_health/, "live API health probing"],
    ["sibling-services", /check_sibling_services/, "sibling service probing"],
    ["viewbox-sync", /run_viewbox_sync_check/, "SVG viewBox verification"],
    ["restart-recovery", /free-ports\.mjs|post-restart/, "API restart and recovery"],
  ];
  const documentedResponsibilityIds = new Set(
    [...hookEvidence.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map(([, id]) => id),
  );
  for (const [id, sourcePattern, label] of responsibilities) {
    if (!sourcePattern.test(hookSource)) continue;
    nodeAssert.ok(
      documentedResponsibilityIds.has(id),
      `platform-owned post-merge responsibility "${label}" (${id}) is missing from parity evidence`,
    );
  }
  nodeAssert.match(
    hookEvidence,
    /hook-specific/i,
    "hook evidence must classify live responsibilities as hook-specific",
  );
  nodeAssert.match(
    hookEvidence,
    /unavailable/i,
    "hook evidence must label unexecuted live responsibilities unavailable",
  );
}

function evaluateRequiredGateResult(validate) {
  return validate === "success" ? "success" : "failure";
}

function validatePortableRequiredGateContract(files) {
  const ci = files["ci.yml"];
  const required = jobBlocks(ci).find((block) => block.name === "required");
  nodeAssert.ok(required, "portable required-gate fixtures need the stable required job");
  nodeAssert.match(ci, /^  pull_request:/m, "CI must run portable validation for pull requests");
  nodeAssert.match(ci, /^  merge_group:/m, "CI must run portable validation for merge groups");
  nodeAssert.match(required.text, /CI \/ required/, "portable validation must be represented by the stable required context");

  nodeAssert.equal(evaluateRequiredGateResult("success"), "success");
  for (const validate of ["failure", "cancelled", "skipped", "", undefined, "queued"]) {
    nodeAssert.equal(
      evaluateRequiredGateResult(validate),
      "failure",
      `portable result '${validate ?? "missing"}' must fail the required gate`,
    );
  }
}

function validateSkillContract() {
  nodeAssert.deepEqual(
    readdirSync(canonicalSkillDir).sort(),
    ["SKILL.md"],
    "canonical GitHub Actions package must contain only SKILL.md",
  );
  assertRegularFile(canonicalSkillPath, "canonical skill");

  const skill = read(canonicalSkillPath);
  const metadataEnd = skill.indexOf("\n---\n", 4);
  assert(metadataEnd > 0, "canonical skill is missing YAML frontmatter");
  const metadata = skill.slice(0, metadataEnd);
  nodeAssert.match(metadata, /^name:\s+Install GitHub Actions\s*$/m, "canonical skill metadata has the wrong name");
  nodeAssert.match(metadata, /^description:\s+>-\s*$/m, "canonical skill metadata is missing a folded description");
  nodeAssert.match(metadata, /^  \S.+$/m, "canonical skill metadata is missing its description text");
  nodeAssert.match(skill, /^# Install GitHub Actions\s*$/m, "canonical skill is missing its top-level heading");

  const visibilityGate = "## 0. Repository visibility gate — read-only and mandatory";
  const packageInventory = "### Selected package inventory";
  const inventoryHeading = "## 0. Inventory before proposing edits";
  const visibilityIndex = skill.indexOf(visibilityGate);
  const packageIndex = skill.indexOf(packageInventory);
  const inventoryIndex = skill.indexOf(inventoryHeading);
  assert(visibilityIndex >= 0, "canonical skill is missing the mandatory visibility gate");
  assert(packageIndex > visibilityIndex, "package inventory must follow the visibility gate");
  assert(inventoryIndex > packageIndex, "read-only inventory must follow the package inventory");
  const gate = skill.slice(visibilityIndex, packageIndex);
  nodeAssert.match(gate, /read-only and mandatory/i, "visibility gate must be explicitly read-only and mandatory");
  nodeAssert.match(gate, /cannot be inspected[\s\S]*unknown[\s\S]*stop/i, "visibility gate must stop when evidence is unavailable");
  nodeAssert.match(gate, /never[\s\S]*change repository visibility/i, "visibility gate must forbid visibility mutation");

  const requiredSections = [
    "## 0. Repository visibility gate — read-only and mandatory",
    "## 0. Inventory before proposing edits",
    "## 1. Establish the portable workflow contract",
    "## 2. Choose the setup path",
    "## 3. Security contract for pull requests",
    "## 4. Make jobs fail closed (fail-closed required checks)",
    "## 5. Runner reproducibility",
    "## 6. Human-facing setup and approval boundary",
    "## 7. Troubleshoot without weakening the contract",
    "## Three-pass quality gate",
    "## Completion report",
  ];
  for (const heading of requiredSections) {
    nodeAssert.match(skill, new RegExp(`^${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m"), `canonical skill is missing ${heading}`);
  }
  nodeAssert.match(skill, /contains only this `SKILL\.md`/i, "canonical skill must document the selected package inventory");
  nodeAssert.match(
    skill,
    /runtime mirror, when present, is platform-managed and is not a source file/i,
    "canonical skill must define the runtime mirror boundary",
  );

  const completionHeadings = [
    "# GitHub Actions installation",
    "## Scope and evidence",
    "## Changed files",
    "## Local-to-remote coverage",
    "## Event scopes and security",
    "## Exclusions, gaps, and duplicate decisions",
    "## Validation results",
    "## Remaining manual GitHub settings",
    "## Rollback and follow-up actions",
  ];
  const completionIndex = skill.indexOf("## Completion report");
  for (const heading of completionHeadings) {
    const headingIndex = skill.indexOf(`\n${heading}\n`, completionIndex);
    assert(headingIndex > completionIndex, `completion report is missing ${heading}`);
  }

  const runtimeMirror = inspectOptionalRuntimeSkillMirror(runtimeSkillDir);
  assert(
    runtimeMirror.outcome === "absent" || runtimeMirror.outcome === "valid",
    `runtime mirror is invalid: ${runtimeMirror.reason}`,
  );
}

function validateFastContractRegistration() {
  const steps = getTierSteps("fast");
  const registeredContractNames = steps
    .filter(([name]) => name.endsWith("-contract"))
    .map(([name]) => name)
    .sort();
  nodeAssert.deepEqual(
    registeredContractNames,
    [...fastContractChecks.keys()].sort(),
    "fast validation contract inventory drifted",
  );
  for (const [name, command] of fastContractChecks) {
    const matches = steps.filter(([stepName]) => stepName === name);
    assert(matches.length === 1, `fast validation must register ${name} exactly once (found ${matches.length})`);
    assert(matches[0][1] === command, `fast validation command drifted for ${name}`);
  }
}

function validateCapabilityAndSecurityEvidence() {
  const unavailableEvidence = {
    actions: { statusCode: 403, secret: "secret-value", token: "token-value", password: "password-value" },
    branchProtection: { supported: false },
    rulesets: {},
    selectedActions: { policy: "all" },
    shaPinning: { required: false },
  };
  const capabilityInput = structuredClone(unavailableEvidence);
  const reportContext = {
    repository: "makerdan/EES-Parts-ID",
    revisionSha: "abcdef0123456789abcdef0123456789abcdef01",
    policy: {
      requiredChecks: ["CI / required"],
      strict: true,
      branchProtection: {
        requiredPullRequestReviews: true,
        requiredConversationResolution: true,
        enforceAdmins: true,
        allowForcePushes: false,
        allowDeletions: false,
      },
      actions: {
        defaultWorkflowPermissions: "read",
        canApprovePullRequestReviews: false,
        shaPinningRequired: true,
      },
      selectedActions: {
        githubOwnedAllowed: true,
        patterns: ["pnpm/action-setup@*"],
        policy: "selected",
        verifiedAllowed: false,
      },
    },
    permissions: { actions: "read", contents: "read" },
  };
  const reportSnapshot = buildGitHubProtectionSnapshot({
    ...reportContext,
    capabilities: unavailableEvidence,
    controls: {},
  });
  const capabilityReport = buildGitHubCapabilityReport(unavailableEvidence, {
    snapshot: reportSnapshot,
    currentContext: reportContext,
  });
  nodeAssert.equal(capabilityReport.mode, "read-only");
  nodeAssert.equal(capabilityReport.activationAttempted, false);
  nodeAssert.equal(capabilityReport.current, true);
  nodeAssert.equal(capabilityReport.freshness.status, "current");
  nodeAssert.equal(capabilityReport.status, "blocked");
  nodeAssert.equal(capabilityReport.capabilities.actions.status, "blocked");
  nodeAssert.equal(capabilityReport.capabilities.branchProtection.status, "unavailable");
  nodeAssert.equal(capabilityReport.capabilities.rulesets.status, "unknown");
  nodeAssert.equal(capabilityReport.capabilities.selectedActions.status, "unknown");
  nodeAssert.equal(capabilityReport.capabilities.shaPinning.status, "unavailable");
  nodeAssert.deepEqual(unavailableEvidence, capabilityInput, "capability reporting must not mutate evidence");
  nodeAssert.doesNotMatch(JSON.stringify(capabilityReport), /secret-value|token-value|password-value/i);

  const securityEvidence = {
    secretScanning: { enabled: true },
    pushProtection: { status: "available" },
    dependencyGraph: { vulnerabilityAlertsStatusCode: 204 },
    dependabot: { alertsStatusCode: 200 },
  };
  const securityReport = buildGitHubSecurityControlReport(securityEvidence, {
    snapshot: buildGitHubProtectionSnapshot({ ...reportContext, controls: securityEvidence }),
    currentContext: reportContext,
  });
  nodeAssert.equal(securityReport.mode, "read-only");
  nodeAssert.equal(securityReport.mutationAttempted, false);
  nodeAssert.equal(securityReport.current, true);
  nodeAssert.equal(securityReport.freshness.status, "current");
  nodeAssert.equal(securityReport.status, "verified");
  for (const control of Object.values(securityReport.controls)) nodeAssert.equal(control.status, "verified");

  const blockedSecurityEvidence = {
    secretScanning: { statusCode: 403 },
    pushProtection: {},
    dependencyGraph: { vulnerabilityAlertsStatusCode: 404 },
    dependabot: { alertsStatusCode: 403 },
  };
  const blockedSecurityReport = buildGitHubSecurityControlReport(blockedSecurityEvidence, {
    snapshot: buildGitHubProtectionSnapshot({ ...reportContext, controls: blockedSecurityEvidence }),
    currentContext: reportContext,
  });
  nodeAssert.equal(blockedSecurityReport.status, "blocked");
  nodeAssert.equal(blockedSecurityReport.controls.secretScanning.status, "blocked");
  nodeAssert.equal(blockedSecurityReport.controls.pushProtection.status, "unknown");
  nodeAssert.equal(blockedSecurityReport.controls.dependencyGraph.status, "unavailable");
  nodeAssert.equal(blockedSecurityReport.controls.dependabot.status, "blocked");
  nodeAssert.match(blockedSecurityReport.controls.secretScanning.nextAction, /read-only/i);
  // github-protection-freshness: allow-incomplete — this fixture must prove omission stays stale.
  const incompleteCapabilityReport = buildGitHubCapabilityReport(unavailableEvidence);
  nodeAssert.equal(incompleteCapabilityReport.status, "stale");
  nodeAssert.equal(incompleteCapabilityReport.current, false);
  nodeAssert.match(incompleteCapabilityReport.freshness.reasons.join(" "), /evidence context is missing/);
  nodeAssert.equal(incompleteCapabilityReport.capabilities.actions.status, "stale");
  nodeAssert.doesNotMatch(JSON.stringify(incompleteCapabilityReport), /Read-only evidence confirms/i);
  const coverage = read(coveragePath);
  nodeAssert.match(coverage, /^\| github-provider-capability-preflight \|/m);
  nodeAssert.match(coverage, /^\| github-security-controls \|/m);

  const fixtureRoot = mkdtempSync(join(tmpdir(), "github-actions-mirror-"));
  try {
    nodeAssert.deepEqual(inspectOptionalRuntimeSkillMirror(join(fixtureRoot, "absent")), { outcome: "absent" });

    const missing = join(fixtureRoot, "missing");
    mkdirSync(missing);
    writeFileSync(join(missing, "SKILL.md"), "# fixture\n");
    nodeAssert.deepEqual(inspectOptionalRuntimeSkillMirror(missing), {
      outcome: "invalid",
      reason: "missing-or-extra-entry",
    });

    const extra = join(fixtureRoot, "extra");
    mkdirSync(extra);
    writeFileSync(join(extra, "SKILL.md"), "# fixture\n");
    writeFileSync(join(extra, ".fingerprint"), "0123456789abcdef0123456789abcdef\n");
    writeFileSync(join(extra, "unexpected.txt"), "must be rejected\n");
    nodeAssert.deepEqual(inspectOptionalRuntimeSkillMirror(extra), {
      outcome: "invalid",
      reason: "missing-or-extra-entry",
    });

    const malformed = join(fixtureRoot, "malformed");
    mkdirSync(malformed);
    writeFileSync(join(malformed, "SKILL.md"), "# fixture\n");
    writeFileSync(join(malformed, ".fingerprint"), "not-a-fingerprint\n");
    nodeAssert.deepEqual(inspectOptionalRuntimeSkillMirror(malformed), {
      outcome: "invalid",
      reason: "malformed-fingerprint",
    });

    const valid = join(fixtureRoot, "valid");
    mkdirSync(valid);
    writeFileSync(join(valid, "SKILL.md"), "# fixture\n");
    writeFileSync(join(valid, ".fingerprint"), "0123456789abcdef0123456789abcdef\n");
    nodeAssert.deepEqual(inspectOptionalRuntimeSkillMirror(valid), { outcome: "valid" });
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
}

async function validateRevisionEvidenceAndFreshness() {
  const revision = "ABCDEF0123456789ABCDEF0123456789ABCDEF01".toLowerCase();
  const otherRevision = "0123456789ABCDEF0123456789ABCDEF01234567".toLowerCase();
  const bundle = buildGitHubValidationEvidenceBundle({
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    collectedAt: "2026-09-10T10:00:00Z",
    policy: { requiredChecks: ["CI / required"], strict: true },
    permissions: { actions: "read", contents: "read" },
    maxFailureDetailChars: 12,
    runs: [
      {
        id: 101,
        workflow_id: 10,
        workflow_name: "CI",
        head_sha: revision,
        event: "push",
        status: "completed",
        conclusion: "failure",
        created_at: "2026-09-10T09:00:00Z",
        run_attempt: 2,
        jobs: [
          {
            id: 1001,
            name: "Portable validation",
            status: "completed",
            conclusion: "failure",
            started_at: "2026-09-10T09:01:00Z",
            completed_at: "2026-09-10T09:02:00Z",
            failureDetail: "long failure detail with secret=do-not-retain",
          },
          {
            id: 1002,
            name: "CI / required",
            status: "completed",
            conclusion: "failure",
            logStatusCode: 403,
          },
        ],
      },
      {
        id: 102,
        workflow_id: 10,
        workflow_name: "CI",
        head_sha: otherRevision,
        conclusion: "success",
        jobs: [],
      },
    ],
  });
  nodeAssert.equal(bundle.exactRevision, true);
  nodeAssert.equal(bundle.revisionSha, revision);
  nodeAssert.equal(bundle.runCount, 1);
  nodeAssert.equal(bundle.excludedRevisionCount, 1);
  nodeAssert.equal(bundle.runs[0].run.attempt, 2);
  nodeAssert.equal(bundle.runs[0].jobs[0].failureEvidence.status, "available");
  nodeAssert.equal(bundle.runs[0].jobs[0].failureEvidence.truncated, true);
  nodeAssert.equal(bundle.runs[0].jobs[0].failureEvidence.detail, "long failure");
  nodeAssert.equal(bundle.runs[0].jobs[1].failureEvidence.status, "withheld");
  nodeAssert.match(bundle.runs[0].jobs[1].failureEvidence.reason, /403/);
  nodeAssert.doesNotMatch(JSON.stringify(bundle), /do-not-retain/);

  const calls = [];
  const collected = await collectGitHubValidationEvidence({
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    listWorkflowRuns: async (request) => {
      calls.push(["runs", request]);
      return [{ id: 201, head_sha: revision, workflow_name: "CI", run_attempt: 1 }];
    },
    listJobs: async (request) => {
      calls.push(["jobs", request]);
      return [{ id: 2001, name: "Portable validation", conclusion: "failure" }];
    },
    getFailureDetail: async (request) => {
      calls.push(["detail", request]);
      return "line 1\nline 2";
    },
  });
  nodeAssert.equal(collected.runs[0].jobs[0].failureEvidence.detail, "line 1\nline 2");
  nodeAssert.deepEqual(calls.map(([kind]) => kind), ["runs", "jobs", "detail"]);
  nodeAssert.equal(calls[0][1].headSha, revision);
  nodeAssert.equal(calls[0][1].page, 1);
  nodeAssert.equal(calls[0][1].perPage, 100);
  nodeAssert.equal(calls[2][1].maxChars, 2000);
  nodeAssert.doesNotMatch(JSON.stringify(collected), /dispatch|cancel|rerun|workflow_mutation/i);

  // Exercise both collection boundaries, including malformed later pages that
  // must preserve already collected evidence without claiming completeness.
  const evidenceRun = { id: 201, head_sha: revision, run_attempt: 1 };
  for (const stage of ["workflow-runs", "jobs"]) {
    const responseKey = stage === "workflow-runs" ? "workflow_runs" : "jobs";
    const item = stage === "workflow-runs" ? evidenceRun : { id: 2001, conclusion: "success" };
    const invalidPages = [
      { label: "error body", body: { message: "PRIVATE-PROVIDER-ERROR", status: 403 } },
      { label: "missing array", body: {} },
      { label: "wrong array type", body: { [responseKey]: {} } },
      { label: "null body", body: null },
      { label: "error with array", body: { [responseKey]: [], status: 403 } },
      { label: "short total", body: { [responseKey]: [item], total_count: 2 } },
      { label: "explicit terminal short total", body: { [responseKey]: [], total_count: 2, hasNextPage: false } },
      { label: "short later page", later: true, body: { [responseKey]: [], total_count: 101 } },
      { label: "missing later array", later: true, body: { message: "PRIVATE-PROVIDER-ERROR" } },
      { label: "decreased total", later: true, body: { [responseKey]: [], total_count: 0 } },
    ];
    for (const { label, body, later } of invalidPages) {
      const fetchPage = async ({ page }) => later && page === 1
        ? { [responseKey]: Array.from({ length: 100 }, () => ({ ...item })), total_count: 101 }
        : body;
      const incompleteCollection = await collectGitHubValidationEvidence({
        repository: "owner/repo",
        revisionSha: revision,
        listWorkflowRuns: stage === "workflow-runs" ? fetchPage : async () => [evidenceRun],
        listJobs: stage === "jobs" ? fetchPage : async () => [],
      });
      nodeAssert.equal(incompleteCollection.complete, false, `${stage}: ${label}`);
      nodeAssert.equal(incompleteCollection.truncated, true, `${stage}: ${label}`);
      nodeAssert.equal(evaluateGitHubValidationEvidence(incompleteCollection).verified, false, `${stage}: ${label}`);
      nodeAssert.equal(incompleteCollection.pagination.stage, stage);
      if (stage === "jobs") nodeAssert.equal(incompleteCollection.runs[0].complete, false);
      if (later) {
        nodeAssert.equal(
          stage === "jobs" ? incompleteCollection.runs[0].jobs.length : incompleteCollection.runCount,
          100,
          `${stage}: retain earlier page evidence`,
        );
      }
      nodeAssert.doesNotMatch(JSON.stringify(incompleteCollection), /PRIVATE-PROVIDER-ERROR/);
    }
    const emptyCollection = await collectGitHubValidationEvidence({
      repository: "owner/repo",
      revisionSha: revision,
      listWorkflowRuns: stage === "workflow-runs"
        ? async () => ({ workflow_runs: [], total_count: 0 })
        : async () => [evidenceRun],
      listJobs: async () => ({ jobs: [], total_count: 0 }),
    });
    nodeAssert.equal(emptyCollection.complete, true, `${stage}: valid empty page`);
    nodeAssert.equal(evaluateGitHubValidationEvidence(emptyCollection).verified, true);
  }

  const paginatedCalls = [];
  const secondPageRun = {
    id: 202,
    head_sha: revision,
    workflow_name: "CI",
    run_attempt: 1,
  };
  const paginated = await collectGitHubValidationEvidence({
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    listWorkflowRuns: async (request) => {
      paginatedCalls.push(["runs", request]);
      return request.page === 1
        ? {
            total_count: 101,
            workflow_runs: Array.from({ length: 100 }, (_, index) => ({
              id: 300 + index,
              head_sha: otherRevision,
            })),
          }
        : { total_count: 101, workflow_runs: [secondPageRun] };
    },
    listJobs: async (request) => {
      paginatedCalls.push(["jobs", request]);
      return request.page === 1
        ? { total_count: 101, jobs: Array.from({ length: 100 }, (_, index) => ({ id: 400 + index, conclusion: "success" })) }
        : { total_count: 101, jobs: [{ id: 500, name: "failed later job", conclusion: "failure" }] };
    },
  });
  nodeAssert.equal(paginated.complete, true);
  nodeAssert.equal(paginated.truncated, false);
  nodeAssert.equal(paginated.runs.length, 1);
  nodeAssert.equal(paginated.runs[0].run.id, secondPageRun.id);
  nodeAssert.equal(paginated.runs[0].jobs[100].id, 500);
  nodeAssert.equal(paginated.runs[0].jobs[100].conclusion, "failure");
  nodeAssert.deepEqual(
    paginatedCalls.map(([kind, request]) => [kind, request.page]),
    [["runs", 1], ["runs", 2], ["jobs", 1], ["jobs", 2]],
  );

  const truncatedCollection = await collectGitHubValidationEvidence({
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    listWorkflowRuns: async (request) => {
      if (request.page === 1) return { workflow_runs: Array.from({ length: 100 }, () => ({ head_sha: otherRevision })) };
      throw new Error("provider unavailable");
    },
  });
  nodeAssert.equal(truncatedCollection.complete, false);
  nodeAssert.equal(truncatedCollection.truncated, true);
  nodeAssert.equal(truncatedCollection.pagination.reason, "workflow-runs-pagination-failed");
  nodeAssert.equal(truncatedCollection.pagination.stage, "workflow-runs");
  nodeAssert.equal(truncatedCollection.pagination.failedPage, 2);
  nodeAssert.equal(evaluateGitHubValidationEvidence(truncatedCollection).status, "unknown");
  nodeAssert.equal(evaluateGitHubValidationEvidence(truncatedCollection).verified, false);

  const completeEarlierRun = {
    id: 900,
    head_sha: revision,
    workflow_name: "CI",
    run_attempt: 1,
  };
  const partialJobsRun = {
    id: 901,
    head_sha: revision,
    workflow_name: "CI",
    run_attempt: 3,
  };
  const completeLaterRun = {
    id: 902,
    head_sha: revision,
    workflow_name: "CI",
    run_attempt: 1,
  };
  const partialJobsCollection = await collectGitHubValidationEvidence({
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    listWorkflowRuns: async () => [completeEarlierRun, partialJobsRun, completeLaterRun],
    listJobs: async (request) => {
      if (request.runId === completeEarlierRun.id || request.runId === completeLaterRun.id) {
        return [{ id: request.runId, conclusion: "success" }];
      }
      if (request.page === 1) {
        return {
          total_count: 101,
          jobs: Array.from({ length: 100 }, (_, index) => ({
            id: 1000 + index,
            conclusion: "success",
          })),
        };
      }
      throw new Error("jobs page unavailable");
    },
  });
  nodeAssert.equal(partialJobsCollection.complete, false);
  nodeAssert.equal(partialJobsCollection.truncated, true);
  nodeAssert.equal(partialJobsCollection.runs.length, 3);
  nodeAssert.equal(partialJobsCollection.runs[0].run.id, completeEarlierRun.id);
  nodeAssert.equal(partialJobsCollection.runs[0].complete, true);
  nodeAssert.equal(partialJobsCollection.runs[1].run.id, partialJobsRun.id);
  nodeAssert.equal(partialJobsCollection.runs[1].run.attempt, partialJobsRun.run_attempt);
  nodeAssert.equal(partialJobsCollection.runs[1].complete, false);
  nodeAssert.equal(partialJobsCollection.runs[1].truncated, true);
  nodeAssert.equal(partialJobsCollection.runs[1].jobs.length, 100);
  nodeAssert.equal(partialJobsCollection.runs[1].jobs[0].id, 1000);
  nodeAssert.equal(partialJobsCollection.runs[2].run.id, completeLaterRun.id);
  nodeAssert.equal(partialJobsCollection.runs[2].complete, true);
  nodeAssert.equal(partialJobsCollection.pagination.reason, "jobs-pagination-failed");
  nodeAssert.equal(partialJobsCollection.pagination.stage, "jobs");
  nodeAssert.equal(partialJobsCollection.pagination.failedPage, 2);
  nodeAssert.equal(partialJobsCollection.pagination.runId, partialJobsRun.id);
  nodeAssert.equal(partialJobsCollection.pagination.runAttempt, partialJobsRun.run_attempt);
  nodeAssert.equal(partialJobsCollection.pagination.failures.length, 1);
  nodeAssert.deepEqual(partialJobsCollection.pagination.failures[0], {
    reason: "jobs-pagination-failed",
    stage: "jobs",
    failedPage: 2,
    runId: partialJobsRun.id,
    runAttempt: partialJobsRun.run_attempt,
  });
  nodeAssert.equal(evaluateGitHubValidationEvidence(partialJobsCollection).verified, false);

  nodeAssert.equal(evaluateGitHubValidationEvidence({
    complete: true,
    truncated: false,
  }).status, "verified");
  nodeAssert.equal(evaluateGitHubValidationEvidence({
    complete: true,
    truncated: true,
  }).status, "unknown");

  const manyPartialRuns = Array.from({ length: MAX_PAGINATION_FAILURES + 2 }, (_, index) => ({
    id: 1000 + index,
    head_sha: revision,
    workflow_name: "CI",
    run_attempt: index + 1,
  }));
  const boundedDiagnostics = await collectGitHubValidationEvidence({
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    listWorkflowRuns: async () => manyPartialRuns,
    listJobs: async (request) => request.page === 1
      ? {
          total_count: 101,
          jobs: Array.from({ length: 100 }, (_, index) => ({ id: index, conclusion: "success" })),
        }
      : Promise.reject(new Error("jobs page unavailable")),
  });
  nodeAssert.equal(boundedDiagnostics.complete, false);
  nodeAssert.equal(boundedDiagnostics.pagination.failures.length, MAX_PAGINATION_FAILURES);
  nodeAssert.equal(boundedDiagnostics.runs.length, manyPartialRuns.length);

  const context = {
    repository: "makerdan/EES-Parts-ID",
    revisionSha: revision,
    policy: {
      requiredChecks: ["CI / required"],
      strict: true,
      branchProtection: {
        requiredPullRequestReviews: true,
        requiredConversationResolution: true,
        enforceAdmins: true,
        allowForcePushes: false,
        allowDeletions: false,
      },
      actions: {
        defaultWorkflowPermissions: "read",
        canApprovePullRequestReviews: false,
        shaPinningRequired: true,
      },
      selectedActions: {
        githubOwnedAllowed: true,
        patterns: ["pnpm/action-setup@*"],
        policy: "selected",
        verifiedAllowed: false,
      },
    },
    permissions: { actions: "read", contents: "read" },
  };
  const snapshot = buildGitHubProtectionSnapshot({
    ...context,
    capabilities: { actions: "available" },
    controls: { secretScanning: "verified" },
    capturedAt: "2026-09-10T10:00:00Z",
  });
  nodeAssert.deepEqual(evaluateGitHubProtectionFreshness(snapshot, context), {
    status: "current",
    current: true,
    reasons: [],
    repository: context.repository,
    revisionSha: revision,
  });
  const stale = evaluateGitHubProtectionFreshness(snapshot, {
    ...context,
    revisionSha: otherRevision,
    permissions: { actions: "read", contents: "write" },
  });
  nodeAssert.equal(stale.status, "stale");
  nodeAssert.equal(stale.current, false);
  nodeAssert.deepEqual(stale.reasons, ["revisionSha evidence changed", "permissions evidence changed"]);
  const incomplete = evaluateGitHubProtectionFreshness(snapshot, {
    repository: context.repository,
    revisionSha: revision,
    policy: context.policy,
  });
  nodeAssert.equal(incomplete.status, "stale");
  nodeAssert.match(incomplete.reasons.join(" "), /permissions evidence is incomplete/);

  const reportEvidence = {
    actions: { enabled: true },
    branchProtection: { supported: true },
    rulesets: { supported: true },
    selectedActions: { policy: "selected" },
    shaPinning: { required: true },
  };
  const reportControls = {
    secretScanning: { enabled: true },
    pushProtection: { status: "enabled" },
    dependencyGraph: { vulnerabilityAlertsStatusCode: 204 },
    dependabot: { alertsStatusCode: 200 },
  };
  const reportSnapshot = buildGitHubProtectionSnapshot({
    ...context,
    capabilities: reportEvidence,
    controls: reportControls,
  });
  const contextChanges = [
    ["repository", { repository: "another-owner/EES-Parts-ID" }, "repository evidence changed"],
    ["required check", { policy: { ...context.policy, requiredChecks: ["other-check"] } }, "policy evidence changed"],
    [
      "required pull-request reviews",
      { policy: { ...context.policy, branchProtection: { ...context.policy.branchProtection, requiredPullRequestReviews: false } } },
      "policy evidence changed",
    ],
    [
      "conversation resolution",
      { policy: { ...context.policy, branchProtection: { ...context.policy.branchProtection, requiredConversationResolution: false } } },
      "policy evidence changed",
    ],
    [
      "administrator enforcement",
      { policy: { ...context.policy, branchProtection: { ...context.policy.branchProtection, enforceAdmins: false } } },
      "policy evidence changed",
    ],
    [
      "force-push block",
      { policy: { ...context.policy, branchProtection: { ...context.policy.branchProtection, allowForcePushes: true } } },
      "policy evidence changed",
    ],
    [
      "branch-deletion block",
      { policy: { ...context.policy, branchProtection: { ...context.policy.branchProtection, allowDeletions: true } } },
      "policy evidence changed",
    ],
    [
      "default workflow token",
      { policy: { ...context.policy, actions: { ...context.policy.actions, defaultWorkflowPermissions: "write" } } },
      "policy evidence changed",
    ],
    [
      "workflow-token PR approval",
      { policy: { ...context.policy, actions: { ...context.policy.actions, canApprovePullRequestReviews: true } } },
      "policy evidence changed",
    ],
    [
      "Actions SHA pinning",
      { policy: { ...context.policy, actions: { ...context.policy.actions, shaPinningRequired: false } } },
      "policy evidence changed",
    ],
    [
      "selected-actions policy",
      { policy: { ...context.policy, selectedActions: { ...context.policy.selectedActions, policy: "all" } } },
      "policy evidence changed",
    ],
    [
      "GitHub-owned Actions allowlist",
      { policy: { ...context.policy, selectedActions: { ...context.policy.selectedActions, githubOwnedAllowed: false } } },
      "policy evidence changed",
    ],
    [
      "verified marketplace Actions allowlist",
      { policy: { ...context.policy, selectedActions: { ...context.policy.selectedActions, verifiedAllowed: true } } },
      "policy evidence changed",
    ],
    [
      "selected Actions pattern allowlist",
      { policy: { ...context.policy, selectedActions: { ...context.policy.selectedActions, patterns: ["actions/checkout@*"] } } },
      "policy evidence changed",
    ],
    ["permissions", { permissions: { actions: "read", contents: "write" } }, "permissions evidence changed"],
    ["revisionSha", { revisionSha: otherRevision }, "revisionSha evidence changed"],
    [
      "contradictory capability snapshot", {}, "capabilities evidence differs",
      { capabilities: { ...reportEvidence, actions: { enabled: false } } },
    ],
    [
      "contradictory control snapshot", {}, "controls evidence differs",
      { controls: { ...reportControls, dependencyGraph: { enabled: false } } },
    ],
    ["missing capability snapshot", {}, "capabilities evidence differs", { capabilities: undefined }],
    ["missing control snapshot", {}, "controls evidence differs", { controls: undefined }],
  ];
  for (const [label, change, reason, snapshotChange] of contextChanges) {
    const changedContext = { ...context, ...change };
    const changedSnapshot = { ...reportSnapshot, ...snapshotChange };
    const capabilityReport = buildGitHubCapabilityReport(reportEvidence, {
      snapshot: changedSnapshot,
      currentContext: changedContext,
    });
    const securityReport = buildGitHubSecurityControlReport(reportControls, {
      snapshot: changedSnapshot,
      currentContext: changedContext,
    });
    for (const report of [capabilityReport, securityReport]) {
      if (snapshotChange && !(Object.hasOwn(snapshotChange, "capabilities") ? report.capabilities : report.controls)) {
        nodeAssert.equal(report.current, true, `${label} must not invalidate the unrelated report`);
        continue;
      }
      nodeAssert.equal(report.status, "stale", `${label} must stale the report`);
      nodeAssert.equal(report.current, false, `${label} must clear current`);
      nodeAssert.match(report.freshness.reasons.join(" "), new RegExp(reason));
      const items = report.capabilities ?? report.controls;
      for (const item of Object.values(items)) nodeAssert.equal(item.status, "stale", `${label} must clear item status`);
      nodeAssert.doesNotMatch(JSON.stringify(report), /verified|evidence confirms/i);
    }
  }

  nodeAssert.throws(
    () => buildGitHubValidationEvidenceBundle({ repository: "owner/repo", revisionSha: "not-a-sha" }),
    /exact 40-character hexadecimal SHA/,
  );
}

validateSkillContract();
validateFastContractRegistration();
validateProtectionReportFreshnessContract();
validateCapabilityAndSecurityEvidence();
await validateRevisionEvidenceAndFreshness();
validatePostMergeParityContract();

const protectionStatus = read(protectionStatusPath);
const installation = read(installationPath);
nodeAssert.match(protectionStatus, /Every protection report must include the freshness result/i);
nodeAssert.match(protectionStatus, /stale[\s\S]*cannot support a current or[\s\S]*verified claim/i);
nodeAssert.match(installation, /report consumers must pass both the snapshot and current read-only context/i);

const workflowNames = trackedWorkflowNames();
const files = Object.fromEntries(workflowNames.map((name) => [name, workflow(name)]));
const readmeWriter = files[workflowRoleManifest.readmeMaintenanceWriter.path];
assert(
  validateReadmeWriterSafety(readmeWriter).length === 0,
  "corrected README commit message and non-recursive writer triggers must be accepted",
);
for (const directive of ["[skip ci]", "[ci skip]", "[no ci]", "[skip actions]", "[actions skip]"]) {
  const suppressedReadmeMessage = readmeWriter.replace(
    'git commit -m "docs: sync README.md from replit.md"',
    `git commit -m "docs: sync README.md from replit.md ${directive}"`,
  );
  assert(
    validateReadmeWriterSafety(suppressedReadmeMessage).some((error) => error.includes("commit message suppresses CI")),
    `negative control did not reject the CI-suppressing README directive ${directive}`,
  );
}
for (const event of ["push", "pull_request"]) {
  const recursiveReadmeWriter = readmeWriter.replace(
    "  workflow_dispatch:",
    `  ${event}:\n  workflow_dispatch:`,
  );
  assert(
    validateReadmeWriterSafety(recursiveReadmeWriter).some((error) => error.includes("must not trigger on push or pull_request")),
    `negative control did not reject a README writer ${event} trigger`,
  );
}
validateScheduledAuditExecution(files["scheduled-audit.yml"]);
validateReadmeWriterFixtures(files["sync-readme.yml"]);
const roleErrors = validateWorkflowRoleManifest(files);
assert(roleErrors.length === 0, roleErrors.join("\n"));
validatePortableRequiredGateContract(files);
const errors = validateWorkflowContract(files, read(coveragePath));
assert(errors.length === 0, errors.join("\n"));

const unsafe = { ...files, "newly-added-unsafe.yml": unsafeNewWorkflow() };
const unsafeErrors = validateWorkflowContract(unsafe, read(coveragePath));
assert(
  unsafeErrors.some((error) => error.includes("newly-added-unsafe.yml: mutable or malformed action reference")),
  "negative control did not inspect a newly added workflow for mutable actions",
);
assert(
  unsafeErrors.some((error) => error.includes("newly-added-unsafe.yml: untrusted pull-request target trigger")),
  "negative control did not inspect a newly added workflow for unsafe pull-request triggers",
);
assert(
  unsafeErrors.some((error) => error.includes("newly-added-unsafe.yml: write permissions")),
  "negative control did not inspect a newly added workflow for unsafe permissions",
);

const competingRequiredWorkflow = { ...files, "newly-added-required.yml": files["ci.yml"] };
const competingRequiredErrors = validateWorkflowRoleManifest(competingRequiredWorkflow);
assert(
  competingRequiredErrors.some((error) => error.includes("newly-added-required.yml: workflow is not assigned to a declared role")),
  "negative control allowed an unclassified required workflow to remain outside the role manifest",
);
assert(
  competingRequiredErrors.some((error) => error.includes("unclassified workflow introduces required-looking status CI / required")),
  "negative control allowed an unclassified workflow to introduce a competing required-looking status",
);
assert(
  competingRequiredErrors.some((error) => error.includes("required-looking status CI / required is declared by multiple workflow jobs")),
  "negative control did not detect the competing required-looking status",
);

const renamedAggregator = { ...files, "renamed-ci.yml": files["ci.yml"] };
delete renamedAggregator["ci.yml"];
const renamedAggregatorErrors = validateWorkflowRoleManifest(renamedAggregator);
assert(
  renamedAggregatorErrors.some((error) => error.includes("renamed-ci.yml: workflow is not assigned to a declared role")),
  "negative control allowed a renamed aggregator to remain outside the role manifest",
);
assert(
  renamedAggregatorErrors.some((error) => error.includes("workflow role ciAggregator is missing its required path ci.yml")),
  "negative control allowed the required aggregator role to be replaced silently",
);
assert(
  renamedAggregatorErrors.some((error) => error.includes("unclassified workflow introduces required-looking status CI / required")),
  "negative control allowed an unclassified workflow to introduce a competing required-looking status",
);

console.log(`GitHub Actions contract: ${workflowNames.length} workflows, ${getTierSteps("standard-plus").length} validation surfaces, and immutable action pins verified.`);

function unsafeNewWorkflow() {
  return `name: Newly added unsafe workflow

on:
  pull_request_target:

permissions:
  contents: write

concurrency:
  group: unsafe-new-workflow
  cancel-in-progress: true

jobs:
  unsafe:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
`;
}
