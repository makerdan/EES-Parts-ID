# Staged lint delivery

## Scope and admission

- Native task: 2431. Admitted local plan:
  `97ce450d-3860-484b-8578-3cc1a747ecb0`, revision 1, standard-plus.
- Pre-implementation admission and read-only check passed in this task workspace.
  Native authorization observation is NOT_OBSERVED; the assigned task supplies
  ordinary scope authorization.
- Failure Gate contract:
  `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`.
- Regression Guard contract:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: material data-integrity/error-path repair, normal guard form.
  Separate read-only verification was not selected.
- Delivered target: `scripts/pre-commit.sh`,
  `scripts/pre-commit-snapshot.mjs`, `scripts/test-pre-commit.sh` in this change.
  No check selection, tier membership, or post-merge recovery changes.

## Requirement map

All cases below are in `scripts/test-pre-commit.sh`, which now runs exclusively
in a disposable Git repository rather than writing probes into the real workspace.

| Label | Requirement / recurrence | Delivered assertion | Evidence / disposition |
| --- | --- | --- | --- |
| R1 | Invalid staged TypeScript hidden by an unstaged correction | Real ESLint rejects staged source, and diagnostics name the deliberately unused variable | Focused regression run passed |
| R2 | Valid staged source must not fail because of unstaged edits | Clean staged source and valid staged source with an unstaged violation both exit zero | Focused regression run passed |
| R3 | Staged configuration, scripts and shared source must determine lint behavior | Unstaged rule relaxation and `lint: true` cannot bypass staged checks; a workspace dependency imports the staged shared rule despite an unstaged permissive replacement | Focused regression run passed |
| R4 | Preserve developer work on success and failure | SHA-256 of the raw index and all fixture files, including untracked work, match before and after each run | Focused regression run passed |
| R5 | Preserve developer work and clean up after interruption | TERM-resistant lint child is terminated, snapshot directory removed, exit is 143, index and file hashes unchanged | Focused regression run passed |
| R6 | Keep package routing and earlier failure handling | Renamed/copied API, mobile, mockup and library routing assertions; real API/mockup lint rejection; codegen/index-read failure and no-check cases | Focused regression run passed |

## Negative control and implementation boundary

Before implementation, the old hook was run in a disposable repository with
invalid staged source and a valid unstaged replacement. A lint-command probe
read the replacement and the hook exited zero, reproducing the wrong-source
decision. The delivered tests use real ESLint and verify its offending-variable
diagnostic, not merely any nonzero error.

The helper exports raw index blobs, including file modes and symlinks, using
read-only Git operations; no archive attributes, checkout filters, stash,
reset, index refresh, or worktree replacement is used on developer work.
Installed registry dependencies are reused, shallow executable wrappers are
copied, and workspace dependency links point into the staged checkout. Staged
package manifests determine which dependency directories are attached.
Unmerged indexes and unsupported staged submodule modes fail closed.

This is source/configuration isolation, not a sandbox for malicious lint
scripts or arbitrary tracked symlinks. It does not install changed dependencies.
Existing codegen checking remains unchanged and is outside the lint snapshot.
SIGKILL and host termination cannot run cleanup traps, but cannot change the
original source/index through the helper's own snapshot operations.

## Bound-tier evidence

- Required registered command: `test-standard-plus`.
- Coverage: `scripts/validation-steps.mjs` `STANDARD_PLUS_EXTRA` includes
  `post-merge-health-test` (`bash scripts/test-post-merge.sh`), which invokes
  `scripts/test-pre-commit.sh`.
- Focused result: **35 assertions passed, zero failed**, including actual ESLint
  and interruption cleanup against the installed Node launcher.
- Bound-tier result: **not passed**. The registered service run
  `iWupmJC6pMD44vf_BHI8c` was interrupted by its polling limit. Its attempt was
  `7712dbd6-55af-43bb-b0b7-598c0f1f4911`; resume refused changed applicability
  and required a fresh full run. No results from it are reused.
- The fresh task-locked background attempt
  `a9ed159a-6f11-438c-8978-57bf07e36d3e` completed with exit 1 after 806.7s.
  It passed 52 steps, including typecheck, lint, codegen, and API-spec tests,
  then failed `failure-gate-package-sync`: the distributed archive contains
  stale `docs/validation/owner-authorized-lock-recovery.md`.
  Subsequent steps, including `post-merge-health-test`, were skipped.
- Supported isolated diagnostic attempt
  `37845be9-d9af-494c-b510-5f0d7eb511c2` reproduced that exact package-sync
  failure. This diagnostic is not tier completion evidence.
- Evidence: `.local/validation-attempts/<attempt-id>/` retains each attempt.
  Full background output:
  `/tmp/replit-background-tasks/cd389735-c1c1-417e-9688-0d9d34f637e0.log`.
- The stale document and archive were not changed by this task; the document
  matches HEAD. This is evidence of a pre-existing packaging mismatch, not a
  passing result or an ignored baseline. The baseline catalog remains unchanged.
  This finding was not waived; the authorized repair below restores package
  freshness before subsequent required validation. No task PASS is claimed.

## Authorized package-sync maintenance

The owner supplied the observed-long-runs package dated 2026-12-05 and instructed
using it to correct synchronization. All seven supplied files, including the
manifest and all normative references, match the installed canonical package
byte-for-byte. No definition replacement, pin change, task amendment, or
independent verification task was needed.

The existing `publish-failure-gate.mjs --sync` route regenerated the project
distribution under the shared validation lock. Its subsequent `--check` passed
for all 117 required entries. This is owner-directed distribution maintenance,
not an ordinary task-tier PASS or a change in tier membership.

A separately supervised maintenance invocation of
`scripts/test/failure-gate-contract.test.mjs` reached its 180-second execution
bound after successful admission and historical-contract cases, with confirmed
cleanup and no observed assertion failure. This run is incomplete, not passed.
The full assigned tier includes the same gate contract and remains required.

## Final validation outcome

**PASS** — full admitted attempt `65948dd9-44b3-426d-afc5-c6b8b2331650`
ran `test-standard-plus` at local plan revision 1 and passed **62/62 steps**.
It executed 539 reported test files with zero reused results and finished
in 2043.4 seconds, within its 2700-second execution budget.

The package-sync check, gate contract, lint, typecheck, main tests, API coverage,
security audit and post-merge hook tests all passed. The post-merge runner
reported **129 assertions passed, zero failed**, including the pre-commit
regression runner. All R1–R6 guards are delivered and passed in the assigned tier.
The earlier incomplete maintenance self-test does not supply PASS evidence;
the final tier's gate-contract step passed in 201.0 seconds.

The complete attempt evidence is under
`.local/validation-attempts/65948dd9-44b3-426d-afc5-c6b8b2331650/`;
full output is at
`/tmp/replit-background-tasks/579499dc-ca34-411c-b89d-a0960c0fa251.log`.
The tested source was based on HEAD
`4b18f64ef920f71998496b5a3c68b840552dc055`, with the authorized refreshed
distribution and delivery-record changes. Source SHA-256 values:

| File | SHA-256 |
| --- | --- |
| `scripts/pre-commit.sh` | `0623578f09d2f1853432c56b7c180ef2283329d6b6b2075e0a558ee7e1184a32` |
| `scripts/pre-commit-snapshot.mjs` | `967b4f286b15ae97d03df77546109d19c3be4465026daa38e1913e7d6073de5f` |
| `scripts/test-pre-commit.sh` | `e71e5e0ed25228283fef933cfc5950e9b944f6d36b32b90e0ecc626953be14ea` |
| `artifacts/failure-gate-skill.zip` | `28813734804bbabb1b7fe0b6fe1e171ac7b1463c86d34cef2319efc469e62178` |

Only this unsealed delivery record was updated after the passing run; tested
implementation, packaged inputs and assigned workload were not changed.
