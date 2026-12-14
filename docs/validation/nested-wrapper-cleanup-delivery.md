# Nested wrapper cleanup maintenance

## Scope and starting evidence

Owner-directed Failure Gate maintenance, not an admitted application task or an
ordinary task-tier PASS. No live identity, binding, ledger, skill bytes/pins,
workload definitions, production limits, service lifecycle, or existing uncertain
lease was changed. Separate independent review was not selected.

The isolated executor started at `438920a39ec36c863584cf95a7309efa469ba142`
with a clean worktree. Its nested fixture and Python supervisor matched the
planning fingerprints (`092fadee…` and `134e3421…`). The original ignored log
was accessible and matched SHA-256
`6f656067df041e5cad0373ef2e3ff6179a940c4efe1809f93bb8f44898570d52`.
It reported 93 passing cases, one failing wrapper-loss case, followed by an
enclosing supervisor's missing-state error. Historical evidence was read only.

The canonical Failure Gate maintenance exception and project pin
`cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135`
governed execution. Regression Guard pin:
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The baseline catalog parsed as version 1 with zero records; no failure waiver
was used. Linux `/proc`, Python 3.11.14 subreapers, Node 24.13.0 and `flock`
were available. This assigned executor used private maintenance fixture roots;
no replacement executor or independent reviewer was launched.

## Demonstrated causes and owning repairs

### Signal ordering

The supervisor used an inherited monotonic `killBy` to choose its first signal.
If a nested supervisor first observed the cooperative request after that time,
its first pass sent KILL, despite a ready leaf having installed its TERM handler.
The controlled `wrapper-loss-delayed` case pauses reading the first request
until its actual inherited deadline has passed. Against the original Python
source this reproduced `leaf did not exercise TERM before escalation`.
Readiness was observed before cancellation; increasing a startup sleep or retrying
was not the remedy.

The supervisor now records successful TERM delivery by PID/start-tick pair.
Every newly observed workload incarnation receives TERM before a later pass
can send KILL, including late descendants and PID reuse. Neither inherited
deadline is reset, no grace interval is added, and expiry still reports
uncertainty without releasing exclusion. Nested enrolled publisher/caller
boundaries and guarded release remain unchanged.

The delayed black-box case observes the leaf's actual handler before permitting
the instrumented signal call to return. The existing KILL barrier then proves
that successors remain blocked and both resource publishers survive beyond the
ancestor's grace. Normal and delayed wrapper loss each retain two consecutive
caller/successor sequences on the same resources without manual cleanup.

The original log did not record the exact scheduler interleaving or first
request-read time. The controlled ordering demonstrates the executable defect;
it does not fabricate a historical timing trace.

### Suite proof lifetime and intentional fault isolation

The original suite unconditionally deleted `testRoot` before exiting. Acquiring
fixtures enrolled their lease proof with the enclosing supervisor, which checks
that proof only after the suite exits. That deletion runs after either passing
or failed assertions. Thus the observed missing-state path belongs to suite
teardown and does not depend on the nested assertion being the same cause.

Suite evidence now lives in a private retained directory and is not deleted at
suite teardown. A shared test-only lifetime helper makes the actual retention
boundary executable in a small regression. That regression runs a real nested
serial caller, then exercises successful exit and a deliberately failed
assertion. The enclosing supervisor must publish matching finished/reaped proof
with the original result. An old-behavior deletion control must instead return
4 with missing-state diagnostics and no authentic enclosing finalization.

The first diagnostic also exposed an independent collection issue: deliberately
killing a resource supervisor leaves unfinished resource proof by design.
Enrolling that negative fixture directly in the enclosing suite made its
expected uncertainty poison the suite's completion proof. Black-box fixtures
now begin as private ownership roots, without inheriting the validation
caller's enrollment or step-result pointer. Their real nested callers still
enroll with their immediate fixture supervisor. Kernel descendant containment
and finite watchdogs remain in place; killed/corrupt private resource proofs
remain unfinished and their successors remain denied. No production proof
validator was weakened to make an expected negative test pass.

The first full private runtime and gate observations demonstrated this same
boundary beyond the port suite: their enclosing records referenced removed
`/tmp/tier-budget-contract-…` and `/tmp/task-admission-…` proof directories.
The gate workload printed 71 passing checks but its outer exit was correctly 4.
All three owning suite entrypoints now load the same test-only private-root
module before their fixture imports. It removes only inherited enrollment and
step-result pointers, not lease protection or kernel ancestry. The distribution
publisher includes that dependency with the runtime and gate suites.

Nested fixture teardown now collects every started successor and waits for
both resource publishers to terminate even if an assertion fails or the outer
wrapper has already been killed. Unknown evidence remains retained.

## Requirement-to-case map

| Requirement | Delivered case / assertion | Evidence boundary |
|---|---|---|
| R1: TERM before escalation; preserve authentic publishers and successor ordering | `nested acquiring finalizers survive wrapper-loss twice without manual cleanup`, `wrapper-loss-delayed`, and other existing nested modes in `scripts/test/nested-finalization-fixtures.mjs`; actual TERM marker, KILL barrier, live publishers, absent premature successor markers, matching per-resource finished/reaped identity | Real installed `serial-lock.mjs` → `owned-command.mjs` → acquiring inner serial caller, with private resources |
| R1: late first cleanup and PID reuse cannot skip TERM | `nested escalation sends TERM before KILL to each new incarnation` in `scripts/test/worker-finalization-fixtures.mjs`; executes the actual Python function with controlled incarnations | Deterministic function boundary, complemented by the black-box delayed case |
| R2: successful or failed suite assertions must not delete ancestor-needed proof | `nested suite teardown retains proof after normal and failed assertions`; original 0/7 and enclosing matching proof; deliberate deletion returns 4 without terminal proof | Real owned supervisor and nested serial caller; actual suite lifetime helper plus wiring assertion |
| R2: assertions cannot abandon publishers or successor collection | Nested fixture `finally` drains all started callers, releases only the private barrier, waits for exact publisher termination, retains directories | Same real nested sequences, including killed-supervisor negative |
| R2: unrelated suite-result bookkeeping cannot inherit intentional private faults | `nested private fixtures isolate enrollment without losing kernel containment`; checks removal of only three inherited fixture/result keys, unchanged PID/parent and protected lease, and all three owning suite entrypoints | Test-only boundary, with full suites observed under a real outer subreaper |
| R3: uncertainty retains exclusion, unrelated work survives, original result survives | Existing `supervisor-loss`, invalid-proof/publication tests and nested normal/failure/timeout/cancellation modes; missing/corrupt proof blocks successors, killed supervisor is not reconstructed, unrelated PID remains alive, original signal/exit asserted | Private fault fixtures, not recovery of existing workspace state |

## Validation disposition

The intended adequate coverage remains the unchanged `test-standard` workload
in `scripts/validation-steps.mjs`, including `port-authority-contract`,
`validation-runtime-contract`, `failure-gate-package-sync` and
`failure-gate-contract`. Focused maintenance checks are independently supervised
with finite execution/cleanup bounds and retained authentic outer state.
Private paths isolate fixtures; they are not alternate live validation leases.

Raw local output is retained under `generated-artifacts/nested-cleanup/`;
private proof is retained under `.local/retained-worker-fixtures/`.
These are ignored evidence, not portable admission receipts.

The initial controlled diagnostic (`before.log`) ran the old Python supervisor
with the delayed fixture: 9 cases passed and one failed with the exact TERM
assertion. The outer exit was 4 because the intentionally killed-supervisor
negative was still enrolled in it; its diagnostic names that fixture's absent
`reaped.json`. This is separately preserved, not called a baseline or a PASS.

The first post-repair full observations are also retained:

- `port.log`: 96 passing cases, one failure in
  `serial lock accepts the strict safe heartbeat/stale boundary`, reporting
  `cleanup reason=lease-lost`; authentic outer terminal result 1.
- `runtime.log`: the canonical timeout setup fixture returned `status:null`
  instead of 1 at the runtime-contract assertion, followed by the demonstrated
  deleted-proof cleanup error; outer result 4.
- `gate.log`: 71 passing workload checks, deleted-proof cleanup error, outer 4.

No result above is classified as a pre-existing baseline. After the demonstrated
suite-root correction, the final affected maintenance pass uses the same finite
bounds and unchanged workloads sequentially. Its new output is stored separately
as `port-final.log`, `runtime-final.log`, and `gate-final.log`. This is a check of
the corrected source, not a claim that a passing repeat establishes provenance
for an earlier failure.

The shared validation lease became occupied by a separate fast validation
invocation during this session. Its surviving evidence says `cleaning` without
matching reaped proof. The executor did not signal it, recover it, unlink it,
replace its guard, or queue a broad standard run behind it. `test-standard`
therefore remains **BLOCKED / NOT RUN**, not waived or replaced by private paths.
Any later authorized shared-resource recovery belongs to the existing recovery
scope, not this repair. No ordinary task-tier PASS is claimed.

## Final maintenance observation

| Check | Workload result | Outer exit / cleanup |
|---|---|---|
| `port-authority-contract` | 98 passed, 0 failed | 0; matching finished/reaped proof; publisher terminated |
| `validation-runtime-contract` | Passed, including canonical ordinary/timeout setup assertions | 0; matching finished/reaped proof; publisher terminated |
| `failure-gate-contract` | 71 checks passed, plus its admission/history fixture groups | 0; matching finished/reaped proof; publisher terminated |
| `failure-gate-package-sync` | Publisher refreshed the delivered archive; final gate verified all 58 required entries and exact bytes | Successful; checked as part of the terminal gate observation |
| `test-standard` | **BLOCKED / NOT RUN**: existing shared ownership is unfinished | No dispatch, no ordinary tier result, no recovery |

The final three contracts ran sequentially on the delivered snapshot. Port and
runtime had independent 300,000 ms execution bounds; gate had 180,000 ms.
Each used the existing owned supervisor with 1,000 ms cleanup grace and its
existing finite wrapper drain. Production and tier budgets were not changed.
`finalization.json` retains the three exact private state pointers and observed
kernel termination results. All three records passed the actual
`finalizedProof` validator with code 0 and `workerTerminated` check.

The final port observation includes two consecutive sequences for every affected
non-uncertain nested mode. In particular `wrapper-loss` and
`wrapper-loss-delayed` each complete twice on their same two resources, without
manual lease/process cleanup. The killed-supervisor negative still retains its
original uncertain leases, blocks both successors and does not reconstruct proof.
The intentionally failed-assertion lifetime case preserves result 7; the
intentional proof-deletion control refuses finalization with 4.

The earlier heartbeat-boundary and canonical timeout assertion failures did not
recur in this final observation. Their exact timing relationship is not
established; a later pass is not labelled pre-existing provenance. Their
original failed workload/cleanup outputs remain retained and no baseline entry
or waiver was introduced.

### Tested source identity

`generated-artifacts/nested-cleanup/source.sha256` identifies all sixteen
runtime, dependency, test, publisher, workload-registry and archive inputs used
for the final pass. Its SHA-256 is
`b5b69b83d06e40a37775d07b215b385e1121a926f241cd2b2261d85b665ea31d`.
Every listed input was compared again after terminal results and still matched.
The source diff is against the starting revision above; documentation and
durable diagnostic guidance do not change those executable inputs.

Key delivered fingerprints:

- Python supervisor:
  `d57b5e917950eb6be17ad5c404ec8ecb1077fb0c6f206a818fa48f911500cd4b`
- Nested black-box fixtures:
  `ae964ef8807d3e093fae2defffe8414e3b3a9d40948030187d71039f49fc09b0`
- Port suite:
  `fae14234a905af7e9b2704efd0e81578a7a01bc4891a4d9e8ddd0c23316cf004`
- Private fixture-root boundary:
  `18c82abf3b657637121534c8ba4cb0756531b5b9eab143690daf99293fedb747`
- Distributed archive:
  `94686c7c2bb2565dae0b45fe612f1aec610d560704db5b5694a11dfc38e90e99`

### Delivery and remaining limits

The scoped cleanup implementation and its private recurrence checks are
delivered. The actual installed serial/owned-command caller chain was exercised,
but only with private fixture resources. Live standard/codegen/ports workload
activation and ordinary task-tier acceptance remain **BLOCKED**, not passed.
Host restart/restore behavior and inaccessible prior executors are unverified.

The next shared-resource/heartbeat/standard-entrypoint work is already excluded
and assigned or proposed separately in the task scope and referenced recovery
handoff. No overlapping follow-up draft was created. This delivery does not
complete the separate parity repair or recovery-classification work.
