# Evidence-preserving recovery amendment candidate

## Status and authority

Prepared at the owner's request. **Candidate only: not adopted, implemented,
or executed.** Approval to prepare this document does not change runtime
policy, native task state, local admission, or historical outcomes.

This proposes project-local gate maintenance, not a canonical Failure Gate
package change. Keep selected canonical bytes and pins unchanged. Do not mint
live maintenance identities or edit any ledger, reservation, seal, tier binding
or stored workload hash.

## Intended scope

Cover the canonical `validation` and `shared-test-results` resource paths and
their own queues and persistent guards. Inventory every current lease for
these two resources at execution time; do not interpret "all leases" as
permission to mutate historical archives, unrelated resources or isolated
executors' records.

"Renewal" means a new ordinary acquisition after safe retirement or finalized
release of the previous ownership. It never means replacing a token,
refreshing a stale heartbeat, extending an execution budget, or overwriting
an uncertain lease.

Historical `cleaning` records remain original evidence. A separate disposition
may resolve their operational effect without rewriting them to `finished`.
This amendment does not promise that every uncertain record is recoverable.

## Eligibility and evidence

1. Prefer ordinary recovery when exact authentic finished/reaped evidence
   satisfies the current identity, namespace, provenance and termination checks.
2. An additional recovery route may be implemented only after a real capability
   is identified that binds the original execution tree to an independently
   established terminal containment boundary. Specify the capability, original
   enrollment, durable generation identity, descendant coverage, authority,
   terminal evidence and verification mechanism before implementation.
3. Missing evidence, unknown scope, a surviving descendant, incomplete nested
   enrollment or an unavailable verifier must retain exclusion. Owner approval,
   absent PIDs, age, a changed boot identifier, empty unrelated cgroups and a
   source-code fix do not supply the missing termination evidence.
4. Preserve the existing prior-boot exception and its historical outcomes
   without silently extending it to same-boot or additional resources.
   Any extension needs an explicit evidence-backed design; this candidate is
   not that evidence.

### Current feasibility limit

The bounded Main assessment in `two-retained-resources-assessment.md` found
no eligible route for the two recorded leases. The completed host-containment
investigation found no retrospective original-tree binding. No new provider,
proof source or supported host capability is established by this candidate.

Therefore the current recommendation is **retain both locks** until that
specific missing capability or genuine finalization evidence becomes available.
Do not repeatedly rerun the same investigation or invent an adapter that
returns success. A new launcher can protect future work but cannot prove that
old work terminated.

## Proposed guarded recovery transaction

If eligibility is established:

- Establish one executor and reconcile concurrent writers, waiters and old
  workers before any mutation. Keep unrelated services running.
- Capture exact resource, lease/token digest, owner and worker incarnations,
  state digests and all reachable nested ownership records. Missing nested
  records must be represented as missing, not reconstructed.
- Use the existing persistent kernel guard for the exact resource. Revalidate
  eligibility, queues, evidence and replacement races before publication and
  immediately before retiring the lease.
- Preserve original lease/state bytes and nested evidence in a bounded, private,
  durable archive. Do not follow arbitrary paths or symlinks; fail closed on
  unreadable, unsafe, excessive or changing evidence.
- Record intent and outcome separately so interruption can be reconciled
  idempotently. A failed write or unknown outcome must not trigger blind replay.
- Retire only the reviewed lease. Do not delete its guard or proof tree.
  Do not remove a replacement lease, reuse its identity or dispatch a successor.
- Resolve the nested shared-test-results obligation before its validation
  ancestor. Preserve dependency evidence; a partial recovery is not an atomic
  recovery of both resources. Recheck each resource's actual state.

Reuse the existing recovery entry point and archive mechanisms where adequate.
No general recovery framework, periodic scanner or second coordination authority
is proposed.

## Completion proof and reporting

Keep three distinct outcomes:

| Outcome | Evidence | Meaning |
|---|---|---|
| Administrative lease retirement | Exact archived ownership plus verified recovery disposition | Resource exclusion retired under that route; not validation success |
| Worker cleanup completion | Actual owning supervisor's durable, identity-matched finalization/reaping evidence | Owned lifecycle finalized; does not prove tests passed |
| Task validation PASS | Required bound workload's successful terminal result, correct task/revision/workload context and required cleanup evidence | May support task completion through existing mechanisms |

Recovery must never synthesize `reaped.json`, revise old exit codes, or set
`workerCleanupConfirmed: true` merely because a lock was retired. Administrative
recovery records retain `validationPass: false`. If an external termination
boundary is verified, report that fact separately from absent original
supervisor proof.

For future executions, publish terminal proof only after actual reaping,
required nested finalization, durable state publication and result recording.
Setup failures remain failures even when cleanup succeeds. Missing publication
or interrupted finalization remains uncertain and cannot become PASS.

## Implementation and acceptance sequence

1. Resolve the evidence/capability prerequisite above. If unavailable, stop:
   policy preparation is complete but operational recovery remains blocked.
2. Review the concrete supported extension and its precise authorization
   coverage before implementation. Main and isolated acceptance remain separate.
3. Add deterministic regression coverage at the existing recovery and
   finalization boundaries before operational use.
4. Verify eligible recovery for each resource using disposable fixtures, with
   real supported evidence for any new capability rather than fabricated success.
5. Execute the authorized Main recovery only when those checks and the exact
   live eligibility conditions hold; preserve all original evidence.
6. Finish #2371's cleanup repair and its required supervised acceptance.
   Only subsequently resume #2364 when expressly directed, run its focused
   parity regression, then its unchanged admitted fast workload.

### Required regression coverage

- Both resource names resolve to their exact canonical lock and queue; unknown
  resources and alternate paths reject.
- Live owners/descendants, missing or incomplete evidence, same-boot uncertainty
  without sufficient evidence, and unreadable or forged records cannot unlock.
- Changed hashes, replacement leases, occupied queues and concurrent recovery
  cannot retire the wrong ownership or double-publish a result.
- Archive-write failure and interrupted retirement preserve exclusion or expose
  an explicit reconcilable partial outcome; retries preserve original bytes.
- Nested obligation failures prevent an ancestor's false cleanup confirmation.
- Authentic successful and failed workloads both finalize truthfully; failed
  setup dispatches nothing, preserves prior evidence and returns nonzero.
- Two consecutive qualifying cleanup sequences require no manual intervention.
- Recovery never creates task PASS or substitutes for the assigned workload.

Use the owning Port Authority, nested-finalization and recovery suites.
Intended maintenance coverage remains `test-standard` where execution is safe,
including packaged gate contracts. No tier membership or production budget
change is proposed. Do not bypass retained live exclusion using a different
lock path. No tests are claimed by this document.

## Affected surfaces and rollback

Potential implementation surfaces, subject to the concrete evidence-backed
design: `scripts/serial-lock.mjs`, its critical helper, existing recovery
modules, owning recovery/finalization tests, and their operational instructions.
Reuse the staged startup repair rather than reimplementing it. Keep canonical
skills, historical contracts, workloads and application code unchanged.

Rollback must disable only the new entry route or revert its source changes.
Preserve all old and new identities, archives, operation intents, dispositions,
results and successor leases. Never recreate a retired old lease over a newer
lease or roll back evidence to make a resource appear unused.

## Preparation outcome

Only this candidate document was added. No recovery policy was activated,
lease renewed/retired, worker resumed, task completed or validation run.
Accepted native tasks and sealed plans were not edited. If later implementation
needs a plan amendment, use the supported route for that actual plan and retain
every earlier revision; do not present this candidate as an applied amendment.
