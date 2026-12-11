# Current standard validation verification

Task #2309 was subsequently closed by explicit owner direction on 2026-11-06.
Its historical cleanup blocker is administratively resolved, not technically
verified; the planned post-repair standard run was not performed by that task.
See the [owner-directed closure record](interrupted-standard-recovery.md#owner-directed-administrative-closure--2026-11-06).
All earlier results below remain historical evidence, not a new #2309 PASS.

For the subsequent interrupted-run recovery investigation and blocked handoff
to #2309, see [interrupted standard recovery](interrupted-standard-recovery.md).
That record does not change the historical failed result below.

## Reporter fixture repair: subsequent standard PASS

The investigation below is preserved as historical evidence. On 2026-11-06,
the reporter fixture repair obtained **PASS: 57/57 standard steps**, exit 0.
This does not retroactively change the earlier failed run or claim remote CI,
current parity analysis, production health, or application-wide correctness.

### Admitted target and terminal evidence

- Native assignment: #2308; pure fixture/test work, Regression Guard self-satisfying.
- Local ID: `3ab6f0b2-f9e6-4ae8-a669-34af76bdaa5a`, sealed revision 1,
  standard only; plan `.local/tasks/3ab6f0b2-f9e6-4ae8-a669-34af76bdaa5a.md`.
- Plan SHA-256: `5ba62caf5ebdbc8015930299aa48e3e8b9dc8b6413921d023113cbed35fc6bba`.
- Both full contract pins and the workload hash are unchanged from the
  historical admission below. Baseline catalog version 1 has zero records;
  no failures were waived. Supported provisioning and context checks passed
  before edits. Native authorization observation: NOT_OBSERVED.
- Tested base: `075b18c1880c71a046891eb49e180cd5a0eb850a`, plus only the
  fixture diff. Tested fixture SHA-256:
  `5892c632f9d41d963e6337bbc8230cf1f8c383b23ba50354b0ebb0e0c3396ce1`.
- Registered run: `_lJJL5NYDH20SPDlPsNJU`, command `test-standard`,
  shell `pnpm run test-standard:observed`, PASSED, exit 0, 572,186 ms.
- Observer: `8c225cf3-16ef-43ff-8af2-2530cc617e00`, terminal PASSED.
  Full log: `validation-runs/8c225cf3-16ef-43ff-8af2-2530cc617e00.log`,
  SHA-256 `b399cb5fdd65af39e16c088ffb6eca8992f8587c3f905aed4c126e2525ce691d`.
  Service log:
  `.local/state/workflow-logs/_lJJL5NYDH20SPDlPsNJU/validation.shell.exec.0`.
- The tier log explicitly prints the same local ID, revision 1 and standard
  binding. The observer metadata's empty `taskPlanFile` reflects context
  transport, not an ad-hoc tier: the queued context was consumed under the lock.
- Queue 0.1 s; post-lock execution 570.3 s; unchanged budget 1,800 s.
  Exactly one registered standard run was dispatched. No focused retry,
  standard-plus, heavy, browser testing or remote CI was run.

### Fixture delivery and requirement map

Only `scripts/test/validation-runtime-contract.test.mjs` changes executable
test code. A private copy of the real harness resets its deadline immediately
before aggregate-report dispatch: ten seconds for the launched/stalled case,
zero for controlled pre-dispatch expiry. Its script directory points back to
the real scripts; `run_owned`, the reporter pipeline and containment remain
unchanged. This is controlled fixture timing, not a production-budget increase.
The reporter and child ignore TERM, exercising escalation and reaping.

| Requirement | Actual delivered assertion | Evidence / disposition |
|---|---|---|
| R1: prove startup before cleanup | Child sends ready after installing its handler; reporter writes both distinct positive integer PIDs and readiness flags only after that message; absent readiness fails | Runtime contract PASSED, 74.3 s |
| R2: finite timeout and dead descendants | Exact status 124, no transport timeout/signal, elapsed below 30 s; `process.kill(pid, 0)` must throw ESRCH for reporter and child | Delivered; same passing runtime contract |
| R3: reject false cleanup evidence | Negative controls reject missing readiness, child-not-ready, a live reporter, and a live child using the live test PID | Delivered; same passing runtime contract |
| R4: separate pre-dispatch exhaustion | Zero deadline returns 124 with aggregate-report expiry text, creates no readiness file, and fails the exact same cleanup assertion | Delivered; same passing runtime contract |
| R5: honest complete standard evidence | Terminal tier report and current-run package manifest/results, with pending tests distinguished | All 57 steps passed; no failed/skipped tier steps |

No production behavior was changed. No separate read-only review was selected.
The initial historical synthetic manifest is not present in this task environment;
the retained report and current source confirm its causal trace. Missing archival
bytes are not presented as freshly reverified evidence. The new controlled cases
directly exercise both report-dispatch states.

### Per-step and package evidence

The authoritative terminal step table is in full-log lines 34,734–34,796.
Every registry member is PASSED, including `validation-runtime-contract`,
the bounded CI retained-success fixture (`ci-validation-parity-contract`),
`protected-map-authorization`, the serialized `test` workload, and
`serve-proxy-smoke`. There are **57 passed, 0 failed, 0 skipped tier steps**.
The parity checks still explicitly label existing parity analysis UNVERIFIED;
their contract PASS is not new parity evidence.

The real three-package run is `test-all-38208.WJRwY0`. Its reporter confirms
all result artifacts belong to that run and no suite/test budget violations.

| Package | Exit | Test files | Executed assertions | Pending | Wall / unchanged budget |
|---|---|---|---|---|---|
| Canvas (`mockup-sandbox`) | 0 | 21 | 291 | 0 | 12.630 / 180 s |
| Parts ID | 0 | 201 | 2,517 | 0 | 65.135 / 300 s |
| API Server | 0 | 135 | 2,033 | 2 | 98.965 / 240 s |

The two pending API assertions were not executed and are not counted as passes.
Manifest and published results were copied from temporary diagnostics into the
ignored, workspace-local `validation-runs/reporter-cleanup-8c225cf3/` directory.
Manifest paths retain their original temporary locations; corresponding result
basenames are retained alongside the copy. Raw evidence is not committed.

| Retained file | SHA-256 |
|---|---|
| `manifest.json` | `a2bb306d95307be048dd9e9c2509efee48097af8094844e01e333d1c577a9bff` |
| `jest-results-mockup-sandbox.json` | `433efd4874bea1c900f767f4d992bd9c920acaed5d15bde7ede9617927de167c` |
| `jest-results-parts-id.json` | `8ecc1898bac01b0fc8c7e68d47e8b9ab3bafc379009c27d7862b2f8d0c08a399` |
| `jest-results-api-server.json` | `ee2bb9057a306fec9747e2775d9bc9857d480d349cef6ead4d151337222e1f13` |
| `timeout-report.txt` | `fea8c1cab3d265402dc7e5c29531faeca3a46dbcc5b53daddeb8e93b84524f9f` |

F-002's fixture repair is delivered. This is evidence on this task checkout,
not a substitute for the separately assigned post-merge verification (#2309).
That existing downstream assignment covers the next steps; no duplicate
follow-up was proposed.

## Result and scope

**Workload assessment: FAIL. Verification investigation delivered.**
On 2026-11-06, exactly the registered `test-standard` workload was dispatched
once. It terminated with exit 1: **14 passed, 1 failed, 42 fail-fast-skipped**.
This record neither waives that failure nor claims application-wide correctness.
No product code, tests, tier membership, deadlines, or baseline records were changed.
No standard-plus, heavy, remote CI, production writes, or browser tests were run.

## Revision and admission

- Tested checkout: `baa839364d463f848d319f6d4a5e4e6d9dbb1a84`, initially clean.
- Native assignment: #2307, Verify Current Standard Validation.
- Local admission: `4f63f117-2dcf-4e38-a30a-886f26a60241`, revision 1, standard only.
- Plan: `.local/tasks/4f63f117-2dcf-4e38-a30a-886f26a60241.md`.
- Plan SHA-256: `0e4b0e562672b57a229cb57c872e7f6da7d9cc12986fc011814b0060a0972d09`.
- Failure Gate full contract:
  `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- Regression Guard full contract:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Workload SHA-256 (`scripts/validation-steps.mjs`):
  `86698dcd57cddd5f622b5e58e8a37df6ec88972400f5e54e5728264f9458752f`.
- Baseline catalog: valid version 1, zero records; no authorized ignores.

Supported provisioning reused the same retry key after an initial declaration
rejection for the missing `**Do not escalate:**` line. Only the unsealed draft
was completed; no sealed plan was edited. The missing legacy tier section was
also prepared before admission. Both strict declaration guards and the explicit
context check passed. The completion transport was queued once and consumed by
the standard runner, which printed the same local identity/revision/tier.
Native authorization observation remains NOT_OBSERVED; it is not a local approval verdict.

## Terminal evidence

- Registered service run: `MlFtMC1i4Id25YfOSoWkA`, FAILED, exit 1, 55,526 ms.
- Registered command: `test-standard`, shell `pnpm run test-standard:observed`.
- Observer: `a8037be9-333f-412f-9f26-0b8f87de95f7`, terminal FAILED.
- Full workload log:
  `validation-runs/a8037be9-333f-412f-9f26-0b8f87de95f7.log`.
- Service log:
  `.local/state/workflow-logs/MlFtMC1i4Id25YfOSoWkA/validation.shell.exec.0`.
- Local retained evidence directory:
  `validation-runs/standard-current-a8037be9/`.
- Execution after lock: 53.5 s; queue: 0.1 s; unchanged budget: 1,800 s.
  The tier did not hit its execution budget or observation limit.

Retained raw evidence is deliberately ignored, not published source:

| File in retained directory | SHA-256 |
|---|---|
| `a8037be9-333f-412f-9f26-0b8f87de95f7.log` | `76b03004cd833e303c263e6d559c49e43fc121ef5631a792737c7870dd91f4ea` |
| `a8037be9-333f-412f-9f26-0b8f87de95f7.json` | `82391a071611fdc342d3fe48dc337f7299d0c01950005b742f06f7d0f1407c03` |
| `hung-reporter-manifest.json` | `f99f8181472a764746a85d67668a223e7051a7195854d2a1c899a8090b21c784` |
| `hung-reporter-stub-result.json` | `cad37b00f95ac9ea4bf01ac56c03c2a3dae7dab982c83a32afdc76647ff2f176` |

## Every registered step

The terminal log at lines 83–145 is authoritative. Counts refer to tier steps,
not application test cases.

| Status | Steps, in registry order |
|---|---|
| PASSED | node-runtime; gate-guard; plan-gate-fix; plan-gate-check; plan-gate-stubs; regression-guard-fix; regression-guard; audio-playback-worklet-contract; api-suite-floor-contract; ci-validation-parity-contract; ci-validation-parity-revision-contract; protected-map-timeout-contract; api-fixture-ownership-contract; github-actions-contract |
| FAILED | validation-runtime-contract |
| SKIPPED | validation-parity-contract; api-route-authorization-contract; ai-provider-startup-export-contract; poe-setup-targeted-correction-contract; skill-mirror-status-contract; canonical-skill-bundle-contract; canonical-skill-bundle-installer; public-repository-boundary; dependency-security-contract; parts-id-dependency-contract; dead-exports-contract; dead-exports-scan-failure; dead-code-policy-contract; patched-dependencies-contract; patched-dependencies; replit-config-contract; tsc; api-spec-typecheck-contract; api-spec-typecheck; lint; browser-bundle-dependency-contract; browser-bundle-contract; lint-mocks; validation-parser-tests; tsconfig-check; static-validation-boundaries; port-authority-contract; port-guard; bundle-domain-check; light-mode-config; codegen-check; spec-check; env-check; privacy-check; privacy-check-contract; production-database-target; spec-check-tests; failure-gate-package-sync; failure-gate-contract; protected-map-authorization; test; serve-proxy-smoke |

Canvas, Parts ID, and API Server **full package suites did not run**.
Their current-run real-suite manifests/results are unavailable, not passing.
The passing bounded CI fixture uses stub results and does not substitute for them.
The CI parity revision contract passed while explicitly reporting the checked-in
parity analysis UNVERIFIED at this checkout. This is not remote-CI validation
or a newly investigated parity defect.

## Audit scope and proposed task tree

Scope is only the observed standard failure, relevant harness control flow,
retained synthetic manifest, admission, and downstream evidence gaps. No broad
product/security audit was performed.

- **T-001 — [OUTCOME] Restore trustworthy current standard evidence**
  - **Finding IDs/status:** F-002 verified; F-003 blocked.
  - **Severity:** Medium (F-002 Medium; F-003 Medium provisional).
  - **Evidence:** F-002 — terminal log lines 72–98, runtime fixture lines
    1484–1514, harness lines 105–125, and retained hung-reporter manifest.
    F-003 — terminal log lines 99–140 lists 42 skipped steps including the
    complete three-package workload.
  - **Acceptance criteria:** Repair only the verified fixture defect under
    separately approved scope, then obtain terminal standard evidence on that
    repaired checkout. Preserve all failure and missing-evidence states.
  - **Verification method:** Admitted registered `test-standard`; all 57
    steps and valid current-run three-package evidence for any PASS claim.
  - **T-001.1 — [IMPLEMENTATION] Make the reporter timeout fixture prove reporter startup**
    - **Native draft:** #2308, Make reporter cleanup checks prove the reporter actually started.
    - **Finding IDs/status:** F-002 verified, test reliability/coverage defect.
    - **Severity:** Medium; it blocks validation, not an established product outage.
    - **Evidence:** The fixture sets a four-second **whole-harness** cap, including
      codegen, the real suite-floor preflight, stub suites, and publications.
      Its retained manifest (`test-all-17496.DvhLDo`) records mockup-sandbox
      exit 0 / 310 ms, Parts ID exit 124 / 3 ms, and API exit 124 / 4 ms.
      Thus the harness was already out of budget before those latter suites
      could dispatch. `run_owned` returns 124 and prints the aggregate-report
      timeout string when its remaining budget is zero, without starting a
      reporter. That makes both preceding fixture assertions pass, then the
      unconditional `readFileSync(reportPids)` throws ENOENT at line 1512.
      The supposed reporter-cleanup case did not start its target.
    - **Acceptance criteria:** Establish reporter and child readiness before
      claiming its timeout cleanup was exercised; retain finite containment,
      exact timeout status, and dead-descendant assertions. Separately assert
      pre-dispatch budget exhaustion remains non-passing and cannot count as
      cleanup evidence. Do not merely tolerate an absent PID file, weaken an
      assertion, enlarge production budgets, or repeat the reporter dispatch fix.
    - **Verification method:** Controlled fixture cases for pre-dispatch expiry
      and launched/stalled reporter; missing readiness and a surviving child
      must fail the intended cleanup case. Run through admitted standard.
  - **T-001.2 — [VERIFICATION] Establish the post-repair standard result**
    - **Native draft:** #2309, Verify remaining standard checks after the reporter fixture repair.
    - **Finding IDs/status:** F-003 blocked; no defect claim about skipped code.
    - **Severity:** Medium provisional, limited to missing validation evidence.
    - **Evidence:** This run failed before the full package suites, authorization
      integration, and remaining standard members. No supported general
      non-API focused retry exists in the documented admission CLI: `focused`
      runs only API `--runTestsByPath`. No unguarded runtime-contract retry or
      fail-fast bypass was attempted.
    - **Acceptance criteria:** After T-001.1 is delivered and merged, admit a
      verification-only task on that new checkout; run the unchanged registered
      standard tier once. Report every step, valid package evidence, and any
      remaining failures. Propose verified repairs only; do not implement them.
    - **Verification method:** The exact registered standard completion route
      with matching sealed context and terminal result. Failed/skipped/unavailable
      remains non-passing; no baseline waiver.

The observed elapsed-budget mechanism is verified by retained manifest and
deterministic source trace, not an isolated retry. Exact CPU scheduling and
preflight timing within the four seconds were not captured and are **unverified**.
No process leak was demonstrated: missing startup evidence is not evidence of
a surviving reporter. Production deadline behavior is not labeled defective.

## Reconciliation and duplication check

F-001's historical unexecutable-shell-function failure is superseded in source:
`test-all.sh:329–332` already supervises a real Bash pipeline, and the current
CI parity success fixture passed. The current API wrapper already validates
phase results, rejects invalid durations, and emits safe source diagnostics;
it was not exercised by the full package workload here.

The current checkout also contains the later serial-lock readiness repair.
Historical standard successes in the containment handoff are not reused as
current-run coverage. The failed report here is a different, remaining fixture.

Existing-task search covered reporter/report-pids/runtime-contract/readiness
and report-timeout work, including current active/draft results. Merged tasks
#2230 (worker containment), #2284 (API timing and amended fixture work), and
#1951/#1952 (canonical setup fixtures) are not repeated. Draft #2088 governs a
different bundled gate; #2097 covers that engine's cleanup acknowledgement.
Neither owns this stalled-reporter fixture.

## Requirement-to-delivery handoff

Classification: verification-only; Regression Guard form: self-satisfying.
Separate read-only verification: not selected.

| Requirement | Planned guard/check | Actual delivery | Disposition |
|---|---|---|---|
| R1: admitted current-revision standard result | strict guards, sealed-context check, registered standard | same local ID/revision printed; service and observer both terminal FAILED | Delivered; workload FAIL |
| R2: executable reporter and complete evidence | bounded CI harness fixture; runtime invalid-evidence/reporter contracts | CI fixture passed; runtime contract failed at reporter startup assumption | Verified F-002; no repair here |
| R3: all package and standard evidence distinguished | standard `test` and terminal step report | 42 skipped steps recorded; no real three-package result | F-003 blocked until post-repair run |
| R4: no speculative or duplicated fixes | Bug Audit source tracing and existing-task search | one source-verified fixture repair proposal and dependent verification proposal | Investigation delivered; no waiver |

The task's acceptance permits a terminal failing result plus classified repair
proposals. Investigation completion is not standard PASS or administrative
closure of a product repair. No second broad completion run is requested.

## Main-workspace handoff — post-reporter verification

The owner authorized finishing the associated verification in main while its
isolated executor remains idle. The screenshots showed no checkout-refresh
control; no refresh or isolated-executor resumption is claimed. The reporter
repair is merged, and the current runtime contract contains both required
reporter/child readiness and the separate pre-dispatch expiry assertions.
Those checks passed in this execution.

Destination admission: `8886d701-5f78-409d-9dec-5a59721cc81c`, revision 1,
bound only to standard. The supported provisioner retained the same reservation
after the draft initially lacked the required **Do not escalate:** declaration;
the corrected draft passed admission and both guards before workload execution.
No destination claim for this association was found before provisioning.
Isolated admission records were inaccessible, not erased or represented as
recovered.

**Preflight comparison:** The verification remains needed and proportionate.
Retain the existing admission, bounded resource locks, reporter readiness and
result-identity controls because they protect actual shared execution and evidence.
Use the existing locked-tier and disposable database mechanisms; no new framework,
workflow, tier, application change, fixture repair or independent review was added.
The separate Canvas repair was active and was not duplicated.

### Exact run and target

- Implementation revision before and after execution:
  `a047d59be49da6593ff181fbfb8d707a3f061981`.
- `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` resolved exactly
  `test-standard` and ran the existing `pnpm run test-standard` workload.
- A monitored background shell observed the whole run, avoiding the shorter
  validation-service observation window without changing the 1,800-second
  execution budget, tier steps, filters or failure behavior.
- The existing PostgreSQL helper established an owned private socket-only
  database, removed inherited database variables, verified ownership before
  schema setup, and provided that environment to the unchanged workload.
- Execution: 2026-11-07 01:51:20–02:01:17 UTC; workload time after lock
  approximately 588 seconds. No execution or package budget expired.
- **Terminal standard outcome: FAIL — 55 steps passed, 1 failed, 1 skipped.**
  The failing step was `test`; `serve-proxy-smoke` was skipped by normal
  fail-fast and remains unverified.

An initial shell launch fed its inline program through standard input, which the
managed worker did not relay. It returned zero before admission, database setup
or tier dispatch. Its retained log is explicitly **not workload evidence**.
The corrected launch passed the program as an argument. There was one actual
broad standard execution, not two; no later broad completion callback was run.

### Current-run package evidence

All three package result artifacts were accepted by the existing aggregate
report as belonging to this run (`test-all-73959.c6TWxa`).

| Package | Observed result | Assertions | Wall / package budget |
| --- | --- | --- | --- |
| mockup-sandbox | PASS; 21 test files | 291 passed | 11.77 / 180 seconds |
| Parts ID | PASS; 201 test files | 2,520 passed | 72.09 / 300 seconds |
| API | FAIL; 135 test files reported | 2,025 passed, 12 failed, 2 pending | 74.56 / 240 seconds |

The failing API assertions were all in
`__tests__/vendorFilterResolution.integration.test.ts`: the expected target
inventory row was absent for each of its twelve human-readable vendor filters.
This run did not reproduce the earlier Canvas failure; that passing observation
does not prove the earlier failure was pre-existing or waive its separate repair.

### Evidence-linked investigation result

- **T-001.3 — [IMPLEMENTATION PROPOSAL] Make vendor-filter integration fixtures self-contained**
  - **Finding IDs/status:** F-004 **verified**, test fixture dependency.
  - **Severity:** Medium, limited to reliable validation on a clean database;
    no production search defect is established.
  - **Evidence:** The admitted focused API retry on another freshly initialized
    disposable database reported zero `vendor_map` rows before dispatch and
    reproduced exactly **12 failed / 25 passed / 37 total** assertions.
    The suite's `beforeAll` seeds inventory rows but not the vendor-name/code
    dictionary it expects. `buildReverseVendorMap` derives aliases from supplied
    dictionary rows; the search route resolves vendor names through that map
    and otherwise uses the raw uppercase input. Without the dictionary, names
    such as CROUSE-HINDS cannot resolve to the fixture code CRS.
    This is an explicit missing test precondition, not the historical physical
    vendor-row-order flake.
  - **Acceptance criteria:** The suite owns the minimum required vendor lookup
    fixtures or an equivalent isolated dictionary boundary, establishes it
    before the search dictionary cache initializes, preserves other owners'
    rows, and cleans only its owned changes. All twelve presence assertions
    must pass on a pristine disposable database; retain absence/no-bleed
    assertions and the concurrent-decoy cleanup case.
  - **Verification method:** Supported admitted focused execution on an empty
    disposable database must execute all 37 assertions; suppressing required
    vendor mappings must still cause the presence assertions to fail. Then
    obtain the assigned full standard result under the repair's authorization.
  - **Disposition:** Proposed here, not implemented or admitted as repair scope.
    No baseline waiver or self-classification as pre-existing was used.

The retry used the same destination identity/revision and existing API-focused
route. It was diagnostic only, not a substitute standard PASS. Both disposable
databases were stopped and removed. No shared application database, production
state, canonical contract, application code or native task status was changed.

### Handoff reconciliation

| Requirement | Delivery in this handoff | Remaining limit |
| --- | --- | --- |
| R1: admitted current-source terminal standard result | Complete revision-bound terminal FAIL with all 57 step dispositions | Standard is not PASS |
| R2: reporter startup and cleanup evidence | Runtime contract passed with merged readiness and pre-dispatch cases | No fixture changes made here |
| R3: current real-package results | All three valid artifacts retained; Canvas and Parts ID passed; API failures reproduced | Final proxy smoke skipped; API repair requires separate authorization |
| R4: verified, nonduplicated repair proposals | F-004 has a concrete reproducer, source trace, detecting guard and bounded proposal | No product correctness claim or automatic repair |

Raw evidence is retained locally in ignored
`generated-artifacts/validation/task-2309-standard-main.log`,
`task-2309-standard-main.json`, `task-2309-vendor-focused.log`,
`task-2309-launch-no-workload.log`, and `task-2309-package-evidence/`
(manifest, three package JSON results, aggregate report and tier counts).
The focused retry did not replace the retained full-run artifacts.

**Investigation delivery is complete; assigned workload outcome is FAIL.**
Separate verification was not selected. This is not administrative closure,
standard acceptance, deployment, or a native board-completion claim. The
isolated executor remains idle; its board status has not been altered.

## Vendor-filter fixture repair delivery — 2026-11-07 UTC

The owner separately authorized the fixture repair and approved the written
design. This does not revise the earlier verification-only admission or its
failed results. Implementation plan:
`docs/superpowers/plans/2026-11-06-vendor-filter-fixtures-plan.md`.
New repair admission: `62d8677f-7209-4850-9131-63f1fdb20de8`, revision 1,
bound to standard; local admission and both declaration guards passed before
source edits. Failure Gate contract pin:
`018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
Regression Guard pin:
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.

### Delivered scope and preflight

Only `artifacts/api-server/__tests__/vendorFilterResolution.integration.test.ts`
changed in the repair commit. It now inserts missing vendor mappings before
search initializes its dictionary, tracks returned IDs, reuses compatible rows
without editing/adopting them, and explicitly rejects incompatible mappings.
Cleanup removes only owned IDs and retains ownership until deletion succeeds.
Independent cleanup operations are all attempted after partial setup failures.
All original assertions remain. The new ownership test checks exact snapshots
of a pre-existing required mapping and an unrelated decoy, and proves actual
owned IDs disappear. A unique owned mapping also exercises deletion when all
twelve canonical mappings were already present.

Light comparison: retain the real resolver/HTTP integration, existing admission,
bounded runners and disposable-target safety; use minimum local lookup fixtures
instead of a broad seed/reorder operation. No new framework or contract change.
No application, schema, package, workload, budget, production or native-status
change was made. Separate read-only review was not selected.

### Actual checks and terminal result

Both executions tested unchanged source
`6354ba6db050d30cd194a397657d3d2d44fc50cb` before and after:

- API pre-commit ESLint and Knip passed.
- Supported admitted focused route, selecting exactly this integration suite,
  passed **1 suite / 38 tests**, including all original 37 tests and the new
  ownership case. Jest time: 7.463 seconds. Execution:
  2026-11-07 02:47:25–02:48:10 UTC.
- One `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` resolved the unchanged
  standard workload. **FAIL: 24 checks passed, 1 failed, 32 skipped** by normal
  fail-fast. Execution: 02:48:20–02:50:28 UTC; tier execution 124.8 seconds,
  within its unchanged 1,800-second budget.
- Failed check: `parts-id-dependency-contract`. The assertion requires
  `artifacts/api-server/package.json` to declare
  `devDependencies.typescript` as `~5.9.2`; actual value is absent.
- The full package-test step was not reached. There are **no current-run full
  package artifacts** for Canvas, Parts ID or API. Their prior results and this
  focused pass are not substitutes for this run's skipped checks. Full typecheck,
  lint and final proxy smoke were also skipped.
- Each execution used a separately owned private socket-only disposable database
  through the existing helper; setup verified the target, inherited database
  settings were replaced, and database shutdown/removal was confirmed.

**[SELF-CLASSIFIED PRE-EXISTING] parts-id-dependency-contract — evidence:**
The failing contract and API manifest are byte-identical between pre-repair
`905fca72` and tested `6354ba6d`; the required manifest pin is absent in both.
This is source-based provenance, not a passing retry or baseline waiver.
The supported focused route runs API Jest suites, not this standalone Node
contract, so no isolated standalone retry was claimed or unguarded bypass run.
The unrelated compiler-boundary repair is outside this authorized fixture scope.
No second broad run was launched.

### Requirement-to-delivery map

| Label | Planned guard / expected outcome | Actual evidence | Remaining gap |
| --- | --- | --- | --- |
| R1 | All twelve vendor-name searches work with self-contained fixtures; retain presence/exclusion/code assertions | All original 37 test cases passed in focused execution; prior clean-DB missing-lookup run failed the twelve presence assertions | Full package step skipped in standard |
| R2 | Cleanup preserves pre-existing required and unrelated vendor rows exactly, removing only returned inserted IDs | New ownership case passed; actual inserted IDs absent and exact control snapshots unchanged, followed by reseeding before HTTP cases | No separate review selected |
| R3 | One admitted current-source standard result with honest package and cleanup accounting | Terminal FAIL, complete 57-step disposition and confirmed disposable cleanup | Missing API TypeScript pin blocks full standard acceptance |

Local ignored evidence: `generated-artifacts/validation/vendor-fixture-focused.log`,
`vendor-fixture-focused.json`, `vendor-fixture-standard.log` and
`vendor-fixture-standard.json`. Prior red evidence remains in the preceding
handoff's retained files. No unrelated historical security findings or stale
CI parity evidence were reclassified as resolved.

**Repair delivered; assigned validation outcome: FAIL.** No overall PASS,
deployment, automatic isolated-executor resumption or native board-completion
claim is made. Further compiler/package repair requires scoped authorization.

### Owner-directed closure

The owner instructed: “Mark the task as complete. Then write a text output
prompt that will fix the remaining compiler-pin repair issue.”
`completionMode: owner_direction`. The fixture repair is administratively
closed at that direction; its assigned standard validation remains **FAIL**,
not PASS. Native task #2309 is already **MERGED**, as reported by the platform;
no additional native completion action or validation run was performed.
The compiler-pin issue remains separate, with a text handoff only—not execution
authorization or an automatically started replacement task.
