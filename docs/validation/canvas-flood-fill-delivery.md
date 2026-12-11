# Canvas flood-fill test repair

## Scope and admission

Only `artifacts/mockup-sandbox/src/__tests__/floodFillBounds.test.tsx`
changes application-package source. Production behavior and the existing pure
BFS cases are unchanged.

Execution admission: local identity `3a100823-7e9a-493b-a5a0-6ca359f6e61d`,
revision 1 initially, revision 2 for the owner-authorized corrected rerun,
bound to `test-standard`. Both local guards and the context-aware
admission check passed before test changes. Selected contract fingerprints:
Failure Gate `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
Regression Guard `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
Classification is genuinely self-satisfying test repair. Separate read-only
verification was not selected.

## Diagnosis and detecting assertions

The retained heavy result records 11,809 ms and `STACK_TRACE_ERROR`, not
an assertion mismatch identifying the failed stage. The installed React 19.3
development implementation obtains `timers.setImmediate` for async `act`
completion. Installed Vitest 4.1.12 fakes available timers, including that
scheduler, with unqualified `useFakeTimers()`. The old case awaited `act`
before its first timer advancement. This is a concrete scheduling defect in
the old setup, but the retained result alone cannot establish the exact stage
of that historical invocation. No unsupported focused reproduction was run.

The repair fakes only `setTimeout` and `clearTimeout`, preserving React's
scheduler, and asserts that `setImmediate` remains real. The API fixture
explicitly provides a 200×100 floor plan, empty zones/anchors, identity
alignment, and coverage. A matching synthetic raster contains the white
rectangle (20,10,60,40) on black. The real Fill button, floor-plan SVG
mousedown, document mouseup, Image onload, rasterizer and BFS run unchanged.

| Requirement | Delivered detecting assertions | Observed evidence / disposition |
| --- | --- | --- |
| R1: Fill publishes the expected pending zone | Verify displayed floor-plan frame/content; object URL creation, Image drawing and exact raster bounds; no Save Zone before feedback or at 299 ms; after the last millisecond require New Zone, aisle field, Save Zone, exact coordinate text and pending SVG rectangle attributes | Passed in the full Canvas package: integration case approximately 893 ms |
| R2: No mounted editor, clock or descriptor leak | Explicit cleanup before clearing/restoring clocks, spies and global fetch; reset editor history and restore localStorage; assert real clock, exact original Image src descriptor and absent editor DOM | Passed, including teardown assertions; complete Canvas package passed |

If the fill handler never executes, the rasterization checkpoints fail.
If pending publication is removed, the required form and rectangle assertions
fail even if the raster and feedback flash are correct. This is assertion
analysis, not an executed production-mutation experiment.

## Owner-authorized admission recovery

Initial provisioning was blocked by a retained validation lease. The owner
authorized bounded recovery. Its exact worker proof was still `running`,
with no reaped record, but belonged to a different kernel boot. Under the
existing `.guard` kernel lock, a bounded maintenance script checked the
lease token, proof path, all owner/worker identities, boot mismatch and
termination of the recorded incarnations. It archived rather than deleted
the prior-boot lease and retained its incomplete worker proof unchanged.
No historical completion evidence was fabricated.

The one-time script is retained locally at
`generated-artifacts/validation/recover-prior-boot-lock.mjs`; the archived
lease and worker records remain under ignored `.local`. A current fast run
then legitimately acquired the resource; provisioning waited behind it and
succeeded. No persistent runner, workload, baseline or contract was changed.

## Assigned validation

Tested implementation: `1dcd02308d0fbb9fc9eb58c7442e0a56a42c00b5`.
Test file SHA-256:
`1a021aed328e42fd947c6962a47cbac99db5e3ee4e0862a64508908944a13e3a`.
Subsequent edits update this delivery record and project memory only.

The single selected registered invocation was `test-standard`
(`pnpm run test-standard:observed`):

- Service run: `8Ue7SKsqp--QKxmcYIYQr`, **FAILED**.
- Observed invocation: `2dbd1862-d84d-400a-b8b3-e0780f0b9e11`.
- Full retained output:
  `validation-runs/2dbd1862-d84d-400a-b8b3-e0780f0b9e11.log`.
- Passed admission, validation-runtime contracts and preceding required checks;
  stopped at `tsc`.
- Four `TS2353` errors in this task's test queried a button with an unsupported
  `exact` option. These are task-owned errors, not ignored baselines.
- Removed that unsupported option; role queries already match string names
  exactly by default. The first run did not execute Canvas or subsequent checks.

## Authorized corrected result

The owner explicitly authorized one corrected standard rerun. Supported amendment
published revision 2 of the same local identity; context-aware admission and
completion preparation passed at revision 2. No tier, workload or baseline changed.

- Registered service run `gxjMuk1oYCPg8K6z0kojm`: **PASSED**, exit 0.
- Observed invocation `bf1d252d-efef-4119-9550-bc94d858e0a7`: **PASSED**.
- Full retained log:
  `validation-runs/bf1d252d-efef-4119-9550-bc94d858e0a7.log`.
- Terminal report: **57/57 standard steps passed**, approximately 595 seconds
  after lock acquisition, within the unchanged 1,800-second budget.
- Canvas package: **21 test files / 291 tests passed**, no failed tests.
- Flood-fill suite: **16 cases passed** — all **15 unchanged BFS cases** and
  the repaired integration case, approximately **893 ms**.
- Retained Canvas JSON:
  `generated-artifacts/validation/canvas-fill-standard-results.json`
  (copied from this run's harness-owned output, not a filtered rerun).

**Acceptance: PASS.** No production code changed, no required assertion was
skipped, and no ignored baseline was introduced. The exact historical timeout
stage remains unavailable from the retained old stack; the scheduling conflict
is established from installed runner/React behavior, and the repaired event,
image, raster, feedback, publication and cleanup paths are all observed passing.
No further broad validation is authorized or needed for documentation-only updates.

Existing downstream proposals already cover rasterization failure handling
(Task #1851) and uploaded floor-plan freshness (Task #1469); no duplicate
follow-up proposals are added.
