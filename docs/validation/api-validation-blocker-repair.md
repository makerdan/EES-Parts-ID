# API validation blocker repair

## Authorized scope and preflight

The owner authorized addressing both API failures observed after the recovery
fixture repair. The history-preserving identity plan was amended through the
supported route to revision 2, retaining its identity and Standard-plus binding.
Gate checker maintenance uses the owner's separate maintenance authorization;
it does not create a new gate task or change workload membership.

Current implementation comparison:

- **Retain** bounded auth diagnostics: raw error messages may contain private
  data. The bootstrap-admin integration assertion was stale, not the logger.
- **Retain** result identity, exact count validation, executed-test counting,
  strict executed timing checks and phase merging.
- **Simplify** the duration assumption: installed Jest initializes test duration
  to null and carries it into assertion results when the test body never runs.
  Rejecting that representation prevents valid skipped-test phase evidence from
  being merged. No skip becomes an executed test.
- No application runtime, canonical skill, baseline, historical record,
  activation policy or validation workload changes are required. This is
  compatible with Unified Light.

The previous phase scratch output was unavailable in this session. The observed
old error identifies invalid duration metadata but not its particular assertion.
The compatibility defect is established by the installed Jest source and the
negative control below; the full rerun checks the actual phase path.

## Requirement-to-delivery map

| Requirement | Delivery and detecting check |
| --- | --- |
| Keep admin fallback access and safe logging | `artifacts/api-server/src/__tests__/bootstrapAdminClerkFetchFailed.test.ts` still requires HTTP 200 and `isAdmin: true`; now requires `errorName: "Error"` and the write-failure diagnostic, rejects raw err/error/message/stack fields on captured calls, and rejects the injected database message in serialized logs. No logger implementation changed. |
| Accept genuine unexecuted timing metadata without inventing execution | `scripts/test-result-artifact.mjs` permits `duration: null` only for pending/skipped/todo. `scripts/test/api-suite-floor-contract.test.mjs` checks all three states individually and after merging with an executed result: zero executed before merging, exactly one afterward, with one pending assertion preserved. |
| Keep invalid evidence rejected | The same contract rejects null for passed/failed and rejects negative, nonfinite and string durations across all recognized states. Existing exact status/count checks remain unchanged. |

## Observed checks

- Negative control: the new contract failed against the original checker with
  `pending may have no duration`.
- After the checker change, the serialized API suite-floor contract passed,
  including its existing wrapper, floor and phase contracts.
- Admitted focused API run, revision 2: exactly **1 suite / 4 tests passed**,
  including the corrected privacy-safe bootstrap-admin fallback assertion.
- The bound Standard-plus rerun completed in **544.5 seconds**, exit **1**.
  The repaired API suite-floor and validation-runtime contracts passed, as did
  the 48-check recovery contract. The normal aggregate `test` step passed:
  API **2,020 executed assertions with one pending**, Parts ID **2,489 executed
  assertions**, and Canvas **291 executed assertions**. Result identities and
  budgets were accepted; the skipped API assertion no longer blocked merging.
- The rerun also passed typecheck, lint, browser bundle, codegen, proxy smoke,
  schema-check and verify-fts. It then failed at `api-server-coverage`, not at
  either repaired boundary:
  `__tests__/adminTestUserCleanup.integration.test.ts`, case
  `Jest admin cleanup deletes only the exact current invocation and is idempotent`,
  line 268: expected `preview.wouldDelete` **1**, received **2**.
  Coverage-run totals: **133 passed suites, one failed suite, one skipped suite;
  2,019 passed tests, one failed test, one skipped test**.
- That cleanup case passed earlier in the normal API phase and failed in the
  later coverage phase. The underlying cause and pre-existing provenance have
  not been established. No retry, baseline exemption or unrelated repair was
  performed. `security-audit` and `post-merge-health-test` were skipped by
  fail-fast and remain unverified.

## Current acceptance

Both authorized API blocker repairs are delivered and verified through their
owning checks and the normal aggregate path. **Overall Standard-plus acceptance
remains failed**, pending disposition of the separate cleanup coverage failure.
The run log is
`/tmp/replit-background-tasks/93a384ad-ca61-4a73-a8bb-cc494e1bf2d0.log`
(temporary evidence; this document retains the durable outcome).

No publishing or production writes were performed for this repair. No
independent review was selected. Earlier failed and incomplete runs remain
historical evidence.

## Subsequent resolution

After owner-authorized investigation and scheduling repair, the next bound
Standard-plus run passed **61/61 steps**, including API coverage, security and
post-merge checks. See `api-coverage-scheduling-repair.md` for the repair,
negative control and terminal evidence. Overall workspace validation is now
complete; production recovery remains a separate unverified outcome.
