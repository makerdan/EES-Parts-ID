# Prevent stranded validation leases

## Scope and disposition

Owner-directed Failure Gate maintenance; no live admission, ID allocation,
binding, seal, ledger, baseline waiver, tier workload or production budget was
changed. Classification: material concurrency/lifecycle, reliability and
existing error-path repair. The approved normal Regression Guard declaration
covers R1–R3. Separate independent verification was not selected.

Preflight selected the canonical `.agents/skills/failure-gate-unified/` package
and its maintenance reference. The applicable project pin was
`cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135`;
Regression Guard was
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The baseline catalog parsed as version 1 with zero records. Starting source:
`a9324b5fe648093eb1aba5c0fec747a01dee7de5`; the initial worktree was clean.

The intended adequate ordinary tier remains `test-standard`, whose cumulative
registry includes `port-authority-contract`, `validation-runtime-contract`,
`failure-gate-package-sync`, and `failure-gate-contract`. This maintenance does
not bind or run that tier. Scoped fixture success is not ordinary tier PASS.

## Confirmed causes and delivered ownership protocol

**GATE-F001:** ancestor escalation formerly signalled every transitive
descendant, including another resource's publisher and release helpers.
`spawnOwned` now atomically enrols its caller before supervisor spawn; the
supervisor completes that enrolment with its own incarnation before registration
and dispatch. Work inherits the immediate supervisor's private parent pointer.

Cleanup selects outermost enrolled live caller trees, or their independent
supervisors after caller loss. It sends incarnation-bound cooperative requests
with monotonic workload-kill and finalizer deadlines. Workload processes outside
those boundaries still receive TERM/KILL. Each nested supervisor owns escalation
and reaping inside its boundary; its caller remains available for guarded
release, including acquisition/release helpers. Zombie callers are not treated
as live boundary roots.

The existing outer wrapper allowance is unchanged: `2 * grace + 10 seconds`.
When nested finalizers exist, the Python supervisor uses at most nine seconds of
that existing allowance for their drain, leaving one second for its own exit
observation. Deadlines shorten down the hierarchy and do not reset with each
poll. Uncooperative callers have a finite uncertain outcome, not indefinite
exemption or successful release. Ancestor ECHILD must also be accompanied by
matching nested finished/reaped records; it cannot replace an inner publisher.

**GATE-F002:** missing/non-executable commands formerly entered generic uncertain
cleanup even when `Popen` had already waited for the failed exec child.
Those two ordinary errors now return 127/126 respectively, but publish terminal
failure only through the existing ECHILD and durable state/reaped path. Reaping,
discovery and storage failures still retain exclusion. A successor never creates
proof for a previous worker.

**Caller integration discovered during maintenance:** `test-all.sh` deletes its
scratch directory after a finished step. Nested proof therefore lives under its
ancestor's evidence directory, not under caller-disposable scratch. Enrolled
standalone evidence is not individually deleted by `cleanOwned`. This preserves
proof until the containing ownership lifetime ends.

## Actual caller chain and acceptance boundary

Source inspection confirmed:

- Root tier commands acquire `validation`, then `run-tier.mjs` launches each
  step through `owned-command.mjs`.
- Registered steps acquire `ports`, `codegen`, or `shared-test-results`.
- `lib/api-spec/package.json` also wraps generation with `codegen`.
- `test-all.sh` reenters `shared-test-results` and supervises preflight, suites
  and reporting with further owned commands.

The regressions execute real acquiring serial wrappers through a real
`owned-command` intermediary with private paths and two consecutive sequences
per supported mode, without manual lease/process cleanup between sequences.
These are **private caller-boundary observations**, not activation of the live
standard/codegen/ports/package-test workloads.

Live acceptance could not safely be obtained: this workspace contains an
unfinished prior-boot validation lease. Its presence is not evidence about
task #2353's inaccessible isolated execution. That task's original execution log
and exact stale lease identity remain inaccessible here; no historical cause,
recovery, overlap or propagated repair is claimed. Cross-environment tracing
remains with #2355; inventory/reconciliation remains with #2354; queue-result
changes remain with #2356. No broad standard/heavy run was launched.

The first runtime-contract attempt also exposed a fixture-isolation defect:
its synthetic package-test setup used the workspace shared-results path.
Deleting scratch erased nested proof, and that run left the exact attached
lease unfinished. The subsequent invocation blocked rather than reclaiming it.
The fixture now supplies private lock/queue paths. The original uncertain lease
and proof were preserved, not reconstructed, released or manually deleted.
This is a new maintenance observation, not a baseline waiver or an explanation
of the historical incident.

## Requirement-to-delivery map

| Label | Recurrence | Delivered case and detecting assertion |
|---|---|---|
| R1 / GATE-F001 | Ancestor escalation destroys inner resource finalizers | `scripts/test/nested-finalization-fixtures.mjs`, invoked by `test-port-authority.mjs`: equal/unequal grace, timeout, normal-exit survivors, original failure, outer-wrapper loss and inner-wrapper loss. Readiness plus a Python first-KILL barrier holds the inner publisher beyond ancestor grace. Assert publishers still live, successors cannot cross the barrier, signal-ignoring leaves are gone, unrelated processes survive, exact lease/owner/worker proof matches, and both resources admit/release successors twice. |
| R1 caller lifetime | Harness scratch deletion erases nested proof | `worker-finalization-fixtures.mjs`: actual owned-command step fails 7, caller removes scratch, enclosing resource must still finalize/release with result 7 and admit a successor. |
| R2 / GATE-F002 | Failed launch strands an attached lease despite ECHILD | `worker-finalization-fixtures.mjs`: missing and non-executable commands return 127/126, publish matching finished/reaped documents, release the lease and admit successors. |
| R3 | Fixes release unknown work or turn failure into success | Nested supervisor-loss case kills only the fixture's paused exact publisher; assert both leases remain, neither proof becomes finished, successors time out and unrelated processes survive. Failed-launch storage/reaping faults must retain exclusion. Existing invalid/unreadable/missing proof, publication, watchdog-loss and release-fault controls remain. Original 7/124/cancellation outcomes are checked, not relabelled PASS. |

## Supported cancellation guidance

Request cooperative cancellation of the exact owning wrapper after verifying its
incarnation. Keep its supervision tree alive until authentic per-resource
finalization and guarded release are observed. Nested workload termination is
coordinated; release helpers are not blanket-killed at the ancestor's KILL time.

An arbitrary host action that SIGKILLs every supervisor cannot be made safe by
this protocol. Missing processes, old heartbeats, stopped tasks, missing leases
and ancestor exit are not substitutes for proof. Preserve uncertain leases and
use only the supported reconciliation route; never delete a guard, choose a new
live lock path, manufacture terminal records or promote fixture PASS to recovery.

## Evidence

Delivery date: 2026-11-11. Retained local logs are in the ignored
`generated-artifacts/task2357-maintenance/` directory; uncertain fixture leases
remain separately in `.local/retained-worker-fixtures/`. Generated logs are not
part of the merge or distributed package.

| Maintenance command | Observed result |
|---|---|
| `node scripts/test-port-authority.mjs` | Delivery pass: **92 passed, 0 failed**, exit 0. `port-delivery.log`. Includes fourteen successful consecutive nested sequences (two per supported mode), plus the killed-supervisor negative and launch/storage/reaping/scratch controls. |
| `node scripts/test/failure-gate-contract.test.mjs` | **71 checks passed**, exit 0, including disposable admission/history checks. `gate-contract.log`. This is maintenance evidence, not live admission. |
| `node scripts/test/validation-runtime-contract.test.mjs` | Complete isolated contract **passed**, exit 0. `runtime-delivery.log`. Real disposable admitted-runner recovery plus ordinary/timeout synthetic setup reporting passed; the intentionally failing/unfinished observer controls in its log are not failed assertions. |
| `node scripts/publish-failure-gate.mjs --sync` and `--check` | Refreshed the existing archive and verified all **57 required entries**. No new runtime dependency, tier member or validation command was added. |

The first lifecycle run passed 87 cases before the additional negative/scratch
cases were included. An expanded run failed an overly narrow test expectation
that unknown cleanup must always return 4. The initiating cancellation
legitimately remained 1 under existing wrapper semantics. The corrected test
requires nonzero **and** retained leases, blocked successors, absent fabricated
proof and exact owned teardown. The delivery pass exercises all those assertions.

The first runtime-contract run found scratch-proof deletion and the fixture's
workspace lock usage. After those repairs, a concurrent full-contract retry hit
the unchanged 20-second synthetic canonical-tier fixture bound. A focused
ordinary-setup diagnostic completed with its expected failure result and full
setup summary in 15.7 seconds. A passing retry establishes intermittency only:
neither failed run is classified as pre-existing or waived, and no fixture or
production budget was increased.

The timed-out private retry still used the test's former unconditional directory
teardown. Its log survives, but that deleted private directory is not available
as cleanup evidence and was not reconstructed. The final fixture now keeps
uncertain lock/proof directories under the workspace's retained-fixture root
instead of unconditionally deleting them from temporary storage.

After the 92-case pass, the ancestor check was tightened to compare every
enrolled identity field and require an integer failure code in range. The added
`ancestor proof validation rejects every mismatched nested identity` case
directly exercises that Python function against private non-authorizing
records, checking all eleven identity fields and five invalid code values.
Its focused check passed (`nested-proof-controls.log`). The complete affected
finalization/nested fixture groups were also rerun against the delivered
snapshot; that is scoped maintenance evidence, not a filtered tier PASS.
Both exported fixture groups, using the existing Port Authority harness, passed
**27 cases, 0 failures**, exit 0 (`finalization-delivery.log`). This final pass
includes the new identity controls and all fourteen consecutive supported
nested sequences on the SHA-256 snapshot below. The earlier full 92-case run
preceded only this stricter nested-proof predicate and its added unit case;
it is not represented as a newly executed 93-case full run.

Delivered implementation/test SHA-256 identities:

```text
134e3421cb92c1705cd7bcc53225c19be894c2fd02722c2f3a7f212364b5b0d5  scripts/owned-worker.py
5f05abebff29f33e29836a12a4bbbe12ce62dd3fc06ee2ec88de6d95baae2996  scripts/lib/owned-worker.mjs
969886f8e94a10acbfd87763b739f55ed00a3ca5ec3a8d31675641651f919162  scripts/test-port-authority.mjs
5c0228db63acaa0a0ceafac5d8dc0621c575bf774c39c4f00a08eeea95014fc0  scripts/test/worker-finalization-fixtures.mjs
092fadeee229373b49ff602705a48d4a969b10a5e0cde14ca616420b4e3e8f22  scripts/test/nested-finalization-fixtures.mjs
c560db60fb31ea15bf73eb634bc94c9549523dd98bc2e04bb121f12bd3f18f4c  scripts/test/validation-runtime-contract.test.mjs
```

R1 detects the former blanket signalling because the paused inner publisher
would be killed before its barrier opens and its authentic proof/successors
would fail. R2 detects the former generic exception path because it returns 4
without proof rather than 127/126 with safe release. R3 independently asserts
uncertainty retention, not merely eventual process absence.

Implementation is delivered with passing private maintenance evidence. Live
caller acceptance/activation and ordinary `test-standard` remain **BLOCKED** by
the retained uncertain ownership described above. No historical recovery,
full-tier success, propagation into another executor or host-wide cancellation
guarantee is claimed. Use the existing reconciliation/tracing tasks rather than
duplicating them as new follow-ups. The package includes the updated runtime
support; its installation elsewhere still requires that environment's own
supported transition and acceptance.
