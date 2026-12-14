# Optional resumable validation adoption

Owner-directed gate maintenance under the installed `resumable-validation`
contract. No project task was created, borrowed, amended, rebound or completed.
Tier membership, normal test selection, workload budgets and application code
are unchanged. Historical records, leases and recovery dispositions are untouched.

## Reused boundaries

- Existing `run-locked-tier.mjs` and registered commands for exact bound-tier
  selection, sealed revision validation and coordination.
- Existing `.local/validation-attempts/` run handles, lineage, per-step intent,
  immutable results and owned-worker proof. Handles contain task, revision,
  tier, coordinator and lock-owner identity before any tier step is dispatched.
- Existing applicability fingerprint: source bytes/HEAD, lockfile and installed
  graph, interpreter/tool bytes and versions, configuration, workload, contracts,
  sealed task/revision/tier, root/boot identity and salted environment hashes.
  Operational per-file recording variables are excluded; secrets are not saved.
- Existing validation/shared-results locks, finite subreapers, deadlines and
  exact stopped-work proof. No new lock path or force-recovery mechanism.
- Existing exact owner-authorized recovery for uncertain ownership. Resume never
  substitutes missing PID evidence for finalization, deletes a lock, or writes
  reaping proof.

## Added evidence and conservative reuse

Bound runs now pass private per-file recording context into the existing test
harness. An opt-in Node startup hook adds reporters to every Jest/Vitest producer,
including spec tests, focused authorization tests, coverage phases and concurrent
map smoke children, without changing selectors or their commands. Additional
Jest and Vitest reporters synchronously publish and fsync
whole-file outcomes at file completion. Each normal project phase publishes its
complete discovered inventory; API phases use distinct group identities.
The existing wrappers still enforce their configured normal discovery/floors.
Normal framework exclusions are recorded as excluded, not invented passes.

Direct Node test-entry steps record the whole entrypoint as a file group after
their owned worker finalizes. Imported checks are part of that entrypoint group.
Each step seals the complete inventory/outcome digest with its existing result.
Completion verifies inventory equality, uniqueness, fingerprint and outcomes.
Terminal evidence reports reused and rerun file counts.

Only the existing explicit stateless Node-check allowlist is eligible for reuse.
Each entrypoint is a whole-file group and must have new intact file evidence;
old checkpoints are not upgraded. All other checks rerun. In particular, **all
workspace package tests share a conservative non-reusable dependency group**:
database, generated-output and package-state dependencies are not assumed absent.
The entire group reruns even when some files previously passed. This preserves
normal selection and never reuses partial files or failed/skipped results.

Corrupt/missing per-file checkpoints deny all reuse and rerun the full tier
after ownership is confirmed. Changed fingerprints require a fresh full tier;
the resume command rejects them with that instruction. Corrupt ownership/start
records still require existing recovery; a full rerun never bypasses exclusion.
The prior attempt is retained as historical failed/incomplete evidence.

`validation-reattach.mjs RUN_ID` is read-only: it observes an existing attempt,
does not dispatch work, and distinguishes a live worker, uncertain lost worker,
prior boot and finalized stop. The supported launch wrapper also refuses a
known live same-task duplicate before queueing; serial locking remains the
atomic cross-caller exclusion mechanism.

## Actual managed background route

The available Agent shell tool provides a **tracked background job**
(`run_in_background: true`), returns its task handle/log, and reports its exit.
This was used for the disposable maintenance checks. It is distinct from
background project tasks and does not require making a workflow or task.

For the next authorized long bound run, use that tool with the existing
`node scripts/run-locked-tier.mjs <sealed-plan>` and its current admitted context.
Do not use `&`, `nohup`, an untracked detached shell, or the older
`observe-validation.mjs start` detached launcher for this capability.
The tracked job keeps the launching shell and existing locked supervisor alive;
returning the tool's handle is not shell termination or a lock handoff.
The supervisor owns the validation lock before publishing the durable attempt
and before workload dispatch. Observe the tool handle while queueing; after
dispatch, observe the recorded attempt ID with `validation-reattach.mjs`.
Neither observation starts another run.

If a managed job/supervisor is lost, retain locks and classify incomplete.
Use only existing exact recovery when independently authorized and eligible.
No cross-restart continuity is established here: **after a host restart, recover
uncertain ownership through the existing route and rerun the full tier**.
No checkpoint results may be reused across that boundary.

## Regression Guard

**Covers:** False reuse after changed inputs, partial/corrupt file publication,
incomplete dependency groups, missing normal files, duplicate launch and lost
supervisor; no false complete-tier claim from diagnostic or absent cleanup proof.

**Test location:** `scripts/test/resumable-validation.test.mjs`, plus the existing
real guarded-runner fixtures in `scripts/test/helpers/validation-attempt-fixtures.mjs`.
The gate self-tests are also run through `record-validation-file.mjs`.

**What it checks:** Exact inventory/count/digest assertions, per-file durable
outcomes from real Jest and Vitest executions, explicit full-rerun rejection
on fingerprint changes, group invalidation, missing-file rejection, live
duplicate launch denial, actual stateless file execution counters unchanged
on reuse, mutable group counters incremented on rerun, signal-contained
coordinator loss, immutable original results and complete-tier coverage.

Classification: material lifecycle, evidence integrity and compatibility change.
These are maintenance fixtures, not application-tier PASS or live activation.

## Verification result

The final frozen-source maintenance run passed:

- **72 Failure Gate contract checks**, including existing admission and
  historical-contract fixture suites.
- **10 resumable file/adapter scenarios**, including real Jest and Vitest runs
  wired through the same startup hook used by bound runs.
- The real guarded-runner lifecycle fixture suite, extended to exercise
  duplicate launch refusal, fresh full execution after fingerprint changes,
  and actual re-execution after a corrupt file checkpoint.
- Per-file recording was enabled on both maintenance entrypoints. Their private
  journals were retained separately from bound-run evidence. Disposable fixture
  fingerprints are synthetic and cannot authorize live reuse.
- Distribution consistency and syntax/whitespace checks passed.

An earlier packaging check overlapped a distribution refresh and was discarded.
The final checks ran without source or package mutation. Subsequent changes to
this results section were documentation-only; the distribution was regenerated
and checked again.

## Acceptance boundary

Live acceptance is **DEFERRED**. No task was launched for it. The next naturally
long authorized run is the existing saved-filter task's bound `test-standard`,
only after its exact ownership/recovery blocker is resolved and the owner resumes
that work. Launch it using the managed route above and observe its durable
handle after the initiating interaction ends. If it ends before the host limit,
record launch/reattach only; survival past that limit remains unverified.
Do not restart that task merely to obtain this acceptance observation.
