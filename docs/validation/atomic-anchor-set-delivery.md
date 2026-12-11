# Atomic map-anchor delivery handoff

## Context

- Task: 2458, Commit Anchor Sets Atomically.
- Admitted local plan: `5638f61a-7173-460f-9100-b592eb68a658`, revision 7 (amended through the supported admission route; tier unchanged).
- Assigned tier: `standard-plus`.
- Failure Gate contract: `a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93`.
- Regression Guard contract: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: material data-integrity and retry behavior; a failed reviewed calibration must not expose a mixed anchor set.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A later slot write fails while replacing all three reviewed anchors; public map readers must continue seeing the old complete set. | `artifacts/api-server/src/__tests__/mapAnchors.atomic.test.ts`: stage slot 1, fail slot 2, then read `/api/warehouse-zones/anchors` and assert all old coordinates remain; success case asserts all three new slots. | The protected transaction-backed `PUT /api/admin/map-anchors` and backend test cases were added. The admitted focused API suite passed: 1 suite, 4 tests. | None. Passed in the revision-7 `standard-plus` run. |
| R2 | Confirm & Apply must retry one unchanged reviewed set, invalidate the live map cache only after success, and retain the separate single-slot Save route. | `artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx`: assert one set request per confirmation attempt, identical retry payload, unchanged public-reader state after failure, and success-only invalidation. | The mobile flow now submits one generated-client set request and preserves per-slot routes; the workflow assertions were updated. | None. `adminMapCalibration` and `adminMapCalibrationWorkflow` passed in the revision-7 `standard-plus` run. |

## Validation evidence

- Earlier attempts failed fail-fast, in order, at: the canonical skill-bundle inventory mismatch; stale calibration tests plus two user-approved unrelated suite failures (admin navigation health fixture, search keyboard React Native mock); `pnpm audit --audit-level=low` (12 advisories: 1 critical, 5 high, 6 moderate); and the dependency-security contract's stale minimatch floor. Each fix was admitted by plan amendment with user approval.
- Advisories resolved without suppression: `http-proxy-middleware` ^4.2.2 in the API server; root overrides for `cross-spawn` (>=7.1.1 <8), `glob` (>=14.0.6 <15), `minimatch` (>=11.0.8 <12), `terser` (>=5.51.3 <6), `ws` (>=8.23.0 <9). `pnpm audit` reports zero advisories; the dependency-security contract enforces these floors.
- `test-standard-plus`, revision 7, attempt `b2acbced-aeae-4ca9-8021-f44200a358da`: **PASSED, 62/62 steps** (540 test files rerun, none reused), including `canonical-skill-bundle-contract`, `dependency-security-contract`, `test`, `api-server-coverage`, and `security-audit`.
- The three `observe-validation` FAILED lines inside `validation-runtime-contract` are that contract's intentional negative fixtures, not tier failures.
- Separate read-only verification: not selected.
- Sync with main: main had independently remediated the same advisories (cross-spawn floor 7.1.0) and refreshed the Failure Gate package; main's dependency files, security contract, package inventory, archive and admission-history pins were kept, and the calibration workflow test was merged with main's live-map snapshot helpers. After the merge: `pnpm audit` clean, dependency-security, canonical-bundle and package-sync checks pass, calibration/navigation/search suites 72/72, atomic API suite 4/4.
- Revision 8 (user-approved): after the sync, project history reached 512.26 MiB and the public-repository boundary check failed closed at its 512 MiB scan budget. The budget was raised to 768 MiB; the per-blob limit and fail-closed behavior are unchanged, and a negative control now proves a scan that exceeds the total budget is reported incomplete.
