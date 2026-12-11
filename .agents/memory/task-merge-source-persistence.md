---
name: Task merge source persistence
description: Preserve essential fixes across queued task-agent merges.
---

Do not run Git pull, fetch, merge, or SSH against main or `subrepl-*`
remotes. Use a platform sync operation only if one is actually available;
otherwise report its absence and leave applying the task to the owner.

**Why:** The owner identified these as platform-only sync channels that reject
agent connections; owner authorization does not change that access boundary.

**How to apply:** Do not retry those channels or substitute a manual sync.

A completed task status does not prove that uncommitted main-workspace edits
survived a later task-agent merge. Commit focused fixes that must persist, then
inspect the current tree and runtime after each merge.

**Why:** A later merge restored a route parse error that had already been
repaired and validated in the workspace, causing API startup and post-merge
health checks to fail.

**How to apply:** When task merges are queued, check that the exact source fix
is in tracked history before relying on it. After a merge, confirm the source
and running service still reflect the fix; do not infer that from task status.

Apply that check to refreshed binary distributions too; a successful publisher
check against the working copy does not prove completion retained those bytes.

**Why:** A refreshed archive passed preparation, but the subsequently validated
commit still contained its older inventory. The replacement mechanism was not
observed, so do not attribute this to a specific platform component.

**How to apply:** Explicitly stage and commit an essential tracked distribution
when needed, then verify its contents before dispatch. Do not repeatedly rerun a
long tier against a target whose preparation never reached tracked history.

Textually clean rebases can also retain obsolete edits over newer code without
reporting a conflict. Inspect the semantic diff against incoming main and
compile affected source and tests before treating the rebase as complete.

**Why:** An overlapping route restoration reintroduced invalid handler
references and corrupted an adjacent test suite even after the conflict
resolver reported a clean rebase.

**How to apply:** After rebasing overlapping work, compare changed files
against main rather than checking conflict markers alone; keep the newer
working implementation and reapply only the intended behavioral delta.

A source sync can update manifests and the lockfile without relinking the
installed dependency graph. Reconcile the local installation before treating an
SDK-matrix mismatch as a defect in the merged source.

**Why:** A synced checkout specified the newer Expo SDK while the locally
installed SDK still supplied its older native-module matrix, failing dependency
contracts even though the manifest and lockfile agreed.

**How to apply:** Compare the installed SDK version and its matrix to the current
manifest. If the lockfile agrees with source, use a frozen-lockfile install;
do not change dependency declarations or weaken the contract to match a stale
installation. Restart affected managed services after relinking.

A clean Git tree with no local rebase metadata does not prove that the task's
merge coordination has finished. If the completion route explicitly reports a
pending merge retry and directs `continueMergeResolution`, use that supported
continuation; it can restart the pending rebase against refreshed main.

**Why:** An aborted local rebase left a pending task-level retry. The supported
continuation recreated the rebase even though the ordinary task instructions
documented no separate restart operation.

**How to apply:** Follow the latest merge-control response rather than inferring
platform state from Git alone. Do not start a manual rebase or ask the user to
restart a retry that the supported continuation can resume.

Do not run git pull, git fetch, git merge, or any SSH command against main or
the subrepl-* remotes. These are platform-only sync channels and reject agent
connections; authorization cannot fix that.

**Why:** The owner explicitly corrected this recovery approach.

**How to apply:** Use an available platform update-from-main or sync operation.
If none is exposed, report that and stop with the fixture fix committed; the
owner will apply the task from its card and resolve conflicts in main. Do not
change task status, tiers, or budgets for that handoff.
