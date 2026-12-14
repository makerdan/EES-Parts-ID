# Inventory mutation path-ID protection

## Context and scope

The admitted plan is `.local/tasks/a3cb7db5-1197-4f4c-87d4-366ab4403f1d.md`,
revision 1, bound to `test-standard-plus`. Admission and the pre-implementation
check passed under Failure Gate contract
`a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93`
and Regression Guard contract
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The baseline catalog was readable and contained no records.

Classification: data integrity and existing API error-path repair. Separate
read-only verification was not selected.

The route audit covered all numeric mutation path parameters in
`artifacts/api-server/src/routes/inventory.ts`: barcodes, bins, order, size,
description, expanded-description, enrich, keywords, photo, dimensions and
delete, plus single-item expand-description (which reads an item and calls AI).
Photo upload and removal are tested separately. Pagination parsing and the
read-only photo endpoint are outside this mutation change.

All handlers now validate before item reads, writes or external side effects,
after their existing authorization middleware. IDs must contain only decimal
digits and represent 1 through 2147483647, matching the PostgreSQL serial column.
Digit-only leading-zero forms remain accepted for compatibility.

## Requirement-to-delivery map

| Label | Recurrence / expected outcome | Delivered guard | Evidence / disposition |
| --- | --- | --- | --- |
| R1 | Prefix parsing must never change or delete another part | `src/__tests__/inventoryEditRoutes.test.ts`, strict mutation-ID matrix: 17 malformed forms across 13 request variants must return 400, with no select/insert/update/delete, AI, resize or storage call | Passed, included in 276 tests in this mocked-route suite |
| R2 | Invalid paths must leave persisted inventory untouched | `__tests__/inventoryEdit.integration.test.ts`, malformed-ID persistence matrix: snapshot complete prefix-item and unrelated decoy rows, send each request, compare both rows after every rejection | Passed, included in 98 real-database integration tests |
| R3 | Authorization must still precede ID validation; valid paths must keep working | Real integration matrix asserts non-admin 403 for every request variant; existing unauthenticated and valid-edit tests retained; mocked valid-ID tests cover 1, 0001 and 2147483647 | Passed in focused suites |
| R4 | Regression tests must not issue live AI requests if validation regresses | Both suites stub single-item AI work; real integration suite still uses real authorization, SQL and persistence | Integration suite passed again after adding explicit rejecting provider stubs |

All test paths above are relative to `artifacts/api-server/`. Shared valid
request bodies and malformed segments live in
`__tests__/helpers/inventoryMutationCases.ts`.

The previous parser would accept `1junk`, `1.5`, signed paths and surrounding
whitespace; the order handler's previous Number coercion would also accept
exponent and hexadecimal aliases. The negative cases require 400 and no item
access, so restoring those conversions violates the assertions.

## Observed validation

- Admitted focused run of both suites: **2 suites, 374 tests passed**.
  Output: `/tmp/shell-exec-output/LHJIMQHIRUPGDAUJDLQ58.txt`.
- After adding explicit rejecting AI stubs to the real-database suite:
  **1 suite, 98 tests passed**. Output: `/tmp/inventory-id-final-integration.log`.
  The mocked-route suite and production parser were unchanged from their passing run.
- Production route ESLint dry-run: no diagnostics. Test files are excluded by
  the existing ESLint configuration; they were exercised by Jest instead.
- API workflow restarted and logged `Server listening`; the proxied
  `/api/livez` endpoint rendered `{"status":"ok"}`.
- `git diff --check`: passed.

## Full-tier blocker

The initial failure was caused by a missing `.replit` port table. The registered
port contract expected all seven repository mappings; the root configuration
contained none. The table was restored in the exact order required by
`scripts/test/replit-config-contract.test.mjs`, using the workspace's
schema-validated replacement route. `git diff --check` and
`node scripts/test/replit-config-contract.test.mjs` now pass. The mappings are:

- local 3001 → public 4200
- local 8080 → public 8080
- local 8081 → public 80
- local 8083 → public 3003
- local 19000 → public 5000
- local 22660 → public 3000
- local 22661 → public 3002

This restores the documented dev-port contract and the Parts ID preview
exposure; it does not change inventory API behavior.

Earlier registered runs `ZMHq8ifZrVCBiNhwopbDS` and diagnostic retry
`c2c000ac-dc46-4f6c-98cc-0ee52f3e9ca8` failed at this configuration assertion,
before typecheck, lint and product checks. Those failures were unrelated to the
route patch; no ignored test baseline was added.

After task continuation, a prior-boot validation lease was verified by its
recorded boot identity and absent owner/worker PIDs, then quarantined using the
owner-authorized recovery route. The recovery record explicitly reports
`validationPass: false`. A separate unbound, no-plan `test-fast` workflow was
stopped through the managed workflow control; its owned worker completed and
reaped with exit code 1. It is not task validation evidence.

The bound `test-standard-plus` attempt
`238858bd-6f31-4182-9c26-f46a4b9bf305` completed with a failure at `test`.
Configuration, typechecks, lint, code generation, and protected-route checks
passed. Its package results were:

- mockup-sandbox: 21 files, 292 assertions passed.
- parts-id: 206 files passed, one failed; 2656 assertions passed, one failed,
  ten skipped. The failure was the calibration workflow's `Anchors active`
  assertion after confirmation.
- api-server: 135 files and 2294 assertions passed, two assertions skipped.
  Both inventory mutation-ID suites passed in this full run.

The calibration workflow fixture permanently supplied an empty anchor list
from its separate live-map hook. The activation badge correctly depends on that
live-map placement, so the fixture could not represent successful confirmation.
The repair initializes the live fixture from saved anchors and publishes the
persisted anchors when confirmation requests its refresh. It retains the
failed-save retry and badge assertions and now also requires exactly one
live-map refresh. No calibration production behavior was changed.

The amended task remains bound to standard-plus (sealed revision 2). The
focused calibration suite passed all four tests after this correction. An
initial diagnostic invocation used `--runInBand`, conflicting with the
wrapper's configured `--maxWorkers`, and ran no tests; the corrected invocation
omitted that unsupported override.

## Final bound validation

**PASS** — `test-standard-plus`, attempt
`6a5f40f1-68ae-43a2-bc08-07340b24ab65`, sealed task revision 2.
The background run exited zero on 2026-12-06 with **62/62 steps passed**,
538 test files rerun and none reused. Execution took 1633.1 seconds, within
the 2700-second post-lock budget.

- Parts ID: **207 suites passed**, 2657 assertions passed, ten skipped.
  The repaired calibration workflow passed in the full package run.
- API package tests: **2294 assertions passed** across its serial and parallel
  phases, two skipped. The inventory integration and mocked-route matrices
  passed in the full run.
- API coverage: **134 suites passed**, one skipped; 2294 assertions passed,
  two skipped.
- Mockup sandbox: **21 files, 292 assertions passed**.
- Typechecks, lint, code generation, schema/FTS checks, proxy smoke checks,
  security audit, and all **129 post-merge health checks** passed.

Terminal evidence is retained under
`.local/validation-attempts/6a5f40f1-68ae-43a2-bc08-07340b24ab65/`.
This paragraph records the pre-sync result; post-sync applicability and checks
are recorded below. No baseline was ignored and no
required workload was skipped. Do not launch a duplicate broad completion run.

## Integration with newer main changes

The completion sync encountered overlapping inventory and calibration edits.
The resolved inventory route preserves main's whole-batch input validation
unchanged and reapplies this task's complete-segment parser at all twelve
mutation handlers. Both inventory suites passed again after that resolution:
**2 suites, 374 assertions**.

Main independently supplied a stronger calibration-fixture correction that
publishes the live-map snapshot explicitly, asserting the badge remains absent
until publication and adding valid/degenerate/empty snapshot coverage. That
version was retained instead of replacing it with this task's automatic
refresh fixture. Its focused suite passed **all five tests** after resolution.
These focused post-resolution checks supplement the prior full-tier PASS;
they are not represented as another full-tier run.

## Native completion outcome

The earlier completion request started automatic run `cS4d3m26vyizUcsZ_CDk1`, which
selected multiple tiers despite the local single-tier binding. Its fast and
standard-plus commands reproduced the same `replit-config-contract` failure.
Remaining automatic work was stopped rather than continuing redundant broad
runs. The observed standard worker is also terminal, not left running.
The completion code-review output was `APPROVED_WITH_COMMENTS` with no blocking
implementation findings, but the overall completion result was STOPPED:
**the native task was not marked complete**. No full-tier PASS is claimed.
The native task remains in progress. Next run its bound standard-plus workload
against this current tree; then request completion and reconcile any automatic
completion-validation routing without claiming non-bound runs as evidence.
