# Implementation Plan: Approval-check diagnostics

## Source Spec

- Spec: `docs/superpowers/specs/2026-11-04-approval-check-diagnostics-design.md`.
- Owner authorized the narrow diagnostic change on 2026-11-04.
- Single unit of work; no unresolved dependencies or placeholder decisions.

## Dependencies

Existing Express middleware, Pino logger and Jest/supertest harness only.
No packages, new secrets, migrations, provider setup or production release.

## Tasks

### T001: Amend the admitted diagnostic scope

- Blocked by: none.
- Preserve the existing local task identity and append a supported amendment.
- Replace report-only N/A with concrete diagnostic/privacy regression coverage.
- Select standard: tested logging behavior changes, but no approval, role,
  authentication policy, API response contract or schema changes.
- Done when the amended seal passes the local context check.

### T002: Add bounded request-local failure stages

- Blocked by: T001.
- Files: API approval diagnostic helper, app error handler, requireAppAuth.
- Add a fixed stage vocabulary and exact GET approval-check scope.
- Replace raw error/identity logging in touched auth failure paths with the
  existing bounded error diagnostic plus code-owned stage and request ID.
- Done when failure logs identify the stage without changing responses or access.

### T003: Regression hardening — detect lost stages and sensitive logs

- Blocked by: T002.
- Extend `requireAppAuthErrorPath.test.ts` and add focused helper coverage.
- Assert Clerk/identity/database/profile failure stage, unchanged 500/401/403/200
  and forwarding behavior, and no raw error/identity/header content.
- Assert unrelated requests and unrecognized stage values do not leak metadata.
- Done when focused admitted tests pass; record broad-tier failures honestly.

### T004: Verify and document release boundary

- Blocked by: T003.
- Restart the managed development API once, inspect logs and verify public health.
- Run one admitted registered standard completion workload.
- Update `.local/owner-lockout-findings.md` and a requirement/delivery record.
- Do not deploy, change production settings or claim the lockout is repaired.
