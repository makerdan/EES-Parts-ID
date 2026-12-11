# Import preview validation parity

## Admitted context

- Native task: 2480; local identity `2a5d8177-8010-4414-80ac-058fcea89ef6`, revision 1.
- Sealed plan: `.local/tasks/2a5d8177-8010-4414-80ac-058fcea89ef6.md`.
- Failure Gate full revision: `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`.
- Regression Guard full revision: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: material data-integrity/error-path repair. Preview must not accept row shapes rejected by saving.
- Preflight: empty valid version-1 baseline catalog; provisioned with stable retry key `native-task-2480`; context-bound check passed before edits. No scope amendment.
- Bound workload: `test-standard-plus`, cumulative definition in `scripts/validation-steps.mjs`; focused API route supported by `scripts/task-admission.mjs`.
- Separate read-only verification: not selected.

## Requirement-to-delivery map

| Label | Expected outcome / planned guard | Actual delivery and detecting assertions | Gaps |
| --- | --- | --- | --- |
| R1 | Malformed optional fields on a later row produce identical indexed 400 errors before any database work | `src/lib/inventoryBatchValidation.ts` shares the former write checks with both routes. `src/__tests__/inventoryRequestValidation.test.ts`, “preview and save reject later-row … identically”, covers invalid barcode containers/elements and both quantities with negative, fractional, string, null, boolean, object, array and unsafe-integer values. Each endpoint must return the exact same error body; select, execute, transaction, snapshot lock/create, insert, update and delete mocks must remain untouched. Runs both mocked test/production branches without production connections. | None in focused coverage |
| R2 | Valid preview diff and import behavior remain unchanged | Existing valid preview test now includes populated/empty barcodes and zero/positive quantities and asserts unchanged replacement/no-change output. Existing valid import tests preserve transformations, quantity defaults, counts, duplicate behavior, and snapshot-before-write ordering. | Full-tier result pending below |

All source/test paths above are relative to `artifacts/api-server/`.
The delivered diff is the shared validator, its two route call sites, and these route tests; preview diff and write logic are otherwise unchanged.

## Executor evidence

- Focused command: `node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- --runTestsByPath src/__tests__/inventoryRequestValidation.test.ts`, using exact admitted ID/revision context.
- Result: **1 suite passed; 145 tests passed**, 3.335 seconds.
- An initial selector omitted `src/`; it executed zero tests and failed with ENOENT. Correcting the selector produced the result above; this was invocation correction, not a test intermittency classification.
- Recurrence detection: the old preview loop lacks the barcode/quantity checks, so these paired preview requests would proceed to a read instead of returning the asserted indexed 400. No live negative-control mutation was used.
- API workflow restarted once after the code batch; logs confirm server listening.
- Public app screenshot reached its startup loading screen without a browser exception. Signed-in import UI was not tested; this backend-only change is exercised through real HTTP routes with mocked persistence.
- Initial registered run `XF2f5uhRRlcPMt9yPTNjx` failed at lint on the helper's `readonly unknown[]` spelling. Corrected to the project's required `ReadonlyArray<unknown>`; this task-owned lint error is not a baseline or intermittency exemption. Remaining checks were skipped by fail-fast; a fresh bound-tier run is required.
- Registered rerun `Hv6GIfuFCGz2E9-umDFYK` passed typecheck/lint, then the service stopped it after its 600-poll observation limit during `port-authority-contract`. Attempt `3fdc6ee0-2934-422c-ada8-bc805e2cf609` is **INCOMPLETE**, not a product failure or passing tier. Its owning worker published authentic reaped cleanup evidence and released the validation lease. Continuing the same admitted tier with the documented task-locked background route; no tier escalation or checkpoint reuse.

## Final observed validation outcome

**FAIL — task not complete.** Background bound-tier attempt `5e532858-2262-49e5-b517-e5be801ad7ec` completed in 1,268.1 seconds and failed at `test`. Terminal evidence: `.local/validation-attempts/5e532858-2262-49e5-b517-e5be801ad7ec/terminal.json`. Full output: `/tmp/replit-background-tasks/c81e7b3a-7b49-41a3-8c68-070f71c0a510.log`.

- Typecheck, lint, codegen/spec checks, package contracts, and protected-map authorization passed.
- API parallel: **126 suites, 2,326 tests passed**, including the modified request-validation suite. API serial: **9 suites, 106 tests passed**, with one suite/two tests skipped as configured. Parts ID: **208 suites, 2,681 tests passed**, with ten tests skipped as configured.
- Canvas failed two cases in `artifacts/mockup-sandbox/src/__tests__/ZoneEditorRouteWorkflow.test.tsx`: “lets an admin move and relabel a zone, persists both changes, and renders them after reload” and “shows an actionable save error and does not report success when the API rejects an edit”. Both failed the initial zone rectangle assertion (`expected [] to have a length of 1 but got 0`), before the edit/save operation.
- Executor classification: **self-classified pre-existing relative to this backend-only diff**, not an ignored baseline or passing tier. Evidence: the test, Canvas app and its dependencies/configuration are untouched; the test replaces fetch with its own in-process floor-plan/warehouse-zone responses and never loads the inventory router or shared validator. This diff changes only the inventory API implementation, its API test and this delivery report. Thus it cannot supply or alter that fixture's initial SVG zone response. Two failures are not eligible for the single-intermittent exception.
- No isolated Canvas retry is exposed by the admitted focused API route or exact Parts ID retry adapter. A full composite-test retry would not be an isolated retry and was not substituted. No unguarded Vitest run or unrelated Canvas repair was performed.
- Fail-fast skipped `serve-proxy-smoke`, `schema-check`, `verify-fts`, `api-server-coverage`, `security-audit` and `post-merge-health-test`. Their success is **unverified**; API test passes do not replace them.
- Required next step: repair or otherwise resolve the separate Zone Editor route-test failure under authorized scope, then rerun this task's unchanged bound tier. No completion exception or full-tier PASS is claimed.

## Owner-directed administrative closure

**completionMode: owner_direction**

The owner explicitly instructed: “mark completed without validation”.
Close the implemented task without further validation under that direction.
This supersedes the pending rerun requirement for administrative closure only;
it does not change the historical failed/incomplete outcomes above or establish
a passing `test-standard-plus` result for this delivered revision.
The Zone Editor repair and broader validation tasks were subsequently reported
merged by the project task records; their status is not substituted for this
task's own validation evidence. No additional checks were run for closure.
