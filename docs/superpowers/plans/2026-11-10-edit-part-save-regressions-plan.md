# Implementation Plan: Edit Part Save Regression Coverage

## Source Spec
- Spec file: `docs/superpowers/specs/2026-11-10-edit-part-save-regressions-design.md`
- Approved by user: 2026-11-10

## Dependencies
- Existing Parts ID Expo app, React Native Testing Library, Jest, shared save coordinator, and current cache helpers.
- No new package, service, environment variable, database migration, or API contract is required.
- The existing Search → Edit Part route and current mutation/cache behavior are the test subjects.

## Tasks

### T001: Prove bin replacement through the Edit Part screen
- **Blocked by**: []
- **Files**: `artifacts/parts-id/__tests__/searchEditKeywordFlow.test.tsx`; `artifacts/parts-id/__tests__/editItemPendingBinKeyword.test.tsx` only if the journey test cannot isolate the replacement regression cleanly.
- **Details**: Extend the existing mounted Search → Edit Part → Save Details journey so the selected part starts with bin `A1-04`, the user removes it, enters `B2-07`, and presses Save Details. Assert the bins mutation payload is exactly `["B2-07"]`, not an append or stale copy, and the selected result shows `B2-07` without `A1-04` and without another search. Keep the existing append-bin case as a separate behavior. Reuse the current query/cache harness rather than creating another route simulation.
- **Done when**: The regression fails if the old bin remains in the submitted replacement payload or selected result, and passes against the intended behavior.

### T002: Cover each shared Save Details writer
- **Blocked by**: []
- **Files**: `artifacts/parts-id/__tests__/sharedPartSaveCoordinator.test.ts`
- **Details**: Add table-driven coordinator cases for description, bins, barcodes, keywords, OP/OQ, dimensions, and photo slots 1–5. Exercise length, width, height, and diameter as separate dimensions changes. For each writer, assert the normalized value reaches the correct writer and a successful server-returned value is represented in the committed item. Add a field-specific rejection/retry case proving the failed field remains retryable and successful fields are not replayed. Enable existing capabilities where required; do not add test infrastructure or change server routes.
- **Done when**: Every supported Save Details writer and each dimension subfield has an explicit passing mapping assertion, with at least one field-specific retry assertion proving only the failed field is retried.

### T003: Regression hardening — catch bin replacement and field mapping drift
- **Blocked by**: [T001, T002]
- **Files**: `artifacts/parts-id/__tests__/searchEditKeywordFlow.test.tsx`, `artifacts/parts-id/__tests__/sharedPartSaveCoordinator.test.ts`, and, only if needed, `artifacts/parts-id/__tests__/editItemPendingBinKeyword.test.tsx`.
- **Details**: Run the focused suites containing the new mounted Search/edit and coordinator cases. Confirm the replacement assertion catches stale-bin retention, and the table-driven assertions cover the full current writer set, including all five photo slots and all four dimension values. Preserve existing field-specific failure, cache, and photo upload tests. If a test exposes a production defect, make only the smallest correction required by the same regression; do not change the API or database without evidence that the server boundary is at fault.
- **Done when**: The focused regression suites pass and each stated recurrence has an assertion that would fail if the behavior regressed.

### T004: Run the admitted validation tier
- **Blocked by**: [T003]
- **Files**: The complete admitted task plan and the registered `test-standard` validation path.
- **Details**: After the local task-admission procedure returns the exact task plan path, identity, and revision, run its read-only admission check and the single selected `standard` tier. Wait for terminal evidence. Do not run a second broad validation tier or claim database persistence from mocked UI tests.
- **Done when**: The exact admitted `standard` validation run reaches terminal status, with its actual outcome recorded; a non-PASS result is reported as such rather than treated as completion.

## Validation tier
standard

