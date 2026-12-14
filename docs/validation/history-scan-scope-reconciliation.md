# History scan scope reconciliation

## Authority and delivery boundary

The user approved the revised scope for task #2496, **Unblock History Scan
Validation**, in its task conversation: "Approve revised scope." This record
preserves that approval and the main-workspace handoff. It is not an admission,
sealed plan, validation result, or retrospective authorization of a scanner change.
The accepted native task description has not been changed by this document.

The local unadmitted draft was reconciled before initial admission. No matching
claim or sealed revision was found in this isolated copy's accessible admission
records; this does not establish absence in main or another executor. The local
draft does not transfer on task application. Main must reconcile its own existing
draft/seal using the supported provision/amend route, preserving its identity,
records, and downstream contexts.

## Approved scope

1. Treat **768 MiB** as the observed current aggregate limit, not 512 MiB.
   Check the increase's provenance and authorization in main; neither its presence
   nor this scope approval retrospectively establishes that authorization.
   Keep the 64 MiB per-blob and 50,000-object limits unchanged.
2. Establish one repair executor with task #2516. Measure main's required scan
   set by category, without exposing historical filenames or matched values.
   Determine whether the original failure still occurs under the current scanner.
3. If the scan completes within current limits, remove mandatory cleanup tooling,
   deletion, backups, and cleanup-specific tests from this task's acceptance.
   Run the complete admitted **Fast** workload in main and hand off its actual
   evidence. Counts below budget alone are not complete-scan evidence.
4. If a limit is still exceeded, identify the actual constraint and amend the
   same plan with the concrete repair and normal-form Regression Guard coverage
   before implementation. Do not clean refs merely for exceeding the old limit.
5. Any selected ref cleanup retains the original protections: non-mutating
   default dry run; demonstrated ordinary local ownership; exact ref/tip approval;
   durable private verified bundle backup outside scanned refs and tracked
   history; disposable exact-tip restore test; compare-and-delete protection;
   safe repeat behavior; and disposable regression cases before live deletion.
   Current, active-task, ready-task, platform-managed, unknown-ownership, and
   published refs stay protected. Age, prefix, or squash ancestry proves nothing.
6. Do not increase limits further, automatically revert to 512 MiB, weaken scan
   coverage, rewrite published history, prune objects, or claim an incomplete
   scan is clean. Standard and Standard-Plus remain with the existing downstream
   tasks, #1976 and #2516 respectively.

## Observations, not acceptance evidence

The scanner in this isolated copy specifies 768 MiB aggregate content,
64 MiB per blob, and 50,000 objects. An earlier read-only metadata measurement
in this copy observed:

| Measurement | Isolated-copy observation |
| --- | ---: |
| Reachable objects | 49,228 |
| Aggregate blob bytes | 537,550,923 |
| Largest blob bytes | 33,371,436 |
| Platform-named local branches | 1,861 |

No ref was identified as disposable. No ref, scanner limit, admission record,
or application behavior was changed. Main measurements, increase provenance,
exclusive repair ownership, complete-scan results, and terminal Fast validation
remain unverified. The baseline catalog was readable with version 1 and zero
records at preflight; refresh it in main. No ignored failure is authorized.

## Requirement-to-delivery handoff

Governing sources remain the project-selected canonical Failure Gate Unified
and Regression Guard packages under `.agents/skills/`. The revised scope is
verification-only, using the genuine self-satisfying form for the existing
boundary check. There is no admitted revision or tested implementation to claim
here. Separate independent verification is **not selected**.

| Requirement | Guard / evidence | Actual disposition |
| --- | --- | --- |
| Reconcile the stale limit and unnecessary mandatory cleanup | User-approved scope above; local draft updated | Draft reconciled; main adoption and increase provenance unresolved |
| Complete required history must still fail closed | Existing complete-history, object-budget, and content-budget assertions in `scripts/test/public-repository-boundary.test.mjs` | Existing checks identified; no workload run in this copy |
| Demonstrate current main headroom and scan completeness | Category-only main metadata plus actual boundary result within the complete bound Fast workload | Blocked on main execution and ownership reconciliation |
| Preserve recoverable work if cleanup remains necessary | Exact approval, protected tips, private verified bundles, disposable restore and moved-tip/failure cases | Conditional only; requires a repair amendment before implementation |
| Provide honest downstream evidence | Terminal admitted Fast result tied to main target, local identity, and plan revision | Not run; no Standard or Standard-Plus success claimed |

## Remaining main-workspace requirements

The user reports that main saved measurements, provenance, and remaining
requirements in `.local/tasks/history-scan-main-preflight-handoff.md`.
That file is absent from this isolated copy. Its contents have not been read
here; none of its results or conclusions are inferred. Share a privacy-safe
copy of the handoff to reconcile the remaining requirements without repeating
main's completed work. Environment-local files do not transfer with tracked
task changes.

If the remaining verification is pursued under applicable authorization, inspect
main's actual admission records before provisioning or amending; do not import
this isolated copy's Git metadata or ledger. Refresh baseline and workload
evidence and check the returned exact plan/identity/revision context before
validation. Record actual results outside the sealed plan. The administrative
closure below does not satisfy or automatically resume these requirements.

## Owner-directed administrative closure

**completionMode:** `owner_direction`

The user's subsequent instruction was: "mark completed without validation".
This supersedes the earlier request to keep this task open pending verification
and directs administrative closure only.

No `test-fast`, complete history-content scan, Standard, or Standard-Plus workload
was run by this executor. Main acceptance cannot be established from this copy,
and the reported main preflight handoff remains inaccessible here. This closure
is **not PASS**, successful validation, proof of adequate main headroom, or
retroactive admission. No cleanup tooling or cleanup regression cases were
implemented, no refs were deleted, and no scanner limits were changed.

The delivered scope is the approved scope reconciliation and this tracked
handoff. Remaining main-workspace requirements above are unverified, not waived
into passing evidence. Existing downstream tasks already cover Standard and
Standard-Plus execution; no duplicate follow-ups are proposed.
