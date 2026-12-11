# Failure Gate Unified: observed-long-runs update

## Scope and source

The owner authorized replacement of every file in the canonical
`.agents/skills/failure-gate-unified/` package with the attached
`observed-long-runs` archive. The existing transactional skill-bundle installer
replaced the complete seven-file package, stripping only the archive's `main/`
wrapper. No other canonical skill or runtime mirror was selected.

The archive SHA-256 is
`75b289593871efffa150023d087973f9a6f43d1fe631cfc9066b9d7493ed92ce`.
The complete prior seven-file package and related active pin records were
snapshotted before replacement under ignored
`generated-artifacts/failure-gate-observed-long-runs/before/`; the tracked
historical copy is preserved under `.agents/history/failure-gate/`.

## Revision and compatibility

| Identity | SHA-256 |
|---|---|
| New package revision `observed-long-runs` normative contract | `fbabc043ffa91c5c03a5d6b8fbf7f8c533d1f1ec6293f0eba53c5540ebd1fc59` |
| New canonical-path runtime pin | `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14` |
| Previous canonical-path runtime pin | `a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93` |

The new full-contract pin includes all four normative files. The previous
package and pin remain exact historical material with their original path and
file inventory. Existing task seals, reservations, IDs, bindings and results
were not rewritten; in-flight tasks keep the revision they were sealed under.
The independent canonical-package inventory and published Failure Gate
distribution were updated to match the new source and preserve the additional
historical snapshot.

## Adopted guidance

The new definition requires long bound-tier runs to use the agent's background
tools, keep the workspace awake when supported, arm a bounded one-time check-in,
and report the result without requiring the owner to ask. A check-in with no
new output is treated as stalled and stopped; orphaned running attempts are
reported as interrupted before further task validation work. This is tool
guidance only: no watcher, recurring check-in service, runtime, runner, tier,
budget or application behavior was added or changed.

`replit.md` and `docs/validation/task-admission.md` now identify the new
revision. Maintenance tests and package-integrity results are recorded after
execution below.

## Maintenance checks

- The incoming ZIP passed archive integrity validation. Both attached copies
  had the same archive digest and all seven payload file hashes matched the
  installed canonical package.
- `node scripts/test/canonical-skill-bundle-contract.test.mjs`: **20 canonical
  skill packages verified byte-for-byte**.
- `node scripts/test/task-admission-history.test.mjs`: **six historical
  revisions passed**, including the immediately previous four-file pin.
- `node scripts/test/failure-gate-contract.test.mjs`: the first foreground
  attempt exceeded its 300-second command limit. A background rerun exited 0
  with **76 checks passed**.
- `node scripts/publish-failure-gate.mjs --check`: **117 required distribution
  entries verified**. The test also confirmed the distribution includes the
  preserved prior package.
- Current contract pin recomputation and `git diff --check`: **passed**.

These are package and gate-maintenance checks, not an ordinary task-tier PASS,
runtime activation, live-run acceptance or propagation to existing isolated
workers. No runners, tiers, budgets, application code or task records changed.
