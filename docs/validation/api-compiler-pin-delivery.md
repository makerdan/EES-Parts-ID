# API compiler pin repair

## Scope and admitted target

Material compatibility/configuration repair for task #2325. Separate read-only
verification was not selected. Only the API's missing explicit development
dependency is restored; application code, tests, schema, workload membership and
budgets are unchanged.

Preflight confirmed the draft remains needed, accurate, proportionate and within
the assignment. Retain the existing compiler split, boundary contract, local
admission, finite supervision and disposable-database helper; no new mechanism
is needed. The baseline catalog is valid version 1 with zero records and no
waivers. The missing pin is owned here, not ignored.

- Execution environment: assigned isolated task checkout.
- Base revision: `ce4f147386bc598ec48776a4954c0b431279f158`.
- Admission: `7a7e5faa-1e9d-4223-8bed-a3632da5159e`, sealed revision 1,
  standard only. Supported provisioning and matching-context check passed before
  implementation; no prior claim for this association was found locally.
- Sealed plan: `.local/tasks/7a7e5faa-1e9d-4223-8bed-a3632da5159e.md`.
  SHA-256: `2b776c9200b5cf996904a34733c2bc1215b74a335f588bf68521417c632e2b0b`.
- Failure Gate full contract:
  `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- Regression Guard full contract:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Workload (`scripts/validation-steps.mjs`) SHA-256:
  `86698dcd57cddd5f622b5e58e8a37df6ec88972400f5e54e5728264f9458752f`.
- Native authorization observation: NOT_OBSERVED; local admission is not native
  authorization authentication.

## Delivered dependency and compiler observations

`artifacts/api-server/package.json` restores `devDependencies.typescript` to
`~5.9.2`. Its tested SHA-256 is
`db051da725696f7677473d2b60d7407a395155471e036134c86232224f21daec`.

The supported package-scoped `pnpm add --save-dev 'typescript@~5.9.2' --offline
--ignore-scripts` failed before changing files because the offline mirror lacked
root Node metadata. Rather than resolve or upgrade the workspace, the declaration
was restored directly and the API installation reconciled using
`pnpm --filter @workspace/api-server install --frozen-lockfile --offline
--ignore-scripts`. That succeeded, skipped resolution and downloaded nothing.
The lockfile already contained the exact importer and remains byte-identical:
SHA-256 `7173a5c9547b4834022bf5c0e0bd1fe14a64b8da587aa7d29d1e12c7cecd50c5`.
No other dependency version or package manifest changed.

Observed with module resolution from each package manifest, plus
`pnpm exec sh -c 'command -v tsc; tsc --version'` inside each package:

| Package | Declaration | Resolved module | Actual selected executable | Executable version |
|---|---|---|---|---|
| Root | `~5.9.2` unchanged | `.pnpm/typescript@5.9.3/node_modules/typescript/package.json` | root `node_modules/.bin/tsc` | 5.9.3 |
| API | `~5.9.2` restored | `.pnpm/typescript@5.9.3/node_modules/typescript/package.json` | API `node_modules/.bin/tsc` | 5.9.3 |
| Parts ID | `~6.0.3` unchanged | `.pnpm/typescript@6.0.3/node_modules/typescript/package.json` | Parts ID `node_modules/.bin/tsc` | 6.0.3 |

Module paths above are relative to the workspace's root `node_modules`.
The API workflow restarted once and reached its listening state without a startup
error. No product UI was changed.

## Requirement-to-delivery map

| Requirement | Planned guard | Actual delivery | Disposition |
|---|---|---|---|
| R1: retain API 5.9 declaration and prevent compiler leakage | Existing `assertApiCompilerBoundary`, actual module assertion, absent-pin and wrong-major negative controls in `scripts/test/parts-id-dependency-contract.test.mjs`; local executable probe | Manifest repaired; module and executable both observed as 5.9.3; existing assertions unchanged and executed in the passing boundary-contract step | Delivered, PASS |
| R2: preserve deliberate compiler split | Same existing contract plus root/Parts ID module and executable probes | Root remains 5.9.3; Parts ID remains 6.0.3; lockfile and other manifests unchanged; boundary contract and all package typechecks passed | Delivered, PASS |
| R3: honest full standard evidence and disposable cleanup | One supported context-bound locked standard execution; existing finite supervisors and owned database helper | Terminal exit 0; all 57 steps passed; package evidence belongs to this run; owned database stop/removal and directory absence confirmed | Delivered, PASS; 2 pending API assertions remain unexecuted |

## Validation evidence

Exactly one actual standard workload was launched through
`node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` with the admitted ID and
revision exported. The existing disposable PostgreSQL helper owns a private
socket-only database, replaces inherited database configuration, checks ownership
and initializes the current schema before dispatch. An existing owned-command
supervisor bounds the enclosing workload; standard's own 1,800-second budget and
all package budgets remain unchanged. The enclosing setup/workload deadline is
also 1,800 seconds, not an increased budget.

Raw evidence is local and ignored:
`generated-artifacts/validation/task-2325-standard.log`.
SHA-256: `1d7365050e7f032a5fcfb56dab040dcca0c836753080ed5bb43660fc9dbf84c1`.

**Terminal result: PASS — 57 passed, 0 failed, 0 skipped standard steps; exit 0.**
Execution was 2026-11-07 02:59:59.138–03:09:55.833 UTC, including database
setup and cleanup. Queue wait was 0.1 seconds; tier execution after lock was
590.0 seconds against its unchanged 1,800-second budget. The tier log prints
the same sealed identity, revision and standard binding. Background execution
handle `HZQTztkF` independently reported exit 0; this is an execution handle,
not a registered validation-service run ID. The task-authorized locked-tier route
was used rather than the short-window validation service. No second broad
completion run is authorized or needed.

The authoritative terminal step table is in log lines 34,962–35,024. All current
registry members passed, including the compiler-boundary assertions and both
negative controls (1.3 seconds), full `tsc` (13.1 seconds), lint (51.5 seconds),
codegen check, protected-map authorization, full package tests and final proxy
smoke (12 passed, 0 failed). There are no remaining failed or skipped tier steps.
Parity contracts explicitly retain UNVERIFIED status for the existing parity
analysis; their passing contracts do not establish current remote-CI parity.

### Current-run package results

The aggregate reporter accepted all three real package results as belonging to
`test-all-60144.V5l3bK`. No package/test budget violations or incomplete suites
were reported.

| Package | Exit | Test files | Passed assertions | Failed assertions | Pending | Wall / budget seconds |
|---|---|---|---|---|---|---|
| Canvas | 0 | 21 | 291 | 0 | 0 | 13.714 / 180 |
| Parts ID | 0 | 201 | 2,531 | 0 | 0 | 75.627 / 300 |
| API | 0 | 135 | 2,038 | 0 | 2 | 79.638 / 240 |

The two pending API assertions were not executed and are not counted as passes.
Canvas's Vitest JSON counts nested suites separately; the reporter's 21 test
files is the file count, not its 77 nested suite groups.

Copies of the manifest, three published results and aggregate timeout report
are retained under ignored
`generated-artifacts/validation/task-2325-package-evidence/`:

| File | SHA-256 |
|---|---|
| `manifest.json` | `20831a0d71bca00dd980e4f641473100ada8d66e4600eb4dc22ca329a8ab2abf` |
| `jest-results-mockup-sandbox.json` | `047f35c9fcbffd209a0893701bdeb0ba932d216c74bae1c80923c25ca73edc74` |
| `jest-results-parts-id.json` | `497e090a5f9fde087e799cf704a398a1961681e59ee79b1aa3cb6f5e36a2d0d4` |
| `jest-results-api-server.json` | `bc86755c9ac5669263a9595199f22dab738ba80381e0e4fc12ea6c515379e6e7` |
| `timeout-report.txt` | `e9a0cb1269142827f77c0773d9372c131a0e94f83520d903137d2de26bed05ad` |

The helper confirmed owned database shutdown and removal after the passing tier;
the private database directory was also confirmed absent. No shared application
database or production data was used.

## Delivery limits and closure

Changed tracked files are the API manifest and this delivery record. Historical
reports remain unchanged. The API restart reached its listening state; a Parts ID
preview capture showed its startup screen, not a completed sign-in or native
device journey. No UI changes, browser journey tests, production deployment,
remote workflow execution, heavier tier, filters, waivers or independent review
were performed or claimed.

The follow-up policy was assessed: this narrow repair is complete and no concrete
separate work was discovered. The assignment excludes additional task batches;
no speculative or overlapping follow-up was published. The existing compiler
isolation memory already captures the relevant durable lesson, so no duplicate
memory entry is needed.

Local gate assessment and implementation delivery: **PASS**. Native task
completion is a separate platform action; it must reuse this observed workload,
not launch another standard run.
