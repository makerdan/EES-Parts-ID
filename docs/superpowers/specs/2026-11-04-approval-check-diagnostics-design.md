# Approval-check diagnostics

## Approved scope

The owner authorized the narrow diagnostic change on 2026-11-04 after production
approval checks were confirmed to fail with HTTP 500. The purpose is to identify
the failing stage, not to alter account approval, permissions, authentication,
client presentation or production configuration. Production release is excluded.

## Design

Use request-local, code-owned stage labels for GET `/api/auth/status`. Mark entry
to Clerk middleware, Clerk identity resolution, owner comparison, database user
lookup, Clerk profile retrieval, email lookup/migration, insertion/re-read, and
approval evaluation. The global error handler includes the last stage in its
existing bounded diagnostic. No new endpoint or response fields are introduced.

For handled profile/bootstrap failures, use the same bounded diagnostic instead
of raw errors and user IDs. Existing fallback decisions and response bodies stay
unchanged. The stage getter rejects unknown labels; request headers, URL values,
emails and user IDs cannot become stages. Correlate through existing request IDs.

Continue using the existing allowlisted error-name/code policy. Do not inspect
unbounded cause chains or log SQL, raw exception messages, stacks, tokens,
cookies, account identifiers or configuration values. Do not claim that the
diagnostic code itself identifies or fixes the current production exception.

## Alternatives

- **Selected:** request-local fixed stages, preserving the existing logging and
  error-response boundary. Small, deterministic, no additional service.
- Raw exception logging would be easier but risks private data; rejected.
- A diagnostic endpoint or client changes would expand scope and exposure;
  rejected.

## Regression hardening

Inject failures at Clerk entry, identity resolution, database lookup and profile
retrieval. Assert the corresponding fixed stage and existing response/next
behavior. Test pending, banned and approved outcomes for unchanged decisions.
Assert absence of raw errors, session/account data and arbitrary stage labels;
unrelated routes must not receive approval-stage metadata.

## Dependencies and release

No packages, environment variables, migrations or external calls are added.
The implementation and mocked tests remain local. A separate explicit release
authorization is needed before this can produce new production observations.
