# Implementation Plan: History-preserving identity relinking

## Source Spec
- Spec: `docs/superpowers/specs/2026-11-04-history-identity-update-design.md`.
- Owner approved the workspace-only update cascade and regression test in chat.

## Dependencies
Existing Drizzle schema, PostgreSQL test database, existing API integration
runner, and the managed Publish schema-diff process. No new package or service.

## Tasks
### T001: Regression hardening — relink an account with saved history
- Blocked by: none.
- File: `artifacts/api-server/__tests__/userHistory.integration.test.ts`.
- Exercise the actual auth middleware with a mocked Clerk profile and real
  test database. Assert approved/admin access and unchanged query/view/scan
  history under the new identity, with no old rows or other-user changes.
- Check pending/banned states are preserved, not promoted.
- Done when the test detects the original NO ACTION relationship and passes
  with the update cascade. Use only worker-owned fixtures and exact cleanup.

### T002: Change the owning schema
- Blocked by: T001.
- File: `lib/db/src/schema/user_history.ts`.
- Add update cascade while retaining the existing delete cascade and key.
- Use existing schema synchronization against non-production only.
- Done when the production-shaped rekey succeeds without deleting history.

### T003: Validate and hand off
- Blocked by: T001, T002.
- Use the admitted focused API route and exactly `test-standard-plus`.
- Record observed evidence in the delivery handoff, including any blockers.
- Do not publish or claim production recovery; describe the later Publish step.
