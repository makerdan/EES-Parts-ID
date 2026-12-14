# README maintenance CI eligibility delivery

## Scope and admission

- Native task: #2237.
- Sealed local plan: `8b54659d-93e9-4baa-a667-f0cd0fa94610`, revision 1.
- Bound validation tier: `test-fast`.
- Base checkout: `2372935cf78de96a5715f73e7424d5d600674a71`.
- Baseline catalog: valid v1 catalog with zero records; no ignored failures.

The README maintenance workflow now creates `docs: sync README.md from replit.md`
without a CI-suppression marker. Its schedule/manual-only trigger, automation
branch, compare/PR handoff, and prohibition on direct pushes to the protected
default branch remain covered by the existing workflow contract.

## Regression guard and target

Requirement: a generated README commit must not suppress pull-request CI or
cause the README writer to recursively trigger itself.

| Target | SHA-256 |
|---|---|
| `.github/workflows/sync-readme.yml` | `bd0d08f079ac46f93800414c132940bb69d56e82a42ffa47d61a8b3939f9140d` |
| `scripts/test/github-actions-contract.test.mjs` | `a8fee6eb8c0edcf7fc60e77af3e0231a7b209a4da0e6a1a16c49a861bb947b56` |

The offline contract accepts the corrected commit message and rejects each
supported GitHub CI-suppression directive (`[skip ci]`, `[ci skip]`, `[no ci]`,
`[skip actions]`, and `[actions skip]`). It also rejects `push` and
`pull_request` writer triggers independently. The complete workflow contract
continues to require the CI workflow's pull-request trigger and the README
writer's schedule/manual triggers and review-based automation-branch handoff.

## Validation result

- Command: `pnpm run test-fast`, dispatched as the admitted `test-fast`
  completion command for plan revision 1.
- Result: **PASSED**, 44/44 tier steps; validation run
  `aHVlnM3h9uo_He_x7TuhM`.
- The `github-actions-contract` step passed in 10.4 seconds.
- No retry was used for the admitted run.

The later task-completion callback also launched unbound tiers, despite the
sealed plan's `test-fast` binding and prohibition on tier escalation. In that
out-of-plan run, `test-fast` passed; `test-standard-plus` passed;
`test-standard` failed because
`artifacts/api-server/__tests__/floorPlanTilesNoFloorPlan.test.ts` exceeded its
5-second Jest timeout during parallel testing; and `test-heavy` was stopped
before completion. The changed implementation targets are the workflow and
its contract test, not the API-server test. No isolated retry or further
validation tier was run. The extra outcomes are recorded for transparency,
not treated as the task's bound validation result.

## Remote limits

No GitHub workflow was dispatched and no pull request was created. Current
branch-protection requirements, provider activation for the changed revision,
and any real README maintenance PR check result remain unknown. This delivery
records offline source-contract coverage only; it does not claim a live CI pass.
