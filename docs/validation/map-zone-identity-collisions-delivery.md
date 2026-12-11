# Map zone identity collisions — delivery handoff

## Context

- Native task: **#2268**; admitted local plan `a1c5802f-ddd8-440b-a06a-458f53212b08`, revision **1**.
- Bound validation tier: **standard**.
- Classification: existing user-visible correctness and client identity/state-integrity repair. The public response omits database IDs, while the client uses derived IDs for React keys and map interaction state.
- Approved boundary: normalize client IDs for network and cached zone inputs; preserve all records and the API privacy boundary. No warehouse or API changes.
- Admission passed before implementation; the sealed revision and tier were unchanged.
- Adopted Regression Guard contract pin: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Separate read-only verification: **not selected**.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | Public records with the same derived key, string-equivalent supplied IDs, or an ID matching a generated suffix must remain distinct and complete. | Hook suite checks unique stringified IDs, preserved unique IDs, reserved-key avoidance, and unchanged identities after insertion/reordering. | `artifacts/parts-id/hooks/useWarehouseZones.ts` derives deterministic IDs from canonical public fields and duplicate occurrence, reserving all input keys. `artifacts/parts-id/__tests__/useWarehouseZonesColdStart.test.ts` covers repeated `JEST-W` rows, numeric/string ID collision, a supplied suffix collision, and refresh/reorder stability. | Delivered. Rows identical in every public field have no public attribute that can distinguish physical instances; the normalized identity set remains deterministic for the unchanged multiplicity. |
| R2 | Legacy caches with duplicate IDs must retain every row and become idempotent after normalization/cache reload. | Hook cache fixtures assert row count, uniqueness, unchanged unique IDs, and an unchanged second normalization. | The same hook suite loads colliding legacy IDs (including numeric/string equivalents and exact repeats), verifies all rows remain, then reloads the repaired cache and compares identities. | Delivered. |
| R3 | Tapping, selected highlighting, pinning, and cycle-count indicators must target only the intended collision member; string identities must survive saved-count reload. | Web rendering asserts the normalized overlay count, no duplicate-key diagnostic, selection/pin targeting, and cycle-count targeting; MapScreen storage coverage includes string IDs. | `artifacts/parts-id/__tests__/warehouseMapWebRendering.test.tsx` runs the real overlay render path with `normalizeZones`, taps one member, checks separate selected/pinned fills, and checks one counted member. `artifacts/parts-id/app/(tabs)/map.tsx` now accepts string IDs in saved counts; `mapScreenAsyncStorageGuards.test.tsx` covers that read path. | Delivered. |
| R4 | Public API responses must not expose database primary keys. | Keep the server route outside the implementation scope. | `artifacts/api-server/src/routes/warehouseZones.ts` was not changed; its list projection still selects only public layout fields. | Preserved; no API response or schema change. |

## Execution evidence

- Focused client suites: **3 suites / 30 tests passed** — `useWarehouseZonesColdStart.test.ts`, `warehouseMapWebRendering.test.tsx`, and `mapScreenAsyncStorageGuards.test.tsx`.
- The tests exercise the previous failure shape: the two `JEST-W` records previously produced the same string key, and the new assertions require distinct keys and retain both overlays.
- Selected registered command: **`test-standard`** (`pnpm run test-standard:observed`), validation run `GeTRKNPHRS60XBcmXdFHi`; nested standard observer `f5d5f097-9efe-4324-8d7a-d544c5c37502`.
- Terminal result: **PASSED**, one selected command, **57/57 steps**. The runner reported the admitted task ID, revision 1, and bound tier `standard`.
- `git diff --check`: passed.
- The later task-completion callback did not reuse that selection; it launched all four registered tiers without task context. Each stopped at the unrelated `ci-validation-parity-contract` step because its bounded `test-all` fixture could not find `run_timeout_report` and reported cleanup unconfirmed. No further tier was run.
- After that callback, the admission check reported that `scripts/validation-steps.mjs` had changed since sealing. The file has no task-local diff; the drift occurred after the passing revision-1 run. A new bound run would require a supported plan amendment, and a second broad completion run was not selected.
- Preview capture: Expo and API workflows bundled/started, but a fresh browser remained on the Parts ID startup screen. The signed-in Map screen was not visually verified; its overlay rendering and interactions were covered by the passing tests above.
