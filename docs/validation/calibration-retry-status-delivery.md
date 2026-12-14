# Calibration retry status delivery

## Scope and admission

Task 2502 is a test-fixture-only verification and clarification. The requested
repair was already present at execution: the routed retry case explicitly
publishes saved anchors through the live-map hook fixture after successful retry.
No product, API, database, schema, or calibration-math changes were needed.

Local admission: `5173176a-574c-48db-a21a-5fca67fd2274`, sealed revision 1,
bound to `test-standard`. Provisioning and the pre-implementation admission check
passed against Failure Gate runtime
`359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`
and Regression Guard
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The baseline catalog was readable, version 1, with no records.

Classification is self-satisfying pure test work. Separate independent
verification was not selected.

## Requirement-to-delivery map

The owning file is
`artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx`.

| Requirement | Delivered guard and executor evidence | Disposition |
| --- | --- | --- |
| R1: Successful retry must use a valid live placement before showing active status | The retry case first asserts no active badge with an empty live snapshot, then publishes cloned, non-collinear saved anchors and asserts `Anchors active`. The screen uses the real placement resolver. | Existing repair retained; focused case passed. |
| R2: Preserve retry and request coverage | The same case asserts 503 then 200, unchanged reviewed payloads, authenticated requests, cache invalidation only after success, request order, and one-slot clearing. | Existing assertions retained; focused case passed. |
| R3: Distinguish saved anchors from active placement | The dedicated status case publishes valid, degenerate, then empty anchors and asserts the badge accordingly without mutations. | Focused case passed. |
| R4: Do not imply database persistence | The suite header now explicitly describes in-memory API state and separately published live-map snapshots. | Clarified; no persistence claim. |
| R5: Execute required standard tier honestly | Selected completion command is exactly `test-standard`, whose `test` step includes the Parts ID suite. | Result recorded below after terminal completion. |

## Focused execution

After the admission check, ran the package's existing focused-test wrapper with
the sealed task identity/revision in its environment and a 240-second timeout:

```sh
pnpm --filter @workspace/parts-id test \
  --runTestsByPath __tests__/adminMapCalibrationWorkflow.test.tsx
```

Observed: **1 suite passed, 5 tests passed**, exit 0, Jest time 9.53 seconds.
An earlier invocation with `--runInBand` did not execute tests because the
wrapper already supplies `--maxWorkers`; removing the conflicting CLI option
resolved that invocation error. This was not a product-test failure.

The fixtures are in memory. These results do not prove database persistence or
an authenticated live-device journey.

## Standard execution: INCOMPLETE

The single selected registered `test-standard` run was
`Z4v8z2elne7fiUl4y-1rF`; it returned **TIMED_OUT** after 607 seconds.
Its observer run was `ee46da07-6676-4398-a13b-4cbf49b9ee6d`, and the
bound full-tier attempt was `fba610e5-5d28-485e-9c2c-faad4ea030ea`.
The log confirms the correct sealed task, revision 1, and standard binding.

The observer subsequently reported **FAILED**: its worker exited without
recording a terminal result, last step `port-authority-contract`. The full
application test step was not reached. This is interrupted validation, not a
calibration test failure, a passing standard run, or an ignored baseline.
There was no second broad dispatch and no validation infrastructure change.

Retained local log:
`validation-runs/ee46da07-6676-4398-a13b-4cbf49b9ee6d.log`.
Required standard completion evidence remains unavailable. The task is not
complete; a subsequent authorized attempt must first inspect retained ownership
and cleanup evidence through the supported recovery route before dispatch.

## Owner-directed administrative closure

**completionMode: owner_direction**

The owner subsequently instructed: “mark completed without validation”.
This explicitly supersedes the incomplete-task disposition above for task-board
closure only. No additional validation is requested or claimed. Standard
validation remains **INCOMPLETE**, not PASS; the earlier focused suite result
remains 5 passing tests.

Before closure, read-only inspection confirmed that automatic prior-session
recovery had quarantined this exact lease and its original worker tree under
`.local/lock-recovery/2026-12-07T01-59-41.788Z/`. Its receipt reports
`workerCleanupConfirmed:true`, `validationPass:false`, and
`proof:previous-boot-and-recorded-pids-absent`. Recorded original PIDs were
absent. A different current validation held the replacement lease and was not
disturbed. No lock was manually removed and no validation was restarted.

This is **administrative closure at the owner's direction**, not successful
standard validation or proof of database persistence.
