# image-size audit exception review

Reviewed 2026-10-10 for the scheduled low-or-higher dependency audit.

## Upstream evidence

- [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr):
  ICNS zero-length entry infinite loop; affected `>=0.6.3 <=2.0.2`,
  patched in `2.0.3`.
- [GHSA-5p2g-fcmc-qvqq](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq):
  JXL/HEIF zero-sized box infinite loops; affected `>=1.2.0 <=2.0.2`,
  patched in `2.0.3`.
- Both GitHub-reviewed advisory records were last updated 2026-09-24.
  The npm registry currently publishes `2.0.4` as latest.

## Repository assessment

The override and every lockfile resolution already use `image-size@2.0.4`,
above the upstream security floor. Its ICNS parser rejects entries shorter than
eight bytes; JXL rejects short partial-stream boxes; HEIF checks box size and
forward offset progress. The shared box reader skips short/zero-sized boxes by
advancing the offset by the box-header size rather than repeatedly adding zero.

The `patches/image-size@2.0.4.patch` compatibility patch modifies only the
CommonJS and ESM lookup entry points to read filename inputs for Metro
compatibility. It does **not**
modify any vulnerable parser. Security is provided by the upstream release,
not by this local patch. Existing malformed ICNS, JXL, and HEIF child-process
fixtures in `artifacts/parts-id/__tests__/imageSizeSafety.test.ts` cover bounded
termination through Metro's dependency path.

## Decision

Remove both workflow ignores and their expired 2026-10-08 guard. There are no
remaining approved exceptions, so there is no expiration to extend. Preserve
the current version and compatibility patch without unrelated upgrades.

The scheduled workflow must invoke `pnpm audit --audit-level=low` directly,
with no filtering or failure suppression. Contracts enforce the upstream
security floor, an empty manifest exception policy, and the direct shell path;
negative controls reject old/future exception dates, ignored advisory IDs,
higher severity thresholds, production-only filtering, and swallowed failures.
An offline command shim verifies exact arguments and failure propagation.

The live local audit on the review date reaches the registry and fails on
18 unrelated findings (6 moderate, 8 high, 4 critical), not these two resolved
image-size advisories. These findings remain unsuppressed and are outside this
task's dependency-upgrade scope. No GitHub Actions run was dispatched or rerun.

## Local verification

- Pristine npm `2.0.4` CommonJS and ESM ICNS, JXL, HEIF, and shared box-reader
  files are byte-identical to the installed parser files. The compatibility
  patch applies cleanly to the pristine published package.
- All six existing Metro image-size safety tests passed.
- Both changed contract suites passed, including shell execution and negative
  controls. The registered standard-plus run also passed those contracts,
  TypeScript, lint, patched-package validation, and its main test step.
- Registered run `xJKZYtW6QTBEEn1A_QTrU` stopped at API coverage: the unchanged
  `adminQuery.test.ts` custom sensitive-column override test exceeded its
  five-second timeout (1 failed assertion, 1953 passed). The assertion passed
  in all three isolated coverage retries; those selected-test commands still
  exited nonzero because a single test cannot satisfy global coverage floors.
  This does not turn the original failed tier into a passing run.
- Executing the actual updated scheduled workflow shell block locally reached
  `pnpm audit --audit-level=low` and exited 1 on the same 18 unrelated findings
  observed before editing. Package manifest, lockfile, and compatibility patch
  are unchanged from the task's starting revision. No findings were ignored.
