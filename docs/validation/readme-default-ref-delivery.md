# README default-ref maintenance delivery

## Context

- Native task: #2238.
- Admitted plan: `f21b2916-4c04-42cf-8646-fa2cd76412e3`, revision 1, bound to `test-fast`.
- Plan and Regression Guard checks passed before implementation and after validation.
- Base source revision: `2e9fff99ec6ad6e3b27df6cd1aba5b5893684e58`.
- Delivered target:
  - `.github/workflows/sync-readme.yml` — SHA-256 `217eac5238624d0a2a92434e203739a3236380aea9c0bf3d09a3dfff8589a635`.
  - `scripts/test/github-actions-contract.test.mjs` — SHA-256 `325a4aecefebeb4cf6136b154dd46e7950db47f3d6d4bcd6addbd58317fbba66`.

## Requirement map

| Label | Recurrence / expected outcome | Actual delivery and evidence | Result |
|---|---|---|---|
| R1 | A manual dispatch on a feature ref must not reach the README writer; scheduled and default-ref dispatches must select the repository default branch. | `scripts/test/github-actions-contract.test.mjs` checks default-branch dispatch eligibility and checkout, rejects feature-ref dispatch and unexpected events, and checks a scheduled fixture using `trunk` to detect branch hardcoding. Separate negative fixtures remove the job guard and checkout ref; both are rejected. The workflow’s job guard is evaluated before writer steps, and checkout explicitly uses `github.event.repository.default_branch`. | Delivered. |
| R2 | Keep the existing pinned checkout, write permissions, lease-protected automation branch, and review handoff. | The existing pinned action, permissions, force-with-lease publication, and compare/PR handoff remain in place. The `github-actions-contract` step passed in the bound run. | Delivered. |

## Validation

- Command: admitted `test-fast` via `scripts/run-locked-tier.mjs`.
- Result: **PASS**, 44/44 steps, including `github-actions-contract`.
- The full bound run completed against the delivered source snapshot described above.

## Provider limits

No GitHub dispatch, provider write, or live workflow execution was performed. The fixtures verify the checked-in workflow policy and modeled event/ref cases; they do not establish GitHub’s live event payload, branch-protection settings, or provider-side execution behavior.

Separate read-only verification was not selected.
