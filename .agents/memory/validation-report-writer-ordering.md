---
name: Validation report writer ordering
description: Finish browser/report writers before dispatching fingerprinted broad validation.
---

Serialize report-producing browser sessions before broad validation, even when
their application interactions are read-only. Finish all source and retained
report writes before dispatch; update final validation evidence after termination.
This includes agent memory: neither its index nor topic notes may change while
the tier runs. Ignored local handoff records are outside the source inventory.

**Why:** A browser session wrote its observations report while standard validation
was running. The tree fingerprint changed, causing fail-fast before typechecks
and application tests. A changed fingerprint cannot supply reusable checkpoint
evidence, and a plan limiting broad dispatches can require renewed owner direction.
Updating only agent memory also changed the tracked/non-ignored input fingerprint
and stopped an otherwise passing check; unchanged application code did not prevent it.

**How to apply:** Parallelize read-only observations only when they write outside
the fingerprinted source tree; otherwise await completion before the bound tier.
Runner exceptions now name the step that was running; older reports labelled
them `disposable-database-setup`, so read the preceding error in historical logs.
Observed concurrent writers include agent memory edits, browser report writes and
platform `.replit` rewrites. When only an aggregate digest was retained, the
changed path cannot be recovered after the fact; use per-path drift evidence
when available instead of guessing.

Finish gate maintenance fixtures before queuing the one-shot completion context,
not merely before dispatching the final tier.

**Why:** A workspace-root synthetic no-plan probe can consume a pending real
task context, turning fake command success into missing-checkpoint failures.

**How to apply:** Follow the completion preparation order in
`docs/validation/task-admission.md`. Check pending context after a merge pause;
never manually delete transport records to make fixture checks pass.

Prepare generated prerequisites after a rebase and before the bound tier.
The fingerprint includes full filesystem modes, not just Git-visible content
and executable bits; clean Git status alone does not prove stable inputs.
**Why:** Regeneration during an otherwise successful typecheck coincided with
an input-change rejection despite clean Git content; regenerated files had
owner-only modes.
**How to apply:** Let the normal codegen preparation finish first, then start
the tier against the settled tree. Do not relax the fingerprint or treat the
rejected attempt as a pass.

Preserve settled runtime-normalized port configuration before fingerprinted runs.
**Why:** Restoring port tables was followed by a runtime rewrite that reordered
otherwise equivalent bindings; byte-level fingerprints correctly detect ordering
changes too. Replit documents automatic port-binding updates, but this does not
identify the writer responsible for a separate complete binding deletion.
**How to apply:** Finish configuration restoration and intended service lifecycle
changes first, verify the configuration contract and a stable source snapshot,
then dispatch validation without competing startup or configuration changes.
