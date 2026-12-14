# Public repository readiness

**Assessment date:** 2026-09-28 (fresh GitHub mirror; earlier rewrite evidence
below is dated 2026-09-18)
**Scope:** every public GitHub head plus provider-retained pull-request refs
**Current-tree status:** boundary guard passes. **Repository visibility status:**
the owner-approved branch-head rewrite is complete, but full public-history
readiness remains blocked by findings in GitHub pull-request refs **and** the
current public-head ref set. Owner Support contact is not confirmed; the
[private-case handoff and verification checklist](github-retained-history-support.md)
are ready for owner review.

## Intentionally public

- Application, API, database-schema, migration, and test source code.
- Electrical terminology dictionaries and synthetic test fixtures.
- Warehouse floor-plan SVG assets and source-oriented layout data under
  `data/public/`.
- The public layout CSV contains geometry, inventory-display flags, and stable
  public aisle/section labels. It does not contain database row IDs or
  timestamps.

Warehouse layout data is public by classification. That classification does
not extend to inventory contents, user records, analytics, audit logs, support
messages, catalog uploads, or object-storage payloads.

## Removed from the current tree

- Tracked user-upload directories, including spreadsheets, PDFs, screenshots,
  pasted diagnostics, and uploaded images/text.
- Operational/export archives.
- A database-shaped zone backup. Its geometry was retained in
  `data/public/warehouse-zones.csv` after removing database IDs and timestamps.
- The importer’s dependency on a committed spreadsheet; imports now require an
  explicitly supplied external path.
- A real Clerk administrator user identifier from `.replit`.

Raw database backups are not an acceptable public distribution format. Public
layout data must remain source-oriented and reviewable.

## Reachable-history rewrite evidence

On 2026-09-18, the owner-approved rewrite removed 100 distinct rejected paths
from the public branch-head graph. Six changed heads were replaced in one
atomic, force-with-lease transaction; the other two public heads already had
clean, independent histories and remained unchanged.

A fresh clone after publication verified all nine current public heads and no
tags. The ninth head is a later clean automation branch.
The checkout was non-shallow and non-partial, no replace refs were active, and
the boundary scanner reported zero historical private-path categories while
scanning 7,497 reachable blobs. All clean branch tip trees remained
byte-identical through the rewrite.

That normal clone does not fetch GitHub's read-only `refs/pull/*` namespace. A
mirror fetch found that provider-retained pull-request refs still expose the
same 100 rejected historical paths. Normal Git and GitHub API clients cannot
delete or force-update these refs. The repository cannot claim a complete
public-history purge until GitHub removes those retained refs, or the owner
approves replacing the repository.

At the 2026-09-18 review, the remaining protected-content matches were
documented synthetic placeholder or test values; no verified live credential
was found then. This does not classify new findings. Existing clones, forks,
caches, and downloaded artifacts remain separate distribution boundaries and
must not be treated as rewritten automatically. Do not paste credentials or
private historical paths into issues, commits, or chat.

**Fresh remote evidence (2026-09-28):** A new unfiltered, non-shallow,
non-partial GitHub mirror contained 11 heads, zero tags, 11 pull heads and one
pull merge ref, with no active replace refs. The bounded scan covered 31,687
objects and 9,031 blobs. It found three private-path categories through heads
and three through pull refs, plus 19 protected-content findings through heads
and 15 through pull refs. Ref-class findings may overlap. Content classes were
credential-shaped assignments and non-synthetic email addresses; scanner
labels alone do not establish whether a credential is live. The owner must
privately triage plausible live matches. A separate 2026-09-28 local workspace
boundary run scanned 10,634 blobs and reported nine path categories and 65
content findings; that different ref set is not a current remote count. The older
branch-head-clean claim above describes its dated snapshot only; it does not
clear the new head findings. **Public readiness stays blocked** until both ref
classes are independently verified clean. No provider removal or Support case
completion has been confirmed.

## Ongoing boundary check

History content is scanned in batches of at most 64 MiB, with a 64 MiB
per-blob limit and a 2 GiB aggregate limit. Git headers have a separate bounded
buffer allowance. Every reachable blob is counted even after the diagnostic
findings cap is reached. Over-budget history, missing objects, inconsistent or
truncated batch output, and failed Git reads make the scan incomplete and fail
the check; batching does not waive historical findings or release requirements.

Run:

```bash
node scripts/test/public-repository-boundary.test.mjs
```

The same check is part of `test-fast`. It rejects tracked upload/storage
directories, database/export archives, database-shaped inventory/zone
backups, non-migration SQL dumps, obvious credential formats, non-synthetic
email addresses, and user identifiers in fixture/seed paths. It also requires a
non-shallow, non-partial checkout before scanning reachable blob contents,
verifies that `BOUNDARY_REQUIRED_REF` and `BOUNDARY_REQUIRED_COMMIT` are
present, that the required ref resolves to that commit, and that it matches the
checked-out `HEAD`, applies the same content checks to tracked generated
bundles, and validates the approved public layout CSV schema and value types.
Any historical findings are reported for owner remediation rather than silently
treated as purged; raw historical paths and matched values are never printed.

## GitHub synchronization boundary

`scripts/sync-github.sh` fails closed. Its default invocation and explicit
`--sync` request return status `2` with `POLICY_REFUSAL`; they do not claim that
the public repository matches the workspace. The helper never pushes directly
to the protected default branch.

The release-facing `--locked-verify` mode acquires the `public-release`
repository coordination lock before capturing the immutable workspace
revision. It keeps the approved ref, verification, and final evidence output
under that lock, so a lock acquisition failure returns an explicit nonzero
`serial-lock` diagnostic and cannot produce `VERIFIED_SYNCHRONIZATION`
evidence. The command returns status `0` with
`VERIFIED_SYNCHRONIZATION` only when the captured workspace commit's tree
matches both the selected repository's `HEAD` before and after verification
and an approved `review/` or `snapshot/` ref (including an approved
pull-request head) resolves to the separately supplied immutable approved
commit ID from `--approved-commit`. A branch switch, rebase, other `HEAD`
change, or approved-ref movement during verification returns status `3` with
`VERIFICATION_FAILURE` rather than producing evidence for another revision or
approval. A successful verification requires `--release-id` and
`--release-record`, and writes one exclusive, read-only JSON record containing
the release ID, approved ref, approved commit ID, workspace revision, and
`VERIFIED_SYNCHRONIZATION` status. Its keys are `release_id`, `approved_ref`,
`approved_commit_id`, `workspace_revision`, and `verification_status`. An
existing release record is never overwritten by a later verification. Missing,
stale, unsupported, or mismatched revision, ref, approved commit, or
release-record inputs also return status `3`.
The lower-level `--verify` mode remains available for contract tests and
diagnostics, but release operators must use `--locked-verify`.
See the [public release checklist](public-release-checklist.md) for the
command and the required interpretation of each state.

## Release documents

- [Security policy](../SECURITY.md) — responsible disclosure, supported
  versions, secret handling, and the Clerk/Replit boundary.
- [Public data classification](public-data-classification.md) — what may be
  tracked and where runtime-private data belongs.
- [Public release checklist](public-release-checklist.md) — required repository,
  history, runtime, authorization, upload, map, and GitHub evidence.
- [GitHub protection status](validation/github-protection-status.md) — dated
  read-only evidence that distinguishes verified controls from owner action.

## Owner checklist before release

- [ ] Have the owner review and submit the
      [private Support request](github-retained-history-support.md); after a
      provider response, follow its complete mirror/ref verification checklist.
      Resolve head findings separately; do not treat pull-ref removal alone as
      sufficient.
- [ ] Run a provider secret scanner over every reachable ref; handle any
      suspected live credential privately and rotate only on confirmed
      live-credential evidence with separate owner action.
- [ ] Confirm warehouse geometry and public labels are safe to disclose.
- [ ] Confirm no new inventory, user, analytics, audit, message, catalog, or
      object-storage exports were added outside the tracked-tree guard.
