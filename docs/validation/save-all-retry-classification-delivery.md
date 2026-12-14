# Save-all retry classification delivery handoff

## Context

- Task: #2553.
- Admitted plan: `d3941d58-dd72-4815-a6b8-eeb96db3cac0`, revision 1; assigned tier `standard`.
- Governing Failure Gate contract: `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`.
- Governing Regression Guard contract: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: qualifying auth/transient-failure retry behavior. The delivered diff adds recurrence coverage only; the existing hook already classifies these failures correctly, so no production fix was needed.
- Admitted declaration: normal Regression Guard form, covering transient failures withheld from retry, with hook-level assertions in `artifacts/parts-id/__tests__/useMapAnchors.test.ts`.
- Delivered snapshot: the only code change is in `artifacts/parts-id/__tests__/useMapAnchors.test.ts`; this handoff records the resulting test and validation evidence.
- Pre-implementation admission check passed for revision 1 and bound the task to `standard`. No post-Start amendment was made. The authorization observation was `NOT_OBSERVED`; no authorization beyond the assigned task was inferred. Separate read-only verification was not selected.
- Supported task-bound invocation: `TASK_LOCAL_ID=d3941d58-dd72-4815-a6b8-eeb96db3cac0 TASK_PLAN_REVISION=1 node scripts/run-locked-tier.mjs .local/tasks/d3941d58-dd72-4815-a6b8-eeb96db3cac0.md`.
- Standard-tier attempt: `cddd25da-a9a8-4512-8797-d2664756bac5`.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | HTTP 401, 403, 408, 429, 500, and 503 must remain retryable; thrown network errors and request timeouts must also remain retryable. | Table-driven hook tests in `artifacts/parts-id/__tests__/useMapAnchors.test.ts` assert `replaceAnchorSet` returns `{ ok: false, kind: "retryable" }`. | Added cases for each listed status, `TypeError("Network request failed")`, and `TimeoutError`. The changed hook suite passed in the standard run; all 208 Parts ID suites passed (2,725 tests, 10 skipped). | Delivered and passed. |
| R2 | HTTP 400 and 422 remain non-retryable rejections with the server's message; a response without an error message uses fallback text. | Hook assertions check the rejected result and exact message for each response form. | Added 400 and 422 message cases and a 400 body without an error field; the fallback assertion checks `The server rejected the anchors (HTTP 400).` | Delivered and passed. |
| R3 | A save-all 401 clears session-scoped anchors while remaining retryable. | Start with a loaded saved anchor, return 401 for the save-all request, then assert the retryable result and cleared anchors. | Added a hook case that verifies the loaded anchor is cleared and only the initial GET and failed PUT occurred. The changed hook suite passed. | Delivered and passed. |
| R4 | Execute the assigned standard validation without changing tiers. | The sealed `standard` workload includes the Parts ID Jest suite. | Attempt `cddd25da-a9a8-4512-8797-d2664756bac5` completed with **standard PASS, 57/57 steps**. Its full test step passed all three package workloads; the Parts ID workload passed 208 suites and 2,725 tests, with 10 skipped and 2 snapshots. | Delivered and passed; no baseline failures were waived. |

## Outcome

The existing `useMapAnchors.ts` classification matched the requested behavior, so it was left unchanged. The response fixture was updated to expose JSON response headers and serialized error text, allowing the generated API client's error parsing to be exercised by the new hook cases.

The required standard run passed. Separate read-only verification was not selected.
