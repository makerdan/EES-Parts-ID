# Standing recovery maintenance

## Scope and authority

Owner-authorized gate/runtime maintenance installed the two supplied recovery
packages and added boot identity only to the existing per-task supervisor
liveness check. This uses the gate-maintenance exception, not live task
admission. No task records/statuses, tiers, budgets, application code or live
recovery state were changed by this maintenance.

The earlier prompt's other-project runner paths were explicitly withdrawn.
No lock-script comparison, caller rewiring, new recovery subsystem, live
recovery, compute restart or runtime activation was performed. Independent
review was not selected. Existing application services need no restart.

## Package installation and pins

Both selected canonical packages were replaced whole using the existing
transactional skill-bundle installer. Exact source bytes, manifest sizes,
file hashes and aggregate fingerprints were checked before replacement.
The archive `main/` wrapper was removed for Failure Gate Unified.

| Identity | SHA-256 |
|---|---|
| Port Authority `standing-quiescent-recovery` safety package | `7d1a118513773befa92239e1d88cbcda14c967e2b86aeff110d403e4cc313722` |
| Failure Gate Unified `standing-lock-recovery` normative package | `93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525` |
| Failure Gate Unified project full-contract pin | `aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d` |
| Previous project full-contract pin | `3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a` |

The project pin covers all four normative files with their canonical paths.
The package fingerprint uses package-relative paths; these are intentionally
different encodings of the same complete normative file set.

The exact prior gate package is retained under `.agents/history/failure-gate/`
using the previous project pin. Its four-file compatibility mapping was added
without rewriting old seals, identities, bindings, results or snapshots.
In-flight work keeps its sealed contract; adoption is prospective.

Before snapshots of both complete packages, the project pin and the source
inventory are retained in ignored
`generated-artifacts/standing-recovery/before/`. These local backups are not a
cross-environment retention guarantee. Original uploaded ZIPs remain available.
The canonical bundle inventory now pins these two explicit source overrides;
other package entries remain unchanged. The existing gate distribution was
refreshed with the new pin, history and test dependency.

## Runtime mapping and regression guard

This checkout has kernel-backed per-task admission transaction locks, not a
second JSON gate-lock owner format. Its durable per-task run owner is
`start.owner.expected` in validation-attempt evidence.

New owners now include `bootId` copied from their original worker registration,
alongside the existing `pid` and `startTicks`. In
`assertNoActiveTaskAttempt`, a differing recorded boot proves that supervisor
dead even if its PID/start ticks coincide with a current process. Same-boot
and legacy owners retain existing process-incarnation behavior.

This is not complete-workload finalization or serial-lease recovery.
`assertAttemptStopped`, original finished/reaped proof, nested-worker evidence,
queue/resource coordination and all other admission/recovery checks remain
unchanged. A retained uncertain serial lease still blocks dispatch.
The existing recovery doc now distinguishes this boundary from the bundled
Port Authority recovery route.

| Requirement | Guard and assertion |
|---|---|
| Previous-boot owner must not be mistaken for a reused live PID | `scripts/test/helpers/gate-owner-identity.mjs`, previous-boot case: identical live PID/ticks with a different boot no longer blocks the per-task check; missing cleanup proof still blocks finalization |
| Same-boot live owner must block | Same helper, same-boot case: exact live incarnation is rejected |
| Legacy behavior must remain unchanged | Same helper, legacy case: absent boot field still rejects a live incarnation and accepts mismatched start ticks |
| New evidence must retain identity | Each helper case invokes the real `beginAttempt` on synthetic private worker registration and asserts saved boot ID/start ticks |
| Old tasks must retain sealed contracts | `scripts/test/task-admission-history.test.mjs`: four historical contracts, including the newly archived four-file revision, preserve seals and original snapshot inventories across cutover |

The three identity cases are included in the existing Failure Gate self-test;
no tier membership changed. Tests run only against disposable fixture records.
No original/private lease is recovered to obtain a passing test.

## Maintenance checks

Raw outputs are retained under ignored
`generated-artifacts/standing-recovery/`. Package fixtures and gate self-tests
are maintenance evidence only, not an ordinary task-tier PASS, actual host
restart acceptance, live recovery acceptance or proof of propagation into
already-running isolated task environments.

- Port Authority core: **12/12 passed** (`pa-core.log`).
- Port Authority recovery: **14/14 passed** (`pa-recovery.log`); these recover
  disposable synthetic leases only.
- Port Authority supervised hardening: **78/78 passed on each of two consecutive
  runs**, exits 0, finished with owned workload stopped
  (`pa-hardening-1.log`, `pa-hardening-2.log`). No manual cleanup between runs.
- Canonical package inventory: **20 packages matched their pinned source bytes**.
- New gate owner cases: **3/3 passed** in a focused maintenance invocation.
- Initial broad gate run encountered the test's obsolete expected revision label
  (`resumable-validation` rather than `standing-lock-recovery`). The expectation
  was updated; the initial failed output is retained in `gate-self-tests.log`.
  The initial new fixture also exposed a test-only return-shape mistake, corrected
  to use `beginAttempt`'s existing `start.id` result before the focused cases passed.
- Final Failure Gate self-test: **75/75 checks passed**, exit 0, including the
  three new owner cases. Its prerequisite admission fixtures also passed, including
  compatibility checks for **all four historical gate contracts**
  (`gate-self-tests-final.log`).
- Gate distribution: **90 required entries verified**. The seven-file before
  snapshot exactly matched the preserved historical gate package.

Delivery and requested isolated maintenance checks are complete. No ordinary
task-tier PASS, live lock recovery, service restart, native task-status change,
new caller or recovery subsystem is claimed. Historical tasks keep their sealed
revision. Further Port Authority runtime activation or applying any other new
package rules was outside this explicitly limited maintenance.
