# Edit Part save regression coverage

## Goal

Add recurrence guards for the current Edit Part save paths, including the
reported case where removing an existing bin, entering a replacement, and
pressing Save may leave the old bin in place. The bin failure is not yet
reproduced; source inspection and the existing API replacement test are not
proof of the complete screen-to-cache path.

## Approaches considered

1. **Focused screen and coordinator tests (selected).** Exercise the actual
   EditItemScreen path for bin replacement and close any uncovered field-mapping
   gaps in the shared save coordinator. This gives coverage at both the user
   interaction and orchestration boundaries without changing the API contract.
2. **UI-to-database integration harness.** This would include more infrastructure
   than needed to investigate a screen-side replacement failure; the existing API
   integration already verifies that the bins route replaces the stored list.
3. **Coordinator-only tests.** These would verify writer mapping but miss whether
   the screen correctly removes a chip and submits the resulting array.

## Design

Keep the change centered on the existing Edit Part screen and
`coordinateSharedPartSave`; do not add a new test framework or alter the database
route absent a failing test that demonstrates a backend defect.

Add a screen regression that starts with an existing bin, removes that bin in the
UI, enters a different bin, and presses Save. Assert the bins mutation contains
only the replacement, then assert the selected search result reflects the
replacement immediately without re-searching. Preserve the existing append-bin
case as a separate behavior.

Add table-driven coordinator coverage for each Save Details writer:
description, bins, barcodes, keywords, OP/OQ, dimensions, and photo slots 1–5.
For dimensions, verify length, width, height, and diameter independently map to
the shared dimensions write. Verify successful values are reflected in the
committed item and that a failed field remains retryable without replaying
already-successful fields. Retain existing photo-upload UI coverage.

Size and Expanded Description use separate save actions, not Save Details. Keep
their existing screen tests and avoid duplicating the in-progress task that
specifically covers their reload persistence. Do not claim their reload
acceptance until that work is delivered.

## Failure handling and scope boundary

The first test should establish the bin-replacement recurrence at the screen
boundary. If it fails, trace whether the UI state, mutation payload, or cache
reconciliation is wrong and make only the smallest production correction needed
to satisfy the same regression. If the payload is correct and the existing API
replacement contract remains sound, do not alter the route or schema.

This work does not change the API, database, task lifecycle, validation
workloads, or other editor behavior. It does not claim that mocked screen tests
prove a live database write.

## Validation and regression hardening

Run the focused Parts ID Jest suites for the changed screen/coordinator tests,
then use the admitted plan's lightest adequate registered tier. The decisive
recurrence assertion is that after removing `A1-04`, entering `B2-07`, and
saving, the submitted bin list is exactly `["B2-07"]` and the selected result
shows `B2-07` without `A1-04`. Coordinator cases assert each writer's value and
field-specific retry behavior.

## Self-review

- Scope is limited to existing Edit Part save behavior and its recurrence tests.
- The cause of the reported bin failure remains an observation to reproduce,
  not an assumed code defect.
- Separate Size and Expanded Description reload work is left to its existing
  task; no acceptance is inferred from its current in-progress status.
- No workload reduction, tier downgrade, API rewrite, or live database claim is
  included.
