# Admin header mounted-layout coverage

## Scope and admission

Pure test/harness work; no production screen, layout, navigation, authentication,
or status behavior changed. Separate read-only verification was not selected.

Execution used admitted local plan `3090a50a-76f2-446d-bfb1-2d8164ac2e42`,
revision 1, bound to `test-standard`. Admission checked the selected Failure Gate
runtime `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`
and Regression Guard
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The inspected baseline catalog was valid and empty; no failures were ignored.

## Findings and delivery

The reported missing-node failure did not reproduce in the initial focused run:
all 31 cases passed. The current checkout already imports the same mapped health
mock instance as the screen. This observation does not establish the provenance
or cause of the earlier failure.

The test-only selector cleanup replaces manual first-match header lookups with
Testing Library's `getByTestId`. Missing and duplicate mounted IDs now produce
named query errors instead of an undefined first result. It is not a claimed
repair for an independently reproduced product defect.

| Requirement | Actual delivery and evidence | Disposition |
| --- | --- | --- |
| R1: Find the mounted header/status/provider nodes | Shared unique-ID query helper in `artifacts/parts-id/__tests__/adminNavRows.test.tsx`, used by responsive and native cases | Delivered |
| R2: Preserve layout and accessible controls | All viewport cases, bounded-column assertions, provider wrapping, native sizing, API status, restart/back controls, section reentry, and negative style control retained | Delivered |
| R3: Keep product behavior unchanged | Only the owning test file was edited, apart from this handoff | Delivered |
| R4: Focused suite and required standard validation | Focused suite: 1 suite, 31 passed after cleanup. Required standard run interrupted before completion | Blocked; not PASS |

## Observed validation

The focused run used the package test wrapper with
`--runTestsByPath __tests__/adminNavRows.test.tsx`, under the existing validation
and shared-test-results resource wrappers, after checking the exact admitted
identity/revision. It reported **1 suite passed, 31 tests passed**.

Completion selection returned only `test-standard`; its completion transport was
prepared and the registered command was started once.

- Registered run: `7KwQeVpucDLw_lH28VbMH` — `TIMED_OUT` after the service's
  600-poll observation limit.
- Observed command: `71a19001-6acd-404c-bebd-11bc4b91d33a` — subsequently
  reported `FAILED` because its worker exited without a terminal tier result.
- Bound attempt: `70611b9a-a2c4-465b-8174-a493040f10de` — no terminal result.
- Last recorded step: `port-authority-contract`; its log ends during successful
  fixture output, not with a reported failing test assertion.

The underlying workload outcome is **INCOMPLETE**, not a test PASS or an
established product failure. No claim is made about sibling suites that this
run never reached.

The current-boot validation lease remained recorded as running with no reaped
proof, although its recorded processes were absent. No lease was deleted,
cleanup proof fabricated, competing run started, or validation tier changed.
The next full run requires supported positive cleanup/recovery of that
interrupted lease first.

## Owner-directed administrative closure

**completionMode: owner_direction**

The owner instructed: “mark completed without validation”. The task is closed
administratively at that direction, without another validation run. This is not
a successful standard-tier result. The focused suite's 31 passing tests remain
the observed scoped evidence; the interrupted standard run remains INCOMPLETE.
No validation lock or historical result was changed by this closure.
