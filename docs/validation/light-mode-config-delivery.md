# Light-mode config delivery handoff

## Context

- Native task: #2232, “Keep light-mode checks from Skipping TypeScript files.”
- Local admission: `f01fefa2-06e8-46aa-870a-9973d5a1d206`, revision 1, bound to
  `standard`. The plan and both guards passed admission before implementation.
- Governing contract pins: Failure Gate
  `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
  Regression Guard
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Scope: correct `.ts` discovery while preserving the existing `components` and
  `app` roots, test and hook boundaries, null-delimited paths, and light-mode
  defaults. No application appearance files changed.
- Separate read-only verification: not selected.

## Requirement map

| Local label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Gaps / disposition |
|---|---|---|---|---|
| R1 | A prohibited `useColorScheme` import in a `.ts` component or screen is silently skipped. | Temporary-tree cases fail for prohibited imports in `.ts` and `.tsx`; clean files pass; a spaced filename is reported intact; `__tests__` and the hooks directory outside the scanned roots remain exempt. | `scripts/test/light-mode-config.test.mjs` creates isolated trees, checks the registered fast step is still the light-mode wrapper, and exercises both extensions, clean input, spaces and exemptions. `scripts/check-light-mode-config.sh` invokes that contract, then `scripts/check-light-mode-config-core.sh` checks the real defaults and UI roots. The integrated check passed directly and in the terminal standard run. | Guard delivery and the required `standard` tier are complete. |

## Validation evidence and limits

- `node scripts/test/light-mode-config.test.mjs`: passed as a diagnostic before
  integration into the registered guard.
- `bash scripts/check-light-mode-config.sh`: passed after integration. The
  temporary-tree fixtures passed, the real `app.json` and `DEFAULT_SETTINGS`
  checks passed, and the actual UI-root scan passed.
- The registered `test-standard` run ID
  `eYpRuCpmJiqlvDXN5Wk9N` ended **STOPPED** after 608 seconds at the validation
  service's observation limit. Its retained log is
  `.local/state/workflow-logs/eYpRuCpmJiqlvDXN5Wk9N/validation.shell.exec.0`.
- The underlying observer record
  `validation-runs/ae04d29a-47b3-40d3-b4e4-067b1337a2d4.json` ended **FAILED**:
  its worker exited without a terminal tier report while step `test` was
  running. The tier log is
  `validation-runs/ae04d29a-47b3-40d3-b4e4-067b1337a2d4.log`; it shows
  `public-repository-boundary` and the integrated `light-mode-config` step
  completed before `test` began. This observer attempt does not establish a
  tier result.
- The supported task-locked fallback selected exactly one registered command,
  `test-standard`, against the same sealed plan and revision 1; it did not
  escalate tiers. It passed **56/56 steps**. `light-mode-config` passed, the
  `test` step passed in 214.5 seconds, and the suite runner reported no budget
  violations or incomplete suites. Tier execution took 523.6 seconds after a
  1.1-second queue wait, within its 1,800-second budget.
- In that terminal run, `public-repository-boundary` passed after checking
  1,551 tracked paths and 11,483 reachable blobs. It still reported 9
  historical private-path categories and 59 historical content findings;
  paths and values remained redacted. The pass does not establish provenance
  or repair. Task #2233 is now IMPLEMENTED; consult its own result before
  describing the root cause or provenance.
- An initial registered dispatch was blocked before any tier step because the
  validation-step definition had changed after sealing. The definition was
  restored to the sealed workload and admission was rechecked before the
  registered observer attempt. The same bound standard command was then
  completed through the task-locked fallback after the observer stopped.
- The audit's earlier public-repository-boundary failure was not ignored or
  treated as a baseline. This run's pass at that step does not establish
  provenance or a repair.
- The completion callback automatically started `test-fast`, `test-standard`,
  `test-standard-plus`, and `test-heavy`. The first three passed. The extra
  `test-heavy` run was stopped after its 30-minute limit during API codegen;
  termination occurred while generated output was being cleaned. It left two
  tracked generated API client files deleted. No generator remained active,
  and both files were restored from `HEAD`; the task changes are unaffected.
  This wider fan-out was automatic and is not task-scope validation evidence.

## Completion state

Implementation and targeted guard evidence are delivered. The assigned
`standard` tier **passed (56/56 steps)** through the supported task-locked
fallback after the validation service's shorter observation window stopped
the first attempt. The completion callback's extra `test-heavy` run did not
finish; its two generated-file deletions were restored. No manual tier
escalation or application appearance change was made.
