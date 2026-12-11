# CI validation parity

## Scope and evidence

**Collection date:** 2026-12-11
**Repository revision:** `cb319cafc8e2d985ecd0dc063f5693b27a6b3269`

This report is a read-only parity analysis of the exact local revision above. The
revision is the checkout analyzed **before this report's commit**, not the hash
of the commit containing this report (which would be self-referential). It
does not change or trigger a workflow, validation command, branch policy,
credential, remote run, or connected-service state.

To refresh the two provenance headers after collecting a new report, run
`node scripts/refresh-ci-validation-parity-report.mjs` from the repository root.
The command captures `HEAD` while the report is being edited; on a clean
checkout where `HEAD` updated this report, the evidence revision is its first
parent. A later unrelated commit makes the report stale again. The command
replaces only those two headers. It fails without writing when a
header is missing, duplicated, or malformed, and refuses a metadata-only refresh
across revisions. Collect the current local analysis first. Review the resulting diff before committing;
the analysis below is otherwise preserved byte-for-byte, and the command does
not print or copy unrelated repository contents.

The local command, workflow, and coverage mappings were rechecked on
2026-12-11 against this revision. This is a fresh analysis, not a metadata-only
relabel of the older report. The owner selected workspace `main` as the source
of truth before reconciliation. The analyzed workspace revision is
`cb319cafc8e2d985ecd0dc063f5693b27a6b3269`; published protected GitHub `main`
is `79865dba26bcb283726fcd46e364830c07f2e151`. The workspace source was rebased
onto Replit's `main` at `0563e8b7`; that local rebase did not change protected
GitHub `main` or rewrite its history. The current tracked source is being
presented through a child snapshot branch based on protected GitHub `main`.

Fresh read-only branch-protection evidence confirms that GitHub `main` is
protected, requires strict `CI / required`, disables force-pushes and deletions,
enforces the rule for administrators, and requires conversation resolution.
The required approving-review count is zero. The older draft snapshot PR #11 was
not reused. Draft PR #12 is based on protected `main`; its exact-head runs are
described below. There is no Actions run for the analyzed workspace revision.
The published-`main` CI and scheduled-audit outcomes are described under
Failures and confidence; neither is promoted to evidence for this workspace
revision.

The inspected executable sources are the three workflow definitions, shared
setup action, root and package scripts, cumulative tier registry, tier runner,
test harness, post-merge hook and local workflow configuration. The current
coverage map still has exactly 62 `standard-plus` rows. The package audit repair,
approved CI-only database helper setup, and synchronized tracked Failure Gate
distribution are in the selected workspace source tree and covered by regression
contracts. The setup preserves the existing workflow triggers, tier, and branch
policy. No workflow was dispatched or rerun while collecting this report.

Revision-aware local evidence comes from the three tracked files under
`.github/workflows`, the shared action, `scripts/validation-steps.mjs`,
`scripts/run-tier.mjs`, `scripts/test-all.sh`, package scripts, and `.replit`.
The repository-owned routing matrix is supporting documentation, not live
provider evidence.

Confidence vocabulary:

- **observed** — read directly from the exact local revision;
- **inferred** — follows deterministically from the tracked command path, but
  was not observed running remotely for this revision;
- **unknown** — current revision-aware provider run, log, or policy evidence
  was unavailable or incomplete.

## Workflow classification

| Workflow/job | Events | Controls and command path | Classification | Confidence |
|---|---|---|---|---|
| `CI` / `Portable validation` | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | Ubuntu 24.04, 45 minutes, PostgreSQL 16.4, read-only contents, immutable checkout, full-history and pull-ref fetch, frozen install, workflow-only database prerequisites, then exactly `pnpm run test-standard-plus:adhoc`; PR and merge-group supersession cancels older runs | pull-request/merge-group candidate validation, main-branch monitoring, and manual portable validation; actual execution for this revision unknown | observed |
| `CI` / `CI / required` | same `CI` run | five minutes; unconditional aggregator; succeeds only when `needs.validate.result` is `success` | stable fail-closed result aggregator; required by the current strict protected-main policy | observed |
| `Scheduled security audit` / `Daily dependency audit (low+)` | daily 08:00 UTC; manual | Ubuntu 24.04, 15 minutes, read-only contents, frozen install, `pnpm audit --audit-level=low`, no exceptions | scheduled/manual maintenance; duplicate audit signal, not the portable owner | observed |
| `Sync README from replit.md` / `Copy replit.md → README.md` | Monday 07:00 UTC; manual | Ubuntu 24.04, 10 minutes, `contents: write`; updates only `automation/sync-readme` and prints a compare URL | scheduled/manual maintenance writer; not validation | observed |
| `.github/actions/setup-node-pnpm` | called by CI and scheduled audit after checkout; not README maintenance | `.node-version`, pnpm 10.26.1, lockfile-keyed cache, frozen install; all external actions are SHA-pinned | shared setup prerequisite | observed |

The repository tracks exactly three workflows. Only README maintenance has
write permission. `CI` has no matrix and, after its workflow-only database
prerequisites, runs the canonical tier sequentially. Its opt-in Poe provider step
is diagnostic, conditional, and
`continue-on-error`; it is not parity coverage. Artifact retention is also
diagnostic-only: the CI job always attempts a seven-day artifact upload of its
run-ID-scoped test manifest, suite evidence, timeout report, and coverage paths.

### CI-only database prerequisites

These commands are configured in `CI` / `Portable validation` for every PR,
`merge_group`, `main` push, and manual event before the canonical
`standard-plus` tier. They prepare that workflow's isolated PostgreSQL service;
they are not members of any local validation tier and do not change the tier
counts below.

| CI prerequisite | Event scope | Exact command path | Classification | Confidence |
|---|---|---|---|---|
| PostgreSQL readiness | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | readiness loop → `pg_isready -h 127.0.0.1 -p 5432 -U postgres -d testdb` | workflow-only database readiness prerequisite; not canonical tier coverage | observed |
| PostgreSQL extension setup | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --command="CREATE EXTENSION IF NOT EXISTS pg_trgm;"` | workflow-only isolated-database extension prerequisite; not canonical tier coverage | observed |
| Immutable array function provisioning | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=lib/db/drizzle/immutable_array_to_string.sql` | workflow-only isolated-database SQL function setup; not canonical tier membership | observed |
| Immutable array function verification | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --no-align --tuples-only --command="SELECT to_regprocedure('immutable_array_to_string(text[],text)')::text;"` and fail unless the returned signature matches | workflow-only fail-closed function-signature check; not canonical tier membership | observed |
| Isolated PostgreSQL schema preparation | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | `pnpm --filter @workspace/db run push-force` | workflow-only isolated-schema preparation; not canonical tier membership | observed |
| Inventory chip function provisioning | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=lib/db/drizzle/inventory_chip_text.sql` | workflow-only isolated-database SQL function setup; not canonical tier membership | observed |
| Inventory chip function verification | PR open/update/reopen/ready; `merge_group` checks; push to `main`; manual | `psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --no-align --tuples-only --command="SELECT to_regprocedure('inventory_chip_text(text,text,text,text[])')::text;"` and fail unless the returned signature matches | workflow-only fail-closed function-signature check; not canonical tier membership | observed |

Replit-local execution is separate:

- `Project` delegates to `test-fast`;
- `test-fast`, `test-standard`, `test-standard-plus`, and `test-heavy` are named
  validation workflows;
- the Parts ID, API Server, and Canvas workflows are long-running development
  services waiting on ports 19000, 3001, and 8081, not CI jobs.

## Local-to-remote coverage map

The tiers are cumulative and contain 45 `fast`, 57 `standard`, 62
`standard-plus`, and 63 `heavy` steps. The table has exactly one row for every
current `standard-plus` member; the workflow-only database prerequisites above
are intentionally excluded. Except for the five task-provenance rows, the exact
remote path is `CI` → `Portable validation` →
`pnpm run test-standard-plus:adhoc` → `scripts/run-tier.mjs` → the command registered
for that row in `scripts/validation-steps.mjs`.

Every mapped portable row has the same event scope: PR opened, synchronize,
reopened and ready-for-review; merge-group checks_requested; push to main;
manual dispatch. There are no path filters or matrix shards. Remote command
configuration is observed; execution through that configured path is inferred
until a revision-matched provider run is inspected. “Direct” means the owning
tier runs the same check, even though the workflow reaches it through the tier
script. Package-specific rows describe the package subset, not the whole app.
The five local-only rows do run no-plan guard entry points remotely, but these
are explicit no-ops for task provenance, not equivalent task validation.

| Canonical local check | Remote owner / exact command path | Classification | Confidence |
|---|---|---|---|
| `node-runtime` | canonical portable path → `node scripts/check-node-runtime.mjs` | direct | inferred |
| `gate-guard` | canonical portable path → `bash scripts/check-gate-integrity.sh` | direct | inferred |
| `plan-gate-fix` | none; remote runner adds `--allow-no-plan` | local-only: task archive/provenance | observed |
| `plan-gate-check` | none; remote runner adds `--declared-tier test-standard-plus --allow-no-plan` | local-only: task archive/provenance | observed |
| `plan-gate-stubs` | none; remote runner adds `--allow-no-plan` | local-only: task archive/provenance | observed |
| `regression-guard-fix` | none; remote runner adds `--allow-no-plan` | local-only: task declaration/provenance | observed |
| `regression-guard` | none; remote runner adds `--allow-no-plan` | local-only: task declaration/provenance | observed |
| `audio-playback-worklet-contract` | canonical portable path → `node scripts/test/audio-playback-worklet-contract.test.mjs` | direct | inferred |
| `api-suite-floor-contract` | canonical portable path → `node scripts/test/api-suite-floor-contract.test.mjs` | direct | inferred |
| `protected-map-timeout-contract` | canonical portable path → `node scripts/test/protected-map-timeout-contract.test.mjs` | direct | inferred |
| `api-fixture-ownership-contract` | canonical portable path → `node scripts/test/api-fixture-ownership-contract.test.mjs` | direct | inferred |
| `github-actions-contract` | canonical portable path → `node scripts/test/github-actions-contract.test.mjs` | direct | inferred |
| `validation-runtime-contract` | canonical portable path → `node scripts/test/validation-runtime-contract.test.mjs` | direct | inferred |
| `validation-parity-contract` | canonical portable path → `node scripts/test/validation-parity-contract.test.mjs` | direct | inferred |
| `api-route-authorization-contract` | canonical portable path → `node scripts/test/api-route-authorization-contract.test.mjs` | direct | inferred |
| `ai-provider-startup-export-contract` | canonical portable path → `node scripts/test/ai-provider-startup-export-contract.test.mjs` | direct | inferred |
| `poe-setup-targeted-correction-contract` | canonical portable path → `node skill-previews/poe-setup/targeted-correction-contract.test.mjs` | direct | inferred |
| `skill-mirror-status-contract` | canonical portable path → `node scripts/test/skill-mirror-status-contract.test.mjs` | direct | inferred |
| `canonical-skill-bundle-contract` | canonical portable path → `node scripts/test/canonical-skill-bundle-contract.test.mjs` | direct | inferred |
| `canonical-skill-bundle-installer` | canonical portable path → `node scripts/test/canonical-skill-bundle-installer.test.mjs` | direct | inferred |
| `public-repository-boundary` | canonical portable path → `node scripts/test/public-repository-boundary.test.mjs` | direct | inferred |
| `dependency-security-contract` | canonical portable path → `node scripts/test/dependency-security-contract.test.mjs` | direct | inferred |
| `parts-id-dependency-contract` | canonical portable path → `node scripts/test/parts-id-dependency-contract.test.mjs` | direct | inferred |
| `dead-exports-contract` | canonical portable path → `node scripts/test/dead-exports-contract.test.mjs` | direct | inferred |
| `dead-exports-scan-failure` | canonical portable path → `node scripts/test/dead-exports-scan-failure.test.mjs` | direct | inferred |
| `dead-code-policy-contract` | canonical portable path → `node scripts/test/dead-code-policy-contract.test.mjs` | direct | inferred |
| `patched-dependencies-contract` | canonical portable path → `node scripts/test/patched-dependencies.test.mjs` | direct | inferred |
| `patched-dependencies` | canonical portable path → `node scripts/check-patched-dependencies.mjs` | direct | inferred |
| `replit-config-contract` | canonical portable path → `node scripts/test/replit-config-contract.test.mjs` | direct | inferred |
| `tsc` | canonical portable path → `pnpm run typecheck:libs` plus artifact/script typechecks | direct | inferred |
| `api-spec-typecheck-contract` | canonical portable path → `node scripts/test/api-spec-typecheck-contract.test.mjs` | direct | inferred |
| `api-spec-typecheck` | canonical portable path → API-spec `typecheck` | package-specific | inferred |
| `lint` | canonical portable path → DB reachability, three artifact lints, and library lint | direct composite | inferred |
| `lint-mocks` | canonical portable path → scripts `lint:mocks` | package-specific | inferred |
| `validation-parser-tests` | canonical portable path → scripts `test:parsers` | package-specific | inferred |
| `tsconfig-check` | canonical portable path → scripts `tsconfig:check` | package-specific | inferred |
| `static-validation-boundaries` | canonical portable path → `static-validation-boundaries.test.mjs` via scripts `tsx` | direct | inferred |
| `port-authority-contract` | canonical portable path → `node scripts/test-port-authority.mjs` | direct | inferred |
| `port-guard` | canonical portable path → serialized `scripts/check-hardcoded-ports.sh` | direct | inferred |
| `bundle-domain-check` | canonical portable path → Parts ID `check:bundle-domain` | package-specific | inferred |
| `browser-bundle-dependency-contract` | canonical portable path → `node scripts/check-browser-bundles.mjs` → each declared mobile/web artifact's `check:browser-bundle` script | package-specific fan-out | inferred |
| `browser-bundle-contract` | canonical portable path → `node scripts/test/browser-bundle-dependency-contract.test.mjs` | direct contract | inferred |
| `light-mode-config` | canonical portable path → `bash scripts/check-light-mode-config.sh` | direct | inferred |
| `ci-validation-parity-contract` | canonical portable path → `node scripts/test/ci-validation-parity-contract.test.mjs` | direct contract | inferred |
| `ci-validation-parity-revision-contract` | canonical portable path → `node scripts/test/ci-validation-parity-revision-contract.test.mjs` | direct contract preventing stale or malformed report revision metadata | inferred |
| `codegen-check` | canonical portable path → serialized API-spec `codegen:check` | package-specific | inferred |
| `spec-check` | canonical portable path → API-spec `spec:check` | package-specific | inferred |
| `env-check` | canonical portable path → scripts `env:check` | package-specific | inferred |
| `privacy-check` | canonical portable path → scripts `privacy:check` | package-specific | inferred |
| `privacy-check-contract` | canonical portable path → `node scripts/test/production-privacy-check.test.mjs` | direct | inferred |
| `production-database-target` | canonical portable path → production-mode API `check:production-database-target` | target-safety assertion; no production connection | inferred |
| `spec-check-tests` | canonical portable path → API-spec `test` | package-specific | inferred |
| `failure-gate-package-sync` | canonical portable path → `node scripts/publish-failure-gate.mjs --check` | direct read-only archive consistency check; historical step name retained | inferred |
| `failure-gate-contract` | canonical portable path → `node scripts/test/failure-gate-contract.test.mjs` | direct contract; task archive remains local-only | inferred |
| `protected-map-authorization` | canonical portable path → `DATABASE_ENV=test pnpm --filter @workspace/api-server exec node scripts/run-tests.mjs --runTestsByPath __tests__/protectedMapAuthorization.integration.test.ts` | direct request-level API authorization contract; local Clerk test double and test database only | inferred |
| `test` | canonical portable path → serialized `node scripts/serial-lock.mjs --resource shared-test-results --priority 2 -- pnpm test` → root `scripts/test-all.sh`: `pnpm --filter @workspace/api-spec run codegen:ensure`; `node scripts/test/api-suite-floor-contract.test.mjs`; timeout-wrapped Canvas Vitest (`180s`), Parts ID Jest (`300s`), and API Server Jest (`240s`) legs writing staged JSON results, published into the run-owned manifest; then `node scripts/test-timeout-report.mjs "$MANIFEST_FILE"` with output saved as `timeout-report.txt` | package-specific fan-out with harness preflight/post-processing, not a CI matrix | inferred |
| `serve-proxy-smoke` | canonical portable path → Parts ID `test:serve-proxy` | package-specific | inferred |
| `schema-check` | canonical portable path → DB `schema:check`; CI runs the separate isolated-PostgreSQL prerequisites first | direct | inferred |
| `verify-fts` | canonical portable path → DB `verify-fts` against isolated PostgreSQL | direct | inferred |
| `api-server-coverage` | canonical portable path → serialized API Server `test:coverage` | package-specific | inferred |
| `security-audit` | canonical portable path → `pnpm audit --audit-level=low`; scheduled workflow is a duplicate with no exceptions | direct portable owner plus scheduled duplicate | inferred |
| `post-merge-health-test` | canonical portable path → `bash scripts/test-post-merge.sh` | contract coverage for the post-merge implementation; does not execute the `.replit`-configured `postMerge` hook or its live service-health behavior | inferred |

The `test` step executes its codegen preflight and API suite-floor preflight,
then three sequential package legs with 180-second Canvas, 300-second Parts ID,
and 240-second API Server limits under an 18-minute outer cap. Each leg writes
JSON results to a per-run staging area and publishes them with a run ID to
`${TEST_ALL_DIAGNOSTICS_ROOT:-/tmp}/test-all-diagnostics-${RUN_ID}/`, together
with `manifest.json` and the captured `timeout-report.txt`. This run-ID
directory survives harness cleanup. CI sets `TEST_ALL_DIAGNOSTICS_ROOT` to
`/tmp` and uploads files from `/tmp/test-all-diagnostics-*/*` after validation.
The outer watchdog owns process trees and has an 18-minute cap. The
`api-suite-floor-contract` command is also a separate canonical
`standard-plus` member above; its second execution inside `scripts/test-all.sh`
is required nested harness coverage, not an additional tier member. Partial
package coverage is not claimed as full tier parity.

Nested command detail from the current scripts:

- Root `pretypecheck:libs` first runs API-spec `codegen:ensure`; `tsc` then
  builds libraries and runs artifact/script typechecks. Parts ID generates
  router types and checks shim compatibility before its typecheck; API
  typecheck also covers its test and description-expansion configurations.
- API-spec `codegen:check` invokes generation, generated-output inventory,
  generated-file Git diff, spec, barrel and dist checks. It is not just a
  typecheck.
- Root tests run Canvas with `pnpm --filter ./artifacts/mockup-sandbox exec
  vitest run`, and Parts ID/API with the package `run test --` JSON arguments.
  Parts ID's pretest generates router types. API tests and coverage use the
  database-mode wrapper, shared-results lock and `scripts/run-tests.mjs`;
  coverage repeats the API suite with `--coverage`, intentionally adding
  coverage measurement rather than a separate functional scope.
- Each harness preflight, suite, result publication and aggregate report uses
  its own owned-command record. Scratch cleanup must not delete enrolled
  worker proof before ancestor finalization. This is local containment
  configuration, not a claim about GitHub artifact availability.
  The wrapper now removes its own result pointer from the workload environment
  while preserving parent enrollment and the validation-step token. The parity
  contract exercises two real outer wrappers and checks both their finalization
  and each harness's nine distinct command records. Its fixture-only queue and
  execution bounds account for serialized predecessors; tier limits are unchanged.
- `failure-gate-package-sync` preserves its historical identifier but executes
  only `--check`. Archive preparation via `--sync` is outside validation;
  a stale archive must fail, not silently change the validated inputs.

### Heavy-only coverage

| Canonical local check | Exact local command | Remote decision | Confidence |
|---|---|---|---|
| `protected-map-concurrency` | `pnpm --filter @workspace/mockup-sandbox run test:protected-map-smoke` | **absent from remote CI**; intentional heavy-only local stress/concurrency check, not covered by standard-plus or by the protected-map timeout contract | observed |

No partial or similarly named portable check is counted as parity for the
heavy-only command. Adding remote coverage is outside this report.

## Failures and confidence

The analyzed workspace revision has no Actions run: the exact-SHA query returned
zero runs for `cb319cafc8e2d985ecd0dc063f5693b27a6b3269`. Do not treat this as a
pass, a failed run, or evidence that GitHub has not activated the workflow.
The latest read-only protection response confirms that `CI / required` is the
strict required status on protected `main`; no workflow was dispatched or rerun.

The latest CI run on published `main` is push run
[35305072539](https://github.com/makerdan/EES-Parts-ID/actions/runs/35305072539),
created 2026-09-18 on `79865dba26bcb283726fcd46e364830c07f2e151`. `Portable
validation` failed with 12 API suites and 36 tests failing; the job log reports
missing `immutable_array_to_string(text[], unknown)` and
`inventory_chip_text(text, text, text, text[])` functions. The current workspace
workflow provisions and verifies both helpers. It provisions
`immutable_array_to_string` before schema preparation, and the disposable local
PostgreSQL harness now uses the same SQL file and verifies its signature. The
workflow contract checks this setup order without changing tier membership.

The latest scheduled security audit is run
[48687787500](https://github.com/makerdan/EES-Parts-ID/actions/runs/48687787500),
created 2026-12-11 on the same published-main SHA. Its job stopped before
`pnpm audit` because an old temporary audit exception expired on 2026-10-08.
The current workspace scheduled workflow has no audit exceptions. The local
audit subsequently surfaced five advisories published on 2026-12-09 and
2026-12-10:
`protobufjs` 7.6.5 and `css-what` 6.2.2. The selected workspace source now
resolves `protobufjs` to 7.6.6, preserves Expo 58's required
`react-native-svg` 15.16.0, and constrains the `css-select` parser to fixed
`css-what` 8.1.0. Local
`pnpm audit --audit-level=low` now reports no known vulnerabilities. The
dependency-security contract rejects the vulnerable floors and checks selector
matching and safe escaping; the workbook write/read round-trip also passes.

At report collection, draft PR #12 pointed at
`50c1e2cd14f120e5f71b8b3c8d6239a82ef84a7b`. Its earlier head
`f01c2c774c53f7ccfa85d420d1b0ff6fa154330f` had a normal pull-request run
[48700146180](https://github.com/makerdan/EES-Parts-ID/actions/runs/48700146180)
failed at `validation-runtime-contract`: a clean GitHub checkout lacked the
ignored `.local/tasks` directory that the fixture tried to write into. That
fixture now creates its temporary directory.

PR #12's earlier head
`f01c2c774c53f7ccfa85d420d1b0ff6fa154330f` failed at
`validation-runtime-contract`, and head
`50c1e2cd14f120e5f71b8b3c8d6239a82ef84a7b` failed at
`failure-gate-package-sync`. The clean-checkout fixture and tracked Failure
Gate archive were repaired before the next exact-head run.

At report collection, draft PR #12 pointed at
`d61ed9eab29c946377fe467f6ae36cddc7365d57`. Its exact run
[48706000776](https://github.com/makerdan/EES-Parts-ID/actions/runs/48706000776)
completed with failure at the API test leg. Four tests failed:

- `floorPlanTiles.integration.test.ts` and
  `floorPlanViewBoxParsing.integration.test.ts` received the bundled floor plan
  instead of their database-backed SVG fixtures. The hosted environment has no
  Replit object-storage bucket setting, so the API correctly selected its
  bundled-SVG fallback. Both fixtures now set and restore a test bucket value.
- `adminSnapshots.route.integration.test.ts` received HTTP 500 because its dry
  run needs `SESSION_SECRET`, which is not supplied to GitHub Actions. The test
  now sets and restores a synthetic session secret.
- `pdfProcessorLimits.test.ts` reached the PDF.js fallback after native page
  metadata tooling was unavailable or failed. The test now mocks both native
  tool success and the fallback path, rather than relying on host Poppler.

The workspace reproduced the floor-plan and snapshot failures with the hosted
environment values removed. After the fixes, all four affected API suites
passed locally with `CI=true` and those values unset: 4 suites and 65 tests.
The fixes are in the analyzed workspace revision; no run for a normal PR update
containing them existed at collection. These results are exact for their
respective revisions. No workflow was dispatched or rerun.

The GitHub push response also reported 74 Dependabot alerts on protected
`main` (4 critical, 27 high, 30 moderate, 13 low). That alert count belongs to
the default branch and is not an audit result for this workspace revision.

## Coverage decisions

1. `CI` / `Portable validation` is the sole configured remote owner for portable
   `standard-plus`; its sequential path first runs the seven workflow-only
   database prerequisites mapped above. `CI / required` aggregates its result
   and is not duplicate implementation coverage.
2. The five plan/regression operations remain local-only because an untrusted
   GitHub checkout lacks Replit task provenance; `--allow-no-plan` is a bypass,
   not semantic parity.
3. Package checks and the three root-test legs remain visible as
   package-specific execution inside one sequential tier, not CI matrix shards.
4. The scheduled audit is a maintenance duplicate. It is not the portable
   standard-plus owner and cannot replace its tier result.
5. README synchronization is maintenance, not validation.
6. `heavy` is a strict superset: its one additional protected-map concurrency
   check is explicitly absent remotely. This is an intentional coverage gap,
   not a claim that the check could never run in CI. The current workflow
   selects standard-plus; adding heavy coverage is outside this report.
7. Provider capability and security-control checks are evidence boundaries, not
   local tier commands. Unavailable current evidence remains unknown.
8. `post-merge-health-test` is portable contract coverage only. CI runs the
   test harness and its mocks/structural assertions; it does not invoke the
   `.replit` `postMerge` hook. The hook's platform-specific behavior—conditional
   dependency/schema work, code generation and settling, live API and sibling
   service probes, viewBox verification, Failure Gate refresh, protected
   synchronization, and API restart/recovery—therefore remains unexecuted
   remotely and is not claimed as direct parity. The complete hook inventory
   and its unavailable live evidence are recorded separately below.

## Gaps, risks, and next actions

- **Exact workspace run — owner: CI maintainer.** The analyzed workspace
  revision `cb319cafc8e2d985ecd0dc063f5693b27a6b3269` has no Actions run.
  Review the next normal PR update's exact-head run, attempt, jobs, and logs.
  Never dispatch or rerun a workflow to manufacture evidence.
- **PR #12 validation — owner: CI maintainer.** The exact run on current head
  `d61ed9eab29c946377fe467f6ae36cddc7365d57` failed in API tests. The hosted
  environment differences are fixed in the workspace; inspect the next normal
  PR update's exact-head run before calling CI green.
- **Scheduled audit — owner: repository maintainer.** The latest run on
  protected `main` stopped before `pnpm audit` because its temporary exception
  expired. The approved workspace snapshot already removes that exception and
  runs the unignored low-level audit; a future scheduled run on the updated
  protected branch is not yet available.
- **Protected alignment — owner: repository maintainer.** PR #12 remains a
  draft. Review it and decide whether to make it ready and merge after its
  required exact-head check passes.
- **Protected-main maintenance — owner: repository maintainer.** GitHub
  reports 74 default-branch Dependabot alerts. Inspect and prioritize the exact
  alert records separately; the workspace audit does not clear them.
- GitHub runs the workflow-only database prerequisites and then
  `standard-plus`, not `heavy`; protected-map concurrency therefore has no
  remote owner.
- Task-plan checks, the Replit Project gate, and development workflows depend on
  local platform context and intentionally have no GitHub equivalent.
- CI database checks use an isolated PostgreSQL service and say nothing about
  production database state.
- The CI artifact upload now targets `/tmp/test-all-diagnostics-*/*`. The
  bounded harness fixture verifies that a run-ID-scoped manifest, suite
  evidence, and timeout report survive harness cleanup until CI can upload
  them. The upload remains diagnostic-only and is configured to continue on
  missing files or upload errors.
- Any future evidence refresh must query the exact revision, record workflow,
  run, attempt, job, and bounded failure evidence, and label inaccessible or
  mismatched responses unknown. Extend the existing owning tier or harness
  if a gap is approved, rather than adding a duplicate workflow. It must
  remain read-only.

No action in this section authorizes dispatching workflows, changing policy, or
adding coverage.

## Platform-owned post-merge hook evidence

The configured hook is `scripts/post-merge.sh` (configured hook:
`scripts/post-merge.sh`) from `.replit`'s `[postMerge]` block. This is a
platform-owned live verification path, not a GitHub workflow. It was not
executed while collecting this report; its live results are therefore
**unavailable** and **hook-specific**. Portable CI does not execute the
configured hook, and the portable `post-merge-health-test` row above must not
be treated as evidence that these responsibilities ran.

| Responsibility | Hook evidence | Portable CI evidence | Classification | Confidence |
|---|---|---|---|---|
| `dependency-install` | conditional frozen install when `pnpm-lock.yaml` changes; background process has a 120-second timeout, is awaited before dependent work, and is terminated on early exit | unavailable — portable CI installs through the shared GitHub setup action, not the hook | hook-specific, remote hook absent | observed configuration; unknown live result |
| `schema-sync` | conditional development schema push when `lib/db/src/schema` changes | unavailable — portable CI uses its isolated database prerequisites instead | hook-specific, remote hook absent | observed configuration; unknown live result |
| `fts-verification` | development full-text-search verification after schema synchronization | unavailable — not invoked by portable CI | hook-specific, remote hook absent | observed configuration; unknown live result |
| `api-activity-gate` | when `PORT` is unset, reads API activity at entry; defers live checks if known paused and fails closed if activity is indeterminate | unavailable — portable CI does not manage Replit workflow state | hook-specific, remote hook absent | observed configuration; unknown live result |
| `generated-output-recovery` | checks generated-output inventory before and after codegen; warns before repair and fails if the postflight inventory remains invalid | unavailable — portable CI uses codegen contracts, not the live recovery hook | hook-specific, remote hook absent | observed configuration; unknown live result |
| `codegen` | serialized API client `codegen:fix`, then bounded watcher settle polling when the API was active | unavailable — portable CI uses its contract checks, not the live hook | hook-specific, remote hook absent | observed configuration; unknown live result |
| `failure-gate-refresh` | runs the Failure Gate package sync and commits the tracked package if it changed | unavailable — not invoked by portable CI | hook-specific, remote hook absent | observed configuration; unknown live result |
| `protected-sync` | invokes the protected GitHub synchronization helper; policy refusal is handled without writing or bypassing the snapshot-PR boundary | unavailable — not invoked by portable CI | hook-specific, remote hook absent | observed configuration; unknown live result |
| `api-health` | checks the live API health endpoint before and after recovery when the API was active at entry | unavailable — portable CI has no live Replit API process | hook-specific, remote hook absent | observed configuration; unknown live result |
| `sibling-services` | warn-only probes for Canvas and Expo through their platform domains after healthy API checks | unavailable — portable CI has no Replit sibling-service domains | hook-specific, remote hook absent | observed configuration; unknown live result |
| `viewbox-sync` | runs the live SVG viewBox/API sync test; missing floor-plan response is handled as a skip by the test | unavailable — not invoked by portable CI | hook-specific, remote hook absent | observed configuration; unknown live result |
| `restart-recovery` | frees the registered API port through Port Authority and verifies the supervisor restart with a second health check | unavailable — portable CI does not own the Replit workflow process | hook-specific, remote hook absent | observed configuration; unknown live result |

This table is a completeness boundary: if the configured hook gains another
recognized platform-owned responsibility, the parity contract fails until the
responsibility is documented here. No unavailable hook result is promoted to
portable CI coverage.

## Read-only evidence collector contract

The optional collector accepts a repository identity and one exact 40-character
revision. It follows provider pagination for workflow runs and jobs until all
pages are read, retains only matching `head_sha` runs, and records workflow
path, run/attempt, event, status, conclusion, bounded timestamps, job identity,
and bounded failure evidence. Provider-denied logs are `withheld`; missing
detail is `unavailable`; neither is a pass. If a later page cannot be read, the
returned bundle is explicitly marked `complete: false` and `truncated: true`;
partial evidence must remain unknown rather than being treated as complete.
Pagination diagnostics retain the failed stage and page, and jobs-page failures
also identify the affected workflow run and attempt without retaining provider
error text.

Protection evidence is current only when repository, exact revision, policy,
and permission context all match the read-only re-check. Missing or changed
context is `stale`. The collector does not dispatch, retry, cancel, approve,
mutate, or download unbounded logs.
