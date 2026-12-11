# Startup cancellation and independent cleanup repairs

## Authorization and target

Task #2391, approved plan last updated 2026-11-16T05:16:04.031Z.
Owner-directed Failure Gate runner maintenance, outside live admission.
Classification: material lifecycle/reliability and existing error-path repair.
Normal Regression Guard coverage applies to both defects; no coverage deferral.
Separate independent verification was **not selected**.

Preflight confirmed the original-evidence repair exists in this executor and the
baseline catalog is version 1 with zero records. No baseline ignore was used.
The intended ordinary tier remains `test-standard`; its Port Authority contract
already invokes the isolated same-boot fixture. No tier membership changed.
No live admission identity, reservation, seal, binding or ledger was created.

Canonical sources were unchanged:

- Regression Guard core SHA-256:
  `0382048c3369db9b169aa5d9c8ba1b65794c1e25f93f41491706fb061c617611`
- Regression Guard delivery reference SHA-256:
  `2df6f93305e3757989bff36be1ab1bc7cc9deb3229ad703cec83e3ef1a4c9910`
- Failure Gate Unified core SHA-256:
  `5a6f9d37b404108c19768969f7607e188a9b17c9cc80a595020f2b4eed2c6681`

These identify the consulted sources, not a new contract pin or admission seal.
Existing adopted full-package pins and historical mappings remain unchanged.

## Delivered behavior

`scripts/serial-lock.mjs` now latches cancellation and waits for authenticated
state from the original publisher before signalling it. Both acquiring and
reentrant callers prohibit dispatch after cancellation. Repeated signals reuse
the same cleanup operation and finite deadline. Registration loss remains a
non-success with unresolved exclusion rather than killing an unregistered
publisher or inventing finalization.

`scripts/owned-worker.py` collects per-boundary stop-publication errors while
retaining every known protected subtree. It attempts the other nested requests
and safe independent descendant signals before raising the publication error.
The existing exception cleanup loop retries within its unchanged two-grace bound.
TERM still precedes KILL; inherited deadlines can shorten, never extend, cleanup.
Transient recovery remains nonzero. Persistent missing nested proof cannot
authorize parent ECHILD publication or successor dispatch.

No changes were made to compute, application workflows, application code,
canonical skill definitions, admission policy, tier workloads or production.
The existing runtime distribution was refreshed through its publisher, including
the new focused fixture module.

## Requirement-to-delivery map

Tests live in `scripts/test/cleanup-gap-fixtures.mjs`, called by
`scripts/test/same-boot-recovery.test.mjs` through the unchanged Port Authority
entry point. Splitting the added cases into a focused helper preserves the
planned test boundary without enlarging the existing nested fixture module.

| Requirement | Actual case and detecting assertions |
|---|---|
| F-001 acquiring and reentrant cancellation | Real outer and inner serial wrappers; Python startup or registered-state publication held behind a private barrier. All three signals, including repeated/mixed signals, leave the publisher alive before registration; neither workload marker nor dispatch file appears. Caller outcomes are nonzero, original matching finalization exists, and resolved private leases release. |
| F-001 failed registration | Both caller types lose their private publisher at the barrier after cancellation. No command dispatch or fabricated reaped record; unresolved inner/ancestor leases remain. |
| F-001 safe old-behavior control | A separate copied runner reinstates unconditional TERM. The same startup barrier proves the publisher dies without finalization, command dispatch stays absent, and exclusion remains. |
| F-002 transient stop-publication fault | Fault one exact nested stop rename once while another nested boundary and an independent TERM-ignoring sibling run. Other boundary receives a request; sibling records TERM then terminates under bounded escalation; both nested publishers and parent finalize with a failure outcome. |
| F-002 persistent stop-publication fault | Repeated exact-target failure still allows the healthy nested publisher to finalize and release and the independent sibling to terminate. Failed nested publisher remains alive/protected, parent lease bytes remain unchanged, no parent ECHILD proof appears, and an actual queued successor times out without dispatch. |
| F-002 retry/deadline/unrelated-process safety | Request trace proves retries and non-increasing inherited kill/finish deadlines. An unrelated fixture process survives. Exact fixture-owned callers and publishers are awaited through release and exit after cooperative fixture teardown. |
| F-002 safe old-behavior control | A separate copied publisher restores immediate raise on the first failed stop write. The good boundary receives no request and the sibling gets no TERM and remains alive, demonstrating the original short circuit. Private workload completion then uses its own fixture release file, without editing proof or uncertain leases. |
| Existing original-evidence requirements | All 14 existing recovery cases remain in each acceptance sequence: missing proof, publisher loss/live detached work, transient/persistent publication, incomplete original final state, exact recovery, replacements, nested proof, repeated requests and no validation PASS promotion. |

## Evidence and limits

Each run copies and hashes only the required runner/test source into a retained
private fixture workspace. Its `source-manifest.json` identifies the exact
executed bytes. Private leases, queues, proof, output and Python injection are
isolated from live resources, application commands, database and secrets.
The existing real owned-command supervisor bounds each run at 180 seconds.
Deliberately uncertain private leases remain evidence, not successful resources.

The initial expanded run passed all 24 workload cases but its enclosing
supervisor returned 1 for surviving fixture descendants. It is **not acceptance**.
The fixture then added explicit waits for callers to finish guarded release and
exit after its cooperative teardown. This changed no production deadline or
cleanup rule. Initial raw output is retained at ignored
`generated-artifacts/cleanup-gaps/initial-incomplete.log`.

Two consecutive runs of `node scripts/test/same-boot-recovery.test.mjs` each
passed **24 cases**, including the 14 existing cases, with the enclosing original
supervisor returning **0**. Both ran in one shell sequence with no manual process
or lease intervention between them. Raw logs:

- Ignored `generated-artifacts/cleanup-gaps/delivery-1.log`; retained source copy
  `.local/retained-worker-fixtures/same-boot-isolated-7HS3YD`.
- Ignored `generated-artifacts/cleanup-gaps/delivery-2.log`; retained source copy
  `.local/retained-worker-fixtures/same-boot-isolated-6UBj9S`.

The two source manifests are byte-identical, SHA-256
`33f6969c9ccd801d93fb7f317f7acb6e986842fe9d72774d966325b08f44375c`.
Every manifest entry was compared to the delivered source after both copies
were created; no tested runner/test source changed afterward.
The distribution publisher's `--sync` and `--check` verified all **66 required
entries**. JavaScript/Python syntax and Git whitespace checks passed.

Disposition: both fixes and regression coverage **delivered and accepted by
their scoped maintenance criteria**. No in-scope acceptance remains deferred.
The new runner is available to future invocations; it does not repair an
already-running or interrupted older supervisor. Native task closure is reported
separately by the completion callback. These results are maintenance evidence,
not an ordinary tier PASS.

## Live validation and compute

Read-only inspection at execution confirmed the same retained validation lease:
SHA-256 `e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94`,
root state still `running`, no root `reaped.json`. Each isolated run additionally
compares the live lease before/after and refuses success if its bytes changed.

Ordinary live validation remains **BLOCKED** on missing original cleanup evidence.
This is an ownership/environment blocker, not an ignored test failure. Maintenance
acceptance cannot become a full `test-standard` PASS or recover that execution.
No compute restart or live/historical lease retirement was authorized or performed
by this task. Restart and any subsequent evidence-based reconciliation remain
separate from these two repairs; see the existing
[same-boot maintenance record](same-boot-recovery-maintenance.md).

## Rollback

Revert only these source/test changes and refresh the distribution with its
publisher. Preserve leases, original proof, recovery records, admission history
and successor state. Never restore an old lease over a successor.
