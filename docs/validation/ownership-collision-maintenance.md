# Validation ownership collision repair

## Authority and boundary

Owner-directed gate maintenance for native task 2376, outside live task
admission. No live identity, seal, binding, baseline entry or tier was created
or changed. Separate verification was not selected. This is maintenance
acceptance, not a fast-tier PASS. The baseline catalog contained zero records.

The existing startup-cleanup report and saved reproduction remain unchanged.
Historical manual retirement is neither cleanup confirmation nor validation
success. The historical public-repository-boundary cleanup failure remains
unresolved; this repair does not claim to explain it.

## Starting state and safe quiescence

At execution, the fork had automatically started test-fast. Its canonical
validation lease identified owner PID 323/start ticks 46407 and supervisor
PID 598/start ticks 46653. Cancellation was sent only to that verified owner
through its existing SIGTERM handler. The supervisor subsequently published
finished/reaped proof with code 1; both validation and shared-test-results
leases were released. No uncertain lease was deleted and no application
service was stopped. That cancelled run was not a PASS.

The saved reproduction showed exclusive creation of the same
`ownership.binding.json` failing at the second preflight. The harness reused
one pointer for every command and removed its runtime directory on exit.

## Delivered change

Each run now allocates a separate ownership directory, and each command has
a monotonically numbered pointer, exclusive binding and exclusive output
record. With a parent supervisor the directory lives beside that parent's
proof; otherwise it lives in retained diagnostics. The diagnostics directory
contains an ownership-directory locator. Runtime scratch cleanup cannot
remove those records. Existing nested worker enrollment and finalized/reaped
proof checks remain unchanged, as does exclusive binding creation.

No new supervision, reclaim, resource, or activation control was introduced.
This repairs the existing harness caller. Source in this fork is exercised;
merge/propagation and an admitted full fast-tier run remain outside this
maintenance result. Task 2375 owns the report rebuild and subsequent admitted
fast acceptance. No report, remote CI, ledger, binding, or application change
is included.

## Recurrence requirement map

| Requirement | Delivered cases and assertions | Observed result |
| --- | --- | --- |
| R1 sequential token-bearing commands must not collide | `ci-validation-parity-contract.test.mjs`: two concurrently launched real harnesses under the canonical shared resource, inherited disposable token, nine distinct binding/output/state records per harness; all stages exit zero; no EEXIST | Passed |
| R1 isolated old behavior must be detected | `nested-finalization-fixtures.mjs`: private harness copy reuses one pointer; second/report dispatch denied with EEXIST, original record retained, raw nonzero outcome preserved | Passed |
| R2 evidence outlives runtime scratch and parent finalization | Same file, normal and exit-7 harness cases: observe evidence after harness exit while parent still running; compare pointer/binding/output/state/reaped bytes again after authentic parent finalization | Passed |
| R2 collision cannot replace prior evidence | Existing binding-collision case retains exact pointer/binding bytes, no output publication and no workload dispatch; actual parent finalization releases its private lease | Passed |
| R2 interrupted startup and uncertainty stay fail-closed | SIGTERM/SIGINT/SIGHUP before registration, twice each; no dispatch, real nested proof. Existing supervisor-loss case retains every uncertain private lease and blocks successors | Passed |

The focused selector uses the `nested ` name prefix. Startup and collision
case names were corrected so this supported selection actually includes them.
Assertions were not weakened.

## Bounded execution and results

All maintenance runs used the real serial-lock supervisor, canonical
`validation` then `shared-test-results` coordination, 10-second queue limits,
and 15-second termination grace. No alternative live lock paths were used.
Fixture resources are private and intentionally uncertain fixture evidence is
retained. Command trees contain local contract fixtures and stub application
suites, not application workloads or remote operations.

Local raw evidence is retained under
`generated-artifacts/ownership-collision-maintenance/`:

| Record | Budget after acquisition | Result |
| --- | --- | --- |
| `checks.log`, `exit-status` | 600 seconds | Exit 0: token-bearing parity contract, initial focused nested selection (13 cases), full validation-runtime contract |
| `nested-final.log`, `nested-exit-status` | 240 seconds | Exit 1: 16 passed, 4 failed; newly reached startup/collision fixtures injected faults into lock acquisition helpers instead of the intended nested workload |
| `nested-corrected.log`, `nested-corrected-exit-status` | 240 seconds | Exit 1: 19 passed, 1 failed; readiness-file existence raced its content publication in the new old-pointer fixture |
| `nested-accepted.log`, `nested-accepted-exit-status` | 240 seconds | Exit 0: all 20 focused cases, including startup, collision, normal/error finalization and retained exclusion |
| `package.log`, `package-exit-status` | 60 seconds; 5-second grace | Exit 0: supported `--sync` then `--check`, 62 required archive entries verified |

The first two failed focused runs remain evidence, not ignored baselines.
The startup barrier now targets the intended workload arguments; collision
environment is applied only after lock acquisition. Readiness publication is
atomic, and fixture parent teardown is awaited even on assertion failure.
These specific fixture corrections explain the affected rerun; a passing retry
alone would not establish pre-existing provenance.

The initial parity/runtime source did not change after its passing run.
The final focused run exercised the delivered nested fixture source.
Both canonical leases released after each observed maintenance run.

## Delivered source snapshot

SHA-256:

```text
2ffb297606da325bca76308301a0efdd76e83c74235e35ac4666a91b891f43cb  scripts/test-all.sh
177a79a6a28f5b68673ebf12e8cd429f78568b6756e639b6c5df52e2bf511327  scripts/test/ci-validation-parity-contract.test.mjs
e61173d1622ca5cdfdb97079844fbe2ac8a62445b12559c75265281bd381b9a8  scripts/test/nested-finalization-fixtures.mjs
71b1a4da6555b180d2faa5367eb5e0adf4819171d1459619728ffad5a7185429  scripts/publish-failure-gate.mjs
8b6bc957536a625c92f61ac8fbf342ed32ecbf0b6dd850c687eb51932c7a087b  artifacts/failure-gate-skill.zip
```

The supported distribution now includes the affected harness and regression
files. No skill-definition revision or policy pin changed.

## Handoff

Implementation delivered; focused maintenance acceptance passed. No new runtime
control activation is claimed. Full fast-tier acceptance is not run here and
belongs to task 2375 after this repair is available there. Native task completion
is reported separately by the task interface, not inferred from these tests.
No duplicate follow-up is proposed because that downstream work is already assigned.
