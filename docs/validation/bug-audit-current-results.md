# Current validation-result evidence audit

## Audit scope and revision

- **Audited source:** `a4d0ebeaaebaa406cf61d6dd59fa80f35ec1105a`.
  The working tree was clean before this audit. Line references below refer to
  that revision, not the older reports.
- **Date:** 2026-11-04. **Mode:** proposed-task-tree, documentation only.
- **Scope:** Canvas, Parts ID and API test entry points, selection, result-file
  ownership, schema validation, publication, aggregate reporting and terminal
  observation. Database setup/cleanup was inspected only at wrapper boundaries.
- **Stack:** pnpm, Bash, Node ESM, Jest, Vitest, PostgreSQL test infrastructure.
  Categories considered: security, state/data integrity, concurrency/shared
  state, async/timing, error handling, null safety and typed-schema boundaries.
  Product React behavior, dependency vulnerability scanning, payment/auth flows,
  application performance and dead-code cleanup are outside this bounded audit.
  No security vulnerability or user-data loss is claimed.
- **Method:** deterministic source traces and read-only inventory. Findings
  marked verified below are **source-level verified, not runtime reproduced**.
  Existing contract assertions are distinguished from their execution results.
  No product concurrency workload, live query, schema push, fixture cleanup,
  package installation or external-system mutation was used for audit discovery.

### Admission and delivery context

The complete native draft was provisioned with retry key `2211` through
`scripts/task-admission.mjs provision`, then checked successfully before report
editing. Returned local identity: `9a3b7fe8-616e-49f2-851d-6f0126ffa388`,
sealed revision **1**, bound tier **fast**. Its plan is retained at
`.local/tasks/9a3b7fe8-616e-49f2-851d-6f0126ffa388.md`; local records are not
source deliverables. Native authorization observation is NOT_OBSERVED; local
admission is not independent native approval.

The current canonical `.agents/skills/bug-audit`, `failure-gate`,
`regression-guard` and `follow-up-tasks` guidance was used, including applicable
planning/publication and delivery-handoff references. The admission revision
stores the governing contract fingerprints; no historical report or older
gate-upgrade draft was treated as current authority. The baseline catalog was
read successfully: version 1, zero records. There is no ignored baseline.

**Classification:** verification-only; the admitted self-satisfying declaration
references existing runtime-contract assertions. No repair or new guard is
delivered. A passing contract fixture would not prove all audited product paths.
Separate independent verification was not selected.

## Coverage and evidence map

| Boundary | Current route and selection | Evidence and consumer |
|---|---|---|
| Root entry | `package.json` → `bash scripts/test-all.sh`; `shared-test-results` lock; private `mktemp` run directory | `scripts/test-all.sh:15–70`; no shared fixed `/tmp` manifest remains |
| Setup | Owned watchdog starts before `codegen:ensure` and API suite-floor preflight | `test-all.sh:85–197`; ordinary failure and timeout stop package dispatch and emit `PREFLIGHT_REPORT`, including `suite-started=false` |
| Canvas | Direct `pnpm --filter ./artifacts/mockup-sandbox exec vitest run --reporter=json --outputFile=…staging`; **not** its package `test` script | `test-all.sh:224–231`; `vitest.config.ts` includes `src/**/*.test.ts[x]`; 180-second budget; no positive file-inventory floor |
| Parts ID | Package `pretest` generates router types, then `scripts/run-tests.mjs`; strips pnpm `--`, intercepts both output-file forms and forwards selectors | `artifacts/parts-id/package.json`; wrapper `:98–148`; fixed floor 94 for nonfocused runs; focused runs still require executed assertions; 300-second root budget |
| API | Package defaults missing `DATABASE_ENV` to test → database-command guard → shared-result lock → wrapper | `artifacts/api-server/package.json`; `scripts/run-database-command.mjs:11–33`; refuses inherited production/unknown mode; 240-second root budget |
| API phases | Default full run: `db-serial` (1 worker), then `parallel` (2); focused, coverage or explicit worker limit uses one invocation | API wrapper `:145–218,319–455`; full floor `floor(discovered *.test.ts × .85)`; selectors exempt the full-tree floor, not execution/schema checks |
| Package JSON | Jest wrappers write package-local `jest-results.json`, validate it, copy to requested staging path, then unlink | Parts wrapper `:120–239`; API `:366–550`; missing/invalid JSON, copy errors, failed metadata and zero executed assertions fail |
| Root publication | Each suite writes staging only; publisher parses, validates, stamps current run/suite and atomically renames | `scripts/publish-test-result.mjs:13–63`; root `:246–280`; failed publication cannot produce an early PASSED summary |
| Aggregate | Atomic manifest has all three expected owners, run IDs, start times, paths, exits and budgets | `test-all.sh:284–347`; reporter invoked with `--expected-suites=mockup-sandbox,parts-id,api-server`; nonzero reporter makes root fail |
| Result ingestion | Current identity, matching suite, mtime ≥ start, valid schema, positive executed assertions; failure/exit contradictions and exceeded budgets reject | `scripts/test-timeout-report.mjs:97–191,199–344,576–585`; caveats T-004/T-005 below |
| Tier consumer | Registered standard test step serializes `pnpm test`; runner scopes `DATABASE_ENV=test` to that step, stops on failure and labels later steps SKIPPED | `scripts/validation-steps.mjs` STANDARD_EXTRA; `scripts/run-tier.mjs:91–145`; a partial tier is not a completed tier |
| Observer | Registered standard observation delegates full command to detached worker; RUNNING/PENDING returns 75, not success | `scripts/observe-validation.mjs:387–524,564–598`; worker publishes terminal state before retention; lost worker fails closed; status succeeds only for PASSED plus exit 0 |
| Heavy addition | Three named route Vitest commands run concurrently, independently of root JSON publication | `scripts/run-protected-map-smoke.mjs:14–18,42–172`; `HEAVY_EXTRA`; timeout/failure ownership exists, but positive execution evidence is absent (T-003) |

### Supported schema differences

`scripts/test-result-artifact.mjs:1–148` requires integer core counts and nested
assertion arrays and reconciles passed/failed/pending/todo assertion totals.
It supports `testResults` **or** `assertionResults` inside file results.
`numRuntimeErrorTestSuites` is optional (Vitest may omit it), but when supplied
must be a nonnegative integer. Only passed/failed assertions count as executed.
Pending, todo and skipped remain separate diagnostic labels.

Do **not** repair suite reconciliation by blindly equating
`numTotalTestSuites` with the number of file entries. The installed Vitest
4.1.12 JSON reporter (`JsonReporter.onTestRunEnd`, distributed chunk
`index.UpGiHP7g.js:3538–3552`) derives suite totals from `getSuites(files)`,
which includes nested suites, while `testResults` is per-file. Its success
calculation also permits files whose assertions are all skipped. A future
validator must preserve these semantics and valid Jest payloads.

## Proposed task tree — verified issues

Each node is an independent proposal, not permission to implement. Common
placement in this tree does not assert a common root cause. Finding IDs use the
stable scope prefix **VRE**. Every verified issue below is conditional and
bounded to validation tooling, so none is classified Critical or High.

- **T-001 — [IMPLEMENTATION] Keep Parts ID full-run coverage aligned with its test tree**
  - **Finding IDs/status:** **VRE-F-001 — verified (source-level)**.
  - **Category / severity:** State and data integrity / **Medium**.
  - **Evidence:** [Parts wrapper](../../artifacts/parts-id/scripts/run-tests.mjs)
    `:23–32,211–237`; [Jest config](../../artifacts/parts-id/jest.config.js)
    `testMatch`. Read-only matching-file inventory found **199** `.test.ts[x]`
    files under `__tests__`, excluding node_modules, versus fixed floor **94**.
    Its comment still describes 107 files. A full run discovering just 94
    passing files can omit 105 current files and still meet the floor; root
    validation does not compare those file identities with an inventory.
    This is missing-discovery protection, not proof of a currently omitted test.
  - **Acceptance criteria:** Derive or mechanically bind the full-run expected
    inventory to current Jest discovery/configuration, with explicit intended
    exclusions. A material missing-file selection must fail. Focused runs must
    remain possible and must retain positive executed-assertion checks.
    Include a durable fixture that grows inventory without updating a constant.
  - **Verification method:** Disposable copied wrapper/Jest-shim fixtures in
    `scripts/test/api-suite-floor-contract.test.mjs`, including full, narrowed,
    grown-inventory and focused selections; assert exit/status and actual file
    counts. Use the future task's admitted standard workload, not real mobile
    application execution merely to test selection.
  - **Remaining uncertainty / ownership:** No current full Parts ID run was
    executed; actual omitted coverage is unknown. Historical finding 2 in
    [the cross-artifact audit](../bug-audit-cross-artifact-test-harness.md)
    describes the same still-present weakness; it is not run evidence.
    Published as unadmitted follow-up **#2219**, not implementation.

- **T-002 — [IMPLEMENTATION] Prevent simultaneous Parts ID runs from exchanging results**
  - **Finding IDs/status:** **VRE-F-002 — verified (source-level)**.
  - **Category / severity:** Concurrency and shared state / **Medium**.
  - **Evidence:** Parts package `test` has no shared-result lock, unlike API
    `test`; [Parts wrapper](../../artifacts/parts-id/scripts/run-tests.mjs)
    `:34,120–123,134–187` always uses and deletes one package-local file.
    Root locking only serializes callers that enter the root/shared lock.
    A direct package run can overlap another direct run or the root's Parts
    run: A writes its JSON, B overwrites it, A reads/copies B's data and deletes
    it before B reads. For two zero-exit children with different selections,
    A can publish the wrong coverage and B can fail with missing evidence.
    Root run stamping cannot detect the substitution because it occurs before
    the publisher assigns identity.
  - **Acceptance criteria:** Give every wrapper invocation isolated internal
    result ownership or coordinate every supported package entry point.
    Preserve caller-output and focused/full selection contracts; one invocation
    must never read or unlink another invocation's result. Add an ordered
    two-invocation regression at the wrapper boundary.
  - **Verification method:** Two copied wrappers with controllable Jest shims
    and distinct assertion names, overlapping read/write order. Assert each
    caller receives only its own named assertions and both finish correctly;
    run the future task's admitted standard tier.
  - **Remaining uncertainty / ownership:** No live concurrent run was attempted.
    This is a package result-file defect, not a proposal to redesign locks,
    reclaim or process trees. General runtime ownership remains with #2210.
    Published as unadmitted follow-up **#2220**.

- **T-003 — [IMPLEMENTATION] Require executed evidence before declaring the heavy smoke passed**
  - **Finding IDs/status:** **VRE-F-003 — verified (source-level)**.
  - **Category / severity:** Error handling / **Medium**.
  - **Evidence:** [Smoke runner](../../scripts/run-protected-map-smoke.mjs)
    `:42–56,125–164` requests no JSON and treats `result.code === 0` as PASSED,
    then discards successful output. Vitest permits an existing suite containing
    only skipped assertions to exit successfully (see schema note above).
    Consequently a route suite changed to all-skipped can contribute to
    “all 3 … passed concurrently” without executing a route assertion.
    Unlike root validation, no assertion-count check intervenes.
  - **Acceptance criteria:** Every expected owner must supply fresh,
    owner-specific, valid positive executed-assertion evidence. Reject absent,
    stale, malformed, failed and all-skipped output without changing the real
    three-route concurrency workload or supported Vitest schema. Add disposable
    runner-boundary positive and negative controls.
  - **Verification method:** Extend
    `scripts/test/protected-map-timeout-contract.test.mjs` with deterministic
    child/reporter fixtures and assert aggregate failure plus the correct owner.
    Future runner behavior changes need admitted **heavy** validation because
    `protected-map-concurrency` is materially affected; fixtures alone do not
    certify actual concurrent route behavior.
  - **Remaining uncertainty / ownership:** No route is claimed currently skipped.
    No heavy run occurred. Existing **#1850** owns the distinct CLI-exit
    regression gap; link it rather than duplicate it or claim the current CLI
    is broken (`:170–172` currently sets exitCode on failure).
    Positive-execution repair published as unadmitted follow-up **#2221**.

- **T-004 — [IMPLEMENTATION] Keep standalone diagnostics consistent with explicit failure metadata**
  - **Finding IDs/status:** **VRE-F-004 — verified (source-level)**.
  - **Category / severity:** Error handling / **Low**.
  - **Evidence:** [Validator](../../scripts/test-result-artifact.mjs)
    `:136–148` derives failures only from counts, not `success`.
    [Reporter](../../scripts/test-timeout-report.mjs) `:292–295,337–344,576–585`
    never checks `data.success === false`. A current, count-consistent payload
    with one passed assertion, `success:false`, exit 0, valid identity/mtime
    and within-budget durations is therefore reported PASSED and exits 0.
    This is **standalone report false success**, not root false success:
    root `test-all.sh:270–276` and both Jest wrappers explicitly reject false.
  - **Acceptance criteria:** Standalone reporting must reject explicit
    unsuccessful metadata/zero-exit disagreement. Preserve valid schemas that
    omit an optional success field and all existing root checks. Add a
    current-artifact fixture with `success:false` and passing counters.
  - **Verification method:** Extend reporter fixtures in
    `scripts/test/validation-runtime-contract.test.mjs`; assert nonzero exit,
    contradiction diagnostic and no green final statement; admitted standard
    validation for a future behavior repair.
  - **Remaining uncertainty / ownership:** No current runner is claimed to
    emit this contradiction with exit 0. This bounded diagnostic repair remains
    report-only if not included in the highest-impact native proposal batch.

- **T-005 — [IMPLEMENTATION, EXISTING #2102] Reject malformed manifest timing**
  - **Finding IDs/status:** **VRE-F-005 — verified (source-level)**.
  - **Category / severity:** Type safety / **Medium**.
  - **Evidence:** [Reporter](../../scripts/test-timeout-report.mjs)
    `:170–175,288–291,337–344,371–376` validates start time but accepts
    `wallClockMs:null,budgetMs:null` with otherwise valid current passing data:
    `Number.isFinite` makes the over-budget predicate false, formatting yields
    unknown timing, yet final reporting can still claim within-budget success.
    Root currently constructs numeric values, so this is malformed-ingestion
    behavior, not an observed root-generated timing failure.
  - **Acceptance criteria:** Existing draft **#2102 — Validate
    validation-result identity and timing** already owns this outcome.
    Reject absent/nonfinite/negative timing and invalid budgets with explicit
    evidence errors; retain valid boundary equality and supported suite identity.
    Add detecting ingestion fixtures; do not create another native task.
  - **Verification method:** Current-artifact manifest fixtures for null,
    omitted, negative and malformed times must exit nonzero; valid numeric
    boundary case passes. Use that task's supported admission and adequate
    assigned workload when it is selected for implementation.
  - **Remaining uncertainty / ownership:** No malformed root timing was
    observed. The consolidation also covers publisher identity; identity
    preservation currently inspected here is not itself a confirmed defect.

## Unresolved candidates and existing coverage work

These nodes authorize investigation only; their provisional severities describe
potential impact, not established runtime defects.

- **T-006 — [INVESTIGATION] Establish runner-specific suite-count and identity invariants**
  - **Finding IDs/status:** **VRE-F-006 — unverified**.
  - **Category / severity:** State and data integrity / **Medium, provisional**.
  - **Evidence:** `test-result-artifact.mjs:56–63,78–134` only bounds summed
    suite counters and reconciles assertions, not unique file identities or
    file/suite counter correspondence. API `mergeJestResults:181–204` appends
    phase files without a uniqueness check; floor uses aggregate suite counts.
    A fabricated payload can inflate suites or repeat files with internally
    matching assertion totals. No current producer emitting that state was
    established; Vitest nested suites make naive file-count equality incorrect.
  - **Acceptance criteria:** Establish supported per-runner invariants and
    reachability from actual selection/phase configuration. Either demonstrate
    duplicate/inflated evidence through a disposable supported producer path
    and propose a bounded fix, or close with disconfirming evidence. Do not
    require new checks merely because synthetic JSON can be invented.
  - **Verification method:** Inspect Jest/Vitest reporter semantics and API
    project matching; use disposable result/phase fixtures only through a
    subsequently admitted diagnostic route. No database-backed suite is needed.
  - **Remaining uncertainty:** Real current duplicate/missing-file publication
    and impact beyond the verified fixed-floor case were not observed.

- **T-007 — [VERIFICATION, EXISTING #2200] Confirm wrapper crash-recovery cleanup ordering**
  - **Finding IDs/status:** **VRE-F-007 — unverified**.
  - **Category / severity:** Async and timing / **Medium, provisional**.
  - **Evidence:** API wrapper `:319–324` invokes stale cleanup before Jest;
    `:537–547` invokes exact cleanup in finally and intentionally preserves
    the original Jest outcome when cleanup fails. Source invocation order is
    present; end-to-end stale-row deletion before the next Jest child was not
    exercised. Existing wrapper contract uses a fake cleanup child, not real DB
    effects. This is an evidence gap, **not a proven cleanup defect**.
  - **Acceptance criteria:** Existing **#2200** already owns the stale-orphan
    scenario: stale synthetic admin removed before Jest starts while
    current-run, bootstrap and real accounts remain. Keep real user data out of
    probes; if isolated DB state cannot be established, retain unverified status.
  - **Verification method:** The existing draft's isolated wrapper-level
    cleanup fixture with owned synthetic rows, under its future admitted
    route; not executed for this report.
  - **Remaining uncertainty:** Actual DB deletion/preservation and crash
    recovery are unverified here. **#2097** owns uncertain watchdog cleanup
    acknowledgement; **#2010/#2210** own observer/runtime worker cleanup.
    No duplicate cleanup or independent-verifier task is proposed.

**Other existing coverage omission:** #1850's requested smoke CLI subprocess
assertion remains absent from `protected-map-timeout-contract.test.mjs:48–100`;
it imports exported functions instead. That omission is not evidence that
the current CLI exits successfully on failure. It is linked under T-003,
not counted as another verified runtime finding.

## Verified controls and database/fixture limits

- **Missing/partial/stale evidence:** private root staging paths, fresh run IDs,
  atomic publication and exact aggregate owner inventory reject missing and
  mismatched artifacts. Failed publication cannot be rescued by an old fixed
  `/tmp` file. Root private files are deleted at exit, so later raw-artifact
  retention is a separate concern, already owned by **#1849**; remote workflow
  mapping is outside this audit.
- **Assertion counts and failure exits:** noninteger counts, missing nested
  arrays, unknown statuses and inconsistent nested assertion totals fail.
  Empty/all-deferred results cannot pass root/Jest wrappers; nonzero child
  exits fail even with passing JSON. Root normalizes suite exit 137 to timeout
  124; preflight, publication and reporter watchdog failures do not become
  success. Process containment itself belongs to the runtime audit.
- **Terminal observation:** only terminal PASSED plus exit 0 is success.
  Deadline/PENDING 75, failed child, signal and vanished worker are not pass.
  Observer cleanup preserves terminal status even when log retention fails.
  Source inspection does not certify host restart or observer crash behavior.
- **Database target:** standard's test step sets test mode locally; API package
  rejects inherited production/unknown mode before changing target.
  `artifacts/api-server/jest.globalSetup.cjs:266–345` requires test mode and
  performs real connectivity checks, rate-limit cleanup, legacy-object cleanup
  and schema push. Hence no direct API test invocation was used for this audit.
  A label `DATABASE_ENV=test` alone is not proof of an independently isolated
  physical database.
- **Fixture ownership:** wrapper assigns fresh invocation identity and PGAPPNAME
  (`API wrapper:303–317`), performs stale sweep first and exact sweep in finally.
  Cleanup CLI forwards only the chosen mode/identity
  (`cleanup-jest-admin-users.ts:16–46`). Config runs designated global writers
  serially before parallel suites. `jest.integrationSetup.cjs:8–15` deliberately
  avoids an early shared-pool close that would precede suite-owned teardown.
  Source contracts check writer classification and worker budgets, not every
  fixture's cleanup correctness. Warning-only cleanup preserves assertion
  results by design; this report does not redefine a passing test as proof
  of successful cleanup. No fixtures were edited or real accounts queried.

## Checks actually run and skipped

| Check | Observation / limit |
|---|---|
| Initial Git status/revision | Clean; exact source revision recorded above |
| Baseline catalog | Read successfully; version 1, no records |
| Supported provision + admission check | PASS, local sealed revision 1, fast |
| Read-only test inventory | 199 Parts ID matching files; no tests executed by this inventory |
| Current task lookup | Read-only native search/read confirmed existing #2102, #2200, #2097, #1850, #1849, #2010 and #2210; no duplicates created |
| Follow-up publication | One dedicated batch produced #2219, #2220 and #2221 for T-001–003; complete unadmitted drafts passed both declaration guards and fit the 4,000-character payload limit; no admission ledger writes for proposals |
| Selected completion validation | **FAILED** — registered `test-fast` (`pnpm run test-fast`), run `K6xMkyvWIJVOWS6txoRmw`, exit 1, 50.757 seconds; 22 steps passed, `public-repository-boundary` failed, 21 later steps skipped |
| Additional disposable probes | Not run; findings explicitly source-verified, not reproduced |
| Full Canvas / Parts ID / API suites | Not run: excluded by report-only fast assignment and shared-data safety |
| Heavy product concurrency smoke | Not run: outside selected tier; no executed route-coverage claim |
| API setup, cleanup and DB fixtures | Not run: may mutate schema/shared data; wrapper-boundary source review only |
| Browser tests / screenshots / workflow restarts | Not applicable to documentation-only delivery; no app changed |
| Remote CI / deployments / external services | Not exercised or modified |

### Terminal fast-run result and failure disposition

The service returned terminal **FAILED**, not pending. The runner logged the
admitted local ID and revision 1, **44** selected fast steps, and zero queue
wait. API suite-floor, protected-map timeout, API fixture ownership and
validation-runtime contracts all **passed in this run**. Their synthetic
internal FAILED/PENDING records are expected negative controls, not additional
top-level failures. The real product suites and heavy smoke were not invoked.

The fail-fast step `public-repository-boundary` reported a credential-shaped
assignment in `artifacts/api-server/src/__tests__/newUserWebhook.test.ts`.
No literal value is reproduced here and no credential exposure is inferred
merely from this scanner signal. Its current blob and the audited initial
revision's blob are identical:
`9bb3484988f0d5c09bf7bdce466add2d5d68b770`. Initial Git status was clean; this
task changes only this report, not source, scanner logic, fixtures, dependencies
or configuration. This is strong source-provenance evidence of an existing
failure, not a passing retry or a baseline exemption.

**[SELF-CLASSIFIED PRE-EXISTING] public-repository-boundary — evidence: the flagged
tracked file is byte-identical to the clean pre-audit revision; only a new
documentation file is delivered.** The catalog remains empty; no ignored
baseline was added and the required fast workload is still **FAILED**.
No supported narrower retry was used: the available focused admission route is
API-specific, while this failure is a repository scanner. No second broad run,
tier change or out-of-scope fixture repair was attempted.

Full log (environment-local, not a tracked deliverable):
`.local/state/workflow-logs/K6xMkyvWIJVOWS6txoRmw/validation.shell.exec.0`.
The 21 skipped steps include typechecks, lint, bundle checks and remaining
contracts; none is represented as passed. The local completion assessment is
**FAIL** on required validation, despite completed report delivery. Safe next
action is separately authorized disposition of the existing scanner failure,
then an authorized validation retry; this report does not authorize that repair.

### Existing detecting assertions inspected

`scripts/test/validation-runtime-contract.test.mjs` includes:

- `:1246–1401`: copied root fixtures preserve multiple files/assertions, current
  run/suite stamping; missing publication, corrupt publication and failed
  metadata must be nonzero and must not print early PASSED.
- `:1332–1347`: omitted owner, dropped file with unreconciled totals, old run,
  wrong owner and contradictory failed-assertion counts reject.
- `:1438–1822`: current boundary acceptance; missing/corrupt/stale/invalid
  evidence, failed counters with zero exit, all-deferred/empty output and
  missing suite identities reject; duration overages fail; pending/todo/skipped
  labels remain distinct.
- `:332–1018`: observer pending, terminal outcomes, retained diagnostics and
  vanished-worker behavior use synthetic commands/state.
- `:2070–2310`: copied canonical-tier setup fixtures shim product commands;
  ordinary failure/timeout remain non-success, preserve phase/status evidence,
  and assert no package suite started.

`scripts/test/api-suite-floor-contract.test.mjs` uses copied wrappers/fake Jest
for absent/malformed/pending output, both caller-output forms, full/focused
selection and failed/missing API phase evidence. It also inspects configured
floor-plan writer isolation and live-provider exclusion without querying a DB.
Those fixtures do not assert inventory freshness for Parts ID, actual crash
cleanup effects, or the heavy smoke's positive execution boundary.

### Requirement-to-delivery handoff

| Requirement | Planned form | Delivered evidence | Gap / disposition |
|---|---|---|---|
| R1 — current report, no repairs | Verification-only, self-satisfying | This report and source-linked T-001–T-007 at audited revision | No runtime/tooling/tests changed |
| R2 — real result rejection assertions | Existing runtime and floor contract cases | Cases/assertions above; both contract steps passed in the recorded fast run | No full product execution or new guard delivery claimed |
| R3 — actionable verified outcomes | Proposed tree, no automatic implementation | Every verified VRE-F-001–005 has category/status/severity, scenario, acceptance and verification method | F-006/F-007 remain investigation/verification only |
| R4 — safe completion evidence | One admitted registered fast command | Run `K6xMkyvWIJVOWS6txoRmw`: FAILED, 22 pass / 1 fail / 21 skipped | Existing scanner failure remains unresolved; no second broad run or tier escalation |

Only this new report is intended as a tracked deliverable. Historical reports,
validation code, tests, fixtures, application behavior and external systems remain
unchanged. Select implementation nodes separately; presenting the tree does not
implement or approve them.
