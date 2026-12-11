# Implementation Plan: ZoneEditor History-Cap Test Budget

## Source Spec
- Spec file: `docs/superpowers/specs/2026-11-01-zoneeditor-test-budget-design.md`
- Approved by user: 2026-11-01

## Dependencies
- No external packages, services, environment variables, or migrations.
- Uses the existing timeout-report script and validation-runtime contract test.

## Tasks

### T001: Apply a 60-second budget to the exact ZoneEditor history-cap test
- **Blocked by**: []
- **Files**: `scripts/test-timeout-report.mjs`
- **Details**: Resolve the diagnostic budget per test. Use 60 seconds only when the suite is `mockup-sandbox`, the normalized result-file path identifies `ZoneEditorUndoRedo.test.tsx`, and the test title matches `pushUndo is capped at <limit>: the oldest entry is dropped when exceeded`. Preserve the existing 20-second integration budget and 10-second default for all other normal tests. Do not change Vitest timeout configuration or the ZoneEditor test's existing timeout.
- **Done when**: The matching test is reported with a 60-second diagnostic budget, while nonmatching normal tests still use 10 seconds.

### T002: Regression hardening — keep the budget exception test-specific
- **Blocked by**: [T001]
- **Files**: `scripts/test/validation-runtime-contract.test.mjs`
- **Details**: Extend report fixtures to assert that the matching test at 12.42 seconds does not cause a budget violation, that the same test above 60 seconds does cause one, and that an unrelated normal test above 10 seconds still causes one.
- **Done when**: The validation-runtime contract test passes with all three budget assertions.
