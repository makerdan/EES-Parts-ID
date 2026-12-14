# Static checker corrections

## Admission and scope

Native task 2412 was admitted as local identity
`5e0abc91-899b-4fa7-808d-84b294b04252`, revision 1, tier `fast`.
Preflight passed before implementation. The baseline catalog was readable,
version 1, with no records. No failures are ignored.
Separate read-only verification was not selected.

The approved scope remains necessary and proportionate: repair the existing
checkers and extend their existing FAST contract, without adding a new scanner.
The stale validation lease was quarantined through the standing owner recovery
route after proving a different recorded boot and absent owner/worker PIDs.
Recovery is not validation success.

## Environment-leak decision

Removed the unregistered `scripts/check-env-leak.sh`. Both application Jest
configurations select the Node test environment. Jest creates a new process
object and copied `process.env` per test environment (`jest-util`'s
`createProcessObject` / `createProcessEnv`), even when files reuse one worker.
The registered STANDARD `test` step runs these suites. No separate registered
environment-leak scanner was found; the existing test runner supplies isolation
rather than checking for cleanup. The removed grep script incorrectly claimed
module-scope assignments leak between those test files and could neither prove
cleanup nor preserve pre-existing values.

The existing FAST `static-validation-boundaries` step now also runs two tiny
disposable test files with each application's installed Jest runner, using one
worker and the configured Node environment. Each file makes an unrestored
no-space assignment and contains only commented-out deletes. Each asserts that
the other file's variable is absent and its own value remains present. The
contract requires both suites and both assertions to pass, guarding the actual
isolation on which this removal relies. No tier membership or parity inventory
changes are needed: the existing step owns these fixtures.

This does not promise isolation between tests within one file, restore
environment changes in external processes, or cover aliased environment access.

## Requirement-to-delivery map

All cases are in `scripts/test/static-validation-boundaries.test.mjs`.

| Requirement | Delivered guard and assertion | Disposition |
| --- | --- | --- |
| F-009 optional dependencies | Real manifests: optional server-only dependency produces the exact forbidden client-to-server chain; benign shared package produces no forbidden path | Delivered |
| F-010 workspace aliases | Scoped and unscoped aliases, optional alias and transitive alias produce chains to real target names; plain workspace ranges and link/file edges remain covered | Delivered |
| F-012 runtime upper bound | Spawn actual checker with exact active runtime; same-major full upper bound succeeds, equality and out-of-range bounds fail; explicit 24.13.0/24.14.0 fixtures distinguish range errors from active-runtime mismatch | Delivered |
| F-011/F-016 unused env checker | Removed with runner-isolation evidence and disposable two-file controls described above | Delivered |

## Validation evidence

The terminal registered `test-fast` run cited at native task completion is the
authoritative bound-tier result; targeted diagnostics are not tier PASS evidence.
The first attempt stopped at an unrelated prior-boot shared-results lock. The
supported recovery quarantined that exact lease, and the blocked parity check
then passed its bounded diagnostic retry. Resume rejected changed inputs, so a
fresh full run was required rather than reusing stale results.

The next full run passed runtime, lint, typecheck and browser-bundle checks but
found that the new isolation fixture incorrectly read the API's multi-project
Jest configuration as a single project. The fixture now checks each configured
project; its bounded diagnostic retry passed, including all reachability,
runtime-range, environment-isolation and existing static-boundary cases.
A fresh full tier is required for the corrected test source.

### Final outcome

**Local gate: PASS.** The supported bound runner
`node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` completed attempt
`b0c075cc-8769-416e-b1d3-0ad7b7bca73f`: **45/45 FAST steps passed**, exit 0,
615.8 seconds of execution within the unchanged 900-second budget.
This includes the corrected static-boundary fixtures, real runtime check,
lint/reachability, typecheck, browser bundling, and all remaining FAST checks.
No checks were filtered or skipped.

The registered service run `dwZ3qBq0U4BEXtFbIjDtY` was **STOPPED** at its
600-poll/ten-minute observation limit, not passed. The task-locked background
transport above reran the same complete tier and retained terminal evidence;
it does not rewrite that service result. Its log is
`/tmp/replit-background-tasks/5d5e7569-30d6-45a5-9a07-2deae21bf381.log`,
with durable attempt records in the local validation state. Native completion
should reuse this result rather than dispatch another broad validation.

All four requirement-map rows were executed successfully in that final attempt.
Implementation and regression coverage are delivered; native task status is
reported separately by the completion callback. Two test-only follow-ups were
proposed for incomplete CLI inventory and malformed runtime declarations; no
current-scope requirements were deferred.
