# Owner handoff: GitHub-retained pull-request history

**Status (2026-09-28):** owner contact not confirmed; support request pending
owner submission. Public-history release remains **blocked**. This document is
not a Support case and does not authorize sending one without owner review.

## Private Support request (owner to review and send)

Open a **private GitHub Support case** as the repository owner. Review this
draft and any identifiers before submitting. Do not use a public issue or PR.
Include only the repository and the minimum affected pull-ref identifiers
requested by Support, in the private case; derive those identifiers from a
fresh read-only ref inventory rather than pasting historical filenames, blob
contents, scanner matches, or credentials.

> Subject: Request removal of provider-retained pull-request refs for
> makerdan/EES-Parts-ID
>
> We rewrote approved public branch-head history, but GitHub still advertises
> read-only `refs/pull/*` for this repository. A fresh mirror scan finds
> rejected historical path categories and protected-content findings reachable
> through pull refs. Normal Git and GitHub API clients cannot delete or
> force-update these provider-managed refs. Can GitHub remove the affected
> retained pull-request refs and confirm the exact ref scope removed, including
> head and merge refs? Please tell us if removal is not possible and whether
> any other provider-served refs continue to expose the old objects. We will
> independently re-fetch and scan after your response. We are not asking
> GitHub to rewrite public branches, or asserting that clones, forks, caches,
> or downloads have been purged.

Keep Support case number, response, and the private affected-ref inventory in
an owner-controlled private record, **not** this repository. If a finding
suggests a live credential, stop release and handle it privately with the
owner and the relevant provider; do not reproduce it in the case or this
document. Credential rotation requires confirmed live-credential evidence and
separate owner action.

## Current evidence and decision states

The 2026-09-28 fresh GitHub mirror had 11 public heads, zero tags, 11
pull-request head refs and one pull-request merge ref. It was non-shallow and
non-partial, with no replace refs; the existing bounded history scanner covered
9,031 blobs (31,687 reachable objects). It reported **three private-path
categories through branch heads and three through pull refs**, and **19
protected-content findings through heads and 15 through pull refs**. Categories
are database-shaped backup, operational/inventory export, and private
upload/storage/export directory. Content classes are credential-shaped
assignment (six across the scan) and non-synthetic email address (28 across
the scan). These are scanner classifications, not proof of active credentials;
the owner must privately triage any plausible live match. Ref-class counts can
overlap when the same object is reachable from both classes. The 2026-09-28
local workspace boundary run reported nine path categories and 65 content
findings across 10,634 blobs. Its ref set differs from the fresh public GitHub
mirror; those totals are **not** a remote baseline.
No raw path or matched value belongs in a public report.

**Important:** Provider pull-ref removal alone is insufficient if the
branch-head findings in the fresh mirror persist. Treat those as a separate
owner-led blocker; this handoff neither rewrites branches nor authorizes it.

| Disposition | Owner action | Public-history readiness |
| --- | --- | --- |
| Pending submission, pending response, or ambiguous response | Keep private case follow-up open | Blocked |
| Provider declines or cannot remove refs | Record sanitized decline; request explicit owner decision on a replacement repository as separate work | Blocked; do not replace automatically |
| Provider confirms removal | Perform the independent checks below | Blocked until **all** checks pass |
| Independently verified clean | Record dated evidence and owner approval in release checklist | May clear this history blocker only; all other checklist gates still apply |

## Post-response verification checklist

- [ ] Obtain the provider's written confirmation of which pull refs (head
      **and** merge) were removed. Compare against the privately retained
      pre-action ref inventory. If all pull refs were removed, require explicit
      provider confirmation that the advertised pull-ref namespace is now empty.
      A fetch returning zero pull refs **without that confirmation is
      incomplete**, not a clean result.
- [ ] Create a **new** non-shallow, non-partial, unfiltered mirror from the
      public GitHub URL. Query the remote's advertised `refs/heads/*`,
      `refs/tags/*`, and `refs/pull/*` independently with `git ls-remote`.
      Verify the mirror has the same names **and object IDs** for each class,
      including the pull merge namespace; check for unexpected advertised ref
      classes. Never infer completeness from a normal clone or an old mirror.
- [ ] Verify no active replace refs, promisor/partial-clone configuration, or
      shallow boundary; check mirror object integrity with `git fsck --full`.
      Abort on any unavailable ref, failed fetch, missing object, or count/OID
      mismatch. Do not echo private Git diagnostics into public logs.
- [ ] Run the existing bounded historical path and protected-content scans
      across the complete mirror ref set. Require zero skipped blobs, no limit
      overflow, and zero findings **for every ref class**, including branch
      heads and tags. A new class of exposure blocks release too. The ordinary
      tracked-tree check is separate and cannot prove historical removal.
- [ ] Record only the date, provider disposition, ref-class counts,
      completeness checks, scanned object/blob counts, sanitized finding
      counts, and owner approval in
      [public repository readiness](public-repository-readiness.md) and the
      [release checklist](public-release-checklist.md). Keep the case response
      and sensitive evidence private. Do not claim that clones, forks, caches,
      or previously downloaded copies were purged.

For a runnable read-only inventory, use `git ls-remote
https://github.com/makerdan/EES-Parts-ID.git 'refs/heads/*' 'refs/tags/*'
'refs/pull/*'` in an owner-controlled private session; keep raw output private.
Use `git clone --mirror https://github.com/makerdan/EES-Parts-ID.git
<fresh-private-directory>` for the comparison and scan. The existing scanner
functions in `scripts/test/public-repository-boundary.test.mjs`
(`historyObjects`, `scanHistoryMetadata`, `scanHistoryContents`) accept a mirror
directory. Check `bounded` and `complete` before interpreting findings; no
manual filtering, category suppression, or budget increase to obtain a pass.
The normal `historyCompleteness` check deliberately fails when pull refs are
absent. **Do not weaken it** to treat absence as success: in the all-removed
case, use the provider's explicit zero-ref confirmation together with the
independent remote-to-mirror ref comparison and full bounded scan as the
completeness evidence.