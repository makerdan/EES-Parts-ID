# CI validation parity — current bug audit

## Scope and evidence

**Audited revision:** `a4d0ebeaaebaa406cf61d6dd59fa80f35ec1105a`
**Collected:** 2026-11-04 (public provider observations at 14:04:50 UTC).
**Mode:** report-only; this separate report is the only source deliverable.
The starting working tree was clean. Revision means the checkout inspected,
not the later commit containing this report.

Scope: the three tracked GitHub workflows, their local composite action,
canonical tier membership and command consumers, required-result aggregation,
diagnostic retention, read-only evidence collection, and parity provenance.
Stack: GitHub Actions YAML, Node ESM, Bash, TypeScript, pnpm workspace,
Jest/Vitest, isolated CI PostgreSQL. Relevant Bug Audit categories: security,
error handling, state/data integrity, async/timing and concurrency. Application
UI, authentication, production data, dependency vulnerability scanning, and
shared runner internals are excluded; this is not a launch/security audit.
No browser, app screenshot, live provider test, database workload, post-merge
hook, migration, install, or workflow dispatch is part of this audit.

### Evidence index

Links refer to this audited checkout:

- [CI workflow](../../.github/workflows/ci.yml):1–147;
  [scheduled audit](../../.github/workflows/scheduled-audit.yml):1–39;
  [README writer](../../.github/workflows/sync-readme.yml):1–54.
- [Shared setup](../../.github/actions/setup-node-pnpm/action.yml):1–43:
  pinned setup-node, pnpm setup, cache and frozen install.
- [Tier registry](../../scripts/validation-steps.mjs):197–297;
  [runner](../../scripts/run-tier.mjs):17–60, 107–171;
  [root package scripts](../../package.json).
- [Root suite harness](../../scripts/test-all.sh):24–42, 62–68, 105–115,
  180–347; [result publisher](../../scripts/publish-test-result.mjs) and
  [reporter](../../scripts/test-timeout-report.mjs), followed only to confirm
  their invocation/ownership boundary, not to re-audit their internals.
- [Evidence library](../../scripts/lib/github-validation-evidence.mjs):169–261,
  285–498; [refresh implementation](../../scripts/refresh-ci-validation-parity-report.mjs):48–175.
- Existing assertions:
  [parity/harness](../../scripts/test/ci-validation-parity-contract.test.mjs):38–105,
  [revision](../../scripts/test/ci-validation-parity-revision-contract.test.mjs):93–150, 204–260,
  [membership](../../scripts/test/validation-parity-contract.test.mjs):60–112,
  [workflow/evidence](../../scripts/test/github-actions-contract.test.mjs):127–145,
  328–600, 996–1185.
- Supporting, **historical** documents:
  [parity analysis](ci-validation-parity.md) (2026-09-23, revision
  `0d71ad7eabbddcbc61718f94a830b133c8cf5018`),
  [earlier workflow audit](../bug-audit-github-ci-workflows.md),
  [coverage inventory](github-actions-coverage.md),
  [protection snapshot](github-protection-status.md). Their provider results,
  severity counts and follow-ups were not adopted as current proof.

**Confidence:** observed = read directly from current source or an identified
provider response; inferred = follows from that source's command path without
remote execution evidence; unknown = unavailable revision-aware run/policy
evidence. Source-level verification of a finding is explicitly different from
runtime reproduction.

### Authorized read-only provider observations

Used Node's existing `fetch`, unauthenticated public HTTPS GETs only, each with
a 15-second deadline. No secret was read, integration added, provider tool
installed, credential requested, or remote write performed.

| Request under `https://api.github.com/repos/makerdan/EES-Parts-ID/` | Observed response | Permitted conclusion |
|---|---|---|
| `actions/runs?head_sha=a4d0ebeaaebaa406cf61d6dd59fa80f35ec1105a&per_page=100&page=1` | HTTP 200; `total_count: 0`, empty `workflow_runs`, no Link header | No matching run returned; execution, success, attempt/job/log outcomes for this checkout **unknown**, not passed or failed. No later page indicated. |
| `actions/workflows` | HTTP 200; `total_count: 3`, no Link header; CI ID `321692641`, audit ID `321692644`, README ID `321692645`; all three `state: active` | Provider reported these workflow definitions active at collection time. This response is not bound to the audited revision and does not establish a run or pass for it. |
| `branches/main/protection` | HTTP 401 | Current required statuses, strictness, admin bypass and merge-policy enforcement **unknown**. No escalation to credentials. |

Merge-queue activation/execution, current rulesets and actual third-party
action implementation behavior are not established. The pinned action
references and local composite were inspected; external action sources were
not downloaded. The historical protection document remains historical/stale.
Provider-observed workflow availability must not be confused with
revision-aware active participation in validation.

## Proposed task tree

This is the primary actionable outcome. Four verified source-level findings:
three Medium, one Low; none Critical or High. No current runtime incident is
claimed. The nodes below also form the finding ledger: each has category,
status, severity, precise evidence, scenario, uncertainty, acceptance and
verification. No unresolved candidate is promoted to an implementation task.
All work below is proposed, not implemented or newly authorized.

- **T-001 — [OUTCOME] Keep failed CI runs diagnosable**
  - **Finding IDs/status:** CI-F-001 (verified, source-level);
    CI-F-002 (verified, source-level).
  - **Severity:** Medium highest; CI-F-001 Medium, CI-F-002 Low.
  - **Evidence:** CI-F-001 — root harness lines 62–68 and 105–115 create then
    delete run-owned results, but CI lines 112–118 upload legacy paths.
    CI-F-002 — parity contract lines 40, 70 require a legacy report literal,
    although harness lines 335–336 pass the run-owned manifest. These separate
    defects can hide lost diagnostics behind a passing text contract.
  - **Acceptance criteria:** Current-run evidence survives until upload,
    remains scoped/sanitized, and the existing contract detects producer,
    consumer or retention-path drift. Preserve fail-closed suite outcomes.
  - **Verification method:** The child fixtures below plus their admitted
    adequate tier; remote artifact availability only if separately authorized.
  - **T-001.1 — [IMPLEMENTATION, existing draft #1849] Retain current-run diagnostics**
    - **Finding IDs/status:** CI-F-001, verified by deterministic source trace;
      Bug Audit category **Error handling**.
    - **Severity:** Medium.
    - **Evidence:** `scripts/test-all.sh:62–68` derives
      `$RUNTIME_DIR/results/manifest.json` and suite JSON files under
      `mktemp -d "${TMPDIR:-/tmp}/test-all-${BASHPID}.XXXXXX"`;
      lines 105–115 remove that directory on EXIT. Lines 335–336 print the
      timeout report, without writing the configured text artifact.
      `.github/workflows/ci.yml:106–119` subsequently uploads
      `/tmp/jest-run-manifest.json`, `/tmp/jest-results-*.json`,
      `/tmp/test-timeout-report-*.txt` and coverage. No handoff copies the
      harness's current evidence to those fixed paths. `always()`,
      `continue-on-error: true`, and `if-no-files-found: ignore` mean this
      loss does not itself fail CI. A suite failure can therefore leave no
      downloadable manifest/package JSON, although job stdout and any later
      coverage artifacts are separate evidence and may remain.
    - **Remaining uncertainty:** No matching remote run/artifact was available;
      this is not proof that a particular historical run lost all diagnostics.
      Coverage generation may be skipped after an earlier failure.
    - **Acceptance criteria:** Extend #1849, do not duplicate it. Export only
      the current run's bounded, sanitized manifest/JSON/timeout report to a
      location retained until upload; align producer/upload paths; test normal,
      failed and timed-out suite exits without adopting stale artifacts.
    - **Verification method:** Disposable harness fixture creates current-run
      results, exits, then verifies the actual upload sources still exist and
      belong to that run. Negative fixture using only old fixed paths must
      fail. No remote dispatch is needed for this regression test.
  - **T-001.2 — [IMPLEMENTATION, existing draft #1844] Assert the real manifest path**
    - **Finding IDs/status:** CI-F-002, verified by deterministic source trace;
      Bug Audit category **State and data integrity**.
    - **Severity:** Low.
    - **Evidence:** `scripts/test/ci-validation-parity-contract.test.mjs:40,70`
      sets/requires `node scripts/test-timeout-report.mjs /tmp/jest-run-manifest.json`
      in the report's `test` row. Lines 65–69 separately check the actual
      `$MANIFEST_FILE` spelling in the harness but never equate the two.
      The historical report's `test` row includes the obsolete literal with
      an explanatory disclaimer to satisfy that requirement. A disclaimer
      can therefore pass without verifying that documented result ownership
      matches the executed manifest. The observed defect is the guard's
      obsolete requirement, **not** a claim that the disclaimer lies.
    - **Remaining uncertainty:** No new negative fixture was executed in this
      documentation-only task; existing assertions were inspected.
    - **Acceptance criteria:** Reuse #1844 and coordinate with #1849; require
      the executed run-owned manifest/report path and ownership, remove the
      obsolete compatibility requirement, and reject mismatched documentation.
    - **Verification method:** Extend the existing parity contract with a
      disposable wrong-path negative control and current-path positive case;
      run its adequate admitted tier. No second discovery suite/workflow.

- **T-002 — [OUTCOME, historical task #1401] Make README maintenance ref-safe**
  - **Finding IDs/status:** CI-F-003 (verified, source-level);
    CI-F-004 (verified, source-level).
  - **Severity:** Medium for each; highest Medium.
  - **Evidence:** The current README workflow still has the skip marker
    (line 44) and dispatch-ref checkout with write permission (lines 6–26,
    41–49). Both were described in the earlier audit; the current source,
    rather than that report's obsolete counts, verifies them again here.
  - **Acceptance criteria:** Both child conditions are addressed only after
    scope is approved. Task #1401 is currently `CANCELLED`, not a live or
    completed implementation. Link it as historical ownership; do not
    silently revive it or publish an overlapping replacement.
  - **Verification method:** Extend the existing GitHub workflow contract
    with the child negative controls; any live provider confirmation requires
    separate authorization and must identify revision/run/event.
  - **T-002.1 — [IMPLEMENTATION PROPOSAL, within #1401 scope] Avoid suppressing maintenance PR checks**
    - **Finding IDs/status:** CI-F-003, verified source-level;
      Bug Audit category **Error handling**.
    - **Severity:** Medium, conditional impact.
    - **Evidence:** `.github/workflows/sync-readme.yml:44` commits
      `docs: sync README.md from replit.md [skip ci]`.
      The same workflow prints a human PR creation URL at lines 51–53;
      `ci.yml:4–5` uses `pull_request` for review validation. Under GitHub's
      commit skip semantics, a PR opened against that generated head can
      suppress PR validation; if the check is required, it remains pending.
      Automatic token pushes not triggering CI is a separate limitation;
      it does not remove the skip marker from a later human-opened PR.
    - **Remaining uncertainty:** No PR was opened, and current merge policy
      is unreadable. Thus an actually blocked merge is not observed.
    - **Acceptance criteria:** If the owner selects this historical scope,
      remove the suppression path while avoiding writer recursion; add a
      contract rejecting CI-skip markers on generated reviewable commits.
      Preserve review rather than pushing directly to `main`.
    - **Verification method:** Offline workflow contract fixture rejects the
      current commit message and accepts the approved message/event design;
      optional later revision-bound maintenance PR run, never dispatched here.
  - **T-002.2 — [IMPLEMENTATION PROPOSAL, within #1401 scope] Publish README output only from the default ref**
    - **Finding IDs/status:** CI-F-004, verified source-level;
      Bug Audit category **Security**.
    - **Severity:** Medium; requires an authorized manual dispatcher,
      not an unauthenticated attacker or untrusted PR.
    - **Evidence:** `.github/workflows/sync-readme.yml:6,8–26` permits manual
      dispatch, grants `contents: write`, persists checkout credentials and
      supplies neither job default-ref condition nor explicit checkout ref.
      Lines 30 and 41–49 copy that selected ref's `replit.md`, create/reset
      `automation/sync-readme`, and push it (with lease if already present).
      Dispatching the existing workflow on a stale/feature ref can therefore
      publish that ref's content into the shared maintenance branch despite
      the default-branch step label and hard-coded `main` compare URL.
      The lease protects concurrent replacement, not source-ref correctness.
    - **Remaining uncertainty:** Actual dispatch permissions, any external
      policy restriction and past overwrites are unknown. No dispatch/push
      was performed; the finding does not imply bypass of protected `main`.
    - **Acceptance criteria:** If selected, explicitly bind maintenance to
      the repository default branch for scheduled/manual paths, prevent
      non-default dispatch from publishing, and keep writes reviewable.
      Add a negative fixture for missing/mismatched ref guards.
    - **Verification method:** Existing workflow contract verifies explicit
      default-ref checkout and write-job condition; non-default dispatch
      fixture cannot enter the writer. No live branch mutation in the audit.

Current tasks were searched read-only for parity, workflow, README,
diagnostics and ref-safe work. #1849 and #1844 remain proposed and overlap
the first outcome; #1401 is historical, not resumed. Existing downstream
drafts #1803/#1804 own parity-refresh testing/body-generation opportunities;
#1736 owns broader post-merge inventory detection. No duplicate native
follow-up batch is published. These links do not claim their older draft
declarations already satisfy current execution admission.

## Workflow classification

| Executable owner | Exact triggers/predicates | Controls and context | Classification / confidence |
|---|---|---|---|
| `CI / validate` (`Portable validation`) | `pull_request` types `[opened, synchronize, reopened, ready_for_review]`; `merge_group` type `[checks_requested]`; `push` branches `[main]`; `workflow_dispatch`. No path filter, PR branch filter, actor/label filter, or draft-PR exclusion. | Ubuntu 24.04; 45 minutes; workflow/job `contents: read`; PostgreSQL 16.4 service; `DATABASE_ENV=test`, service-local `DATABASE_URL`, `CI=true`. Checkout `${{ github.ref }}`, full history/tags, credentials not persisted; fetch provider PR head refs. Setup action; DB prerequisites below; `pnpm run test-standard-plus` with `BOUNDARY_REQUIRED_REF=${{ github.ref }}`, `BOUNDARY_REQUIRED_COMMIT=${{ github.sha }}`. | PR/merge-group pre-merge candidate, main post-merge monitoring, manual; source **observed**, exact-revision execution **unknown**. |
| `CI / required` | Same events; `if: always()`, `needs: [validate]`. | Ubuntu 24.04; 5 minutes; `contents: read`. Shell case on `${{ needs.validate.result }}` accepts only `success`; failure, cancelled, skipped, empty and unexpected values exit 1. | Aggregation, not duplicate validation; source **observed**; merge-required status **unknown**. |
| `CI` optional Poe step | `${{ always() && env.POE_LIVE_PROVIDER == '1' }}` | `pnpm --filter @workspace/api-server run test:provider`; `continue-on-error: true`. No workflow env assigns that flag or provider secret. Package script sets its flag only after this step condition, so that cannot enable the condition. | Conditional informational live-provider diagnostic; not canonical parity; eligibility/result **unknown**, no configured opt-in observed. |
| `CI` upload | `if: always()` | Pinned upload-artifact; `continue-on-error: true`; seven-day retention; absent files ignored. | Diagnostic, not a required outcome; source **observed**; CI-F-001. |
| Scheduled security `audit` | `schedule: '0 8 * * *'`; `workflow_dispatch`; no PR/push trigger. | Ubuntu 24.04; 15 minutes; read-only contents; pinned checkout without persisted credentials; setup; `set -euo pipefail` then `pnpm audit --audit-level=low`. No ignore/expiry/continue-on-error path. | Scheduled/manual maintenance; **Duplicate** of canonical audit at a different time, not PR coverage. Source **observed**, runs **unknown**. |
| README `sync` | `schedule: '0 7 * * 1'`; `workflow_dispatch`; no branch/ref restriction. | Ubuntu 24.04; 10 minutes; workflow/job `contents: write`; persisted checkout credentials; `cp replit.md README.md`; if staged diff exists, commit and push automation branch; no shared Node setup needed. | Scheduled/manual maintenance writer, **not validation**; source **observed**, results **unknown**; CI-F-003/004. |
| Local composite setup | Referenced after checkout by CI and scheduled audit, not README. | `.node-version` → setup-node; pnpm 10.26.1; pnpm-store cache keyed by OS/arch/runtime-file/pnpm/lockfile; `pnpm install --frozen-lockfile`. All three external setup actions are full-SHA-pinned. | Shared prerequisite; source **observed**. A cache hit does not bypass install/validation. |

CI concurrency group is
`ci-${{ github.event.pull_request.number || github.ref || github.run_id }}`;
cancel-in-progress is true only for PR/merge-group. Scheduled audit and README
each use a constant group with cancel-in-progress false. Cancellation prevents
an older run from supplying a fresh pass; source guarantees only that a
completed aggregator rejects a cancelled dependency. Whole-workflow cancellation
may itself prevent an aggregator execution, not manufacture a failure job run.
There is no matrix/shard strategy or continue-on-error on the portable job or
tier step. Default step success predicates and runner fail-fast apply.
Upstream setup/DB failure prevents the canonical command from starting.
The 45-minute job limit includes setup and DB preparation, while the tier's
2,700-second serial-lock budget begins after acquisition; these are not
identical effective suite budgets. No actual budget overrun was observed.

### Workflow-only database prerequisites

All are conditional on earlier steps succeeding, under the CI events above.
They are observed source, not extra canonical tier members or production checks:

1. Readiness loop: `for attempt in {1..30}; do` run
   `pg_isready -h 127.0.0.1 -p 5432 -U postgres -d testdb`;
   success exits 0, otherwise sleep 2, then exit 1.
2. `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --command="CREATE EXTENSION IF NOT EXISTS pg_trgm;"`
3. `pnpm --filter @workspace/db run push-force`
4. `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=lib/db/drizzle/inventory_chip_text.sql`
5. Query `SELECT to_regprocedure('inventory_chip_text(text,text,text,text[])')::text;`
   using fail-closed psql; require exactly
   `inventory_chip_text(text,text,text,text[])`, else exit 1.

## Local-to-remote coverage map

Canonical membership: **44 fast**, **12 standard additions**, **5
standard-plus additions**, **1 heavy addition**. Thus 61 standard-plus members,
62 heavy members. The registered local commands observed were `test-fast` →
`pnpm run test-fast`, `test-standard` → `pnpm run test-standard:observed`,
`test-standard-plus` → `pnpm run test-standard-plus`, `test-heavy` →
`pnpm run test-heavy`. The observed wrapper changes observation, not membership.

**P** below means the exact remote route
`ci.yml:98` → `pnpm run test-standard-plus` → root package serial-lock
(`validation`, priority 2, `SERIAL_LOCK_BUDGET_MS=2700000`) →
`node scripts/run-tier.mjs standard-plus --allow-no-plan` → the row's exact
command. All P rows share the workflow events above and **S**: setup/DB
preparation and all preceding canonical steps must succeed. This definition
is part of every row, not a claim that all rows executed.

**Indirect** means the parent tier invokes the same check; **Package-specific**
identifies the deliberately bounded package check, not a claim of whole-app
coverage. All P rows' routing is **inferred** from observed source; remote
execution/result remains **unknown** for every row. Five provenance operations
are explicitly **Local-only** (observed command rewriting, no remote semantic
coverage). They are not five absent portable checks.

### Fast members — registry lines 197–257

| Canonical check | Exact local registry command | Remote route / coverage kind | Condition / confidence |
|---|---|---|---|
| `node-runtime` | `node scripts/check-node-runtime.mjs` | P / Indirect | S / inferred |
| `gate-guard` | `bash scripts/check-gate-integrity.sh` | P / Indirect, checks tracked `.replit`, not active platform state | S / inferred |
| `plan-gate-fix` | `node scripts/check-failure-gate.mjs --fix-stub` | Remote adds `--allow-no-plan`; no task provenance / Local-only | No-plan bypass / observed |
| `plan-gate-check` | `node scripts/check-failure-gate.mjs` | Remote adds `--declared-tier test-standard-plus --allow-no-plan` / Local-only | No-plan bypass / observed |
| `plan-gate-stubs` | `node scripts/check-failure-gate.mjs --stubs-only` | Remote adds `--allow-no-plan` / Local-only | No-plan bypass / observed |
| `regression-guard-fix` | `node scripts/check-regression-guard.mjs --fix-stub` | Remote adds `--allow-no-plan` / Local-only | No-plan bypass / observed |
| `regression-guard` | `node scripts/check-regression-guard.mjs` | Remote adds `--allow-no-plan` / Local-only | No-plan bypass / observed |
| `audio-playback-worklet-contract` | `node scripts/test/audio-playback-worklet-contract.test.mjs` | P / Indirect | S / inferred |
| `api-suite-floor-contract` | `node scripts/test/api-suite-floor-contract.test.mjs` | P / Indirect; also nested harness preflight | S / inferred |
| `ci-validation-parity-contract` | `node scripts/test/ci-validation-parity-contract.test.mjs` | P / Indirect; assertion limit CI-F-002 | S / inferred |
| `ci-validation-parity-revision-contract` | `node scripts/test/ci-validation-parity-revision-contract.test.mjs` | P / Indirect | S / inferred |
| `protected-map-timeout-contract` | `node scripts/test/protected-map-timeout-contract.test.mjs` | P / Indirect, not the concurrent heavy workload | S / inferred |
| `api-fixture-ownership-contract` | `node scripts/test/api-fixture-ownership-contract.test.mjs` | P / Indirect | S / inferred |
| `github-actions-contract` | `node scripts/test/github-actions-contract.test.mjs` | P / Indirect | S / inferred |
| `validation-runtime-contract` | `node scripts/test/validation-runtime-contract.test.mjs` | P / Indirect | S / inferred |
| `validation-parity-contract` | `node scripts/test/validation-parity-contract.test.mjs` | P / Indirect | S / inferred |
| `api-route-authorization-contract` | `node scripts/test/api-route-authorization-contract.test.mjs` | P / Indirect | S / inferred |
| `ai-provider-startup-export-contract` | `node scripts/test/ai-provider-startup-export-contract.test.mjs` | P / Indirect | S / inferred |
| `poe-setup-targeted-correction-contract` | `node skill-previews/poe-setup/targeted-correction-contract.test.mjs` | P / Indirect | S / inferred |
| `skill-mirror-status-contract` | `node scripts/test/skill-mirror-status-contract.test.mjs` | P / Indirect, retained status/privacy contract, not live mirror parity | S / inferred |
| `canonical-skill-bundle-contract` | `node scripts/test/canonical-skill-bundle-contract.test.mjs` | P / Indirect | S / inferred |
| `canonical-skill-bundle-installer` | `node scripts/test/canonical-skill-bundle-installer.test.mjs` | P / Indirect, disposable installer fixtures | S / inferred |
| `public-repository-boundary` | `node scripts/test/public-repository-boundary.test.mjs` | P / Indirect; full-history and PR-ref fetch supply CI context | S / inferred |
| `dependency-security-contract` | `node scripts/test/dependency-security-contract.test.mjs` | P / Indirect | S / inferred |
| `parts-id-dependency-contract` | `node scripts/test/parts-id-dependency-contract.test.mjs` | P / Indirect | S / inferred |
| `dead-exports-contract` | `node scripts/test/dead-exports-contract.test.mjs` | P / Indirect | S / inferred |
| `dead-code-policy-contract` | `node scripts/test/dead-code-policy-contract.test.mjs` | P / Indirect | S / inferred |
| `patched-dependencies-contract` | `node scripts/test/patched-dependencies.test.mjs` | P / Indirect | S / inferred |
| `patched-dependencies` | `node scripts/check-patched-dependencies.mjs` | P / Indirect | S / inferred |
| `replit-config-contract` | `node scripts/test/replit-config-contract.test.mjs` | P / Indirect, tracked configuration fixtures only | S / inferred |
| `tsc` | `pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck` | P / Indirect composite; recursive package scripts, not all repository package scripts | S / inferred |
| `api-spec-typecheck-contract` | `node scripts/test/api-spec-typecheck-contract.test.mjs` | P / Indirect | S / inferred |
| `api-spec-typecheck` | `pnpm --filter @workspace/api-spec run typecheck` | P / Package-specific | S / inferred |
| `lint` | `node scripts/check-db-reachability.mjs && pnpm --filter @workspace/parts-id run lint && pnpm --filter @workspace/api-server run lint && pnpm --filter @workspace/mockup-sandbox run lint && pnpm run lint:libs` | P / Indirect composite | S / inferred |
| `browser-bundle-dependency-contract` | `node scripts/check-browser-bundles.mjs` | P / Package-specific fan-out to declared browser-bundle owners | S / inferred |
| `browser-bundle-contract` | `node scripts/test/browser-bundle-dependency-contract.test.mjs` | P / Indirect | S / inferred |
| `lint-mocks` | `pnpm --filter @workspace/scripts run lint:mocks` | P / Package-specific | S / inferred |
| `validation-parser-tests` | `pnpm --filter @workspace/scripts run test:parsers` | P / Package-specific | S / inferred |
| `tsconfig-check` | `pnpm --filter @workspace/scripts run tsconfig:check` | P / Package-specific | S / inferred |
| `static-validation-boundaries` | `pnpm --filter @workspace/scripts exec tsx ../scripts/test/static-validation-boundaries.test.mjs` | P / Indirect | S / inferred |
| `port-authority-contract` | `node scripts/test-port-authority.mjs` | P / Indirect, isolated fixtures, not live Replit process health | S / inferred |
| `port-guard` | `node scripts/serial-lock.mjs --resource ports --priority 1 -- bash scripts/check-hardcoded-ports.sh` | P / Indirect static scan | S / inferred |
| `bundle-domain-check` | `pnpm --filter @workspace/parts-id run check:bundle-domain` | P / Package-specific | S / inferred |
| `light-mode-config` | `bash scripts/check-light-mode-config.sh` | P / Indirect | S / inferred |

For admitted local tasks, `run-tier.mjs:49–50` removes `--fix-stub` from the
two sealed-plan repair-named steps; they validate without rewriting the seal.
The five local-only checks require ignored task archives, locally reserved
identity, current pinned contracts and matching revision. GitHub's no-plan
route is explicitly not equivalent. `gate-guard` is portable because it reads
tracked `.replit`; it does not verify the platform's active Project gate.

### Standard additions — registry lines 259–275

| Canonical check | Exact local registry command | Remote route / coverage kind | Condition / confidence |
|---|---|---|---|
| `codegen-check` | `node scripts/serial-lock.mjs --resource codegen --priority 2 -- pnpm --filter @workspace/api-spec run codegen:check` | P / Package-specific | S / inferred |
| `spec-check` | `pnpm --filter @workspace/api-spec run spec:check` | P / Package-specific, repeats nested codegen check | S / inferred |
| `env-check` | `pnpm --filter @workspace/scripts env:check` | P / Package-specific source validation, not remote secret availability | S / inferred |
| `privacy-check` | `pnpm --filter @workspace/scripts privacy:check` | P / Package-specific local-mode smoke, not deployment privacy readiness | S / inferred |
| `privacy-check-contract` | `node scripts/test/production-privacy-check.test.mjs` | P / Indirect fixtures | S / inferred |
| `production-database-target` | `DATABASE_ENV=production NODE_ENV=production pnpm --filter @workspace/api-server run check:production-database-target` | P / Package-specific configuration assertion; does not connect to production | S / inferred |
| `spec-check-tests` | `pnpm --filter @workspace/api-spec test` | P / Package-specific | S / inferred |
| `failure-gate-package-sync` | `node scripts/publish-failure-gate.mjs --sync` | P / Indirect package synchronization, not task admission or provider approval | S / inferred |
| `failure-gate-contract` | `node scripts/test/failure-gate-contract.test.mjs` | P / Indirect disposable gate fixtures; live task archive remains local-only | S / inferred |
| `protected-map-authorization` | `DATABASE_ENV=test pnpm --filter @workspace/api-server exec node scripts/run-tests.mjs --runTestsByPath __tests__/protectedMapAuthorization.integration.test.ts` | P / Package-specific focused API request contract | S / inferred |
| `test` | `node scripts/serial-lock.mjs --resource shared-test-results --priority 2 -- pnpm test` | P / Package-specific fan-out and aggregate report, detailed below | S / inferred |
| `serve-proxy-smoke` | `pnpm --filter @workspace/parts-id run test:serve-proxy` | P / Package-specific proxy fixture, not browser E2E | S / inferred |

### Standard-plus additions — registry lines 277–283

| Canonical check | Exact local registry command | Remote route / coverage kind | Condition / confidence |
|---|---|---|---|
| `schema-check` | `pnpm --filter @workspace/db run schema:check` | P / Package-specific schema/migration contract | S / inferred |
| `verify-fts` | `pnpm --filter @workspace/db run verify-fts` | P / Package-specific isolated-DB verification | S / inferred |
| `api-server-coverage` | `node scripts/serial-lock.mjs --resource shared-test-results --priority 2 -- pnpm --filter @workspace/api-server run test:coverage` | P / Package-specific; API suite overlaps root `test` | S / inferred |
| `security-audit` | `pnpm audit --audit-level=low` | P / Indirect; scheduled job repeats same command, Duplicate maintenance context | S / inferred |
| `post-merge-health-test` | `bash scripts/test-post-merge.sh` | P / Indirect contract fixtures, not execution of configured live post-merge hook | S / inferred |

### Heavy addition — registry lines 285–290

| Canonical check | Exact local registry command | Remote route / coverage kind | Condition / confidence |
|---|---|---|---|
| `protected-map-concurrency` | `pnpm --filter @workspace/mockup-sandbox run test:protected-map-smoke` | **Absent**, intentional heavy-only gap; no workflow invokes heavy | Local heavy selection / observed source; remote result unknown |

This heavy check is portable Node/Vitest concurrency work
(`scripts/run-protected-map-smoke.mjs:14–18` starts three route suites).
It is **not Local-only** merely because the owner placed it in heavy:
no unavailable Replit dependency was found. Current policy intentionally
selects standard-plus remotely, not heavy. A same-named timeout contract or
serialized run of those suites is not equivalent concurrency coverage.
No new CI owner is proposed without a separately approved coverage decision.

### Nested commands, overlap and limits

The canonical `test` row resolves via root `pnpm test` → `bash scripts/test-all.sh`:

- Preflight `pnpm --filter @workspace/api-spec run codegen:ensure`, then
  `node scripts/test/api-suite-floor-contract.test.mjs`.
- Canvas: `timeout --kill-after=15s 180s pnpm --filter ./artifacts/mockup-sandbox exec vitest run --reporter=json --outputFile=<current-run-staging-json>`.
- Parts ID: `timeout --kill-after=15s 300s pnpm --filter ./artifacts/parts-id run test -- --json --outputFile=<current-run-staging-json>`.
- API: `timeout --kill-after=15s 240s pnpm --filter ./artifacts/api-server run test -- --json --outputFile=<current-run-staging-json>`.
- Each valid staged JSON is published by
  `node scripts/publish-test-result.mjs "$json_staging_file" "$json_file" "$RUN_ID" "$name"`.
  Then `node scripts/test-timeout-report.mjs "$MANIFEST_FILE" --expected-suites=mockup-sandbox,parts-id,api-server`
  determines aggregate evidence validity; nonzero reporter status fails the
  harness. It also reports suite failures/timeouts. The outer cap is 1,080
  seconds plus termination grace, not a remote matrix shard timeout.

The runner supplies `DATABASE_ENV=test` for this root step. API package tests
use the test-database command wrapper and shared-result lock; Parts ID's
pretest generates router types. These are test doubles/isolated DB tests, not
live Clerk or production requests. There is no active browser/E2E tier owner,
Android startup job, or native build asserted by these package tests.

Known overlap is explicit, not new coverage:

- API suite-floor executes standalone and nested intentionally.
- API authorization's focused suite is also discoverable by the full API
  suite; API coverage re-executes API tests with coverage instrumentation.
- `lib/api-spec/package.json:14` makes `codegen:check` invoke `spec:check`;
  the standalone `spec-check` repeats it. `typecheck:libs` has
  `pretypecheck:libs` → `codegen:ensure`; package typechecks may repeat library
  typechecking. Existing idempotent preparation is not a second CI workflow.
- The scheduled audit is now command-identical to the canonical low+ audit:
  the old report's temporary-exception description is historical, not current.

Local `.replit` development services, active task admission and the configured
`scripts/post-merge.sh` hook remain platform-specific. The portable
post-merge-health **test** does not run live dependency/schema synchronization,
service probes, restart recovery, protected GitHub sync or watcher settling
against a Replit workspace. This task did not execute those paths.

## Aggregation, collection and parity provenance

### Failure propagation and evidence collection

`run-tier.mjs` executes sequentially and stops at the first nonzero command;
later steps are printed SKIPPED, not passed. The workflow does not override
that exit. The aggregator reads the validation job's conclusion, not artifact
presence or optional Poe status. Current source therefore supports a
fail-closed required-status candidate, not proof of policy enforcement.

The read-only evidence library:

- Requires an exact 40-character revision and repository identity;
  filters out nonmatching `head_sha`, retains workflow/run/attempt/event,
  timestamps, job status/conclusion and bounded failure detail.
- Uses 100-item pages, follows explicit next page/total count or full-page
  inference, preserves earlier pages, and marks run/bundle incomplete and
  truncated if a run/job page throws. Pagination diagnostics name stage/page
  and affected run/attempt, bounded to eight failure summaries.
- Marks denied logs withheld and absent failure details unavailable; a failed
  job remains failed. The optional detail adapter is caller-supplied, not a
  provider client installed or exercised here.
- `evaluateGitHubValidationEvidence` checks completeness/truncation only.
  Its `verified` means complete collection, **not validation success**.
  Zero runs, failed/cancelled jobs or an incomplete job history cannot be
  interpreted as a passing CI run. Repository search found its current
  consumers in the contract tests, not a production merge-policy evaluator.
- Protection freshness compares repository, revision, policy and permissions;
  missing or changed fields are stale. A run result does not establish
  branch policy, nor does a policy snapshot establish a run.

No new defect is claimed merely because collection permits optional job
adapters or because the completeness evaluator is not a pass evaluator.
No malicious-data/security test or unbounded provider pagination was executed.

### Refresh provenance and inspected Regression Guard coverage

`refresh-ci-validation-parity-report.mjs:84–140` derives expected evidence
revision from HEAD, report worktree edits and the first parent of a report
commit. It distinguishes `current`, `stale`, `unverified`, `mismatch` and
`malformed`. Lines 159–174 refuse a cross-revision metadata-only refresh before
temporary write/rename. This report does **not** run that refresher, edit its
historical report or stamp old provider evidence current.

The stale historical report is intentionally isolated:
`validation-parity-contract.test.mjs:73–89` enforces exact row equality only
when the report is current; otherwise it announces excluded differences.
A passing stale-report contract is not current parity evidence.
The revision contract tests an unrelated later commit becoming stale,
incorrect provenance remaining unverified, edited mismatches failing, and
cross-revision refresh refusal leaving bytes untouched (lines 204–258).
It also checks date/header errors. These are concrete guards, not runtime
provider observations.

`github-actions-contract.test.mjs` now discovers tracked workflow paths with
`git ls-files` and validates its role manifest, unlike the earlier fixed-list
audit finding. It inspects pinned actions, permissions, timeouts, forbidden
PR-target/write contexts, CI events, ordered DB prerequisites and fail-closed
aggregation. Its executable scheduled-audit shim checks exact audit arguments
and propagates simulated nonzero audit/registry results. Evidence fixtures
cover multiple pages, partial job history and truncation/unknown results.
Thus the older fixed-inventory and missing-pagination findings are not
re-proposed. These assertions do not address the surviving README conditions.

**Requirement-to-delivery handoff (verification-only, no new guard):**

| Requirement | Planned form / actual detecting assertion | Tested target / delivery and limit |
|---|---|---|
| RG-CI-MAP | Self-satisfying inspection: parity contract checks nested preflights/legs; membership contract detects missing/extra/duplicate rows for current reports. | Both existing contracts passed in the single run below. Membership check announced UNVERIFIED historical evidence and excluded two current-tier differences, not a current-map pass. CI-F-002 remains. No new tests delivered. |
| RG-CI-REV | Self-satisfying inspection: revision fixtures assert stale != current, edited mismatch fails, cross-revision refresh throws without writing. | Revision contract passed; actual historical report classified UNVERIFIED, not current. No historical metadata rewritten. |
| RG-CI-AGG | Self-satisfying inspection: workflow contract checks unconditional aggregator and rejects dependency failure/cancellation/skips; evidence fixtures retain partial pages and unknown status. | GitHub Actions contract passed for three workflows and 61 validation surfaces; this is local fixture/source evidence, not a remote run or independent review. |

## Failures and confidence

Current provider result: no revision-matched runs returned, so there are no
run IDs, attempts, job failures, retries or logs to attribute to this checkout.
Do not import historical failures/passes or infer a baseline from them.
The inspected baseline catalog is version 1 with zero records. A passing
retry would establish intermittency only, not pre-existing provenance.

Local execution and any fail-fast coverage limit are recorded in the final
checks section. Source findings above stand separately from local suite
results and remote observations. Unavailable merge-policy evidence is a
report limit, not a verified defect and not a credential-request task.

## Coverage decisions

1. Retain the existing portable CI owner for all 56 non-provenance
   standard-plus members. Every P row above has that explicit coverage
   decision; no new workflow is needed.
2. Keep the five task-provenance operations local-only with the concrete
   missing archive/identity/contract context identified above. Remote
   no-plan bypass does not replace local task validation.
3. Keep the heavy concurrency row an explicit intentional **Absent** gap,
   not a falsely justified local-only exclusion. Extending the existing
   owner would require a separate owner decision, not speculative hardening.
4. Preserve package-specific, nested/duplicate and fixture-only distinctions;
   none proves production, browser E2E, native startup or live hook coverage.
5. Keep scheduled audit as maintenance duplicate, README as maintenance
   writer, aggregator as status aggregation and optional Poe/upload as
   informational paths. Neither optional path supplies canonical parity.
6. Do not refresh historical provenance or change merge policy to obtain
   a green report. Retain current unknowns until authorized, revision-aware
   provider evidence exists.

## Gaps, risks, and next actions

### Task disposition after the owner's request to create fixes

On 2026-11-04, the owner requested tasks for all reported issues. Native
drafts now cover all four verified findings:

| Finding | Implementation draft | Disposition |
|---|---|---|
| CI-F-001 | #1849 — Keep validation diagnostics available after CI runs | Existing draft reused, not duplicated. |
| CI-F-002 | #1844 — Catch outdated CI parity assertions about test result paths | Existing draft reused, not duplicated. |
| CI-F-003 | #2237 — Keep README maintenance pull requests eligible for CI | New unadmitted draft; offline guard plan checked before publication. |
| CI-F-004 | #2238 — Keep README maintenance writes on the default branch | New unadmitted draft; offline guard plan checked before publication. |

The two README drafts replace the surviving historical scope of archived
#1401 without changing or restarting that record. Both include normal
Regression Guard declarations, intended fast-tier validation and
first-action admission instructions; neither publication nor declaration
checks constitute execution admission or delivered fixes. Coordinate their
shared-file edits. The observed webhook-fixture validation blocker is
separately covered by existing draft #2233, also reused rather than duplicated.
No implementation or additional broad validation ran during this task-creation
follow-up; the audit's recorded failed workload remains unchanged.

Use the evidence-linked task tree above, not a new overlapping backlog:
#1849/#1844 cover diagnostics/contract repair, and the archived #1401 scope
records the two surviving README issues for an explicit owner decision.
Existing #1803/#1804 and #1736 remain separate opportunities, not verified
new defects of this audit. No fix, policy change or native implementation
approval is implied. Under proportionality guidance: **retain** one portable
owner and fail-closed aggregator; **defer** repairs to their identified scopes;
do not add a parity service, duplicate suite or independent-verifier task.

## Checks actually run and limits

- Read-only source inventory, command tracing, current-task searches and the
  three bounded public GET requests above completed. One discovery shell
  batch exited 2 because an optional guessed file glob did not match;
  relevant scripts were then located through package declarations. This
  was not a validation run.
- Execution admission provisioned/reused local identity
  `c913ab9a-8a7a-492f-9021-791ff1544c58`, revision 1, bound `fast`, from
  `.local/tasks/task-2214.md` with retry key `2214`. The supported admission
  check passed both strict guards. Local records are ignored environment
  state, not source deliverables or proof of native authorization.
- Single selected completion workload: **`test-fast`**, run
  **`85NBCyw-ZWv6ncIwhyGcT`**, terminal **FAILED**, exit 1, approximately
  58 seconds. Log:
  `.local/state/workflow-logs/85NBCyw-ZWv6ncIwhyGcT/validation.shell.exec.0`.
  The log confirms the admitted local identity/revision, fast tier and zero
  queue wait. Of 44 steps, **22 passed, 1 failed, 21 skipped**.
- All initial steps through `canonical-skill-bundle-installer` passed,
  including `ci-validation-parity-contract`,
  `ci-validation-parity-revision-contract`, `github-actions-contract`,
  `validation-runtime-contract` and `validation-parity-contract`.
  Synthetic failure output inside the passing runtime contract belongs to
  its negative fixtures, not additional failed validation commands.
- Failure: `public-repository-boundary` reported
  `artifacts/api-server/src/__tests__/newUserWebhook.test.ts:
  credential-shaped assignment` (log lines 93–106). No matched value is
  copied here and no claim is made that this is an authentic leaked
  credential. The file is tracked at the audited HEAD and
  `git diff --exit-code HEAD -- artifacts/api-server/src/__tests__/newUserWebhook.test.ts`
  returned 0. The scanner's assignment rule was inspected at lines 632–645.
  The task changed only this new report, with no dependency/configuration
  changes. This strongly supports a pre-existing source-triggered failure,
  not a report regression; it is not an active ignored-baseline record and
  was not silently ignored. No isolated retry was run: the admitted task
  offers no static-step retry operation, and explicitly forbids a second
  broad completion run. The guarded focused API route is inapplicable.
- Fail-fast skipped every step from `dependency-security-contract` through
  `light-mode-config`, including typechecking, lint and browser bundles.
  No full fast-tier PASS is claimed. **Local gate outcome: FAIL**; report
  delivery and task-board status must be distinguished from validation.
- A read-only inventory comparison of the report's coverage-table names
  against `getTierSteps("heavy")` found 62 rows for 62 members, zero missing,
  extra or duplicated rows. It only read source/registry data and did not
  rerun a validation workload or assess every row's behavior.
- Standard/standard-plus/heavy, live post-merge behavior, remote runs,
  production DB/API checks and security scanning were **not run**. Inspection
  of assertions is not test execution. Independent verification was not
  selected. Documentation-only work requires no workflow restart or app UI
  screenshot.
