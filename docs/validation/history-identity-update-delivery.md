# History-preserving identity relinking: delivery

## Scope and preflight
The owner approved preparing the existing history relationship's update cascade
and regression coverage in the workspace. Publishing and production writes remain
excluded. No account, approval, role, Clerk setting, runtime auth policy, or
historical migration was edited.

Design: `docs/superpowers/specs/2026-11-04-history-identity-update-design.md`.
Implementation ordering:
`docs/superpowers/plans/2026-11-04-history-identity-update-plan.md`.
Local admission: `25fc979d-169e-45a8-aac7-d72c795654af`, revision 1,
bound to standard-plus. Both local guards passed before implementation.
Canonical Failure Gate and Regression Guard apply; normal guard form.
Separate independent verification was not selected.

Unified Light comparison: retain the existing authentication, primary key,
email uniqueness and delete cascade. Add only the missing update cascade.
An application copy/delete migration or new migration service is unnecessary.
The Drizzle schema remains authoritative; the existing managed Publish schema
diff is the later production path. No manual production migration was created.

## Requirement-to-delivery map

| Requirement | Actual delivery and evidence | Remaining gap |
| --- | --- | --- |
| R1: identity relinking with saved history must succeed | `lib/db/src/schema/user_history.ts` adds `onUpdate: "cascade"` to the existing foreign key. The actual `/api/auth/status` integration path now succeeds for approved admin/user fixtures with saved query, viewed and scan history. | Not published; production recovery is unverified. |
| R2: preserve data and access decisions | `artifacts/api-server/__tests__/userHistory.integration.test.ts` asserts the old profile/history keys disappear, the new profile retains its original role/status/email/creation time, all history content and history timestamp survive, and another user's history is unchanged. Pending/banned cases still return 403, including a banned admin fixture. | No gap in these focused cases. |
| R3: retain delete protection | Existing history account-deletion cascade case remains passing. | Full tier did not reach all remaining checks. |

## Checks observed

- Negative control before the schema edit: the admitted focused integration
  run executed exactly one suite; the four new same-email relinking cases
  failed with HTTP 500 while the five existing tests passed.
- With the schema edit: the same admitted focused route executed exactly one
  suite, **9 tests passed**, including all four new relinking cases.
- Development database metadata confirms both update and delete actions are
  CASCADE on this relationship. No production schema mutation was performed.
- The development API was restarted once; startup logs show port 3001 bound,
  and its proxied `/api/healthz` returned `status: "ok"`.
- `git diff --check` passed for the implementation.
- The single bound `test-standard-plus` invocation **failed** at
  `validation-runtime-contract` after about 21.5 seconds. Its assertion was:
  “Parts ID runner must stamp its suite identity before publishing its result
  file.” It expects `RESULTS_FILE`, while the runner uses per-run `resultsFile`.
  Later typecheck, lint, schema-check, coverage, security and post-merge steps
  were skipped by fail-fast; no pass is claimed for those steps.
- [SELF-CLASSIFIED PRE-EXISTING] validation-runtime-contract — this exact failure
  predates this implementation in `docs/validation/approval-check-diagnostics.md`;
  the runner and contract are outside and unchanged by this diff. The refreshed
  existing test-fast workflow also shows the matching assertion. No baseline
  exemption, unrelated repair, or second broad validation run was introduced.
  The documented admitted focused route supports API suites, not isolated
  root-script contract retries; no unsupported bypass was used.

## Delivery status and release boundary
The requested schema fix and regression guard are prepared, with focused
database/API verification passing. Overall acceptance is **BLOCKED** by the
existing validation-contract failure; standard-plus has not passed.

After that blocker is resolved and required validation succeeds, the owner can
publish through the normal managed flow to apply the schema difference.
Do not select an option that overwrites production data with development data.
Then reproduce the production sign-in once and check the response/logs before
claiming restored access. No production account mutation or speculative approval
change is needed for this prepared repair.

## Subsequent validation reconciliation
The owner later authorized narrow repair of the stale suite-identity assertion
and a required-tier rerun. See
`parts-id-suite-identity-check-repair.md` for that separate maintenance and actual
checks. The identity assertion passed in the rerun, which subsequently stalled
in the unrelated stale-heartbeat recovery fixture and was cancelled.
Full-tier acceptance remains blocked; this does not overwrite the original
failed run or convert the focused history evidence into a complete tier PASS.

The owner subsequently authorized resolving that stalled recovery fixture.
`stale-heartbeat-fixture-repair.md` records its repair and a fresh full-tier
attempt: the recovery contract passed, but the tier failed later on separate
API test/logging and result-duration validation issues. Full-tier acceptance
therefore remains unresolved; no earlier result has been rewritten.

The owner then authorized both API validation blocker repairs.
`api-validation-blocker-repair.md` records their delivery and the next
Standard-plus attempt: the normal aggregate tests, schema checks and proxy
smoke passed, but API coverage failed on a separate cleanup-count assertion.
Both original API blockers are resolved; overall tier acceptance remains failed.
This reconciliation preserves all earlier failed/incomplete evidence.

The owner then authorized serializing API coverage to preserve database fixture
isolation. The resulting bound Standard-plus invocation passed **61/61 steps**
with exit 0, including normal tests, API coverage, schema/security and final
post-merge checks. See `api-coverage-scheduling-repair.md` for delivery and
terminal evidence. The workspace repair now has complete required validation.
This does not establish production recovery or authorize publishing; no
production mutation or publishing was performed in that maintenance.
