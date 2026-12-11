# Explicit validation attempt archival

This is owner-directed runner maintenance, not live task admission, task closure,
or evidence of native approval. The standard workload and 256 active attempt
reservation cap are unchanged. Nothing archives automatically.

## Commands

Run from the workspace root:

```sh
# Default: bounded read-only capacity and lineage eligibility report.
node scripts/retain-validation-attempts.mjs

# Explicit write: one exact lineage, through the existing validation exclusion.
node scripts/retain-validation-attempts.mjs --archive <lineage-id>

# Read and hash-check the archived inventory, records, output and copied proofs.
node scripts/retain-validation-attempts.mjs show <lineage-id>
```

The report lists reserved slots, eligible complete lineages and blocked lineages.
An unreadable reference set blocks the report rather than claiming an empty set.
The archive command acquires the existing validation resource with a two-minute
post-acquisition budget and the existing finite queue wait. It authenticates its
cooperative lease and running supervisor before writing. It does not recover or
remove any lease, signal a historical owner, edit outcomes, or alter admission
records. Do not run it inside a validation workload.

## Eligibility and storage

An eligible lineage has its original full root, complete parent ancestry and at
least one full passing attempt, making that lineage nonrecoverable by the existing
resume rules. Every member, including failed ancestors and diagnostics, must have
terminal evidence and authentic finalized owner/dispatch proof. Failed full
attempts need their actual failed result; diagnostic observations are not upgraded
to full passes. Reused results must verify their original complete-file coverage.
Every dispatched result, output hash and present file checkpoint must be intact.
An interrupted member without terminal evidence remains ineligible even if a
successor passed. Missing, corrupt, active, unknown or cross-boot ownership is not
inferred safe. Other recoverable lineages and externally referenced history stay
untouched. Pending completion/resume references block archival.

The private destination is `.local/validation-attempts/archive/<lineage-id>/`.
It contains:

- `attempts/<attempt-id>/`: immutable original records and outputs, moved intact;
- `proofs/`: byte-for-byte copies of original and nested finalization evidence;
- `manifest.json`: original source paths, archive-relative paths, SHA-256 hashes
  and sizes, complete member list, and `completionEvidence: false`;
- `complete.json`: final durable publication bound to the manifest hash.

Original proof files stay in place. Ordinary proof retention may eventually prune
unreferenced original proofs; the archive's independent copies remain retrievable.
This recovers **reservation capacity**, not disk bytes: evidence is retained, and
proof copies initially use additional storage. Archives are not automatically
expired, exported, compressed or restored into the active history.

Limits: at most 256 active reservations, 1,024 root entries, 4,096 archived
lineages, 512 proof-graph nodes per traversal, 16 directory levels, and 8,192
entries / 64 MiB per lineage. Manifest publication is bounded to 4 MiB; existing
attempt and worker record size defaults remain unchanged. Symlinks (including
ancestor links), multiply linked files, nonregular files, unsafe permissions,
outside-workspace proof graphs and partial publications are rejected. The report
is not an execution authorization and may become stale; archival rechecks it
under exclusion.

## Transaction and failure handling

A durable `archive.pending` barrier precedes proof copying and any active-record
move. All original member directories move into the same staged transaction.
Copied bytes are verified, files/directories synced, and the complete bundle
renamed to its final destination. Only a final synced `complete.json` publication
commits it. A staging directory, an uncommitted destination, missing manifest,
or pending publication blocks new attempt recording and proof pruning. Partial
operations cannot grant capacity or produce successful completion.

No automatic rollback, interrupted-archive resume, cross-host transfer, or
post-restart recovery is supported. Preserve the entire staging/destination,
remaining active members, original proof trees and lease evidence if interrupted.
Report the exact blocker for scoped owner-maintenance investigation; never delete
the barrier or manually recreate terminal/cleanup records. `show` fails on corrupt
or partial archives. Normal resume/diagnostic entrypoints do not read archives and
fail closed for archived attempt IDs. Archival is not a new validation PASS.

## Delivery / requirement map

Approved scope: material retention, lifecycle/concurrency and evidence integrity.
Maintenance exception only; no live identity, binding, seal, admission record or
native lifecycle authentication. Separate read-only verification: not selected.

Canonical sources rechecked before implementation:
Failure Gate runtime pin
`aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d`,
normative package
`93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`;
Regression Guard runtime pin
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The proposal's older Failure Gate pin is historical; this maintenance does not
amend historical seals or change pins. `currentContracts()` matched both current
runtime pins. The baseline catalog was version 1, zero records.

The following actual fixtures are in
`scripts/test/helpers/attempt-retention-fixtures.mjs`, invoked by
`exerciseValidationAttempts()` from
`scripts/test/validation-runtime-contract.test.mjs`. They exercise real guarded
workers in a disposable repository, not the live admission store.

| Requirement | Actual assertion | Evidence / limits |
| --- | --- | --- |
| R1: bounded capacity recovery | Fill 256 real reservation directories; fresh recording fails; archive one entire resolved lineage; reserved count falls by exactly its member count; a new attempt can record again | Focused runtime contract passed; no cap increase |
| R2: recoverable and referenced history | External parent and pending completion reference exclude candidate; missing ancestry, live/conflicting identity, missing passing terminal, symlink and pending publication deny eligibility; tree digests equal after denials | Every other active/recoverable record digest remains identical after successful archive |
| R3: uncertain partial operations | Inject failure after first member move, before destination publication, and before final commit; report/new recording/readback stay non-success; restoring disposable fixtures returns exactly 256 reservations | Real archival implementation with isolated filesystem fault injection; no live rollback performed |
| R4: recoverable proof and immutable outcomes | Archive includes original + diagnostics + full passing successor; member list exact, terminal bytes identical, proof copies match originals; tampered archive readback fails | Hash-checked read-only retrieval; no supported archive resume |
| R5: exclusion and execution boundary | Direct unguarded archival rejected without byte changes; public archive uses actual validation lease/supervisor; archived resume fails rather than dispatching | No separate service, ledger, native task closure or host-wide enforcement |
| R6: distribution and unchanged workload | Publisher includes retention CLI, module and fixture; standard includes runtime, Port Authority and gate contracts | All three owning contracts passed; full standard returned nonzero on the documented pre-existing application timer assertion below |

### Tested implementation snapshot

The newline-delimited `sha256sum` inventory of the following files has SHA-256
`4eb94c2179604bcfbcf17db75e838f207a1ea5e3efd3dec4df3387b1451a8e17`
(paths relative to the workspace, in this exact order):

```text
scripts/lib/validation-attempts.mjs
scripts/lib/attempt-retention.mjs
scripts/lib/worker-proof.mjs
scripts/lib/proof-retention.mjs
scripts/retain-validation-attempts.mjs
scripts/test/helpers/attempt-retention-fixtures.mjs
scripts/test/helpers/validation-attempt-fixtures.mjs
scripts/test/validation-runtime-contract.test.mjs
scripts/publish-failure-gate.mjs
```

Reproduce by passing those paths to `sha256sum` and piping its output to
`sha256sum`. The requirement map applies to that runtime/test snapshot, not to
later documentation-only result recording. Private raw evidence is retained in
ignored `generated-artifacts/task2334/standard.log`, `standard-exit.json` and
`source-sha256.txt`.

Maintenance prerequisites: inherited validation and shared-results leases from
a prior boot blocked dispatch. The existing standing-authorized owner recovery
route rechecked exact lease hashes, different boot identity and absent numeric
owner/worker PIDs, then quarantined both leases and worker trees without deletion.
Its receipts explicitly report `validationPass:false`; they are not workload
results. A pre-existing live fast run then acquired the resource before this
standard run; it was not stopped or bypassed. Standard acquired after a 767.3s
queue wait, with its original fresh 30-minute execution budget.

The final full runtime-contract step, including the new large-manifest and
interruption fixtures, passed within the standard run. Its expected negative
observer fixtures print FAILED/PENDING observations; the parent contract exits
successfully only when those non-success boundaries are preserved.

### Terminal maintenance results

Implementation and its regression guards are delivered. These are maintenance
results, not an ordinary admitted task-tier PASS:

| Workload / check | Actual observed result |
| --- | --- |
| First unchanged env-cleared `pnpm run test-standard` | Exit 1 at `failure-gate-package-sync`: the command guide had been updated after packaging. This was an executor preparation error, corrected with explicit publication, not an ignored baseline or intermittent failure. Remaining fail-fast steps did not run. |
| Second unchanged env-cleared `pnpm run test-standard` | Exit 1 at `test`, 55 steps passed / 1 failed / 1 skipped (57 total); 1,031.8s execution, within unchanged 1,800s budget. The full command is **FAILED**, not PASS. |
| `validation-runtime-contract` in second standard run | Passed, including real whole-lineage archival, 256-slot boundary, referenced/recoverable byte preservation, large manifest retrieval, and all three interruption boundaries |
| `port-authority-contract` in second standard run | 122 passed, 0 failed |
| `failure-gate-contract` in second standard run | 76 checks passed; all 103 distributed entries verified |
| Application suites in second standard run | Canvas and Parts ID passed; API had exactly one failing assertion identified below. Current result-envelope checks passed and no suite exceeded its budget. |
| Exact failed test diagnostic, three bounded isolated invocations | Each selected 1 suite / 1 case and passed; these establish intermittency only |
| `serve-proxy-smoke`, skipped by fail-fast | Separately ran its unchanged registered step command under the validation resource: 12 passed, 0 failed. This does not change the failed standard outcome. |

The second full run's only assertion failure was
`artifacts/api-server/__tests__/trackContact.integration.test.ts` /
`screen-view persistence polling rejects missing persistence at the finite deadline with a meaningful failure`,
at its global `jest.getTimerCount()` assertion: expected 0, received 1.
The prior tracked report
[`reference-pagination-fixtures-delivery.md`](reference-pagination-fixtures-delivery.md),
section “Additional completion-check result”, records that **same file,
describe block and exact expected-0/received-1 timer failure** before this change.
That report's SHA-256 is
`d177d1fc355422a8ade820a3163386d9223acdb4b4aa55dffe8d0e50e289a61c`.
The failing test, its application implementation, application dependencies and
application test configuration are unchanged. Changed runner ownership helpers
execute outside the Jest test's fake-clock environment; no retention module is
imported by that application test or its production source.

```text
[SELF-CLASSIFIED PRE-EXISTING] trackContact.integration.test.ts / screen-view persistence polling / rejects missing persistence at the finite deadline with a meaningful failure — evidence: prior tracked reference-pagination delivery report records the identical expected-0/received-1 timer assertion; application/test/dependency files are unchanged. Passing retries establish intermittency, not provenance.
```

This is the canonical pragmatic evidence classification for an unlisted failure,
not a newly added baseline ignore, an unrelated application repair, a hidden
passing retry, or a successful full standard run. The baseline catalog remains
version 1 with zero records. No third broad run was started to obtain a green
result by chance.

Raw records: `standard.log` / `standard-exit.json` retain the first failure;
`standard-final.log` / `standard-final-exit.json` retain the second failure;
`screen-timer-diagnostic*.log`, `serve-proxy-smoke.log`, and
`failure-classification.txt` retain the focused observations under the same
ignored evidence directory. The recorded implementation hash inventory was
rechecked unchanged. Only delivery-result prose and its distributed copy changed
after those observations; the publisher's focused freshness check was renewed.

The native completion selector separately and expectedly rejects this unadmitted
maintenance draft with
`ADMISSION BLOCKED: Current admission requires a provisioned failure-gate-id`.
The approved scope explicitly forbids minting a live identity for this gate
maintenance. A native completion request must cite that exception and the actual
maintenance evidence, not create a binding or claim plan-locked validation.

### Activation limits

The read-only live inspection found eight reservations and no eligible lineage;
no live evidence was archived. Disposable fixture acceptance establishes the
implemented retention boundary only. Main-workspace propagation, actual live
archival, interrupted-archive recovery, host restart acceptance, and production
activation are not claimed.
