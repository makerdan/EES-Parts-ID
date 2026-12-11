# Per-slot anchor rejection delivery

## Context

- Task #2552; admitted plan `.local/tasks/8ac7d34d-51c1-49f7-bc4e-35aa9c4b96bb.md`, revision 1.
- Governing Regression Guard package revision: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Scope classification: material change to existing error handling; per-slot anchor mutations now distinguish non-retryable validation rejections from retryable failures.
- Pre-implementation admission passed both the Failure Gate and Regression Guard plan checks. Native authorization observation was `NOT_OBSERVED`.
- Assigned validation is `test-standard`, registered in `scripts/validation-steps.mjs`; its `test` step runs `pnpm test`, which includes the Parts ID Jest suite through `scripts/test-all.sh`.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard or exception | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A 4xx validation response on one-slot Save or Clear must show its server message without connection wording; a 503 must retain the connection message. | `artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx`: mock 400 responses for PUT and DELETE and assert the server message; mock 503 responses and assert the retryable connection message. | `useMapAnchors` uses the save-all status classification and response-message parsing for both single-slot mutations. The calibration screen displays rejection text for Save and Clear. Workflow cases cover 400 Save, 400 Clear, and 503 on both actions. `artifacts/parts-id/__tests__/useMapAnchors.test.ts` retains retryable 401/403/5xx assertions. | The admitted task-bound `test-standard` run passed every step except `test`. Mockup Sandbox and Parts ID passed; one API Server test failed: `trackContact.integration.test.ts` expected zero timers but observed one. A whole-step diagnostic retry reproduced it, but the exact task-admitted focused test passed (1 passed, 17 skipped). The failing API Server test and source were untouched by this task. Classify this as `[INTERMITTENT] screen-view persistence polling rejects missing persistence at the finite deadline — failed in run, passed on isolated retry; diff untouched`; the empty baseline catalog does not establish it as pre-existing. The single-intermittent-failure rule therefore applies. |

## Separate read-only verification

Not selected.
