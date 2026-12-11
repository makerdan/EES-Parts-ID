# Batch import shape validation delivery

## Scope and execution context

Approved scope: reject malformed direct `POST /api/inventory/upsert-batch`
requests before any transaction or snapshot, while keeping valid imports unchanged.
Classification: data integrity, existing error paths and API compatibility.
No UI, schema, authentication or import-write semantics were changed.

Pre-implementation admission passed for local plan
`845b1f80-d4cd-417e-9833-6adc824f92b9`, revision 1, bound to
`test-standard-plus`. The sealed plan is in the environment-local task archive.
Failure Gate pin:
`a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93`.
Regression Guard pin:
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The catalog was valid and empty; no baseline failures were ignored.
The initial import implementation required no amendment. Subsequent user-approved
blocker repairs were admitted as revisions 2–5, as recorded below.
Separate read-only verification was not selected.

## Requirement-to-delivery map

| Label | Recurrence / expected outcome | Planned and delivered guard | Evidence / gaps |
| --- | --- | --- | --- |
| R1 | Malformed later rows must not start a transaction, snapshot or inventory write. | `artifacts/api-server/src/__tests__/inventoryRequestValidation.test.ts`, parameterized `POST /api/inventory/upsert-batch` cases: invalid objects, required strings, optional description, string arrays and nonnegative safe-integer quantities return exact indexed 400 messages. Both mocked production and test paths assert select, transaction, snapshot lock, snapshot creation, insert, update, delete and execute were never called. | Passed focused route suite. Under old behavior non-array envelopes, null rows and invalid string fields returned 500 or entered write paths; these status and no-work assertions detect that recurrence. |
| R2 | Validation must cover the entire request before the first 500-row chunk is written. | Same file, `validates beyond the first 500-row write chunk before any database work`: invalid barcodes at index 500 return the indexed 400 with every DB/snapshot entrypoint untouched. Invalid envelopes and the existing 5,000-row cap are also covered. | Passed focused route suite. |
| R3 | Valid imports retain normalization, optional defaults, zero quantities, duplicate handling and response counts. | Same file, valid multi-row and last-duplicate-wins cases assert uppercase vendors, preserved arrays and empty strings, omission sentinels/default updates, inserted/updated/total counts and production snapshot-before-insert ordering. DB errors still return the existing 500 response. | Passed focused route suite. These mocks check route behavior, not live PostgreSQL rollback semantics. |

## Observed validation

- Admitted focused command: `node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- --runTestsByPath src/__tests__/inventoryRequestValidation.test.ts`,
  using the exact revision-1 identity/context.
- Result: **1 suite passed, 99 tests passed**. Test target: the route and test
  changes delivered with this record.
- API workflow restarted once after code changes; startup logs show the listener
  running. Proxied `/api/healthz` returned JSON `status: "ok"`; the health endpoint
  screenshot showed the same result.
- `git diff --check` passed.
- Required single registered completion run:
  `RxRSr1fM8JvthlM2v2ly_` (`test-standard-plus`), **FAILED** at
  `replit-config-contract`. Full attempt:
  `431a1a66-6a83-41fb-938b-bac723daa8a3`.
- The failed assertion requires exactly one Parts ID preview mapping from local
  port 19000 to public port 5000. Both the current and HEAD `.replit` have no
  port mappings; this task changed neither that file nor the port contract or
  its test. This is an existing configuration blocker, not a route-test failure.
- A supported isolated retry of `replit-config-contract`, diagnostic attempt
  `67adbf3a-f729-4eae-90da-6b143adc71c4`, reproduced the exact assertion.
  The diagnostic was not completion evidence. No second broad run was started.
- The tier stopped before typechecking, lint, the full application tests,
  coverage and security audit. Those checks remain unverified, not passed.
- **Revision-1 state: BLOCKED**, despite the passing focused suite. Completing the
  task requires an authorized preview-configuration repair and a successful
  required validation run. No unrelated configuration was changed here.

`[SELF-CLASSIFIED PRE-EXISTING] replit-config-contract — evidence: .replit and
the asserting port-contract code/test are untouched; both HEAD and current
configuration lack the required mapping; isolated retry reproduces the same
structural assertion.`

## Approved configuration repair and rerun

The user explicitly approved “Fix configuration and rerun.” The same local plan
was amended without changing task identity or tier. Revision 2 admitted the
configuration repair; inspection then found an additional exact-list assertion
requiring six legacy public aliases, so revision 3 also admitted aligning that
assertion with the current artifact-routed services. Revision 3 passed admission
before configuration or contract-test edits. Earlier run results remain historical.

The schema-validated configuration replacement added only:
`localPort = 19000`, `externalPort = 5000`, `exposeLocalhost = true`.
Other services retain artifact path routing; no production route, workflow,
artifact manifest, authentication or schema was changed.

| Label | Recurrence / expected outcome | Delivered guard | Evidence / gaps |
| --- | --- | --- | --- |
| R4 | Missing, duplicate or incorrect Expo exposure must fail, without restoring retired public aliases. | `scripts/test/replit-config-contract.test.mjs`: actual `assertPortContract` must return no errors, exact expected mappings contain only Expo, and existing negative controls reject absence, duplication, wrong ports and false localhost exposure. The non-Expo localhost-exposure negative fixture remains rejected. | Passed `replit-config-contract` in the final revision-5 full-tier run. Earlier service results remain historical. |

The affected existing Expo workflow restarted successfully after the replacement.
No new app or workflow was created. The original API route source and its 99-test
focused pass are unchanged by this configuration repair. The full tier will
exercise the route suite again.

### Revision-3 registered rerun

Registered `test-standard-plus` run `TwNC_18sii6cX0bNpmnnn`, local attempt
`a03a2f3f-204c-4367-9ee0-8730a3e502ea`, returned **TIMED_OUT** after the
service exhausted its 600-poll observation budget (about ten minutes).
The output explicitly reports `Replit configuration and parity contracts OK.`
It also advanced beyond `tsc`, lint, bundle checks and mock checks before being
cancelled during `port-authority-contract`. The interrupted run is not a tier PASS.

Both the outer supervisor and the last active step supervisor published
`phase: finished`, `code: 1`, `reaped: true`, with sibling `reaped.json` proof.
The validation lease was absent after that positive finalization. No lease or
ownership record was deleted or edited manually.

Revision 4 preserves the same identity, scope, tier and checks, and records one
full rerun through the supported task-locked background route, using the normal
45-minute workload budget rather than the service's shorter polling window.
It does not reuse source-only checkpoints or relabel the service result.
Its terminal result is recorded below; the service result remains TIMED_OUT.

### Revision-4 bounded full-tier result

Tracked background run `IsAuvQxd`, full local attempt
`c8c4c040-87b5-4470-bbb9-63980a423864`, terminated normally with exit 1 after
about 1,315 seconds. It reached the application `test` step within its 45-minute
budget. Configuration, typechecking, lint, port safety, codegen/spec checks,
Failure Gate contracts and protected-map authorization passed.

- Canvas: 21 test files, 292 executed assertions, passed.
- API: 135 discovered test files, 2,130 executed assertions, passed;
  two pending assertions were reported separately. This includes the delivered
  inventory request validation tests.
- Parts ID: 207 files; 2,656 assertions passed, one failed, ten skipped.
- The only failing assertion was
  `native map calibration workflow loads anchors, drafts/reviews, retries a failed save, confirms, then clears one slot`
  in `artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx`:
  `Unable to find an element with text: Anchors active`.
- Supported exact-file/exact-test diagnostic attempt
  `1ebdbe65-e977-4b56-974d-96f8b394bf7c` reproduced that failure. This is not an
  intermittent pass and is not completion evidence.
- The tier stopped before serve-proxy smoke, schema-check, verify-fts,
  API coverage, security audit and post-merge health checks; these remain
  unverified, not passed.

`[SELF-CLASSIFIED PRE-EXISTING] adminMapCalibrationWorkflow.test.tsx —
evidence: the test, native screen and map-anchor hook are untouched; this
self-contained native test uses a mocked fetch fixture rather than the changed
inventory route. The complete API test run passed. The same native UI assertion
fails in isolation.`

**Revision-4 disposition: BLOCKED on full-tier acceptance.** The requested import
behavior and authorized preview repair are delivered with passing scoped checks.
No map calibration source or test was changed, no failure was ignored, and no
additional full-tier run was started after this failure. Completing with a
validation exception or extending scope to the calibration failure requires
explicit owner direction.

## Approved calibration-fixture repair

The user explicitly selected “Fix map calibration failure.” Revision 5 of the
same local plan admitted a test-only correction before edits. The failed workflow
had permanently mocked `useWarehouseZones().anchors` as `[]`, then expected the
screen to show an active-placement badge. Production correctly gates that badge
on `resolveZonePlacement` using the live map snapshot, not merely the separate
admin anchor rows.

`artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx` now explicitly
publishes a cloned live-map snapshot and rerenders when simulating the requested
map refresh. The existing workflow still uses the real anchor hook and retains
all its save-error, retry, write payload, authentication, request ordering and
clear-slot assertions. No production screen, hook or save behavior changed;
atomic anchor saving remains outside this test-only repair.

| Label | Recurrence / expected outcome | Delivered guard | Evidence / gaps |
| --- | --- | --- | --- |
| R5 | Saving anchors must not be confused with their activation in the refreshed map. | Existing save/retry/clear case asserts exactly one map refresh after confirmation and no badge before publishing the persisted anchor snapshot; the badge appears after publication. A new case cycles valid, degenerate and empty live snapshots, asserting active/inactive text while saved admin rows and the GET-only request history stay unchanged. | Passed in the revision-5 full standard-plus run. Pure-test-only calibration scope within the mixed task. |

No runtime restart or browser test is needed for this test-fixture-only change.
The same standard-plus tier ran once through its supported bounded background
route, without claiming that the earlier stopped service run passed.

## Final validation and disposition

The complete revision-5 `standard-plus` attempt
`18bda4a8-2bc3-406c-93fe-13acb940a890` finished **PASSED: 62/62 steps**
on 2026-12-04. Command:

```sh
TASK_PLAN_FILE=.local/tasks/845b1f80-d4cd-417e-9833-6adc824f92b9.md \
TASK_LOCAL_ID=845b1f80-d4cd-417e-9833-6adc824f92b9 \
TASK_PLAN_REVISION=5 \
node scripts/run-locked-tier.mjs .local/tasks/845b1f80-d4cd-417e-9833-6adc824f92b9.md
```

- Full mode, no reused files; 538 file workloads rerun.
- Execution took 1,613.3 seconds within the existing 2,700-second budget.
- Canvas: 21 files, 292 executed assertions passed.
- Parts ID: 207 files, 2,658 executed assertions passed, ten skipped.
  This includes the repaired workflow and new live-snapshot guard case.
- API: 135 discovered files, 2,130 executed assertions passed, two skipped.
  The later API coverage step independently passed the full API suite again.
- Configuration contract, typechecking, lint, codegen/spec checks, protected-map
  authorization, serve-proxy smoke, schema check, FTS check, API coverage,
  security audit and post-merge health regression checks all passed.
- No baseline failures were ignored and no remaining tier steps were skipped.
  Skipped assertions above are the test suites' reported pending tests, not
  executed-pass evidence.

The registered service run remains **TIMED_OUT** at its 600-poll observation
limit; it is not relabeled as passing. The completed same-tier, task-bound
background attempt supplies the full validation evidence instead. Completion
may use an audited service-run exception to avoid repeating that known cutoff;
no product check or part of the bound workload was waived.

**Final disposition: requirements delivered; full bound tier PASSED.**
Malformed imports are rejected before transactions/snapshots, valid multi-row
imports retain their behavior, and the authorized configuration/test-fixture
blockers are resolved. Production calibration logic was unchanged. No new
signed-in browser check was performed for the test-fixture-only repair.

## Remaining scope boundary

Preview-route parity for optional barcode/quantity validation and a real-database
later-chunk rollback test are separate follow-on candidates, not deferred acceptance
requirements. All current-scope route guards were delivered.
