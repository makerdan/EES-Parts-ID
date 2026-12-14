# Safe stale-lease recovery delivery

## Scope and disposition

Task #2342 delivered owner-directed runner maintenance under the existing
Failure Gate maintenance exception. No live local task identity, reservation,
seal, binding, baseline entry or admission/completion transport was created or
changed. No application code, service workflow, tier membership or canonical
skill revision changed. Separate verification was not selected.

**Delivered:** explicit exact-target guarded recovery for authentic finalized
current-boot local leases, private evidence preservation, regression coverage,
distributed helper synchronization and operator/downstream guidance.

**Still blocked:** uncertain prior-boot, copied/unknown-origin and unfinished
ownership. Existing local capabilities cannot prove cross-boot execution
environment continuity. This is the plan's fail-closed boundary, not a claim
that old-boot recovery was enabled. Task #2335 owns the separate host-attestation
investigation; its status supplies neither capability nor authorization.

No actual recovery or cancellation was performed outside disposable fixtures.
Task #2332's isolated environment was not accessed or changed. Its exact current
target, supported update/control route and applicable authorization must be
established there before any action. Its task-local work must be preserved;
ordinary amendment/admission and required `test-standard` remain its own work.
The current maintenance is not #2332 completion evidence.

The initial accessible inventory found an actively owned validation lease, unlike
the older planning snapshot. The maintenance checks queued behind it through
the existing `validation` resource, without signaling its owner or deleting any
lease/guard. The first maintenance acquisition then occurred normally after that
owner released. Maintenance's own normal acquisition/release is not an operator
recovery of the preceding run.

## Exact observed checks

The supported serialized maintenance route was:

```sh
SERIAL_LOCK_TIMEOUT_MS=900000 SERIAL_LOCK_BUDGET_MS=300000 \
node scripts/serial-lock.mjs --resource validation --priority 2 -- bash -c \
'set -e; node scripts/test-port-authority.mjs; node scripts/publish-failure-gate.mjs --sync; node scripts/test/failure-gate-contract.test.mjs; node scripts/publish-failure-gate.mjs --check'
```

Observed:

- `test-port-authority.mjs`: **73 passed, 0 failed**.
- Distribution synchronization: **52 required entries verified**, archive refreshed.
- `failure-gate-contract.test.mjs`: **failed** at
  `CLI maximum evidence threshold takes precedence over its environment value`.
  Its fixed `2026-08-01` disposable evidence date was 102 days old on
  2026-11-11, exceeding the test's 100-day CLI threshold. The process exited 1;
  the final archive check in this first command was **not run**.

That first result remains failed in
`.local/maintenance-evidence/lease-recovery/checks.log`.
The correction is limited to the owning disposable contract fixture: use
yesterday's UTC date, keeping it stale at the environment threshold of zero
but fresh at the CLI threshold of 100. This still detects a CLI-precedence
regression and does not change runtime thresholds or the real baseline catalog.
No pre-existing baseline waiver or passing-retry provenance is claimed.

Only the affected package contract/synchronization was rerun:

```sh
SERIAL_LOCK_TIMEOUT_MS=900000 SERIAL_LOCK_BUDGET_MS=240000 \
node scripts/serial-lock.mjs --resource validation --priority 2 -- bash -c \
'set -e; node scripts/publish-failure-gate.mjs --sync; node scripts/test/failure-gate-contract.test.mjs; node scripts/publish-failure-gate.mjs --check'
```

Observed terminal exit **0**:

- Archive refreshed for the corrected fixture.
- Failure Gate contract: **71 checks passed**, including admission/history
  fixtures using the delivered recovery dependency.
- Final package comparison: **52 required entries verified**.

The terminal log is
`.local/maintenance-evidence/lease-recovery/package-recheck.log`.
The earlier 73-case lock result remains applicable: no executable lock,
supervisor, recovery or lock-fixture code changed after that pass. Syntax checks
on changed JavaScript, Python `ast.parse`, and `git diff --check` also passed.
These are maintenance checks, **not an ordinary bound-tier PASS**. No broad
`test-fast`, `test-standard`, alternate tier or second completion run was
dispatched by this maintenance.

## Requirement-to-evidence map

| Requirement | Actual detecting assertions and disposition |
|---|---|
| R1 — exact identity, provenance, no protected overlap | `lease-recovery-fixtures.mjs` obtains real subreaper finalization after a command exits 7, then kills only its stopped fixture owner. The positive call verifies current boot/namespaces and exact full lease hash. Negative cases retain byte-identical exclusion for prior boot, copied namespace, legacy/missing/unreadable/symlink/unfinished proof, live owner/worker, wrong token/hash and absent reason/authorization. Prior-boot continuity remains unavailable and denied. |
| R2 — preserved evidence, concurrency and failure safety | Positive case checks exact original lease and worker snapshot in one distinct immutable recovery record, unchanged original proof, preserved exit 7 and unchanged guard inode. Concurrent calls permit only one success; absence and replacement/same-token-changed-identity retries cannot release anything. Partial-record conflict, denied record write and injected post-unlink directory-sync failure retain/restore exact exclusion. An identical preserved intent can subsequently finish safely. Missing `reaped.json` stays absent. |
| R3 — normal locking and no fabricated success | Normal successor acquisition/release succeeds only after allowed recovery; wrapped command argument `--recover` remains a command argument. Existing 70 lock/finalization/process-tree cases plus three recovery/compatibility cases pass. Recovery publishes no worker finalization or validation completion result; original failure code remains 7. |
| R4 — downstream scope and preservation | `stale-lease-recovery.md` identifies the documented Apply-to-main source delivery route, lack of proven propagation/update into an existing isolated task, exact-target pre-use refresh and authorized supported cancellation requirements. No runtime records copied, task work merged/relocated, admission changed or actual #2332 action taken. |
| R5 — distribution and honest maintenance evidence | Packaged recovery helper/operator guidance and both admission fixture dependency lists updated. 73 lock cases, 71 contract checks and 52-entry archive comparison observed as above. Initial package-fixture failure retained, corrected narrowly, real baseline unchanged. |

## Tested source identity

Executable/test snapshot digest:
`5bf33987aea24ab76d85b1b6475be0946884c89b85e29d94859c9870804be48f`.
This is SHA-256 of newline-delimited `sha256sum` output in this exact order:

1. `scripts/serial-lock.mjs`
2. `scripts/serial-lock-critical.mjs`
3. `scripts/lib/lease-recovery.mjs`
4. `scripts/lib/worker-proof.mjs`
5. `scripts/owned-worker.py`
6. `scripts/test-port-authority.mjs`
7. `scripts/test/lease-recovery-fixtures.mjs`
8. `scripts/test/failure-gate-contract.test.mjs`
9. `scripts/test/task-admission.test.mjs`
10. `scripts/test/task-admission-history.test.mjs`
11. `scripts/publish-failure-gate.mjs`

Refreshed `artifacts/failure-gate-skill.zip` SHA-256:
`9078c8b2721d11ceb5f842e98fb98eeb236e06a120babb7b446ea8b08003281a`.
The package contract compares every required archived byte with current source.

## Handoff and rollback

Use the actual command, authorization/evidence checklist, owner/waiter and
lease/persistent-guard distinctions, blocked next steps and rollback guidance
in [the operator guide](stale-lease-recovery.md). Source delivery is staged
pending the normal task merge; live recovery activation, actual restart
continuity and cross-environment propagation are not established by fixtures.

Rollback source only if needed, retaining all worker proofs, recovery records,
guard inodes, admissions and failed attempts. Never recreate an old lease over
a successor or roll runtime history back with code.

Follow-up guidance was read. No duplicate suggestions were published: #2332
already owns downstream admission/standard continuation, and #2335 owns the
separate host-attested recovery investigation.
