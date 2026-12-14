# Validation interruption reconciliation

## Disposition — 2026-12-01

Owner-directed maintenance for task #2445 stopped at the affected-executor
access boundary required by step 1. **Operational assessment: BLOCKED. Reported
workload: lacking trustworthy terminal evidence accessible to this maintenance
executor. Recovery: NOT ATTEMPTED.** This is neither a validation PASS nor a
safe-denial invocation of recovery.

No gate runtime, application, admission, binding, seal, ledger, baseline, native
task status or live recovery record was changed. No process was signaled and no
lease was released. No application workload or ordinary validation tier ran.
Separate independent verification was not selected.

The platform subsequently reported #2435 as **MERGED** during this investigation.
That update was not performed by this maintenance and does not supply the
missing run result or cleanup proof. Do not resume a merged task to obtain it.

## Fresh evidence and actual access boundary

Inspected source revision: `25d87655dcd7e89df76b2d131001ad67001a41dc`.
Local observation time: `2026-12-01T01:09:36.719Z`.
The only workspace found by the bounded `/home/runner` depth-three directory
search was `/home/runner/workspace`. This does not enumerate inaccessible task
containers or prove that historical evidence was destroyed.

| Read-only probe | Observed result |
|---|---|
| Supported validation-service lookup of `aJm8UsMfpZU0azv3gm0LT` | `found:false`, commands empty; service reported the run not found. No terminal command result or execution location returned. |
| Exact observer-ID filename search in `validation-runs` and `.local/validation-attempts` | No `7444a3c1-8027-4179-897e-0794d30c3970` artifact found. |
| Exact attempt-ID filename search in those directories | No `cfca5b30-f558-48c9-9a4a-f25de4f0d8ce` artifact found. |
| Bounded content search for all three reported identifiers | No match in accessible run records, attempts, validation recovery records or `.local/failure-gate`; `rg` returned 1 (no match), not a test failure. Files larger than 256 KiB were excluded, so this is not an exhaustive large-file search. |
| Local runtime tools | Node `v24.13.0`, Python `3.11.14`, `/usr/bin/flock`; these describe this fork only. |
| Baseline catalog | Version 1, zero records. No ignore was introduced. |

The supported service read was
`getValidationRun({runId:"aJm8UsMfpZU0azv3gm0LT"})`; it did not start,
stop or modify a validation. The shell searches used `find` with finite depth
and `rg --max-filesize 256K` over the named evidence directories.

The accessible lease SHA-256 is
`e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94`,
not the historical reported target
`1c6571cc5ae452d4ddab7e076fd3a5b9e780c31fbbe76736916194e00609ea89`.
Its owner incarnation is `163017/262291` and worker incarnation is
`163070/262443` (PID/start ticks). Neither numeric PID was present locally.
These absences do **not** establish the reported workload's termination.

The local retained state says `running`, records boot
`ec5727b0-cc56-4b34-9c11-201976b08c39`, PID namespace
`pid:[4026532694]` and mount namespace `mnt:[4026532691]`.
This maintenance environment instead has boot
`a32c4ccd-56d3-4a53-bc05-8acd3d1ae602`, PID namespace
`pid:[4026532610]` and mount namespace `mnt:[4026532607]`.
The accessible proof tree has 15 entries, 1,997 file bytes, three state files
and no `reaped.json`. It does not reproduce the reported large-evidence failure.
It was inspected read-only, not copied into a recovery target.

The missing capability is access to the **actual affected execution filesystem,
original supervisor evidence and its current exact lease**, together with a
supported association of those artifacts to the reported run. The service
lookup provides no way to reach that executor. This fork is not a substitute.

## Source comparison and recurrence coverage

The current fork contains both already-delivered repairs:

- `observe-validation.mjs` reconciles its observation deadline through `status`
  and returns pending exit 75 only for an active worker. Its runtime-contract
  fixtures cover persisted success, persisted failure, worker loss, reused PID
  and active-worker deadline states.
- Same-boot recovery uses bounded separate evidence archives, preserves originals
  and still requires original-supervisor ECHILD and complete nested finalization.
  Its recovery fixtures cover old-limit overflow, immutable preservation,
  missing/conflicting proof, changed evidence, unsafe files, interrupted archives
  and guarded exclusion of successors.

Read-only source fingerprints:

| Source | SHA-256 |
|---|---|
| `scripts/observe-validation.mjs` | `9c87f59ce22f5a1f620fc1cc72c5e32a35dd3e28de56ccd4a04f3bf9b69f7e79` |
| `scripts/lib/lease-recovery.mjs` | `947951c98ea33c9004c8b3bbe47cc05932d92930651c455f60e98e4abbf40e18` |
| `scripts/lib/serial-lock-owner-recovery.mjs` | `79f81cada2d746621b0533162de554a8a58ac531d569d5b6c5c1984135728e81` |
| `scripts/lib/recovery-evidence.mjs` | `b1d1ef2271308685a458b73d8255cfc7fbccc323a82dceba3d4848990420f775` |

These observations establish source presence in this fork, **not** propagation,
dependency parity, test execution or correctness in the inaccessible executor.
No additional remaining gate defect was reproduced, so no code repair or duplicate
regression test was authorized by the conditional implementation scope.

R1 (observer lifecycle) and R2 (large evidence and cleanup integrity) therefore
remain unverified at the actual failing boundary. The existing finite archival
envelope was not increased: 4,096 entries, 4 MiB aggregate source bytes, 64 KiB
per file, directory depth 16, 256 KiB aggregate path metadata, 6 MiB per archive
and a two-second assessment deadline. A digest is not cleanup proof.

## Maintenance checks and recovery outcome

Per the explicit step-1 stop condition, the following were **NOT RUN**, with no
exit code or passing result claimed:

- `node scripts/test/validation-runtime-contract.test.mjs`
- `node scripts/test/same-boot-recovery.test.mjs` (which owns the lease and owner
  recovery fixtures)
- `node scripts/test-port-authority.mjs`
- Gate/runtime distribution checks; no executable/package source changed.

Running disposable tests in this fork would not identify the affected executor
or establish its terminal status. Historical passing maintenance results in
`owner-authorized-lock-recovery.md` remain historical, not fresh results here.
The initial combined discovery shell commands returned nonzero for empty glob
or no-match searches; they were inspection commands, not executed test suites.

**No owner-recovery command was invoked.** There is no recovery exit code,
safe-denial receipt, release receipt or new live claim to report. Exact target
authority, original-supervisor reaping, owner/worker termination and complete
nested finalization for the reported run could not be inspected.
Exclusion and all original evidence were preserved.

## Continuation in the affected environment

1. Do not launch application work, resume #2435 or infer validation success from
   its merged status. First obtain supported read access to its historical
   execution environment and locate the exact run, observer, attempt and lease.
2. Inspect that environment's actual runner, observer, selected policy and
   dependencies against the delivered fixes above. Separate a service polling
   limit from observer deadline, workload termination and missing finalization.
   If the observer record exists, the supported status command is:
   `node scripts/observe-validation.mjs status 7444a3c1-8027-4179-897e-0794d30c3970`.
   It can reconcile observer state; it cannot prove lease cleanup.
3. Run the owning maintenance fixtures there only after confirming their finite
   owned supervision. Preserve each real terminal result; pending, timeout,
   skipped and unobserved are not passing results.
4. Refresh exact lease bytes/hash, owner and worker incarnations, boot and
   namespaces, authentic original reaping and every nested publisher again.
   Reject changed or ambiguous targets. Outside inherited lock context, and only
   when this task's exact-target safety preconditions hold, the supported command
   template is:

   ```sh
   node scripts/serial-lock.mjs --owner-recover --resource validation \
     --lease-sha256 "$FRESHLY_VERIFIED_AFFECTED_LEASE_SHA256" \
     --task-reference '#2445' \
     --reason 'Owner-directed reconciliation of the reported validation interruption' \
     --environment-evidence "$FRESH_AFFECTED_EXECUTOR_AND_EXACT_RUN_ASSOCIATION"
   ```

   The variables are deliberately unresolved: no current affected hash or
   executor association was established here. Do not fill them with this fork's
   lease or a historical claim. If required proof is missing, retain exclusion
   and report the exact missing capability; do not manufacture receipts, signal
   processes, delete locks, substitute prior-boot recovery or retry another lease.
5. Preserve #2435's existing admission, seal and standard tier. If a later
   application run is actually authorized despite the now-merged task state,
   resolve its single-run restriction explicitly through the supported
   `task-admission.mjs amend` route before dispatch. Use the existing executor
   and an observable registered route through terminal status. Neither amendment
   nor application execution was performed or authorized by this report.
