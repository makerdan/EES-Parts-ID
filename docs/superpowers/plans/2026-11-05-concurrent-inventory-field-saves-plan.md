# Implementation Plan: Concurrent inventory field saves

## Source Spec
- Spec file: `docs/superpowers/specs/2026-11-05-concurrent-inventory-field-saves-design.md`
- Approved by user: 2026-11-05

## Dependencies
- No new packages, services, environment variables, or migrations.

## Tasks

### T001: Merge independent save results into current item state
- **Blocked by**: []
- **Files**: `artifacts/parts-id/app/edit-item.tsx`, `artifacts/parts-id/components/PartDetailsEditor.tsx`
- **Details**: Keep field-specific requests independent. After each successful Size or Expanded Description save in the edit screen, merge the committed value into `itemRef.current` at response time and use that merged item for baseline and cache reconciliation. In `PartDetailsEditor`, preserve the current-item patch behavior and pass a latest merged item (including any other completed independent save) to cache reconciliation for the independent expanded-description save and clear action. Do not route these actions through Save Details, serialize requests, or change failure/draft behavior.
- **Done when**: Either response order leaves the latest editor item and cache reconciliation input with both successful field values.

### T002: Regression hardening — catch overlapping saves losing committed fields
- **Blocked by**: [T001]
- **Files**: `artifacts/parts-id/__tests__/adminInventoryEditWorkflow.test.tsx`, `artifacts/parts-id/__tests__/partDetailsEditorSaveRollback.test.tsx`
- **Details**: In the rendered edit workflow, begin Size and Expanded Description saves before resolving either request. Run the scenario twice, resolving each request first once. Assert both dedicated endpoint payloads, no Save Details request, and that the final item/cache state includes both committed values. Keep the component's existing expanded-description save tests passing, and add an assertion there if needed to prove its cache reconciliation uses the merged current item.
- **Done when**: The regression cases pass for both response orders and fail if either successful patch is applied to the stale request-start item.
