# Zone Editor routed workflow repair

## Execution context

- Native assignment: Task #2519, Repair Zone Editor Workflow Tests.
- Execution location: assigned isolated workspace; no deployment or production data changes.
- Admission: `a4d7f5de-826a-4686-aea9-358baa05613e`, revision 1.
- Plan: `.local/tasks/a4d7f5de-826a-4686-aea9-358baa05613e.md`.
- Plan SHA-256: `098b3688c250eeb55138956b2d86deeef27f53abed008164af2aa69cb335b179`.
- Failure Gate contract: `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`.
- Regression Guard contract: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Workload SHA-256: `6ea2dadafb06f5807bb2cf99087ef6d932062c2fd283b6a7b9568f6452987ba3`.
- Classification: test-harness compatibility/reliability repair, normal guard declaration.
- Baseline rechecked before admission: version 1, zero records.
- Provision and context-preserving `check` both passed. No amendments or production edits.
- Separate read-only verification: not selected.

## Ownership and diagnosis

Task #2516, Run Standard-Plus and Repair Failures, was inspected through the native
task interface and was already merged. The current source already contains the
endpoint correction documented in `validation-timing-contract-followup-delivery.md`.
That delivery records two reproduced setup failures, then five passing route tests
after changing the mock listing from `/warehouse-zones` to `/warehouse-zones/editor`.
This assignment reuses that delivered correction rather than duplicating it or
claiming a new reproduction of the old source.

The current editor's `fetchZones` calls the protected editor listing and consumes
`{ zones }`. The former mock rejected that request; the component caught the error
without populating zones, leaving the shared rectangle selector empty. The selector
still matches the real blue zone rectangles in the current calibrated overlay.
The fixture's admin response, SVG response, identity placement and zone geometry
agree with the current real route and component contracts.

The editor also reads anchors and alignment. The fixture now supplies explicit
empty anchors and identity alignment instead of silently exercising their error
fallbacks. No component or authentication behavior was changed.

## Requirement-to-delivery map

All cases below are in
`artifacts/mockup-sandbox/src/__tests__/ZoneEditorRouteWorkflow.test.tsx`.

| Label | Required outcome | Actual detecting assertion |
| --- | --- | --- |
| R1 | Deterministic routed fixture exposes initial floor plan and selectable zone | Shared readiness asserts no unexpected requests, a GET to the exact `/editor` listing, no old public listing, the actual floor-plan marker, exactly one blue rectangle, and that rectangle inside the real calibrated layer. Restoring the old fixture matcher records the unexpected `/editor` call and fails before the less-specific overlay count. |
| R2 | Geometry and metadata persist through reload | Existing admin case drives selection, a (+50,+50) drag and relabeling; checks both PATCH bodies, exactly two mutations, stored geometry/metadata, a distinct SVG after remount, rectangle x/y and the reopened label value. No assertions removed or relaxed. |
| R3 | Rejected save never reports success | Existing rejection case asserts unsaved, failed/retry and not-saved statuses, retained server label and visible Retry. Added exactly one mutation and its metadata body assertion proves the rejection journey actually submitted the intended edit. |
| R4 | Protection and stale-session coverage survive cleanup | Existing non-admin, older-session floor-plan and unmount-abort cases remain intact. Fetch is installed with `stubGlobal` and restored after cleanup between every case. |

## Validation selection and applicability

Assigned tier: **standard**, registered command **test-standard**:
`pnpm run test-standard:observed`.
The workload's composite `test` step runs the mockup-sandbox Vitest project as part
of `pnpm test`; static, contract and codegen checks are also included.
No supported focused Canvas adapter exists in task admission, so no direct Vitest
invocation or unsupported filtered retry was used.

Tested test-file SHA-256:
`b43a8c31845f8169f87b7ea3c438d7a368306a435441054a977da2be7fdd298d`.
Base HEAD: `e5c04e02`; the diff is limited to this test and this delivery record.
No sleeps, timeout increases, skipped cases or success-only component mocks added.

Historical attempts without terminal records were inspected before dispatch:
`0802b227-53d8-4ce0-8b09-80ed198eb681`,
`c8db9b08-0f2e-4524-8664-f7f97afaba52`,
`fcaefb5d-6bff-4f72-a789-88fb57dd0024`, and
`fe99c289-16c9-4011-81cb-1e81ff1809ea`.
Their recorded owners are absent; they are interrupted, not live runs or PASS
evidence. Their last retained result filenames are respectively `result-40.json`,
none, `result-13.json`, and `result-53.json`. No records or locks were removed,
and no historical result is reused.

## Terminal outcome

**INCOMPLETE — validation execution interrupted.** The single selected registered
`test-standard` run was started through the validation service after queuing the
revision-1 completion context. The service run `_UGMl7_-nfbx8tkXYF-Lk` returned
`TIMED_OUT` after 604,810 ms and reported that a best-effort stop was requested.
The retained observed run `6085d5d5-baa7-433e-82c5-4d0309066863` subsequently
reported `FAILED`, exit 1: its worker exited without publishing a terminal result,
with `port-authority-contract` as its last step.

Bound attempt `583701bb-9f06-4306-8b88-500a2e7a75e8` confirms the exact admitted
identity, revision and standard workload. Applicability fingerprint:
`ded31116855f824ea3239521f775e041987f3d767796befe8d0255211c27c619`.
It retains **41 successful step results out of 57 required steps**, ending with
`static-validation-boundaries`; the next step was `port-authority-contract`.
There is no bound-attempt terminal record, so this is neither a completed tier
nor a product-test failure classification.

The composite `test` step was not reached: **zero routed Zone Editor suites and
zero routed Zone Editor cases executed in this attempt**. Earlier merged-source
results remain historical and do not validate this changed test file. `git diff
--check` passed, but that is not runtime evidence. No tests were skipped or
baselined to obtain a pass, and no second broad run was launched.

The service observation limit prevented completion; there is no evidence from
this attempt that the Zone Editor repair failed or passed. Validation control
changes and broader standard-plus orchestration remain outside this assignment.
The task remains unfinished. The next action is an explicitly authorized retry
of the same admitted standard workload through its supported long-running route,
after reconciling the interrupted attempt and resource ownership; do not delete
locks or manufacture terminal/cleanup records.

## Authorized retry and final outcome

**PASS.** The owner explicitly authorized a retry. Admission was rechecked at the
same identity and revision. The prior interrupted owner was absent in the new
boot; the current resource holder was a distinct, live fast-validation owner.
The retry queued normally without stopping that holder or editing any lock.
The fast holder subsequently finalized with code 0 and reaping confirmed.

The documented tracked-background alternative ran:

```sh
TASK_PLAN_FILE=.local/tasks/a4d7f5de-826a-4686-aea9-358baa05613e.md \
TASK_LOCAL_ID=a4d7f5de-826a-4686-aea9-358baa05613e \
TASK_PLAN_REVISION=1 \
node scripts/run-locked-tier.mjs .local/tasks/a4d7f5de-826a-4686-aea9-358baa05613e.md
```

It selected exactly the registered `test-standard` command, preserved the
1,800-second execution budget, and completed with exit 0:
**57/57 steps passed**. Queue wait was 791.2 seconds; execution after acquiring
the resource was 1,477.0 seconds. The complete-file report records **404 rerun,
zero reused**. This is a fresh full run, not a checkpoint resume.

- Bound attempt: `1ec6dbcf-d6a7-44eb-aa4f-a242d025e218`.
- Terminal: `.local/validation-attempts/1ec6dbcf-d6a7-44eb-aa4f-a242d025e218/terminal.json`,
  `status: PASSED`, finished `2026-12-07T02:38:11.436Z`.
- Applicability: `efd152c88c2de40716a9053c7d9bf8032b6f3e6799167ea9da7825663e1e0dce`.
- Tested HEAD: `cb02970e`; test-file bytes still match the SHA-256 above.
- Output: `/tmp/replit-background-tasks/d6413f69-38e0-4e4e-9eb0-3e13e84b3e17.log`.
- Routed Zone Editor: **one suite, all five tests passed**, 1,196 ms.
- Canvas package: **21 files, 295 tests passed**.
- The composite output also reports Parts ID: 208 suites passed, 2,701 tests
  passed and 10 skipped; API: 126 suites and 2,280 tests passed. Those skips
  are existing runner discovery, not changes or waivers made by this task.

R1–R4 are now delivered and executed. No owned repair or validation requirement
remains unresolved. The earlier service timeout remains an interrupted attempt,
not retroactively relabelled as passing. The only post-run source change is this
delivery-record update; no tested implementation changed.
