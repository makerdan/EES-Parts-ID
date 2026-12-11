# Two retained resources: Main assessment

Assessment for #2370, performed at the owner's request on 2026-11-14.
Owner-directed gate maintenance; no live admission or validation PASS.
#2364 remains stopped. This assessment does not authorize dependent execution.

## Findings

Both active lease hashes still match the diagnostic handoff:

| Resource | Lease SHA-256 | Disposition |
|---|---|---|
| validation | ee2f5e0b7f86b6c6256fc8a2e8fdfa13c488d2de6831b2e5a4de0fa8be771769 | Recovery blocked |
| shared-test-results | b43217d4509ecdb9fbd827ec7d007ab980c80b1513ad1eb4fb8b666ddcf50b61 | Recovery blocked |

Both root worker records retain `phase: cleaning`, code 1, and no
`reaped.json`. Recorded boot `d89df9e3-641e-4558-80a1-1ed2db8bc445`
matches the inspected current boot. Recorded PID and mount namespaces also
match the current inspection namespace. Both owner and worker PIDs are absent;
both queues are empty. No matching validation wrapper/supervisor processes were
visible. These observations do not prove historical descendant termination.

The validation root still depends on the unfinished shared-test-results worker.
Its two other enrolled children have finished/reaped records. Within
shared-test-results, one enrolled child has finished/reaped records, but the
other enrollment remains owner/state-only, without a registered worker PID,
state file, or reaped file. Partial successful siblings cannot establish the
missing child's finalization or authorize either ancestor's release.

## Recovery capability

The current ordinary recovery implementation requires authentic finalized proof.
The current owner-recovery implementation rejects same-boot uncertain workers
and limits its exception to the canonical validation resource. Neither route
supports these records. No applicable new recovery adapter or historical
containment binding was identified in the inspected implementation and records.

The completed host-attested recovery investigation already established the
missing dependency: an authentic association of the original execution tree
with a terminal containment boundary, surviving loss of its publisher.
This assessment reused that result instead of repeating broad host experiments.
No new evidence was found that would justify a recovery extension.

## Outcome and continuation

Bounded assessment complete; operational recovery remains BLOCKED for both
resources. No recovery invocation, signals, lock deletion, proof reconstruction,
workload, service restart, ledger change, or task-completion operation occurred.
The only workspace change from this assessment is this report.

Do not start #2371's conflicting runtime verification or resume #2364 based on
assessment completion. The next prerequisite is newly available authentic
termination evidence and an applicable supported recovery route. Repeated PID
checks or another ordinary authorization cannot create the missing evidence.
Do not reboot solely to change eligibility or use an alternate live lock.

There is no operational rollback: original leases and proof remain unchanged.
If this report is superseded, retain it and add the new observed disposition;
preserve all identities and evidence issued meanwhile.

Native status is separate: #2370 was observed queued for Main, while the session
completion assignment still named #2364. No unsupported reassignment or
completion of either task was attempted.
