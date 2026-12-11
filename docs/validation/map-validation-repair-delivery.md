# Map validation repair delivery

## Context

- Native task: 2435. Admitted local identity:
  `e2049a66-9685-4b3a-bccd-1791f7a404e1`, revision 1, standard tier.
- Failure Gate contract:
  `aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d`;
  Regression Guard:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Baseline catalog: version 1, zero records. No failures waived.
- Scope: test-harness reliability only; no runtime route changes.
- Separate independent verification: not selected.
- Admission initially queued behind a prior-boot validation lease. The owner
  explicitly authorized supported recovery; its retained receipt is
  `.local/lock-recovery/2026-11-29T16-23-25.012Z/recovery.json`.
  Recovery is not validation success. Supported provisioning and read-only
  admission subsequently passed.

## Recovered evidence and diagnosis

`clear-all-advanced-filters-delivery.md` records the most specific accessible
failure: Canvas's “loads the protected route from permission checking into one
SVG scene with zones” could not find “Admin — Warehouse Map Viewer”; the body
was empty. The z=4 no-upload fallback case exceeded 5,000ms. Original raw
assertion artifacts have not yet been recovered. These are historical reported
failures, not reproduced failures or ignored baselines.

The route is lazy-loaded after permission resolves. Its test previously spent
Testing Library's default one-second wait on loading/transformation as well as
rendering. Explicitly settling dynamic imports separates that stage from scene
readiness. This is a source-supported explanation, not proof of the original
host's scheduling. Zones and SVG completion are now separately controlled.

The API currently sets 10 seconds in the Jest config; its integration setup
raises only `.integration.test` files to 20 seconds, not this suite.
No timeout increase is made here. Private-cache measurements
will distinguish current cold-render cost from warm-cache success; historical
CPU contention remains unconfirmed.

## Requirement map

| Requirement | Actual guard | Evidence / gaps |
| --- | --- | --- |
| R1: approved admin renders exactly one fetched SVG and zone geometry; deny and abort remain effective | `WarehouseMapRoute.test.tsx`: settle lazy imports; hold zones and SVG separately; assert absent marker before SVG completion, exact scene count, marker and zone rectangle dimensions. Existing denial and pending-unmount cases retained. | Focused Canvas dispatch is unavailable: supported retry only accepts a recorded failed step, with exact-file selection limited to Parts ID. No unguarded Vitest invocation. Standard workload pending. |
| R2: real no-upload z=0, z=4 and suffix PNGs, including cold rendering | `floorPlanTilesNoFloorPlan.test.ts`: unique test-owned tmp root, asserted z=4 cache absence, actual Sharp decode/pixel-length assertions, newly written cache bytes, identical warm result, no storage read. Cleanup removes only the owned root. | Focused API: 1 suite, 3 tests passed, 5.896s Jest elapsed. Cold z=4 1870.7ms; warm 8.5ms. Cold-cache absence is a detecting control against cached-only evidence; decoding rejects header-only responses. Existing finite budget retained. Standard workload pending. |

## Validation

**INCOMPLETE; focused API passed, standard workload interrupted.**

- The supported focused API command acquired admission but queued behind the
  retained shared-test-results lease; the foreground shell ended at 300 seconds
  without Jest starting. No test result or cold/warm timing was produced.
- Supported prior-boot recovery of shared-test-results succeeded under standing
  authorization. Receipt:
  `.local/lock-recovery/2026-11-29T17-15-45.607Z/recovery.json`.
- A background focused attempt then encountered a retained same-boot validation
  lease. Owner and supervisor PIDs were absent, but that is not sufficient
  cleanup evidence. The supported owner recovery refused with
  `owner recovery refused: unbounded evidence`, exit 4. Exclusion was preserved.
  The queued background attempt was stopped; no test pass is claimed.
- The required registered `test-standard` workload was not started: it depends
  on the same blocked validation resource. No completion transport was queued.
- The smallest next step is separately authorized investigation/repair of the
  bounded owner-recovery evidence handling, preserving the lease and original
  cleanup records. This application task does not authorize that gate repair.
- Current changed test files are candidate harness improvements, not confirmed
  fixes. R1's historical scheduling cause and R2's cold cost remain unproven;
  no production code changed and no arbitrary waits or timeout increases landed.

### Recovery and resumption

On the next refreshed inspection, the retained validation lease belonged to a
previous boot and both recorded PIDs remained absent. Supported owner recovery
succeeded under the existing prior-boot policy; receipt:
`.local/lock-recovery/2026-11-29T18-29-29.307Z/recovery.json`.
This does not retrospectively establish same-boot cleanup or validate the map
tests. Read-only admission still passed at revision 1. The supported focused
API diagnostic was restarted in the background, with its existing finite
admission/child bounds; it is currently queued behind another validation owner.

### Focused API result

The restarted diagnostic acquired validation after 657.8s in the queue, then
shared-test-results after 0.2s. It exited 0: **1 suite / 3 tests passed**,
5.896s Jest elapsed. Its actual private-cache cold z=4 request took **1870.7ms**;
the identical warm request took **8.5ms**. All three route variants returned
decoded PNG pixel data. Log:
`/tmp/replit-background-tasks/17416dbf-bc04-4215-a8fc-23e8081e647e.log`.

This supports retaining the existing finite 10-second test budget; there is no
measured justification for a larger timeout. Historical >5-second cost remains
unexplained by this isolated observation. No contention or production-rendering
defect is claimed. The exact test files at broad dispatch are the two files
mapped above; their content is retained in the source snapshot. The required
registered standard command is next, not a second focused Canvas bypass.

### Registered standard result

Exactly one registered `test-standard` command was started with the supported
completion transport. It selected revision 1 and the standard workload of 57
steps. Validation-service run `aJm8UsMfpZU0azv3gm0LT` exhausted its 600-poll
observation limit and subsequently reported **STOPPED** at 605.378s.

The retained observer run `7444a3c1-8027-4179-897e-0794d30c3970`
reported **FAILED**, exit 1: “observer worker 82212 exited without recording a
terminal result; last validation step: port-authority-contract.” It is not a
standard-tier PASS or an application assertion failure. Its retained log is
`validation-runs/7444a3c1-8027-4179-897e-0794d30c3970.log`; sealed full attempt
`cfca5b30-f558-48c9-9a4a-f25de4f0d8ce` retains 41 individual successful step
result records but has no terminal full-tier result. The interruption happened
before the composite application-test step, so Canvas remains unverified.

Refreshed inspection found the interrupted attempt's validation lease retained
with phase `running`, absent owner/supervisor PIDs and the current boot.
PID absence alone is not same-boot cleanup evidence. No lock was removed,
duplicate broad run started, baseline added or failure waived.
The supported exact-lease owner recovery was attempted under standing
authorization and refused with `unbounded evidence`, exit 4; exclusion remains.

Remaining: establish authentic cleanup through the supported recovery route,
then obtain authorization to amend the single-run validation restriction and
retry the same standard workload through a sufficiently long-lived supported
execution route. This application task does not authorize an observer/runner
repair. R1 is unverified; R2's focused outcome passed; the overall task remains
INCOMPLETE.

## Owner-directed administrative closure

**completionMode: owner_direction**

The owner explicitly instructed: “Mark this task completed.”
The task is therefore administratively closed at the owner's direction, not
reported as a successful standard validation run. The focused API result remains
3 passing tests. Canvas verification, terminal standard-tier validation and the
retained recovery blocker remain unresolved as documented above. No further
validation or lock mutation is authorized or performed by this closure.
