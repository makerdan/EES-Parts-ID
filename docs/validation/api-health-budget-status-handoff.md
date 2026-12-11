# API health budget status delivery

## Owner-directed administrative closure

The owner explicitly instructed: **"mark completed without validation"**.
`completionMode: owner_direction`.

Close the native task administratively without another validation run. This
instruction does not convert any failed or skipped check into PASS. The latest
observed `test-standard` result remains failed at `public-repository-boundary`,
with the same failure reproduced by its diagnostic. The subsequently reported
merge of the history-scan repair has not been validated in this task.

The health enum, generated contracts and focused regressions are delivered,
with their earlier passing evidence retained below. The calibration save-retry
fixture was neither changed nor revalidated here. No further validation,
deployment or independent review was performed for this closure.

## Latest continuation: blocked by incomplete history scan

The owner requested continuation of the original plan after authorizing the
managed stop of `test-fast`. Its recorded owner and worker PIDs were absent.
The supported exact-lease recovery returned `status: recovered`,
`workerCleanupConfirmed: true`, `validationPass: false`; original evidence was
quarantined at `.local/lock-recovery/2026-12-07T01-35-57.006Z/recovery.json`.
No lease or original proof was manually deleted or rewritten.

Revision-3 admission passed. A retry against the older failed attempt was
rejected because its original cleanup proof was unavailable; no workload ran
under that retry and it was not treated as evidence.

A fresh full `test-standard` attempt,
`0bf86595-4545-4244-b8b6-e17c5e8cdd52`, acquired the lock and ran for 269.7
seconds within its 1,800-second execution budget. It passed the first 22 steps,
then failed `public-repository-boundary`:

> Public repository history content scan is incomplete: historical blob scan exceeded its bounded content budget.

The supported exact-step diagnostic,
`84441017-347d-4454-b7a0-9a6c1c3fa742`, reproduced the same failure.
This is an incomplete scan, not a clean-history result, and is not waived.
The run stopped before type/lint, codegen/spec tests, API tests and the
calibration workflow test; earlier passing evidence remains historical only.
No source, scanner budget, baseline or validation policy was changed.

**Current outcome:** required standard validation failed; task remains
incomplete. Resolve the history-scan blocker through its separately authorized
repair scope, then rerun the admitted standard workload. The calibration
save-retry test has not been rerun or repaired in this continuation.

## Scope and governing context

Repair the health response contract only: passive `budget_limited` diagnostics
must not turn healthy readiness into a database outage. Classification:
compatibility/contracts and reliability. No provider probes, budgets, auth,
database schema, startup policy or runtime restart changes.

Admitted local plan: `.local/tasks/0eaa2992-e3fa-4961-b9f1-65511010c84e.md`,
identity `0eaa2992-e3fa-4961-b9f1-65511010c84e`, current revision 3.
Revision 1 covered the health fix; revisions 2–3 recorded and clarified the
owner-authorized preview-configuration addition before editing that configuration.
Failure Gate: `a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93`.
Regression Guard: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The draft's historical Failure Gate reference was reconciled to the selected
current package before provisioning; no sealed revision was changed.

Preflight: baseline version 1 contained no records. No active validation
processes or retained resource leases were found. Provisioning and the
context-bound read-only check passed. Standard is adequate: this is a response
enum correction, not a schema, auth, concurrency or provider-behavior change.
`scripts/validation-steps.mjs` standard includes codegen consistency, spec
checks, type/lint and both owning test suites.

## Requirement map

| Label | Expected outcome | Planned and actual guard | Negative control | Result |
| --- | --- | --- | --- | --- |
| R1 | Budget-limited providers do not falsify healthy readiness | `artifacts/api-server/__tests__/healthReadiness.integration.test.ts`: parameterized GET `/api/healthz` asserts 200, `status: ok`, exact provider state and valid generated response for all five states | Isolated `HealthCheckResponse.extend` restores only the old enum; same mixed payload must fail specifically at `bots.deferred` | Focused and full API runs passed |
| R2 | Spec and generated contract preserve existing states and reject unknown states | `lib/api-spec/src/__tests__/health-status.test.ts` asserts the exact enum and readiness reference; API test parses the mixed payload and rejects `unknown`; locked regeneration supplies server/client types | Old-enum rejection above | Spec test, codegen consistency, generated-contract assertions passed |
| R3 | Real database/schema failures still fail readiness | API suite asserts unchanged 503 details for failed DB, missing schema and thrown schema probe with budget-limited summary stubbed; existing startup and timeout cases retained | Failure fixtures exercise actual route branches without external calls | Focused and full API runs passed |
| R4 | Preview ports match the existing registered development transport | Existing `scripts/test/replit-config-contract.test.mjs` checks the exact seven-mapping inventory and Expo localhost option | Existing fixtures reject missing, obsolete, extra, wrongly mapped or incorrectly exposed ports | Passed in both subsequent revision-3 standard attempts |

## Delivery and evidence

Source: `lib/api-spec/openapi.yaml`, `HealthStatus.bots` enum only.
Generated files are produced by the existing locked
`pnpm --filter @workspace/api-spec run codegen` route, never edited manually.
Runtime health route and provider code remain unchanged.

Validation: admitted `test-standard`, through the single completion transport
and registered validation command. Focused API checks use the supported
`task-admission.mjs focused` entry point with all returned context variables.
Focused command: `node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- --runTestsByPath __tests__/healthReadiness.integration.test.ts`.
Result: one suite, 19 tests passed, including old-enum rejection. Locked codegen
and its library typecheck passed. Generated changes are limited to:

- `lib/api-client-react/src/generated/api.schemas.ts`
- `lib/api-zod/src/generated/api.ts`
- `lib/api-zod/src/generated/types/healthStatusBots.ts`

## Historical validation outcome: BLOCKED before owner-authorized repair

Registered validation run `KMjXw_wEVYyErEUhuv3iD` returned **FAILED**.
Observer `894d1acd-2506-408c-bc5b-df7d2e87102d` and admitted full attempt
`79d823d6-c06e-4b33-823b-53d8f1c8cc78` terminated at
`replit-config-contract`. The failure was:

> Parts ID preview requires exactly one local 19000 / public 5000 exposure;
> exposeLocalhost may only be true when supplied.

The current `.replit` has no configured port exposures. Neither `.replit`,
`scripts/test/replit-config-contract.test.mjs` nor its port-contract dependency
was modified by this task; the mismatch is present in the checked-in inputs.
This is a configuration prerequisite unrelated to the changed health enum,
not an ignored baseline or a passing tier.

[SELF-CLASSIFIED PRE-EXISTING] replit-config-contract — evidence: the unchanged
checked-in configuration has no ports, and the unchanged static assertion
requires local 19000/public 5000; the health spec is not an input to that assertion.

Supported diagnostic retry of that exact recorded step also failed identically:
attempt `c023a920-3388-498d-92b3-58d299bd8c03`, observation failed,
completion-ineligible. Original failure and cleanup evidence were retained.
No second broad run was started and no configuration or validation tooling
was repaired.

The standard tier stopped before type/lint, codegen-check, spec-check-tests
and the broad test workload. The new spec test therefore remains unexecuted;
the focused API suite, old-enum negative control and codegen library typecheck
passed as reported above. The task is not complete. Correcting the preview
configuration requires separately authorized work because it is outside scope.
After that prerequisite is resolved, use the supported admitted continuation
route, preserving this plan and failed attempt; do not claim a diagnostic PASS
as full validation.

Separate independent review: not selected. No deployment or production access.

## Owner-authorized preview repair

The owner selected **Fix preview configuration** after the blocker was reported.
The same local identity was amended through the supported route and passed its
revision-3 context check before the configuration change. The complete existing
configuration test requires seven port mappings, not only its first Expo assertion.
The clarified amendment restores that exact inventory without changing any test,
workload, runner, provider or application behavior.

The validated full-document replacement added only these registered local/public
port pairs to `.replit`: 3001/4200, 8080/8080, 8081/80, 8083/3003, 19000/5000,
22660/3000 and 22661/3002. Only Expo 19000/5000 has `exposeLocalhost=true`.
All other configuration was preserved. The affected Expo workflow was restarted
once; logs show Metro listening on the expected local 19000 port. A screenshot
rendered the Parts ID startup screen without browser errors. Signed-in UI was not
changed or verified.

Changing configuration and sealed revision invalidates checkpoint reuse. A fresh
full admitted standard workload is required, not a resume of the failed revision.
The old failure remains historical and is not promoted to PASS.

The first revision-3 full run (`J5HHfgxmZiYPr2FHlOXaJ`, observer
`a7aecf9f-e9e0-4ed9-9f57-0f6334cd1f47`, attempt
`ec8563f3-7f56-46bd-b5d6-01eb00603743`) passed
`replit-config-contract`, including its invalid-mapping controls, then failed
`tsc` on a task-owned test import: API-server does not declare a direct Zod
dependency. The negative control was corrected to derive the old enum from the
generated response's value schema and apply it to the isolated fixture; no
dependency, package metadata or lockfile change was needed. The same payload
still must fail specifically at `bots.deferred`.

Supported exact-step diagnostic `3da33492-57be-4842-89a9-8b3ed498697f`
observed **tsc PASS** after that correction. Its intentional nonzero diagnostic
completion status is not a product failure or full-tier PASS. Since test source
changed, a fresh full standard run is needed, with no checkpoint reuse.

## Historical outcome: BLOCKED by interrupted validation ownership

After correcting the negative-control import, the context-bound focused API
suite passed again: one suite, 19 tests, including the old-enum rejection.
The next complete standard attempt was
`f0f87b4d-fcca-4a96-a902-6c21303ec7cf` under revision 3, observed as
`b8504e9c-8495-4a78-b829-b7b215a3b494` through registered run
`DaOgGvjPTFBVw2CtXnZF-`.

That attempt passed the preview configuration assertion, repository typechecks,
API-spec typecheck, lint, browser bundle checks and subsequent checks up to
`port-authority-contract`. The validation service exhausted its 600-poll
observation allowance after about ten minutes and requested a stop. It returned
**TIMED_OUT**, not PASSED. The observer subsequently confirmed that its worker
disappeared without a terminal tier result, with `port-authority-contract` the
last dispatched step. Individual passing fixture lines are not a completed step.
Codegen consistency, spec-check-tests and broad test steps were not reached.

Read-only ownership inspection found the retained
`.local/serial-validation.lock` and its exact owned worker state in the current
boot, still marked `phase: running`, `code: null`, without a terminal/reaped
proof. No relevant process appeared in the process listing, but absence alone
does not prove descendant cleanup. The validation waiter record was retained.
No lock, ownership record or historical evidence was deleted or rewritten.
No successor workload or recovery was attempted without that required proof.

The preview repair is delivered and its contract is observed passing.
The health fix and all 19 focused API tests pass; the full standard tier is
**not complete**. The remaining blocker is validation supervision/cleanup,
not the preview configuration. Resolving that requires separate authorization
for validation-runner/recovery work or a supported environment transition that
preserves ownership records and establishes safe subsequent execution.

## Owner-requested rerun: terminal FAIL

The owner requested **Run again**. On reinspection the workspace boot had
changed. The exact retained lease still belonged to the prior boot and its
recorded owner and worker PIDs were absent. Under the standing prior-boot
recovery authorization, the supported guarded `--owner-recover` route archived
the lease and complete retained evidence. It returned `status: recovered`,
`workerCleanupConfirmed: true`, `validationPass: false`. The private receipt is
`.local/lock-recovery/2026-12-05T21-22-40.987Z/recovery.json`. No lock or proof
was manually deleted; no gate or runner code was changed.

The admitted revision-3 standard command was then launched using the documented
tracked-background alternative:

`node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"`

Tracked job `Iq46HZW2`, full attempt
`e122eabf-5deb-4ab3-a499-de751728d963`, terminated normally with exit 1.
Its log is `/tmp/replit-background-tasks/d900ab28-d1a6-4abd-9aa1-2eea8cc9e03b.log`;
immutable task/step/cleanup records are under
`.local/validation-attempts/e122eabf-5deb-4ab3-a499-de751728d963/`.
Queue time was 723.2 seconds and execution was 1426.7 seconds, within the
unchanged 1800-second post-lock budget. No checkpoints were reused.
The earlier registered-service timeout remains a timeout, not a success.

All checks before the composite `test` step passed, including runtime/port
safety, `.replit` contract, typechecks, lint, codegen consistency, spec tests,
Failure Gate contract and protected-map authorization. In `test`:

- API-server: 135 executed test files, 2053 executed assertions, passed
  (two pre-existing pending assertions were not counted as executed).
- Mockup sandbox: 21 test files, 292 assertions, passed.
- Parts ID: one failed test, 2656 passed assertions and ten skipped.
- The new health spec test and health readiness API suite both passed.
- `serve-proxy-smoke` was skipped by fail-fast, so full-tier PASS is not claimed.

The single failure was
`artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx`:
`native map calibration workflow loads anchors, drafts/reviews, retries a failed save, confirms, then clears one slot`.
Its assertion after retrying Confirm & Apply could not find **Anchors active**.
The supported exact-file/exact-name diagnostic retry
`0d81d938-fe93-403c-833f-6583a14693d7` reproduced the same assertion failure,
executing exactly that one test. This is not intermittent evidence.

[SELF-CLASSIFIED PRE-EXISTING] adminMapCalibrationWorkflow.test.tsx, saved-anchor
retry assertion — evidence: the task diff changes only the health contract,
health tests, preview mapping and handoff/memory; the calibration test, screen,
hook and fixtures are unchanged. Its API base is mocked to `http://api.test/api`
and its stateful request fixture handles anchor operations; it does not call
the health route or depend on preview-port exposure. This supports an unrelated
existing calibration failure, not a baseline waiver or overall validation PASS.

**Task status: not complete.** The health repair and approved preview repair are
delivered with passing owning tests. The required standard workload failed on
the reproducible separate calibration test. That failure must be resolved through
its own authorized scope before the task can obtain a full standard PASS.
No calibration source, test expectation, baseline, tier or validation rule was
changed to bypass it. The run released its validation resource normally.
