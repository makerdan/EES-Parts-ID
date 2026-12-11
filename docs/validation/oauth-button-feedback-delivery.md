# OAuth button feedback delivery handoff

## Context

- Native task: 2319, “Isolate OAuth button feedback.”
- Local admission: `689a48d3-6c95-48d4-bd74-a9eb25027275`, revision 1.
- Pre-implementation admission and declaration checks passed before source edits.
- Classification: correction to existing user-visible feedback and shared
  asynchronous state; normal Regression Guard coverage applies.
- Scope delivered: provider-owned spinner, opacity and busy accessibility
  feedback, with both buttons disabled for the duration of any OAuth attempt.
  Existing web redirect, native SSO, error/toast, routing and Android visibility
  behavior remain unchanged.
- Tested source snapshot: base commit
  `a047d59be49da6593ff181fbfb8d707a3f061981` plus the two-file source diff with
  SHA-256 `831cdfadf53808d2433347b45540dce2b16ffe392bd1283b5a066654cee17d39`.
- Separate read-only verification: not selected.

## Requirement map

| Label | Planned recurrence | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|
| R1 | Either provider incorrectly animates or reports busy on both buttons. | `artifacts/parts-id/__tests__/oauthButtonsResilience.test.tsx`, “shows only … as active while preventing a second provider launch”: Google and Apple each tested in sign-in and sign-up modes. Assertions check the selected spinner test ID, opacity, busy state, label and icon; the other button retains its idle content and appearance. | Delivered and passed in the assigned standard run. |
| R2 | Separating visual feedback accidentally enables overlapping sign-ins. | The same four provider/mode cases assert both buttons are disabled while pending, only the selected one is busy, and pressing the other button does not launch another native flow. The component also uses a synchronous active-provider ref as the overlap guard. | Delivered and passed in the assigned standard run. |
| R3 | Completion, cancellation, failure, timeout or stale settlement leaves incorrect feedback or blocks retry. | The suite covers success, cancellation and rejection for both providers; timeout and retry for both providers; and the timed-out Google-to-Apple retry where late Google settlement must not clear Apple feedback. Each terminal case asserts idle reset and retry. | Delivered and passed in the assigned standard run. |

Additional scope checks: the existing web redirect destination cases pass for
both providers and modes, and a test confirms Apple remains hidden on Android.
No live Google or Apple account/provider verification was performed; it was
explicitly outside this task.

## Validation evidence

- Assigned tier: `test-standard` only.
- Supported invocation:
  `TASK_PLAN_FILE=.local/tasks/689a48d3-6c95-48d4-bd74-a9eb25027275.md TASK_LOCAL_ID=689a48d3-6c95-48d4-bd74-a9eb25027275 TASK_PLAN_REVISION=1 node scripts/run-locked-tier.mjs .local/tasks/689a48d3-6c95-48d4-bd74-a9eb25027275.md`
- Final terminal result: **PASSED, 57/57 steps**, including typecheck, lint and
  the full test workload. The root suite report says all suites passed within
  budget; Parts ID passed 201/201 suites and 2,531/2,531 tests.
- Parts ID run ID: `test-all-59076.2Fzdgr`. The OAuth resilience file passed all
  19 cases, including 15 provider-feedback/recovery cases plus the existing web
  redirect cases.
- The first standard attempt stopped at `tsc` because the new test used an
  unsupported `TestInstance.findAll` method; no application test step ran in
  that attempt. The test was corrected to query explicit spinner test IDs, and
  the final standard run above passed. This was an implementation issue, not a
  pre-existing baseline failure.
- Remaining gaps: no live provider account or screen-reader/device session was
  tested. The component suite verifies accessibility state props and is the
  approved regression boundary for this change.

## Subsequent completion-check blocker

After the passing scoped run, the workspace advanced to
`11bfbd4e5a9e1b441cc452a0ed9652e1bc9b2eee`. Its completion check ran all four
registered tiers although this plan binds only `test-standard`; it did not mark
the task complete.

- The later `test-standard` command stopped at
  `parts-id-dependency-contract`: `artifacts/api-server/package.json` no longer
  declares TypeScript `~5.9.2`, which that existing contract explicitly
  requires. This file was changed by an unrelated preceding merge, not by this
  task. The full failure is in
  `.local/state/workflow-logs/T1X2qybDJTvlZP3W5Bh6G/validation.shell.exec.1`
  and `validation-runs/e0e15ba3-8b68-4b12-813a-e62df5259cc5.log`.
- The unbound `test-standard-plus` and `test-heavy` runs stopped at the same
  API-server dependency contract. The unbound `test-fast` run failed its
  validation-runtime fixture because its child output contained only the
  serialization-lock startup line rather than the expected complete
  `FAILED parts-id` report.
- No API-server dependency or validation-contract changes were made; they are
  outside the approved OAuth scope and would require separate resolution.
  The task's admitted standard run passed on the source snapshot recorded above.
  The later completion-check failures remain unresolved on the advanced
  workspace revision.
