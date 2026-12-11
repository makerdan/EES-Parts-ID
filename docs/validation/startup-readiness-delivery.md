# Parts ID startup readiness delivery

## Scope and governing context

Native task 2215; local plan
`.local/tasks/395b94dd-5974-44e1-9836-575ad4942e10.md`.
Current seal: revision 3, bound to `test-standard-plus`.
Failure Gate contract:
`018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
Regression Guard contract:
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.

Classification: material reliability and startup lifecycle behavior. Normal-form
guard, no exception or deferred implementation. Separate read-only verification:
**not selected**.

Preflight inspected the root layout, existing auth-gate tests, empty baseline
catalog, and the actual standard-plus workload. Provisioning and seal checks
passed before application edits. The initially missing validation declaration was
completed in the draft, not rewritten into a sealed revision.

Revision 2 allowed one same-tier retry after correcting an owned light-mode
check. Revision 3 allowed an unchanged, task-locked background transport after
the registered service stopped its long run. Neither amendment changed app scope,
tier, filters, auth behavior, or baseline ownership. Existing task authorization
applies to this unchanged scope. Earlier failures remain failures.

## Delivered implementation

- `artifacts/parts-id/components/StartupProgress.tsx`: system-font feedback with
  accessible live status, spinner, and connection/reload/reopen guidance after
  15 seconds. It requires no app settings, network request, or protected context.
  It matches the default light appearance before user preferences are loaded.
- `artifacts/parts-id/app/_layout.tsx`: font-pending fallback and complementary
  ClerkLoading/ClerkLoaded branches. Native splash dismissal is also requested
  after fallback layout so native font waits can show the same feedback. Existing
  font-error recovery, OAuth completion, provider options, routes, approval gate,
  and loaded application provider ordering are retained.
- `artifacts/parts-id/__tests__/startupReadiness.test.tsx`: mounts the real root
  layout and fallback with controlled font and Clerk readiness; heavy app
  providers and router are test doubles.

## Revision-bound requirement map

| Label | Requirement / recurrence | Actual detecting cases and assertions | Evidence / disposition |
| --- | --- | --- | --- |
| R1 | Fonts pending must not produce an empty render, even when Clerk is ready | Parameterized font-wait cases assert status role, visible startup message, absent route and zero application-provider mounts | Focused suite passed |
| R2 | Clerk pending must show progress without mounting protected app providers | Font-to-Clerk pending transition asserts the fallback remains and app mount spy remains untouched | Focused suite passed |
| R3 | Both ready must replace fallback with the normal routed app | Resolve both flags; assert route sentinel rendered, startup text absent, app provider mounted and no pending startup timer | Focused suite passed; router is mocked, not a real sign-in journey |
| R4 | Failed fonts must retain recovery while respecting auth readiness | Font-error case waits for Clerk, then renders route sentinel | Focused suite passed |
| R5 | Prolonged wait must guide users without granting access | Each pending gate independently advances 15 seconds; guidance appears and app stays unmounted | Focused suite passed |
| R6 | Unmount/readiness must not retain timers or publish late guidance | Early font unmount, readiness transition, and both prolonged waits assert zero timer count; later clock advance does not mount app | Focused suite passed |
| R7 | Native splash must not conceal the pending-font fallback | Root fallback layout handler invokes mocked splash dismissal while font gate remains closed | Focused suite passed; physical-device observation not performed |

Guard credibility: the old font-pending `return null` fails R1; removing
ClerkLoading fails R2; moving app providers outside ClerkLoaded fails R2's
mount-spy assertion. Removing cleanup leaves a timer in early-unmount/readiness
cases. These are affected-boundary assertions, not source-text-only checks.

## Observed execution

1. Focused command, exported plan identity/revision and finite 600-second bound:
   `pnpm --filter @workspace/parts-id test --runTestsByPath
   __tests__/startupReadiness.test.tsx __tests__/authGate.test.tsx
   __tests__/authGateTimeout.test.tsx`.
   Final focused result after the light-mode correction: **3 suites, 24 tests
   passed**, including six new bootstrap cases. Initial test-only harness
   failures were corrected (font asset stub, gesture root mock, accessible
   grouping, root-host query and fake microtask configuration).
2. Registered revision-1 `test-standard-plus`:
   `.local/state/workflow-logs/IfuiUdYGrOJmrgNiv0niO/validation.shell.exec.0`.
   **FAILED** at `light-mode-config` because the new fallback read OS appearance.
   Owned issue corrected by using the default light palette directly. Prior
   typecheck, lint and contract steps passed; remaining checks were skipped.
3. Registered revision-2 retry:
   `.local/state/workflow-logs/tBW0BBXNPF1i1QZ9EM_2d/validation.shell.exec.0`.
   **STOPPED** after approximately 613 seconds following the observation limit.
   An API test also exceeded its five-second limit:
   `floorPlanTilesNoFloorPlan.test.ts`, bundled fallback tile at z=4.
   The supported admitted isolated retry passed **1 suite / 3 tests**. This
   establishes intermittency, not historical provenance. No baseline was added
   and no API code was changed.
4. Revision-3 same-workload background run:
   `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` with all three exported
   context variables; standard-plus retains its validation lock and finite
   2700-second execution budget. Log: `.local/state/startup-standard-plus.log`.
   **PASSED**, exit 0: **61/61 steps**, 731.7 seconds after lock acquisition.
   All 201 mobile suites / 2,489 tests passed. The API application leg passed
   124 suites / 1,897 tests; API coverage passed 133 suites / 1,994 tests.
   Schema, FTS, post-merge health and security checks passed; the dependency
   audit reported no known vulnerabilities.

The revision-3 run establishes the bound workload's successful terminal result.
It does not turn the earlier registered FAILED/STOPPED runs into successes.
No further broad run is needed. The completion callback should retain this
evidence rather than start another registered run whose observer already proved
unable to cover this workload's normal runtime.

## Preview evidence and boundaries

The managed Expo workflow restarted successfully. A public 402×874 `/login`
capture visibly showed the spinner, “Starting Parts ID…” and initial guidance;
no protected content was visible. The capture occurs before readiness and does
not prove a real Clerk sign-in or completed login transition. A later fresh
capture again caught startup, not a persistent failure. Its logs included a
floor-plan prefetch CORS error while the API workflow was not started; this task
does not alter backend availability or routing.

No browser tester or production deployment was run. React fallback feedback
cannot appear before the JavaScript bundle itself executes. Browser-level
network-delayed readiness and pre-JavaScript feedback remain separate follow-up
scopes, not claims established by the mocked readiness suite.

## Final disposition

**PASS** for the assigned implementation and bound automated workload.
All requirement rows above are delivered at their stated component/mock boundary;
real-device startup and real-provider browser interception are not claimed.
Optional follow-up drafts were published through the dedicated one-shot route
for those separate web-startup scopes. No implementation scope was deferred.
