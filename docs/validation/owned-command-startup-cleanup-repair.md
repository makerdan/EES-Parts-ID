# Owned command startup cleanup repair

## Scope and authority

Owner-authorized gate maintenance following the reproduced parity-contract
binding collision. This is not application execution admission, a task-tier
PASS, or completion of task #2364. No live identity, seal, binding, workload,
baseline, canonical skill, recovery policy, or application service was changed.
Separate independent review was not selected.

## Starting evidence

The bounded maintenance diagnostic reproduced an exclusive-open collision at
`ownership.binding.json` in the real test harness. Its log is retained locally at
`generated-artifacts/parity-eexist-maintenance/reproduction-after-recovery.log`
(SHA-256 `66fcd7df6a39742578e5a018bc9052c64b29214aefefd48128ac6f65f48cb6e9`).

`owned-command.mjs` spawned its supervisor before publishing its pointer and
binding. An uncaught binding error terminated the caller before awaiting
supervisor registration. The retained nested enrollment was still the initial
owner/state-only record, not the supervisor's full registered identity.
Ancestor finalization subsequently reported missing nested state and reaping
files. This establishes an unsafe startup failure path; it does not reconstruct
the exact scheduling or disappearance of every historical proof file.

## Delivered source repair — acceptance blocked

The wrapper now waits for supervisor registration before publishing the pointer
or dispatching work. Pointer/binding/dispatch setup exceptions are caught; the
caller stays alive for bounded supervisor cancellation and authentic finalization.
The setup error remains nonzero. Missing finalization still fails closed.

The exclusive binding reservation precedes pointer mutation. A collision leaves
the prior pointer and binding intact, and cannot publish an output record for
that prior command. The binding remains exclusive: this does not make reuse
valid or repair the harness's repeated-pointer EEXIST itself.

## Regression requirement map

| Requirement | Owning coverage | Observed result |
|---|---|---|
| A binding collision must not strand an enrolled startup worker | `scripts/test/nested-finalization-fixtures.mjs`, binding-collision case: real acquiring outer wrapper returns 1 and releases only after nested finalization | Added; not executed |
| Failed setup must not dispatch executable work | Same case asserts command sentinel absent | Added; not executed |
| Prior evidence must survive the collision | Same case checks pointer/binding bytes unchanged and no new output record | Added; not executed |
| Uncertain real ownership must retain exclusion | Existing finalization and owner-recovery denials remain unchanged | Not rerun |

The case is included through the existing Port Authority contract suite. No
new tier, workload member, skip, or alternate resource for live validation was
introduced. JavaScript syntax checks for both changed source files and
`git diff --check` passed. These are syntax/patch checks only, not runtime acceptance.

## Retained resources and recovery limit

The latest diagnostic left two distinct active leases:

- `validation`, lease SHA-256
  `ee2f5e0b7f86b6c6256fc8a2e8fdfa13c488d2de6831b2e5a4de0fa8be771769`;
- `shared-test-results`, lease SHA-256
  `b43217d4509ecdb9fbd827ec7d007ab980c80b1513ad1eb4fb8b666ddcf50b61`.

Both recorded boot `d89df9e3-641e-4558-80a1-1ed2db8bc445`,
`phase: cleaning`, exit code 1, and no root reaping proof. At inspection, this
was also the current boot and the recorded owner/supervisor PIDs were absent.
Original evidence is unchanged.

Ordinary recovery requires genuine finished/reaped proof. The supported
owner-recovery exception accepts only prior-boot unfinished canonical
`validation` leases; it rejects same-boot uncertainty and does not support the
`shared-test-results` resource. Owner authorization is present, but those
capabilities and evidence are not. No recovery was attempted with incompatible
inputs, no proof was reconstructed, and no lock was deleted.

Conflicting runtime checks and task #2364 remain blocked. A supported recovery
route preserving these safety guarantees is still required for both resources.
Do not reboot the workspace merely to change eligibility or substitute a new
lock path. Do not claim this source repair repairs old supervisor records.

## Safe rollback

Reverse only the source changes in `scripts/owned-command.mjs` and the added
binding-collision case in `scripts/test/nested-finalization-fixtures.mjs`.
Preserve this handoff, diagnostic logs, all `.local` identities and lease/proof
records, and any identities or evidence issued meanwhile. A source rollback
neither unlocks resources nor restores missing proof.
