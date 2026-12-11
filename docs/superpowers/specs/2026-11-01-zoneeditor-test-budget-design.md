# ZoneEditor history-cap test budget design

## Problem

The ZoneEditor undo-history cap test already has a 60-second Vitest timeout, but
the aggregate test report assigns every non-integration test a 10-second
diagnostic budget. Under validation load, this test completed successfully in
12.42 seconds and was reported as a budget violation.

## Decision

Keep the existing per-test 60-second Vitest timeout. In
`scripts/test-timeout-report.mjs`, assign a 60-second diagnostic budget only
when both the result file is `ZoneEditorUndoRedo.test.tsx` in the
`mockup-sandbox` suite and the test title matches the undo-limit case:
`pushUndo is capped at <limit>: the oldest entry is dropped when exceeded`.

All other non-integration tests retain the 10-second budget. Integration
budgets, suite wall-clock budgets, and runtime timeout configuration remain
unchanged.

## Regression Guard

Extend `scripts/test/validation-runtime-contract.test.mjs` to exercise report
fixtures for:

- The matching ZoneEditor case at 12.42 seconds, which must pass its 60-second
  diagnostic budget.
- The same case beyond 60 seconds, which must still report a budget violation.
- An unrelated normal test above 10 seconds, which must continue to report a
  budget violation.

These checks ensure the exception remains specific and cannot weaken the
default for neighboring tests.

## Validation

Run the focused validation-runtime contract test and the relevant type/lint
checks. The full task completion gate remains required for delivery.
