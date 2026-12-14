# New part add, search, and aisle visibility — delivery handoff

## Context

- Local plan: `0d3a499e-dd48-4e2e-b25d-414baaf04f6e`, revision 1; standard tier.
- Regression Guard contract pin: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: data integrity and cross-screen cache consistency after a successful inventory create.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Guard | Delivery evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A saved part is searchable immediately, with its persisted ID and bin location. | `artifacts/api-server/__tests__/addPart.integration.test.ts` creates the part, reads it back from the test database, then searches for that catalog. | Final standard run passed: 57/57 steps. Its API test phase passed 125 suites and 1,938 tests. The focused add-part integration run also passed before the final client-only sync-race change. | Persistence/search were verified against the test database; no production data was changed. |
| R2 | Both add flows pass the complete created item to the parent so Search and Browse by Aisle can update without waiting for a later catalog fetch. | `addPartForm.test.tsx` and `addPartModalPhotoSlots.test.tsx` assert the created item is delivered to the success callback. `aisleHierarchy.test.ts` asserts immediate aisle placement without duplicate IDs. | Final Parts ID test phase passed 201 suites, 2,527 tests, and 2 snapshots (10 tests skipped). The add form now emits the item through the refresh event; the quick-add modal passes it through Browse by Aisle, where the search screen updates its in-memory index and refreshes an active search. | The signed-in screen was not interactively exercised in the preview. |
| R3 | A part added while catalog sync is running survives a stale sync snapshot; a fresh server row is not replaced by the pending item. | `aisleHierarchy.test.ts` checks that missing pending items are appended and an already-refreshed server row is preserved. | The search screen queues additions during sync, restores any missing item after the snapshot publishes, and applies the native offline-cache upsert before releasing the sync guard. Covered by the final standard run. | No remaining gap identified for this scope. |

## Tested target and commands

- Admission check: `node scripts/task-admission.mjs check .local/tasks/0d3a499e-dd48-4e2e-b25d-414baaf04f6e.md` — passed for plan revision 1, standard tier.
- Final bound validation:
  `export TASK_PLAN_FILE=.local/tasks/0d3a499e-dd48-4e2e-b25d-414baaf04f6e.md TASK_LOCAL_ID=0d3a499e-dd48-4e2e-b25d-414baaf04f6e TASK_PLAN_REVISION=1; node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` — standard passed, 57/57 steps.
- `git diff --check` — passed.
- The browser preview has no signed-in session, so this handoff does not claim a live signed-in UI or production-database test.
