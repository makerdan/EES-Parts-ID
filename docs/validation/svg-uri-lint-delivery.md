# SVG URI validation lint delivery

## Context

- Native task: #2548, “Fix shared SVG validation lint blockers”.
- Admitted local plan: `02d01715-fff9-49ae-a48f-3aa0ce01e63b`, revision 1.
- Bound tier: `standard`.
- The local plan check and both declaration guards passed before implementation.
- The baseline catalog remained version 1 with zero records.
- Tested source revision: `005fb9195d4dd6ea31d89c4506e58ed314117593`.
- Separate read-only verification: not selected.

## Requirement map

| Requirement | Delivery |
|---|---|
| R1: Resolve lint blockers without weakening lint policy | `lib/zone-validation/src/svgSanitizer.ts` now removes C0, space, DEL, and C1 control characters by code point before lowercasing and URI-scheme checks. The `no-control-regex` suppression was removed. The configured sorting rule accepted the existing exports in `lib/zone-validation/src/index.ts` and imports in `svgSanitizer.ts`, so neither declaration list needed a reorder. The complete standard lint step passed. |
| R2: Reject a control-character-obfuscated active URI and preserve safe fragments | The upload-boundary case in `artifacts/api-server/src/__tests__/floorPlanSecurity.test.ts` sends `java&#x09;script:` in an `xlink:href`, asserts the unsafe `href` is removed, and asserts `href="#valid-floor"` remains. The complete API test step passed. |

## Validation evidence

The required command was the admitted `standard` workload through
`node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` with task ID
`02d01715-fff9-49ae-a48f-3aa0ce01e63b` and revision 1.

- Final full attempt `ff0c7ad1-bdd0-4ed6-bc2a-99445a177a85`: **PASSED**, 57/57 steps, 406 files rerun, 0 reused. The terminal record is
  `.local/validation-attempts/ff0c7ad1-bdd0-4ed6-bc2a-99445a177a85/terminal.json`.
- `lint` step: exit code 0. It ran the configured artifact lint commands and `pnpm run lint:libs`.
- `test` step: exit code 0. The aggregate test report recorded 21 mockup-sandbox files / 295 assertions, 208 Parts ID files / 2,711 assertions, and 137 API-server files / 2,448 assertions. The API-server report included two pending tests. The floor-plan security test was included in that full API-server run.
- Earlier full attempt `eb63771e-e52b-4c93-8612-afbff81bde27`: **FAILED** at `port-authority-contract` after 130 checks passed and one failed; later steps were skipped by fail-fast.
- Supported diagnostic retry `5c394444-8fa8-429e-bafc-40c1e32f5269`: the failed step passed 131/131 checks. The runner marked this diagnostic-only and not eligible as tier evidence. It was not treated as a baseline or as the standard PASS.
- No validation tier or baseline record changed.

## Remaining gaps

None for the admitted scope. The final full standard attempt passed; the earlier
failure and diagnostic retry remain documented above rather than reclassified as
pre-existing.
