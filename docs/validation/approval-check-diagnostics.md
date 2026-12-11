# Approval-check diagnostic delivery

## Scope and authorization

The owner authorized a narrow diagnostic change after correlated production
approval checks returned HTTP 500. This delivery adds safe failure-stage logging,
not a lockout repair or a production release.

Design: `docs/superpowers/specs/2026-11-04-approval-check-diagnostics-design.md`.
Implementation plan:
`docs/superpowers/plans/2026-11-04-approval-check-diagnostics-plan.md`.
Local admission retained its identity and appended revision 2, bound to standard.
Classification: tested runtime error-path/privacy changes; normal Regression Guard
coverage, not the earlier report-only N/A.

## Requirement-to-delivery handoff

| Requirement | Delivery | Detecting assertion and evidence |
| --- | --- | --- |
| Distinguish pre-guard and approval operation failures | Fixed request-local stages around Clerk, identity and database/profile operations; stage included in the existing global error log | `requireAppAuthErrorPath.test.ts`: injected Clerk entry, identity, lookup, email migration, insert and re-read errors produce the matching stage and the original generic 500 response |
| Keep handled failures private | Touched profile/bootstrap catches use bounded error classification rather than raw errors and identity values | The same suite asserts exact log payloads, excludes private message/token/SQL/identity content, and verifies both bootstrap failure logs |
| Preserve access decisions and responses | No approval policy, account, route response, client state or role change | Tests assert unchanged approved 200, pending/banned 403, missing-session 401, profile-failure 500, original error forwarding, and bootstrap access after failed profile retrieval/persistence |
| Bound scope and lifetime | Exact GET `/api/auth/status`, WeakMap per response, fixed stage vocabulary | `approvalCheckDiagnostics.test.ts`: response isolation, query data exclusion, ignored arbitrary labels/spoofed locals, and no metadata on unrelated methods/paths |
| Keep production unchanged | Development API restart only; no release or production authenticated probe | Managed development API starts cleanly; preview `/api/healthz` shows status=ok. No new production-stage observation or restored-access claim |

## Checks observed

- Admitted focused API run: **2 suites, 23 tests passed**.
- API server application and test TypeScript checks: **passed**.
- Changed production files: ESLint dry run reports no errors or fixes. The
  repository intentionally excludes test files from that ESLint invocation.
- `git diff --check`: **passed**.
- Development API restarted once, bound port 3001, and the proxied health endpoint
  returned status=ok in the preview capture.
- Registered admitted `test-standard` run **failed** at
  `validation-runtime-contract`: “Parts ID runner must stamp its suite identity
  before publishing its result file”. Later checks were skipped by fail-fast.
  This assertion was already observed before the diagnostic implementation;
  its contract and runner inputs are untouched by this change. This is not
  evidence that approval-stage diagnostics failed, and is not a full-tier PASS.
- [SELF-CLASSIFIED PRE-EXISTING] validation-runtime-contract — matching failure
  appeared before this implementation; the failing inputs match HEAD and the
  diagnostic diff changes no validation runner, result publisher or dependencies.
  No baseline exemption or unrelated validation repair is claimed.

Separate independent verification was not selected. Existing completion-service
all-tier dispatch behavior is not evidence of tier authorization; preserve the
single standard run and do not repeatedly trigger broader runs.

## Release and interpretation

Example new log fields are `requestId`, `errorName`, optionally existing allowlisted
`errorCode`, and `approvalCheckStage: "user_lookup"`. The stage indicates the last
operation entered, not the root cause or an account identity. `auth_complete`
means the guard passed before a later operation failed. No stage is returned to
clients.

The live exception is still unidentified. These diagnostics cannot produce new
production evidence until a separately authorized release includes them. Do not
change the owner's account, approval/role, Clerk keys or override speculatively.
An unrelated platform-added preview-port flag in `.replit` was not edited by this
implementation.
