# Implementation Plan: PDF resume and mobile validation repair

## Source Spec
- Spec file: `docs/superpowers/specs/2026-09-27-pdf-resume-validation-design.md`
- Approved by user: 2026-09-27 (partial-page continuation selected)

## Dependencies
- Existing Jest integration fixtures and PostgreSQL test database; no new dependencies or migrations.

## Tasks

### T001: Preserve ordinary worker progress
- **Blocked by**: []
- **Files**: `artifacts/api-server/src/routes/catalogPdf.ts`
- **Details**: Keep normal failed-job progress and inventory; resume from persisted page count. Preserve rollback only for cancellation and uncertain cleanup/status recovery, with conditional claim before cleanup.
- **Done when**: A failed chunk continues at the next page and a fully processed chunk is a no-op.

### T002: Restore mobile test contracts
- **Blocked by**: []
- **Files**: `artifacts/parts-id/__tests__/adminProfileRecovery.test.tsx`, `artifacts/parts-id/__tests__/loginAccessibility.test.tsx`
- **Details**: Spread the actual session-storage module in the mounted-context test; delegate React Native mocks to the canonical factory, retaining the web implementation in the web-only test. Keep the profile-read assertions and response sequence separate from unrelated profile writes.
- **Done when**: The affected tests and mock smoke test pass.

### T003: Isolate startup and full-run-only failures
- **Blocked by**: [T001, T002]
- **Files**: catalog PDF integration tests whose former rollback assertions conflict with the approved behavior, and `artifacts/api-server/__tests__/startup.test.ts`.
- **Details**: Verify ordinary failures retain page progress, chunk retry idempotency, and cancellation/recovery rollback independently. Mock startup-only route imports instead of loading the full inventory route and its ESM dependency. Check pinned-keyword failures in isolation, then run focused suites and the registered standard-plus validation command.
- **Done when**: The named checks pass, or independently owned failures are documented with evidence.

## Regression Guard
- The catalog PDF integration checks must fail if ordinary failure again resets a completed page or retries an already completed chunk, while cancellation/recovery tests must catch a removed cleanup path. Startup tests must reject a missing recovery call without importing unrelated ESM-only routes.

## Pre-existing failures to ignore
None known outside this plan's repairs at plan time. Treat new test failures as potential regressions; retry failing tests three times in isolation before classification. PDF background-processing and description-expansion suites are owned by separate active tasks.

## Validation
**Command:** `test-standard-plus`
**Why:** Exercises API route behavior, mobile suites, and the full standard-plus contract.
**Do not escalate:** Run exactly this command. Independently owned failures are assessed under the Failure Gate.

## Validation tier
standard-plus