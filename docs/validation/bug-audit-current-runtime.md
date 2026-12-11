# Current validation runtime ownership audit

## Audit scope and primary outcome

Report-only, proposed-task-tree audit of workspace validation serialization,
timeouts, cancellation, worker ownership, watchdog cleanup and development-port
safety. **Audited source revision:** `a4d0ebeaaebaa406cf61d6dd59fa80f35ec1105a`.
Line references below refer to that revision, not the older audit. No runtime,
test, configuration or application changes are delivered. No services were
restarted, existing processes signaled, or existing leases removed for this audit.

The primary deliverable is the [proposed task tree](#proposed-task-tree).
There are **eight source-verified findings**: one High and seven Medium.
There is also one unverified, provisional-Medium investigation candidate.
“Source-verified” means a deterministic reachable control-flow violation, not
an observed host incident or a newly executed reproducer. Runtime reproduction
of these new findings was not attempted. Severity concerns this workspace's
validation/development tooling, not a demonstrated production outage.

### Governing scope and admission

- Canonical instructions: `.agents/skills/bug-audit/SKILL.md`,
  `.agents/skills/port-authority/SKILL.md` and its runtime/advanced references,
  `.agents/skills/failure-gate/SKILL.md` and planning reference, and the adopted
  Regression Guard and Follow-Up Tasks contracts. Advanced guidance is used
  to assess existing named resources/reentry/recovery, not to activate them.
- Supported local admission: `docs/validation/task-admission.md`.
  Provisioned using retry key `2210`; returned local identity
  `3e08018f-3fb5-4d80-970d-054a2f2032a0`, revision **1**, bound tier **fast**,
  plan `.local/tasks/3e08018f-3fb5-4d80-970d-054a2f2032a0.md`.
  Admission check returned `ok:true`; both task-scoped guards passed.
  Native authorization observation is NOT_OBSERVED, not a local permission verdict.
- Baseline catalog inspected: `docs/validation/failure-baseline.json`,
  version 1, no records. No failure-ignore authority is inferred from old reports.
- Contract pins used by admission:
  Failure Gate `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
  Regression Guard `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Stack: Node ESM, Bash, Linux `/proc`, `flock`, GNU `timeout`, pnpm;
  Jest/Vitest are workload children. Security, concurrency, state integrity,
  async timing and error handling apply. Null/undefined handling is relevant
  to missing metadata and discovery failures. Typed-language checks apply to
  the selected tier, not to these JS/shell boundaries. No React, database,
  upload, dependency-advisory or rendering audit is claimed. No dead-code
  defect or measured performance defect was established.
- Results schema, publication/aggregation meaning, admission authorization
  design and CI parity are excluded except where their callers affect runtime
  ownership. No dependency/security scanner or external-system mutation ran.

## Active implementation versus skill package

The actual application entry points use **`scripts/serial-lock.mjs`** and
**`scripts/free-ports.mjs`**. They do not invoke the bundled
`.agents/skills/port-authority/scripts/validation-lock.mjs` engine.
Consequently the package's lease-v2 journals, independent watchdog,
startup handshake, exact reentry capability and disarm acknowledgement cannot
be credited to the active wrapper merely because the skill is installed.

The workspace wrapper uses a seven-line lease: owner PID, acquired wall time,
priority, owner start ticks, token, worker PID and worker start ticks
(`serial-lock-critical.mjs:131-147,167-175`). Its comments describing four lines,
stale age alone, or live max-hold reclaim are historical commentary, not current
executable evidence. Named “global” is another file, not a kernel hierarchy.
Inherited global context bypasses nested acquisition; independent resource files
do not exclude a separately launched global caller.

Port Authority C05–C09 are useful audit invariants here, not evidence that this
older workspace equivalent satisfies the current package contract. No new
CORE_VERIFIED, ADVANCED_VERIFIED or LIVE_RECLAIM_ENABLED status is awarded.
Host activation and two-run acceptance are not selected for this report-only work.

## Caller-to-resource and budget map

Default paths are repository-local `.local/serial-<resource>.lock`, except
`global` uses `.local/serial.lock`; each has a persistent `.guard` inode.
Queue files live under `.local/serial-lock-queues/<resource>/`.
`SERIAL_LOCK_FILE` and `SERIAL_LOCK_QUEUE_DIR` can override them; the same name
with different override paths is not exclusion.

| Actual caller | Resource / priority | Nesting and effective supervision |
|---|---|---|
| `package.json:16` / registered `test-fast` | validation / 1 | No explicit execution budget; `run-tier.mjs` runs steps sequentially. |
| `package.json:17-20` / standard, standard-plus, heavy | validation / 2, 2, 3 | Post-acquisition budgets 1,800,000 / 2,700,000 / 2,700,000 ms. Registered standard enters through `test-standard:observed`. |
| `scripts/observe-validation.mjs:35-45,475-535` | inherits command's lock; not another resource | Observer allowance is 3-hour queue + 30-minute execution + 30-second terminal margin. A polling limit is not a kill supervisor. Worker launches a detached command and forwards cancellation; it does not add a TERM-to-KILL deadline. |
| `scripts/validation-steps.mjs:254` port-guard | ports / 1, inside validation | Static port/config checks, **not** port reclamation. Inherits any outer execution budget; fast supplies none. |
| `scripts/validation-steps.mjs:260`; `lib/api-spec/package.json:12` | codegen / 2 | Tier wrapper then public generator wrapper reenters same resource. |
| `lib/api-spec/scripts/ensure-codegen.mjs:207-255` | codegen / 2 | Direct startup and test preflight take codegen only when regeneration is needed; recheck freshness after acquisition. No own execution budget on direct dev startup. |
| `scripts/validation-steps.mjs:273,280` | shared-test-results / 2 | Standard test and plus coverage under validation. |
| `scripts/test-all.sh:16-20`; API package `test`, `test:coverage`, `test:provider` | shared-test-results / 2 | Shell trusts held-resource names; API serial wrapper reenters. New wrapper workers still start detached groups. |
| `scripts/task-admission.mjs:75-84` | validation / 2, then per-key/task `flock` | Task lock wait 30 s, enclosing synchronous call timeout 900,000 ms. This is not proof of transitive cleanup if that caller times out. |
| `scripts/task-admission.mjs` focused route | validation then task lock, then shared-test-results | Focused API child has a finite 600,000 ms bound; not used in this report. |
| `scripts/sync-github.sh:7,44-56` locked verification | public-release / 1 | Separate release coordination, not validation; no automatic acquisition of every resource. Direct verify is not the locked release entry point. |
| `scripts/post-merge.sh:391` | codegen / 2 | External `timeout 120`; timeout of a wrapper is not itself proof its detached worker stopped. |
| Development package scripts (`parts-id:8`, `api-server:9`, `mockup-sandbox:7`) | **No serialization lease** | Each calls `free-ports --include-own-tree` for its requested `PORT`, then starts its own service with `&&`. These are not all-port sweeps. |
| `scripts/free-dev-ports.mjs:13-17`; post-merge `:454` | **No serialization lease** | Explicit helper sweeps registry via `--all-dev`; post-merge invokes a single API-port cleanup. Neither participates in the static `ports` lock. Not executed here. |

Normal tier lock order is validation → ports, validation → codegen, or
validation → shared-test-results → codegen during test preflight. Direct
codegen holds codegen without taking validation. No reverse acquisition cycle
was established among these traced normal callers. This does not prove that
arbitrary shell descendants or future aliases cannot introduce one.

### Mechanical limits and ownership checks

- Queue timeout defaults to **10,800,000 ms**, polling **1,000 ms**, priority
  grace **2,000 ms**. Before grace, earlier arrival wins; after both waiters
  mature, lower priority number wins, then enqueue time/PID
  (`serial-lock.mjs:101-126,340-398,634-653`). Continuous higher-priority traffic
  can starve a lower-priority waiter until its finite timeout; no aging guarantee.
- Heartbeat interval **30,000 ms**, stale threshold **300,000 ms**, max hold
  **7,200,000 ms**. These use wall-clock `Date.now()`/mtime, not a monotonic
  deadline. Live max-hold **refuses** reclaim (`critical:208-215`); it is not an
  owner execution timeout. Startup now also requires the stale threshold to be
  strictly greater than the heartbeat interval: stale recovery can terminate
  the registered worker group, while max-hold itself refuses a live owner.
  Polling, queue timeout, priority grace and termination grace affect waiting or
  cleanup, not the stale-age decision, so they remain independently configurable.
- Kernel `flock` serializes create, attach, heartbeat, reclaim and release.
  Acquisition is nonblocking at the guard; attach/release wait without a
  timeout (`serial-lock:475-496,516-534,609-631`). Helper startup/IO remains
  outside the queue-loop deadline while `spawnSync` is blocked.
- Owner/worker start ticks help distinguish reused PIDs. Lease token checks
  fence attach, heartbeat and release under the same guard. No boot identity,
  retained uncertainty journal or cross-workspace coordinator is present.
- Same-resource reentry checks a live numeric inherited PID and resource names
  (`serial-lock:152-169,669-675`), not token, start ticks, ancestor lineage or
  canonical file agreement. Different-resource nesting avoids inheriting the
  immediate parent's file (`:187-202`), but inherits the resource-name union.
  The generator separately requires a live PID and matching file token
  (`lib/api-spec/scripts/run-codegen.mjs:34-61`).
- Every wrapper uses `spawn(... detached:true)` with private relayed pipes
  (`serial-lock:578-590`). Only the immediate worker group is recorded.
  Worker attach is **after** spawn, heartbeat and budget setup are after attach.
- Cancellation/budget sends TERM, polls at **25 ms**, sends KILL after
  **15,000 ms**, then keeps polling indefinitely if group survival continues
  (`serial-lock:276-309`). Zombies are excluded. Normal completion waits for
  pipe close/output flush, not for a full group census.
- Recovery verifies the recorded worker leader incarnation before signaling.
  If the leader is absent/mismatched but its group remains, reclaim refuses.
  With an exact live leader, TERM/KILL each get 15 s; survival retains the lock
  (`critical:107-129,220-225`). Missing worker PID is treated as already stopped.
- Root harness: **1,080 s** total watchdog from before preflight, **15 s**
  grace; suite limits **180/300/240 s**, each GNU timeout KILL grace **15 s**
  (`test-all:22-44,85-117,221-239`). Watchdog tracks a current numeric PID file
  and rescans descendants, not a persistent incarnation registry.
- Development cleanup: TERM, port polling for **3 s**, KILL original PID set,
  port polling for **5 s** (`free-ports:275-347`). Success proves at most its
  socket scan, not that all targeted processes terminated.

## Proposed task tree

Each node below includes status, severity, current evidence, acceptance and a
verification method. Linked native drafts are proposals, not admitted repair
plans. No proposed fix is implemented by this audit.

- **T-001 — [OUTCOME] Keep validation ownership until all owned work ends**
  - **Native links:** proposed **#2230** now owns T-001.1/.2/.3/.4.
    Existing **#2088** has a reconciliation addendum assigning these concrete
    repairs here rather than duplicating them. No repair is admitted.
  - **Finding IDs/status:** RUNTIME-F001, F002, F003, F007 — verified,
    deterministic source-level traces; no new runtime reproduction.
  - **Severity:** High (F001 High; F002/F003/F007 Medium).
  - **Evidence:** F001 — detached nested groups and normal close/release,
    `serial-lock.mjs:578-590,669-700,741-794`; F002 — spawn before journal attach,
    `:741-765` and `critical:107-110,220-235`; F003 — absent fast budget and
    unbounded helper/cleanup waits, `package.json:16`, `serial-lock:276-305,475-496,516-534`;
    F007 — root-only watchdog rescans, `test-all.sh:72-113,119-136`.
  - **Acceptance criteria:** No successor starts while any tracked owned
    incarnation is live or unknown; each new finding has its own detecting
    regression, finite failure outcome and retained exclusion where cleanup
    cannot be established. Do not replace active controls without separately
    authorized scope; preserve workload coverage.
  - **Verification method:** Admitted disposable process fixtures with stage
    barriers; observe predecessor descendants, successor-start markers, exit
    status and retained/released lease for normal, crash, timeout and cancellation.
  - **T-001.1 — [IMPLEMENTATION] Contain nested workers and normal-exit survivors**
    - **Finding IDs/status:** RUNTIME-F001 verified.
    - **Severity:** High.
    - **Evidence:** `serial-lock.mjs:578-590,679-695,741-754,777-792`.
      Every nested/reentrant wrapper detaches another worker, while the outer
      lease records only its first group; normal close releases without a census.
    - **Failure scenario/interleaving:** A validation owner V starts group A;
      shared-results wrapper R in A starts group B (ordinary registered path).
      V is killed; a waiter terminates only A, including R. A TERM-ignoring B
      survives because R cannot finish its own cleanup after KILL. A disappears;
      V's lease is reclaimed and validation successor starts while B still writes.
      Even without nesting, a command can spawn an in-group child with ignored
      stdio, exit zero, close its pipes, and trigger release while that child lives.
    - **Remaining uncertainty:** No frequency or host occurrence measured.
      Existing same-group timeout tests do not establish multi-session cleanup.
    - **Acceptance criteria:** Preserve transitive ownership across actual nested
      callers and verify quiescence on normal exit as well as failure. Regression
      must fail if a detached nested worker or closed-stdio survivor overlaps a
      successor; unsupported escapes must retain exclusion, not silently pass.
    - **Verification method:** Private two-/three-wrapper fixture, recorded
      process incarnations, signal-ignoring leaf, wrapper loss after ready marker,
      successor marker forbidden until every owned leaf stops.
  - **T-001.2 — [IMPLEMENTATION] Register ownership before executable work**
    - **Finding IDs/status:** RUNTIME-F002 verified.
    - **Severity:** Medium.
    - **Evidence:** `serial-lock.mjs:741-765` starts the command before
      `attachWorker`; initial record leaves worker fields blank
      (`critical:141-147`), and absent worker PID returns cleanup success (`:107-110`).
    - **Failure scenario/interleaving:** Owner publishes lease; spawn starts
      worker; owner dies before attach. Waiter sees dead owner, no worker PID,
      unlinks lease and dispatches successor. Unregistered worker can still run.
    - **Remaining uncertainty:** Crash window is conditional, not measured;
      current crashed-wrapper tests wait for the worker's ready/ownership stage.
    - **Acceptance criteria:** Prevent workload dispatch before recoverable
      registration/handshake, or retain exclusion on interrupted registration.
      Add a deterministic spawn-to-attach interruption regression.
    - **Verification method:** Barrier inside private launch fixture; crash only
      that fixture owner before registration; assert no unregistered work and
      no successor overlap, with bounded teardown.
  - **T-001.3 — [IMPLEMENTATION, existing draft #2230] End supervision failures within finite bounds**
    - **Finding IDs/status:** RUNTIME-F003 verified.
    - **Severity:** Medium.
    - **Evidence:** Fast omits budget (`package.json:16`); `run-tier:101`
      has no per-step timeout. `serial-lock:299-305` repeats cleanup forever;
      acquisition/attach/release helper calls lack a child bound.
    - **Failure scenario:** A hung fast step holds validation indefinitely.
      Separately, a stopped guard helper blocks attach/release while the
      wrapper's JS timer cannot execute inside `spawnSync`. Continued survivor
      observation correctly prevents release but never produces finite failure.
    - **Remaining uncertainty:** External platform termination/containment is
      unknown, not an established substitute. No hung-host probe was run.
    - **Acceptance criteria:** Establish finite queue, execution and termination
      outcomes, including helper waits and stalled owner; retain exclusion on
      unknown cleanup. Do not shorten required coverage or age-delete leases.
      Gate repair requires its actual owner-directed maintenance route.
      Existing #2230 now explicitly owns this concrete runtime repair.
      #2088's broad historical gate-upgrade draft must consume these outcomes,
      not duplicate them; its older authorization/adapter requirements are not
      current authority.
    - **Verification method:** Disposable hung step/helper and supervisor
      interruption fixtures, finite outer supervisor, exact nonzero outcomes,
      and successor refusal when quiescence is uncertain.
  - **T-001.4 — [IMPLEMENTATION] Keep watchdog ownership after a leader exits**
    - **Finding IDs/status:** RUNTIME-F007 verified.
    - **Severity:** Medium.
    - **Evidence:** `test-all.sh:72-100` rediscovers each descendant set from
      the root; `:105-113` signals and deletes state without confirming stops;
      `:127-135` clears the root after `wait`.
    - **Failure scenario/interleaving:** TERM scan reaches child C which
      ignores TERM; root P exits on TERM and C is reparented. Parent `wait`
      returns and removes current-PID file. Escalation either reads no root or
      searches dead P; C is absent and survives. Timeout fixture paths under
      the stronger outer lease can mask this harness-local leak.
    - **Remaining uncertainty:** No real orphan/host incident reproduced;
      an outer wrapper may mitigate same-group survivors, not every detached one.
    - **Acceptance criteria:** Retain exact owned descendants across leader
      death, confirm cleanup before deleting state, and distinguish unknown
      cleanup from successful termination. Add reparenting and ignored-TERM cases.
    - **Verification method:** Private fake preflight spawns C, P exits on TERM;
      assert C stops before state disposal/successor entry, with unrelated
      fixture process unchanged.

- **T-002 — [OUTCOME] Make development-port decisions depend on complete ownership evidence**
  - **Native link:** proposed **#2231**, including the active lock group-scan
    unknown-observation boundary in F004 as well as development-port callers.
  - **Finding IDs/status:** RUNTIME-F004/F005/F006 verified, source-level only.
  - **Severity:** Medium (all three).
  - **Evidence:** F004 — swallowed discovery failures,
    `free-ports.mjs:139-154`, `serial-lock:232-255`, `critical:66-89`;
    F005 — subtree selection and bare-PID signaling, `free-ports:238-281,306-343`;
    F006 — return on socket absence, `free-ports:286-292,339-344`.
  - **Acceptance criteria:** Unknown observation never means stopped/free;
    only exact authorized service incarnations may be targeted; closing a socket
    does not certify stopped processes. Do not activate reclaim during this audit.
  - **Verification method:** Deterministic synthetic proc/authority adapters and
    private listener fixtures; read-denial, PID substitution, unrelated sibling
    and socket-close-with-live-wrapper outcomes must fail safely.
  - **T-002.1 — [IMPLEMENTATION] Preserve unknown discovery instead of reporting absence**
    - **Finding IDs/status:** RUNTIME-F004 verified.
    - **Severity:** Medium.
    - **Evidence:** Socket-table read errors are skipped
      (`free-ports.mjs:139-154`); empty sets produce free success (`:295-303`).
      Both lock group scans ignore every per-process stat read error and can
      return false after incomplete scans (`serial-lock:235-247`, `critical:69-81`).
    - **Failure scenario:** Denied/unreadable socket tables yield “free” despite
      a listener; unreadable stats of a live owned group member yield
      “terminated” and permit lease release/reclaim.
    - **Remaining uncertainty:** Current host permissions, IPv6 capability and
      unreadable live processes were not inspected; disappearance races are
      legitimate but are not equivalent to EACCES/EIO.
    - **Acceptance criteria:** Distinguish positively gone from unreadable;
      unknown prevents successful free/cleanup/release, with precise diagnostics.
      Explicit disabled-IPv6 evidence may justify absent IPv6, not silent catches.
    - **Verification method:** Injectable private filesystem fixtures for
      ENOENT versus EACCES/EIO, positive disabled IPv6 and hidden group member;
      assert no success/unlock on incomplete evidence.
  - **T-002.2 — [IMPLEMENTATION] Restrict signals to exact service incarnations**
    - **Finding IDs/status:** RUNTIME-F005 verified.
    - **Severity:** Medium.
    - **Evidence:** `free-ports.mjs:102-112` stores no start identity;
      `:238-268` expands from holder to wrapper root and all siblings;
      `:275-281,339-343` sends TERM/KILL to saved numeric PIDs. Development
      `--include-own-tree` callers are real package commands, not bundled examples.
    - **Failure scenario/interleaving:** A holder under a Node/shell wrapper
      shares that wrapper with unrelated work; root expansion targets both.
      Alternatively a snapshotted victim exits, PID is reused during the 3 s
      grace, and KILL targets its replacement if the port remains busy.
    - **Remaining uncertainty:** No actual unrelated service was targeted;
      host-managed launcher ancestry/authority is not established by a port,
      wrapper name or common ancestor.
    - **Acceptance criteria:** Use the existing genuinely authorized service
      lifecycle or exact owned incarnations, preserving unrelated siblings and
      rechecking identity before every escalation. Missing authority blocks
      reclaim; do not invent permission adapters or silently remove startup checks.
    - **Verification method:** Synthetic PID/start substitution and
      multi-service-wrapper fixtures; assert replacement/unrelated processes
      receive no signal and only authorized owned service can stop.
  - **T-002.3 — [IMPLEMENTATION] Confirm stopped targets, not merely closed sockets**
    - **Finding IDs/status:** RUNTIME-F006 verified.
    - **Severity:** Medium.
    - **Evidence:** `free-ports.mjs:339-344` returns immediately when the port
      is absent; `waitPortFree` checks no process identity or lifecycle.
    - **Failure scenario:** TERM handler closes its listener but remains alive
      doing background work, or a wrapper restarts that listener later. Cleanup
      exits zero and `&&` launches replacement before old work actually stops.
    - **Remaining uncertainty:** No service-specific restart incident measured;
      current cleanup tests assert listener exit/rebind only for cooperative fixtures.
    - **Acceptance criteria:** Success requires complete port observation and
      exact target quiescence. Preserve uncertain ownership; include a process
      that closes its socket yet continues, and one that tries to respawn.
    - **Verification method:** Private listener/worker fixture, finite bounds,
      assert target exit before successful cleanup/replacement.

- **T-003 — [IMPLEMENTED, task #1772] Reject contradictory lock timings**
  - **Finding IDs/status:** RUNTIME-F008 addressed for contradictory settings;
    source and admitted-standard validation passed.
  - **Severity:** Medium.
  - **Evidence:** `serial-lock.mjs` now requires the stale threshold to be
    strictly greater than the heartbeat interval before queue publication,
    lease acquisition, or child dispatch. `serial-lock-critical.mjs` recovery
    authority is unchanged.
  - **Failure scenario/interleaving:** Before the guard, heartbeat 30,000 ms
    and stale threshold 100 ms each passed their individual checks. A waiter
    could then declare the live lease stale before its first scheduled refresh
    and terminate its recorded worker.
  - **Remaining uncertainty:** No deployed contradictory setting was observed.
    This configuration check does not change recovery behavior if a live owner
    misses a heartbeat for longer than its configured stale window.
  - **Acceptance criteria:** Met for the contradictory-settings failure:
    unsafe pairs fail with both setting names and the required relation before
    side effects; defaults, the strict safe boundary, and unrelated timer
    settings remain accepted.
  - **Verification method:** Private black-box cases in
    `scripts/test-port-authority.mjs`; static ordering assertion in
    `scripts/test/validation-runtime-contract.test.mjs`; admitted `test-standard`
    passed 56/56 steps. See `serial-lock-timing-delivery.md`.

- **T-004 — [INVESTIGATION] Establish the supported trust boundary for inherited reentry**
  - **Native link:** proposed **#2236**, investigation only.
  - **Finding IDs/status:** RUNTIME-F009 **unverified**.
  - **Severity:** Medium, provisional; possible exclusion bypass.
  - **Category:** Concurrency/shared state; security only if untrusted context
    is actually accepted across an actionable trust boundary.
  - **Evidence:** `serial-lock.mjs:753-765` produces the inherited context for
    the detached worker: holder PID, resource names, token and lock-file paths.
    `serial-lock.mjs:164-181,199-210` derives the active inherited path using a
    live PID and the resource-name list; the reentrant bypass at `:681-686`
    checks only a live, different PID and matching resource or `global`. It does
    not validate the inherited token, holder start ticks, process ancestry or
    lock-file owner in that predicate. Thus two same-resource wrapper processes
    launched concurrently by one locked command would both take the reentrant
    branch while the holder is live. This is a reachable source-level topology,
    but the reviewed supported callers do not demonstrate that topology as a
    separate exclusion requirement: `test-all.sh:15-19` consumes only the
    resource label and `:207-241` runs suites in a wait-before-next loop;
    `sync-github.sh:44-56` reaches its internal `public-release` verification
    mode through the lock wrapper, while its internal check at `:77-79` also
    tests only the resource name. `--locked-verify-inner` is absent from the
    public usage. The separate proposed task #1800 already owns release
    verification's coordination-lock route, so no duplicate repair is proposed
    here. `@workspace/api-spec` exposes `codegen` through the lock in
    `lib/api-spec/package.json:12`, while `run-codegen.mjs:34-50` independently
    checks the live lock owner PID and token and `:73-79` runs generator steps
    sequentially. `ensure-codegen.mjs:207-229,234-271` acquires `codegen` via
    the wrapper and rechecks generated state after waiting; it does not accept
    inherited lock variables as its own authorization. The existing Node reentry
    case `scripts/test-port-authority.mjs:1315-1337` launches one nested child only;
    `scripts/test/validation-runtime-contract.test.mjs:1094-1097` checks
    resource-specific lock-path derivation, not sibling exclusion. No current
    supported production caller or trust boundary was found that supplies a
    forged or stale context or launches concurrent sibling operations that
    must exclude one another. The `test-all.sh` contract fixture at
    `scripts/test/validation-runtime-contract.test.mjs:1381-1389` directly sets
    only `SERIAL_LOCK_HELD_RESOURCES` to exercise test-result handling; it does
    not acquire or validate a live lock and is not exclusion evidence. The
    repository describes these local wrappers as cooperative, not a
    hostile-code boundary. Evidence therefore does not establish a supported
    exclusion failure or a security defect.
  - **Acceptance criteria:** Trace real context producers/consumers and
    supported sibling behavior; confirm or refute reachable exclusion failure.
    Record decisive evidence before proposing a repair. No invented security
    vulnerability or independent-verifier task.
  - **Verification method:** Caller/source trace plus, if separately admitted,
    private inherited-context and parallel-sibling fixtures with resource/file/
    token/start mismatches. No live process impersonation.
  - **Remaining uncertainty:** Whether concurrent same-resource sibling work
    under one outer lock is a supported use that requires inner sibling
    serialization, and whether any real caller dispatches that topology.
    Current source also does not establish whether externally supplied
    inherited environment values are part of the supported caller contract.
    Resolve with a private temporary-lock fixture and an explicit supported
    caller/use-contract review; do not impersonate a live process or alter a
    real lock. No repair is proposed unless that evidence confirms a defect.

### Category ledger

This index supplies Bug Audit categories without duplicating the task evidence.

| Finding | Status / basis | Severity | Primary Bug Audit category |
|---|---|---|---|
| RUNTIME-F001 | verified / source | High | Async and timing; concurrency/shared state |
| RUNTIME-F002 | verified / source | Medium | Concurrency/shared state; state/data integrity |
| RUNTIME-F003 | verified / source | Medium | Error handling; async and timing |
| RUNTIME-F004 | verified / source | Medium | Error handling; null/undefined safety |
| RUNTIME-F005 | verified / source | Medium | Concurrency/shared state; security/ownership |
| RUNTIME-F006 | verified / source | Medium | Async and timing; error handling |
| RUNTIME-F007 | verified / source | Medium | Async and timing; concurrency/shared state |
| RUNTIME-F008 | implemented / source + admitted standard | Medium | State/data integrity; concurrency/shared state |
| RUNTIME-F009 | unverified / supported sibling-use gap; no supported bypass established | Medium provisional | Concurrency/shared state |

Proposed implementation units are independent except that lifecycle registration,
transitive containment and retained-uncertainty handling must share a compatible
ownership model. Separate native proposals can combine T-001.1/.2/.4 at that
  boundary, now including finite supervision, and T-002 for port/discovery
  safety. T-003 (#1772) now addresses contradictory lock timing settings; the
  remaining proposals are not implemented or automatically authorized. T-004
  is #2236, investigation only.

## Lifecycle review and disconfirmed historical leads

| Path | Current evidence and assessment |
|---|---|
| Normal completion / child failure | `serial-lock:777-794` drains output and propagates nonzero/signal as failure; lease cleanup follows close, but F001 covers unobserved survivors. |
| Budget expires; child later exits zero | `:715-725,767-774` owns termination state and exits 124; close handler ignores termination-owned paths. Old late-zero finding is not carried forward. |
| Live max-hold | `critical:208-215` refuses reclaim. Historical live max-hold overlap finding is disconfirmed for a healthy observed owner. |
| Dead/reused owner PID | Start ticks compared, then registered worker cleanup; leader mismatch with visible surviving group blocks reclaim. F002/F004 limit missing/unknown observations. Boot/cross-host behavior unknown. |
| Competing stale reclaimers | Persistent kernel guard serializes inspection/unlink/create. Token checks under that same guard prevent old release deleting a successor. No successor-deletion race verified in this guarded path. |
| Stale heartbeat | Recovery can stop the recorded worker before reclaim; the owner later observes the changed token. T-003 prevents a stale threshold at or below the scheduled heartbeat interval, but does not change recovery authority for longer runtime delays. F001/F002/F004 bound the remaining safety claim. |
| Nested resources | Immediate parent-path inheritance fix exists; actual normal order traced above. Separate detached groups are not automatically a transitive containment tree (F001). |
| TERM-ignoring in-group descendant | Existing TERM→KILL paths handle observable ordinary members; final survivor keeps exclusion, but normal close, nested groups and unknown scans remain gaps. |
| Watchdog | No `kill -TERM 0`; watchdog is separate from its targeted PID tree. Historical self-kill lead disconfirmed. Dynamic rescan/reparenting gap remains F007. |
| Uncertain cleanup | Recovery refuses an observed survivor, but missing registry fields and unreadable individual stats can erase that distinction (F002/F004). No claim of “safely stopped” for unsupported observations. |
| Ports | Static manifest checks do not reserve a port or authenticate holder ownership. Discovery/free success and stopped-target success remain separate (F004–F006). |
| Result files and report semantics | Out of scope. Old fixed-path/aggregate findings are not reasserted or cleared by this report. |

Related existing drafts checked through native task reads/searches:
**#1772** is the exact timing overlap above. **#2097** concerns lost watchdog
disarm acknowledgement in the **bundled** `.agents/skills/port-authority` engine,
not the workspace serial wrapper; do not duplicate it or use it as proof this
wrapper has a watchdog. **#2200** concerns API stale test-user cleanup startup,
not process ownership. Historical merged #1409/#1719 are context, not proof that
the remaining paths are safe. Searches included validation lock cleanup, serial
lock descendant, port cleanup, runtime ownership and validation budget.
Additional searches for gate upgrades and finite validation found **#2088**;
its process-recovery/bounded-run scope overlaps F003. On the user's subsequent
request to create tasks for every issue, #2230 was expanded to own this concrete
repair and #2088 received a preservation/reconciliation addendum directing it
to consume that work. No duplicate finite-supervision task was created.
Its historical specification is not authority to execute superseded policy.

### Task coverage after the user's creation request

| Findings | Current native task | Action |
|---|---|---|
| F001 High; F002/F003/F007 Medium, verified | #2230 | Expanded existing unadmitted draft with finite supervision and detecting fixtures. |
| F004/F005/F006 Medium, verified | #2231 | Reused existing complete repair draft. |
| F008 Medium, verified | #1772 | Completed existing proposed timing plan with admission, standard validation and concrete regression assertions. |
| F009 provisional Medium, unverified | #2236 | Created report-only investigation; no speculative implementation authority. |
| Prior fast-run webhook fixture blocker | #2233 | Existing separate task reused, not duplicated; no new credential assertion made. |

Task creation uses the explicit user-directed project-task route, not a second
automatic follow-up batch. All drafts remain proposed and unadmitted. Candidate
Failure Gate and Regression Guard declaration checks passed without ledger writes;
this is plan validity, not implemented guards or behavioral test evidence.
New/revised planning uses the currently selected canonical contracts; historical
audit admission snapshots and results above are preserved. No runtime changes,
new tests, baseline edits or additional broad validation workload were performed.

## Checks, actual results and limits

- **PASS — admission:** supported provision command then context-bearing check
  returned identity/revision/tier above and both task-scoped guards passed.
- **Completed — read-only source audit:** actual callers, workspace engines,
  owning test cases and historical report were inspected. No new process
  reproducer, synthetic stress run, workflow restart, live port cleanup or
  host-lifecycle experiment was performed.
- **Historical selected completion workload:** the earlier audit run used
  registered **`test-fast`**, as defined by `scripts/validation-steps.mjs`; its
  result remains in the completion-evidence section below. The later admitted
  RUNTIME-F009 run is recorded in its own section at the end. No second broad
  tier was run for that earlier audit attempt.
- **Coverage inspected, not independently executed:** the fast workload contains
  `validation-runtime-contract` and `port-authority-contract`. The latter creates
  private temporary lock/queue paths and its own ephemeral listener processes.
  Examples: priority/FIFO (`test-port-authority:1058-1144`); killed-wrapper
  cleanup before successor (`:1392-1440`); stale heartbeat (`:1442-1487`);
  competing reclaimers/no `OVERLAP` (`:1596-1626`); live max-hold refusal
  (`:1632-1679`); budget 124 and ignored-TERM descendants (`:1717-1741`);
  cancellation cleanup (`:1744-1768`); protected caller/takeover/rebind
  (`:1771-1819`). These exercise particular topologies, not all new findings.
- The runtime contract's fake preflight hangs (`validation-runtime-contract:
  1880-1915`) assert timeout 124 and bounded elapsed time; ordinary setup failure
  (`:1975-2015`) asserts exit 7/no suite entry; canonical-tier fixtures
  (`:2160-2351`) inspect owned setup PIDs and perform fixture teardown. They do
  not establish nested detached containment, spawn/attach crash safety, complete
  permission-denied discovery or post-socket-close process quiescence.
- **NOT RUN:** focused API tests, standard/standard-plus/heavy, new timing/stress
  experiments and bundled hardening/activation runs. Not needed/authorized for
  this documentation-only task. Existing disposable cases are exercised only if
  reached by the selected single fast run; unexecuted cases are not passes.
- **UNKNOWN / not observed:** complete live listener inventory, provider/host
  supervision semantics, workspace restart/restore, cross-worker propagation,
  boot/PID-namespace transitions and cross-workspace exclusion. Safe disruptive
  probes are unavailable within this assignment's permissions. No blocked
  host-dependent repair is inferred from absent observations.
- Separate independent review/testing was not selected. Documentation-only work
  does not require a browser screenshot or service workflow restart.

## Regression Guard requirement-to-delivery handoff

Admitted revision 1 retains its verification-only self-satisfying declaration.
Actual delivered change is this report, not new runtime guards or test coverage.

| Requirement | Planned evidence | Delivery | Gap / disposition |
|---|---|---|---|
| Inherited lock context and exclusion (RUNTIME-F009) | Trace supported producers/consumers and distinguish sibling dispatch from deliberate cooperation bypass | Producer/consumer trace: `serial-lock.mjs:164-210,674-691,753-765`; sequential `test-all.sh`; supported `sync-github.sh:44-56` outer lock with resource-name-only internal check at `:77-79` (separate proposed #1800); token-checked codegen and wrapper-based ensure; existing single-child reentry and path-derivation assertions | No supported sibling exclusion requirement or forged-context caller established. F009 remains unverified; private sibling/context fixture is deferred. |
| Mutual exclusion and recovery | Existing private serial-lock assertions | Source inspection and linked cases above | New race cases remain proposed, not delivered tests. |
| Bounded termination and cleanup/release | Existing timeout/cancellation/watchdog assertions | Current control flow, budgets and case assertions mapped | Passing old cases cannot clear F001–F007. |
| Assigned validation | One admitted fast completion run | See completion evidence below | No other tier or isolated retry substitutes for it. |
| No behavioral changes | Report-only scope | Only this tracked report is intended | Admission/completion records remain ignored local state. |

## Completion evidence

**Raw result: FAIL.** Single registered `test-fast` run
**`VI9UEbIe10r4Mc1H8-q7R`**, exit **1**, duration **48,442 ms**.
The selected command consumed the admitted revision-1 completion context.
It reached and passed `validation-runtime-contract` (24.9 s), then failed
`public-repository-boundary`: a credential-shaped assignment in
`artifacts/api-server/src/__tests__/newUserWebhook.test.ts`.
No matched value was displayed or copied into this report.

Log: `.local/state/workflow-logs/VI9UEbIe10r4Mc1H8-q7R/validation.shell.exec.0`.
Later steps, including `port-authority-contract`, `tsc`, lint and port-guard,
were **SKIPPED** by fail-fast, not passed. The passed runtime-contract fixtures
are run evidence for their existing assertions only; the eight new findings
remain source-verified, not runtime-reproduced.

**Failure classification, not a baseline waiver:**

`[SELF-CLASSIFIED PRE-EXISTING] public-repository-boundary — evidence: the exact offending test file, scanner, package command and workload definition are byte-identical to the audited starting revision; the only working-tree addition is this report.`

Read-only byte comparison against the audited Git revision returned true for
all four inputs. The scanner's `main` scans `trackedPaths()` from `git ls-files`
(`scripts/test/public-repository-boundary.test.mjs:465,2155-2165`); this new
untracked report was not a scanned input. Offending-file SHA-256:
`6fd2ca4fddd550ec55bdb5ff62f2ef795a3e2e204e6d1df663ccf50fb4581aac`;
scanner SHA-256:
`a5e5fe8d2ae78995b79f56901838622e34d9133c8317a2f4882a6b60077a513e`.
This establishes that this deterministic current-file finding predates the
report; it does not establish whether the assignment is a real credential or
a synthetic-fixture false positive, and does not change the empty baseline.

No supported isolated retry was invoked: the documented focused admission
route is API Jest only, not this standalone boundary script. No second broad
completion tier/run, baseline edit or out-of-scope source repair was attempted
for that earlier audit run. The audit report retains this failed historical
result; it was **not** a clean fast-tier PASS. The later, separately admitted
RUNTIME-F009 run is recorded below and does not rewrite that earlier evidence.

## RUNTIME-F009 investigation execution evidence

- **Admission:** PASS. Task 2236 was provisioned through the supported route,
  retained revision 1 and bound only to `test-fast`; the context-bearing
  admission check passed. The version-1 failure baseline was valid and empty.
- **Provisioning observation:** the supported admission wrapper emitted a stale
  validation-lock reclaim warning for a dead/reused PID before the source audit.
  This was automatic wrapper behavior; no process was manually signaled, and no
  live lock was manually inspected, removed or reclaimed. This observation is
  not evidence for RUNTIME-F009.
- **Validation:** PASS — the admitted `test-fast` workload completed all 44
  steps with exit code 0. It waited 61.8 seconds for the validation lock and
  then ran under concurrent load. `port-authority-contract` passed in 38.4
  seconds and `validation-runtime-contract` passed in 27.1 seconds; no fast-tier
  steps were skipped.
- **Coverage limit:** these existing tests do not include a same-resource
  sibling-dispatch or stale/mismatched inherited-context assertion. The Node
  reentry case covers one nested child, and the runtime contract checks
  resource-specific lock-path derivation. The pass therefore validates the
  assigned fast workload, not F009 behavior.
- **Disposition:** RUNTIME-F009 remains **unverified**, Medium provisional.
  No supported exclusion failure or security defect was established; no
  runtime or test changes were made. The private fixture needed to resolve the
  remaining supported-use question is deferred to a separately admitted task.
- **Scope deviation after the admitted run:** the required task-completion
  callback started its own registered `test-fast` (reported passed) and also
  started `test-standard:observed`, `test-standard-plus`, and `test-heavy`
  outside this fast-only plan. The completion checker later exhausted its poll
  budget and reported no pending run; no terminal result for those three tiers
  was returned or counted. These callback-started workflows are not evidence
  for F009 and were not requested by the admitted plan.
- **Not run within the admitted investigation:** any new sibling/context
  fixture; live process impersonation, signals, lock recovery, or service
  restart. No additional task-directed retry was started.
