# Same-boot cleanup repair in Main

## Authority and outcome

Owner-directed bounded gate maintenance, explicitly selected for Main.
This is not resumption or completion of cancelled task #2364, nor a completion
record for queued tasks #2372 or #2373. No live identity, seal, binding, ledger,
workload, canonical skill or baseline was changed. Separate review not selected.

**Implementation delivered in part; runtime acceptance BLOCKED. Neither
historical lease recovered. No task-tier PASS.**

## Confirmed historical sequence

The retained diagnostic
`generated-artifacts/parity-eexist-maintenance/reproduction-after-recovery.log`
records EEXIST on the exclusive ownership binding, followed by missing nested
state and missing shared-test-results reaping proof. The retained enrollment
has no completed child identity/state. The Python supervisor requires nested
finished/reaped evidence before its own terminal publication; an exception
there preserves exclusion. Thus missing nested publication propagates to the
outer validation worker. The already-delivered setup exception/registration
repair addresses this initiating wrapper exit.

This sequence preceded the later native cancellation. Cancellation is not
established as its initiating cause. Exact scheduling of the historical child
loss cannot be reconstructed from these files. Code 1 in a `cleaning` record
is an observed failure outcome, not proof of completed cleanup.

## Additional source repair

`scripts/owned-command.mjs` previously forwarded cancellation immediately even
while `readyOwned` was waiting. Python installs handlers before registration,
so a signal before that point could terminate its publisher with the default
signal action. This is a source-confirmed startup race, not a claim that it
caused the historical incident.

The wrapper now remembers cancellation until actual registration, never
dispatches cancelled startup work, and then requests the original supervisor's
bounded cleanup. Repeated cancellation/setup paths share the existing stop
timer rather than replacing it. Registration timeout still terminates
unsuccessfully and retains uncertainty; no missing proof becomes success.
Existing post-registration cleanup, deadlines and proof verification remain.

## Regression Guard

**Covers:** R1: startup cancellation kills the publisher before registration;
R2: cancelled startup dispatches work; R3: wrapper claims cleanup without
matching nested proof.

**Test location:** `scripts/test/nested-finalization-fixtures.mjs`, the three
SIGTERM/SIGINT/SIGHUP pre-registration cancellation cases.

**What it checks:** A private Python startup barrier permits cancellation of
the actual wrapper before nested registration. Two sequences per signal require
nonzero exit, absent dispatch sentinel, released fixture outer lease, and
preserved matching finished/reaped proof plus terminated identity for nested
and outer workers. Fixture files remain under the existing retained fixture root.
These tests are added, not executed.

### Requested coverage reconciliation

| Requested scenario | Coverage / current evidence |
|---|---|
| Failed workload terminal cleanup | Existing nested `failure` sequences; not rerun |
| Cancellation during cleanup; nested ownership | Existing cancel-equal/cancel-unequal and delayed nested sequences; not rerun |
| Startup cancellation | New three-signal cases, twice each; not run |
| Setup binding collision | Previously added binding-collision case; not run |
| Supervisor interruption / surviving descendants | Existing nested supervisor-loss and worker-finalization cases; not rerun |
| Missing/unreadable proof | Existing lease-recovery rejection variants; not rerun |
| Authentic recovery, original evidence, no fabricated completion | Existing lease-recovery authentic-evidence case; not rerun |
| Replacement races / repeated recovery | Existing lease-recovery concurrent/replacement cases; not rerun |
| Exact validation/shared-test-results resource-specific recovery | No new recovery route delivered; additional exact-resource acceptance remains unresolved |
| Interruption at every proof-publication boundary | Existing finalization/interrupted-release cases are not claimed as complete coverage of every publication boundary; remaining coverage not delivered |

No new tier or filter was introduced. Runtime fixtures belong to the existing
Port Authority contract coverage. Their private leases do not authorize running
the enclosing suite outside current live coordination.

## Checks actually performed

- `node --check scripts/owned-command.mjs`: exit 0.
- `node --check scripts/test/nested-finalization-fixtures.mjs`: exit 0.
- `git diff --check`: exit 0 before this handoff was added.
- `node scripts/publish-failure-gate.mjs --sync`: refreshed the existing
  distribution and verified 58 required entries, including updated wrapper
  bytes. Canonical skill bytes unchanged.

These are syntax, patch and distribution checks, not runtime regression results.
No broad or focused runtime suite was dispatched through an alternate lease.
Acceptance remains blocked by the original uncertain resources.

Source SHA-256 at the checks:

- wrapper: `1ad255929454c08f11fdd7add67fb5d79925ee17c89a93d5b3f1b9c1a9c5727b`
- nested fixtures: `57a44524e64a7013b3534f3589ea7176e087959d0833ab9460dbdd30476461e0`

## Historical recovery disposition

Both lease hashes remain identical:

- validation: `ee2f5e0b7f86b6c6256fc8a2e8fdfa13c488d2de6831b2e5a4de0fa8be771769`
- shared-test-results: `b43217d4509ecdb9fbd827ec7d007ab980c80b1513ad1eb4fb8b666ddcf50b61`

Neither has authentic finalization or a pre-existing immutable association with
a host termination domain covering every original descendant. The completed
host-containment investigation found no retrospective local capability.
Owner authorization is sufficient for this maintenance but cannot supply that
technical association. No same-boot safeguard was relaxed.

The available escalation is a Replit Support request for host-side investigation
of the original execution domain and whether an authoritative exact-domain
termination operation/record is available. Availability of support is not proof
that such an attestation can be supplied. No supported local operational recovery
is currently established. Ordinary workflow restart is not that proof. A whole
workspace stop/restart is not performed or proposed as an automatic remedy;
any disruptive host action needs an explained boundary and owner confirmation.

## Rollback and continuation

Source-only rollback: reverse this turn's cancellation changes and new fixture
cases, then use the existing publisher to resync the archive. Preserve this
handoff, all prior logs, every lease and proof tree, and any identities/results
issued meanwhile. Do not restore old lease bytes over a successor.

No application validation or worker was resumed. Queued overlapping tasks must
reconcile this delivered source before implementing; native status was not
changed. Full requested repair and regression acceptance remain incomplete,
not silently deferred to a new task.
