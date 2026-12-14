# Codegen fixture cleanup repair

## Scope and authority

Owner-authorized validation-fixture maintenance, not application implementation
or a task-tier PASS. The saved-filter task remains on its existing sealed
revision and `test-standard` binding. No ledger, baseline, tier, selection,
timeout, production module, recovery policy or current lease is changed.
Separate review was not selected.

## Observed failure

The full standard run completed 86 API-spec assertions but failed its enclosing
ownership check. A private ensure-codegen fixture had inherited the validation
worker's enrollment context while deliberately replacing a lock token. Fixture
teardown removed its temporary worker records before the ancestor could verify
them. The supervisor retained exclusion rather than publishing false success.

## Repair

Private spawned codegen fixtures use the same enrollment/pointer/result-context
reset as the existing standalone private-fixture test boundary, without changing
the enclosing Jest process. This isolates deliberate private faults from the
ancestor's successful-result dependency graph; kernel descendant containment
and finite fixture supervision remain unchanged.

Teardown removes ordinary scratch but conservatively retains roots containing
lock files, worker evidence directories or queued callers. It neither moves nor
recreates publisher-owned proof. New fixture roots use the existing ignored
`.local/retained-worker-fixtures` area so retained proof is not lost with
host temporary-directory cleanup. Retained paths are reported locally and are
not committed. Even finalized fixture evidence
is retained rather than guessing when all possible ancestors have consumed it.

## Regression Guard

Classification: validation-fixture lifecycle and evidence integrity.

**Covers:** Private token-replacement tests must not enroll disposable proof in
the outer validation run, mutate its ownership/result context or delete records
an ancestor may still need.

**Test location:** `lib/api-spec/src/__tests__/ensure-codegen.test.ts`, cases
`isolates private workers without mutating the enclosing ownership context`,
`retains private worker and lock evidence after teardown`, and
`removes ordinary fixture scratch without ownership evidence`.

**What it checks:** A real private serialized child exits successfully without
creating the supplied enclosing enrollment directory or modifying its sentinel;
all scoped ownership/result variables are absent only in the child environment;
unfinished evidence bytes remain unchanged with no fabricated reaping record;
ordinary scratch can still be removed.

| Requirement | Delivery | Evidence boundary |
|---|---|---|
| R1 isolate intentional private faults | Child-scoped environment factory in the fixture helper; all private spawn paths use it | Real serialized child and unchanged parent-context assertions |
| R2 preserve evidence through teardown | Conservative fixture disposal helper | Existing evidence bytes retained; no reaping proof created |
| R3 keep working cleanup and containment | Remove non-evidence scratch; retain existing finite supervisors | Supervised real Jest run must also produce authentic outer finalization |
| R4 preserve the live incident | No recovery mutation; original lease, nested evidence and failed run remain | Exact lease bytes unchanged; original state still unfinished with no reaping record |

## Observed maintenance result

The owner-authorized, lock-free maintenance supervisor ran all three real
API-spec Jest suites with per-file recording enabled: **89 tests passed**,
including the three new regression cases. Its own authentic worker state and
reaping record finalized with code 0; the durable reporter journal covered
all three test files. This is fixture-maintenance evidence, not `test-standard`
or task completion evidence.

The retained validation lease was byte-identical before and after these checks.
Its original state remained same-boot `cleaning`, unreaped, with no reaping
record. No recovery route, runtime-state repair or full tier was invoked.
Whitespace checks passed. Repository ESLint explicitly ignores these test
paths, so its ignored-file warnings are not lint coverage; ts-jest compiled
and executed the changed files under the suite's strict TypeScript settings.

## Recovery investigation

The current incident is a same-boot `cleaning` worker with no authentic terminal
reaping record and an incomplete nested dependency. The ordinary explicit
recovery route requires matching current-boot `finished` and `reaped` proof.
The owner-authorized administrative route requires a **different** recorded boot.
Neither existing route applies. No recovery was attempted and no proof was
reconstructed. Absent PIDs alone do not establish complete cleanup.

The fixture repair prevents recurrence; it cannot retrospectively finalize
the retained incident. Dependent full validation remains blocked pending
an applicable supported recovery with the necessary real evidence.
