# XML parser security repair

## Scope and admission

Executor assessment: **PASS**. The dependency repair, focused checks and all
62 checks in the required full tier passed. The initial service-observed run
remains interrupted; the subsequently owner-approved tracked background run
provides complete bound-tier evidence without changing coverage or budgets.

- Approved scope: remediate GHSA-474x-hrwr-fgx4 without unrelated package
  upgrades or audit exceptions; preserve Google Cloud Storage compatibility.
- Classification: material security and compatibility repair.
- Local identity: `962a289a-2104-410b-9ea9-db859298fd98`, admitted revision `1`.
- Sealed plan SHA-256:
  `3d2009d9f3f1a970acee9c4e0ed6fdbff533e65caecf42a5e5f0f0163f5d8c0a`.
- Failure Gate contract:
  `aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d`.
- Regression Guard contract:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Bound tier: `test-standard-plus`; workload definition
  `scripts/validation-steps.mjs`, SHA-256
  `6ea2dadafb06f5807bb2cf99087ef6d932062c2fd283b6a7b9568f6452987ba3`.
- Preflight: authoritative baseline catalog version 1 contained no records;
  provision and context-bound check both passed before implementation.
- Separate independent verification: **not selected**.

This handoff is outside the sealed plan. Local admission does not authenticate
native task approval or intercept arbitrary edits.

## Requirement-to-delivery map

| Requirement | Planned guard / outcome | Actual delivery and evidence | Disposition |
|---|---|---|---|
| R1: dependency refresh must not restore the parser CPU advisory | Reject all lockfile parser versions below 5.12.0 | Root override `>=5.12.0 <6.0.0`; lockfile selects 5.12.1. Existing dependency-security contract rejects 5.8.0 and 5.11.2 fixtures, accepts 5.12.0, and rejects mixed safe/unsafe entries. Its registered tier step passed. | Delivered |
| R2: preserve the storage consumer contract | Compatible parser/build interfaces and existing storage tests | Storage 7.19.0 declares parser `^5.3.4`; resolved parser 5.12.1 accepts the SDK's upload-ID response and builds its `Part` XML using the SDK options. SDK `TransferManager` import passed without network/storage access. Two existing storage suites passed, 8 tests total. Full API coverage passed with 134 suites and 2,044 tests passed. | Passed |
| R3: install reproducibly, remove the advisory, preserve startup | Frozen install, unfiltered audit and API health | Frozen install exited 0; `pnpm audit --audit-level=low` exited 0 with no known vulnerabilities; restarted API returned JSON `status: ok` through `/api/healthz`, also confirmed in browser preview. | Passed |
| R4: complete the bound tier | Complete `test-standard-plus` workload | Initial run `3agI4BLc8KCZLmFpTDKw5`, attempt `8854ebd9-1b4a-461d-9533-e4ae289d11ca`, stopped at approximately 609 seconds. Owner-approved background task `EfZ7POhf`, full attempt `79ca085c-1e12-407b-b5fe-fed6e2313e3f`, exited 0 with all 62 steps passed and 533 files rerun, none reused. | Passed through approved alternate transport; initial service run remains STOPPED |

## Dependency evidence

The unmodified audit reported exactly one low-severity vulnerability through
`artifacts/api-server > @google-cloud/storage > fast-xml-parser@5.8.0`.
The GitHub advisory identifies affected versions `<=5.11.2` and first patched
version `5.12.0`. The installed storage implementation constructs `XMLParser()`
and `XMLBuilder({ arrayNodeName: "Part" })` in its multipart upload helper.

The lockfile diff changes only the parser and its dependency subtree:
`@nodable/entities`, `fast-xml-builder`, `path-expression-matcher`, `strnum`,
`xml-naming`, and new transitive dependencies `is-unsafe` and `anynum`.
No direct application dependency version or audit suppression was changed.

The initial manual compatibility probe attempted to read a non-exported
`fast-xml-parser/package.json` subpath and failed before exercising the SDK.
The corrected probe verifies the actual resolved module path and passed the
parsing, building and SDK import assertions. This was a probe error, not an
observed application failure.

Focused storage command, using all three admitted context variables:

```sh
node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- \
  --runTestsByPath src/__tests__/privateObjectStoragePolicy.test.ts \
  __tests__/privateObjectAccess.integration.test.ts
```

Private raw evidence is retained under ignored `generated-artifacts/xml-parser/`:
audit before/after, frozen install, consumer compatibility and storage test
logs. Registered run output is retained under
`.local/state/workflow-logs/3agI4BLc8KCZLmFpTDKw5/validation.shell.exec.0`;
the corresponding attempt records retain step outcomes and cleanup evidence.
Private evidence and environment-local admission records are not source
deliverables.

## Environment recovery and final validation

Before admission, standing-authorized recovery quarantined prior-boot
`validation` and `shared-test-results` leases after the supported command
verified the recorded owner and worker PIDs were absent. Both returned
`status: recovered`, `workerCleanupConfirmed: true`, `validationPass: false`.
Original records remain in `.local/lock-recovery/`. No process was signalled
and no interrupted validation was relabelled successful.

The owner selected **Run background validation** in the active conversation.
After rechecking admission, the executor launched the unchanged supported
`node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` command with all three
admitted context variables, using a tracked background shell. It ran fresh:
the checkout and kernel boot had changed since the interrupted service run,
so no previous checkpoints were reused.

Terminal evidence:

- Background task `EfZ7POhf`: exit **0**.
- Full attempt `79ca085c-1e12-407b-b5fe-fed6e2313e3f`: **PASSED**,
  completed `2026-11-29T01:58:45.263Z`.
- Applicability fingerprint:
  `04755de521addeeda1f0dbb7de1a0120f62f09d1f46249bda471458998563479`.
- **62/62 steps passed**, **533 files rerun**, **0 reused**.
- Queue wait **628.0 seconds**, excluded from execution budget.
- Execution **1,639.8 seconds**, within unchanged **2,700-second** budget.
- Main suites: Parts ID **206 suites / 2,578 tests passed**, Canvas
  **9 suites / 106 tests passed**, API **125 suites / 1,938 tests passed**.
- API coverage: **134 suites / 2,044 tests passed**; two tests and one
  suite reported skipped by the normal workload.
- Security audit: **No known vulnerabilities found**.
- Post-merge health tests: **passed**.

The full raw log is
`generated-artifacts/xml-parser/standard-plus-background.log`; immutable
terminal evidence is
`.local/validation-attempts/79ca085c-1e12-407b-b5fe-fed6e2313e3f/terminal.json`.
No unlisted failure was classified as pre-existing, no tier was changed,
and no validation requirement was waived. This report-only completion update
does not change the tested dependency, guard, configuration or runtime inputs.
The stopped registered-service run is not relabelled successful.

No follow-up batch was proposed: the assignment already names downstream
security-validation work.
