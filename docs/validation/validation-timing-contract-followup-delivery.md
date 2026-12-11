# Validation timing contract maintenance delivery

## Scope and authority

Owner-directed Failure Gate maintenance under the existing maintenance
exception. The user later authorized correcting the unrelated route-test fixture
that blocked the required full run. No application behavior, live admissions,
ledgers, bindings, historical seals or validation-tier membership changed. The
baseline catalog was rechecked: version 1, zero records. Separate independent
verification was not selected.

## Reproduction and correction

Current `scripts/test-all.sh` records the runner end timestamp before result
publication. The `wallClockMs` evidence and the unchanged 180,000 ms suite
budget therefore cover runner execution only; publication remains supervised
by the original whole-harness deadline and must succeed with valid evidence.

A private copy of the deterministic runtime-contract fixture was altered only
to expect 181,000 ms for the positive 179,000 ms runner case. It reproduced the
reported mismatch at the exact duration assertion: actual `179000`, expected
`181000`. The fixture clock advances through 2,000 ms publication separately,
so the stale expectation conflated runner time with publication overhead. The
production timing boundary was already correct; no production timing change
was warranted.

The owning runtime-contract case now states that distinction explicitly and
adds a failed-runner control. It asserts runner-only `wallClockMs`, retains the
180,000 ms budget, and rejects a real 181,000 ms runner, runner timeout,
nonzero runner outcome, publication failure, missing evidence and invalid
evidence. No budget, evidence rule or failure behavior was weakened.

The full run initially stopped because the Zone Editor route fixture returned
zone data only for `/warehouse-zones`, while the current editor correctly
requests `/warehouse-zones/editor`. The fixture now matches that exact
admin-editor endpoint, without accepting the stale path or changing app code.
All five focused route-workflow cases pass.

## Requirement-to-delivery map

| Requirement | Delivered check and result |
| --- | --- |
| 179,000 ms runner plus 2,000 ms publication passes the unchanged budget | `scripts/test/validation-runtime-contract.test.mjs`, `publication overhead excluded`; runner-only duration asserted as 179,000 ms. Focused contract and full-run contract passed. |
| Real 181,000 ms runner remains non-passing | `real runner overrun rejected`; nonzero outcome asserted and observed. |
| Failure paths remain fail-closed | `runner timeout rejected`, `failed runner rejected`, `publication failure rejected`, `missing evidence rejected`, and `invalid evidence rejected`; nonzero outcomes asserted and observed. |
| Later post-merge and filename checks execute | The successful full standard-plus run passed `post-merge-health-test` with 129 passed, 0 failed, including its pre-commit filename-routing smoke test. A direct post-merge run also passed 129/0. |
| The standard-plus run reaches the later post-merge step | **PASS.** The final full workload passed all 62/62 registered steps; `validation-runtime-contract` passed before `post-merge-health-test`. |

The final owner-directed maintenance run completed every registered standard-
plus step. It used the supported no-plan maintenance path, not a live task
binding or an ordinary task-tier completion claim.

## Maintenance run history

- The first full run passed `validation-runtime-contract` and stopped at
  `failure-gate-package-sync` because the archive had not yet been refreshed
  after the contract edit. The archive was then synchronized and checked.
- The second full run passed the timing contract but stopped at a
  Port Authority same-boot recovery fixture. Its isolated retry passed; that
  retry does not establish pre-existing provenance.
- The earlier final full run passed `validation-runtime-contract`, Port
  Authority, archive synchronization, Failure Gate and protected-map
  authorization checks, but the mockup-sandbox package failed two
  `ZoneEditorRouteWorkflow.test.tsx` setup assertions: zero zone rectangles
  were rendered where one was expected. An isolated retry reproduced both.
- The cause was a stale test URL: its mock handled `/warehouse-zones`, but the
  editor fetches `/warehouse-zones/editor`. Updating the mock to handle only
  the exact editor endpoint made all five focused route-workflow tests pass.
- A direct post-merge run completed with 129 passed, 0 failed, including the
  filename regression runner.
- The final `pnpm run test-standard-plus` maintenance run exited 0 and passed
  **62/62** registered steps. It waited 620.1 seconds for the shared lock,
  then completed 1,865.7 seconds of tier work with 834.3 seconds of budget
  remaining. `validation-runtime-contract` passed in 209.9 seconds,
  `test` passed in 212.0 seconds, and `post-merge-health-test` passed in
  447.9 seconds with 129 passed, 0 failed. No later checks were skipped.
- This maintenance run was not task-bound and is not a PASS for Task #2516 or
  any ordinary live task binding.

## Tested source

SHA-256:

- `scripts/test/validation-runtime-contract.test.mjs`:
  `e9a09d675a167d749b5cc045bc86f5ca2e7d413b7ebf47733586ea2d34044474`
- `scripts/test-all.sh`:
  `2ffb297606da325bca76308301a0efdd76e83c74235e35ac4666a91b891f43cb`
- `scripts/test-timeout-report.mjs`:
  `41679562636069c168e8097f639627bcaf54e819d58d2fd77b3daee98dfc4484`
- `scripts/validation-steps.mjs`:
  `6ea2dadafb06f5807bb2cf99087ef6d932062c2fd283b6a7b9568f6452987ba3`
- `scripts/test-post-merge.sh`:
  `2c4059403688a8bf2d2665cc2d391db29f9f76c8dd10722dd3afceaec943efdc`
- `scripts/test-pre-commit.sh`:
  `7e8d2b7f789b37c085b71f11b062438d6227a9e2a62a75e7cd3e7537664f7dd6`
- `artifacts/mockup-sandbox/src/__tests__/ZoneEditorRouteWorkflow.test.tsx`:
  `fd849709268131326c52618fa3c9de378240da020680698b3440da572110e179`

The runtime-contract test and synchronized `artifacts/failure-gate-skill.zip`
are included in the task change. The mock route correction is a fixture-only
test change. Focused route tests and the full standard-plus maintenance run
cover the resulting source. The full run is not an ordinary task-tier PASS.

## Owner-selected package synchronization repair

The owner supplied the `observed-long-runs` ZIP as the correct latest source.
Its archive SHA-256 is
`75b289593871efffa150023d087973f9a6f43d1fe631cfc9066b9d7493ed92ce`.
All seven uploaded package files already matched the canonical package exactly;
the manifest's individual file hashes and normative fingerprint were verified.
No skill replacement, pin change or historical record migration was necessary.

The later completion run failed `failure-gate-package-sync` because its
distribution contained stale `scripts/test/validation-runtime-contract.test.mjs`
bytes, not because the installed skill differed from the selected ZIP.
The same failure reproduced with the read-only publisher check.

After explicit `node scripts/publish-failure-gate.mjs --sync`, the independent
`--check` invocation exited zero and verified all 117 required entries.
All seven canonical and distributed skill-package files, plus the distribution's
root `SKILL.md`, were also compared byte-for-byte against the uploaded ZIP and
matched. The only runtime deliverable changed by this repair is the generated
distribution archive. No budgets, membership, failure checks, live bindings or
historical seals changed.

This closes the observed package-freshness failure only; the prior completion
run's timeouts remain incomplete evidence, not passing results.
