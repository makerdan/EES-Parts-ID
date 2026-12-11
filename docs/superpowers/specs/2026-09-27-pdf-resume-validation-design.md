# PDF resume and mobile validation repair

## Decision

For an ordinary failed catalog PDF worker, retain successfully processed pages and their inventory updates. Resume from the persisted page count, including within a chunk, and return a no-op when a submitted chunk is already complete. The user explicitly chose partial-page continuation over rolling back all work and restarting. Keep cancellation rollback and the recovery cleanup required after a failed rollback or an uncertain terminal-status write.

Make mobile tests provide the real session-storage exports their mounted contexts require. The web-only login test deliberately uses `react-native-web`; its mock must remain web-backed while satisfying the canonical mock factory contract.

## Boundaries

Do not change the description-expansion or PDF background-processing test suites being repaired in separate active tasks. Diagnose any other full-run failures individually before changing unrelated behavior. No new package, service, schema, or credential is needed.

## Alternatives considered

- Keep rollback on ordinary failures and rewrite continuation tests: rejected by the user.
- Remove all rollback paths: unsafe for cancellation and incomplete cleanup recovery.

## Regression proof

Existing catalog PDF integration tests assert resumed page offsets, counters, no-op chunk retries, and conditional status claims. Worker failure tests must prove persisted progress survives ordinary failures; cancellation and failed-cleanup recovery tests continue to assert their dedicated rollback path. Focused mobile suites and the canonical mock smoke test cover context exports and explicit native mocks. The registered standard-plus command provides the final end-to-end validation signal.