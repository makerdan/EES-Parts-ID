# Duplicate-suite evidence investigation

## Scope, revision and conclusion

Investigated on 2026-11-04 against clean source
`cb2268128d320edbbb0fd6e33b58f2f8fa06aedf`. This is a separate continuation of
VRE-F-006 / T-006 in [the historical audit](bug-audit-current-results.md);
that audit and its recorded failures remain unchanged.

**Conclusion: VRE-F-006 remains unverified overall.** The current default API
phase-overlap hypothesis is disconfirmed at the configuration/source-inventory
level: the two projects select disjoint sets. No supported producer was executed
that published duplicate or inflated evidence. Configuration overrides remain a
source-level possibility, not an observed false pass. No schema restriction,
runtime repair, new test or independent-verifier task is justified by fabricated
JSON alone.

Here “coverage” means evidence that distinct test files executed, not Istanbul/V8
line or branch coverage. Summing suite executions does not establish unique-file
coverage in every supported runner configuration.

## Admission and evidence boundary

- Native association/retry key: `2235`. Supported provision returned local ID
  `fc6e59ab-29a6-4a0b-8c7d-834a9df9e878`, sealed revision **1**, tier **fast**.
  Local plan: `.local/tasks/fc6e59ab-29a6-4a0b-8c7d-834a9df9e878.md`.
- Canonical full-package contract pins in that revision:
  Failure Gate `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
  Regression Guard `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
  Applicable planning/publication and delivery-handoff references were read.
- Supported provision and admission check passed before report editing.
  Workload context uses the returned plan, local ID and revision. Local admission
  is not independent native approval; native authorization observation is
  **NOT_OBSERVED**. Separate read-only verification: **not selected**.
- Baseline catalog was readable, version 1, zero records. No ignored or owned
  baseline was added. The historical scanner failure is not automatically exempt.
- Scope is verification-only, self-satisfying: inspect existing assertions and
  distinguish source evidence from execution. No detecting guard is delivered.
- `scripts/task-admission.mjs` and
  [the supported admission routes](task-admission.md) expose API-focused
  execution, not a general disposable Jest/Vitest producer diagnostic. That
  route invokes package tests and cleanup, outside this investigation's limits.
  No unguarded direct runner, copied-wrapper probe or database operation was used.

## Runner-specific counter semantics

### Jest

Dependency resolution from the API package through `jest` → `@jest/core` →
`@jest/test-result` selects **30.3.0** for all three. A separately installed
30.5.2 test-result package is not evidence that the API uses that implementation.
Both inspected versions have the same relevant append/count behavior.

Installed source under
`node_modules/.pnpm/@jest+core@30.3.0_*/node_modules/@jest/core/build/index.js`:

- `runJest`, around 3354–3361, collects each project context's selected tests by
  appending `matches.tests`; there is no cross-project path-identity deduplication
  at that collection boundary.
- `TestScheduler.scheduleTests`, around 1036, initializes aggregate suite total
  from `tests.length`. It counts scheduled test-file/project executions, not
  nested `describe` blocks or globally unique physical files.

Installed `@jest/test-result@30.3.0/.../build/index.js`:

- `addResult`, 170–193, appends one result and increments assertion counters;
  suite outcomes are pending for skipped files, failed for assertion/execution
  failures, otherwise passed. Runtime-error suites overlap the failed category;
  they must not be added as a separate disjoint bucket.
- `formatTestResult` / `formatTestResults`, 29–75, emit per-execution JSON entries
  with `name: testFilePath` and `assertionResults`. Aggregate counters are retained.
  In contrast, internal results use `testFilePath` and `testResults`.

Thus equal file paths across intentionally overlapping projects can be legitimate
Jest executions. Counting them twice is not automatically reporter corruption.
For a completed ordinary non-bailed default run, one result per selected
file/project execution is expected; no universal equality assertion is proposed
for interrupted, bailed, custom-project or other runner output.

### Vitest

Installed **4.1.12**, JSON reporter `JsonReporter.onTestRunEnd` in
`vitest/dist/chunks/index.UpGiHP7g.js:3538–3615`:

- Suite counters derive from `getSuites(files)`.
- `@vitest/runner/dist/chunk-artifact.js:1466–1468` recursively returns the
  supplied suite and its nested suite tasks. A file with nested suites can
  legitimately have more suites than JSON file entries.
- Assertions derive from `getTests(files)`; each file emits one `testResults`
  entry with `name: file.filepath` and `assertionResults`.
- Pending-suite classification is not Jest's classification: it includes
  running/queued suites and todo mode. The passed-suite count is the remainder,
  so it must not be interpreted as “distinct files with executed assertions.”
- The current Canvas configuration is one project with `src/**/*.test.ts[x]`.
  No current multi-project duplicate-file publication was established.

The shared validator must retain these differences. Equating
`numTotalTestSuites` with `testResults.length`, or treating all suite counters as
unique file counts, would reject legitimate Vitest output.

## API phase selection and identities

Current source: `artifacts/api-server/jest.config.cjs` and
`scripts/run-tests.mjs:62–140,147–239,334–455,511–514`.

Read-only inventory used Node's filesystem glob matching the wrapper's
`**/__tests__/**/*.test.ts`, excluding `node_modules/**`, then compared the
serial explicit paths with parallel ignore expressions applied to absolute
paths. It did not invoke Jest discovery, workers, global setup or cleanup.

| Inventory observation | Count |
|---|---:|
| Files discovered by wrapper-equivalent glob | 134 |
| Serial configured paths | 9 |
| Serial paths absent from filesystem inventory | 0 |
| Parallel matching files, default live-provider opt-out | 124 |
| Serial/parallel intersection | **0** |
| Union of both project selections | 133 |
| Intentionally omitted opt-in live-provider file | 1 |
| Full-run floor, `floor(134 × .85)` | 113 |

Each serial path has a corresponding parallel exclusion. The one omission is
`__tests__/poeModelName.live.test.ts`; `POE_LIVE_PROVIDER=1` removes its exclusion,
not the serial exclusions. Source therefore predicts 134 distinct files and no
phase overlap with that opt-in. This opt-in prediction was not a live test run.

Default full runs invoke `db-serial` then `parallel`, once each, with separate
temporary result paths. Focused, coverage or explicit-worker runs use one Jest
invocation; that invocation may still contain multiple project contexts.
`addApiJestPhase` adds a phase label without changing the filename.
`mergeJestResults` appends entries and sums counts without identity reconciliation.
At the default configuration, there are no overlapping selected identities for
this append to duplicate. This is disconfirming source evidence, not an observed
full-suite result.

### Remaining producer uncertainty

The wrapper forwards caller configuration options, including `--config`,
`--projects`, `--testMatch` and `--testPathIgnorePatterns`. Their separate values
are consumed as options rather than positional focused selectors. A caller can
therefore change the selection without necessarily disabling the full-tree
floor. Broadening serial matching, replacing exclusions or supplying overlapping
project configurations could invalidate the disjoint-set premise. Jest's
per-project execution semantics can then count one filename more than once.

This is a plausible supported-CLI path, not proof of a current default failure
or an executed omitted-file false pass. Configuration normalization, selected
project names, actual discovery, producer exits and final floor/publication
would all need to be observed together using a safe admitted disposable route.
Installed `jest-config@30.3.0/.../build/index.js:1630,2564–2604` applies
`setFromArgv` during normalization and merges ordinary CLI option values over
configured values. This supports the override concern at source level without
demonstrating a complete false-pass execution.
No arbitrary passing JSON, mock reporter or append-helper output substitutes
for that evidence. Symlink/realpath aliases and custom runners were not exercised.

## Existing assertions and limits

- `scripts/test/api-suite-floor-contract.test.mjs:62–72` checks floor threshold
  and focused exemption. Lines 74–174 validate assertion counts and empty/pending
  evidence. Lines 425–441 merge the same synthetic file identity twice and accept
  its summed counts. This shows helper permissiveness, not producer reachability.
- The wrapper fixtures at 179–334 replace Jest/cleanup children. In full-mode
  synthetic output the same `fixture-i.test.ts` names can appear in both phases.
  Their passing status cannot prove current real projects overlap.
- `scripts/test/validation-runtime-contract.test.mjs` publication/report fixtures
  check malformed/missing/stale evidence and unreconciled assertion totals, but
  do not establish unique physical-file discovery across projects.
- FAST in `scripts/validation-steps.mjs` includes both contracts. Their execution
  checks existing behavior; it does not reproduce the unresolved producer path.

## Repair disposition and requirement handoff

No repair is authorized or delivered. If a safe producer reproduction later
demonstrates a false full-run floor pass, consider an API-only unique-selection
check or explicit configuration-override policy. Define identity and intentional
multi-project behavior first; preserve valid Vitest nested-suite output. A
behavior change or new detecting test requires separate admission and an adequate
implementation tier, not an unannounced addition to this fast investigation.

| Requirement | Delivered evidence | Remaining gap / disposition |
|---|---|---|
| R1 — establish counter semantics | Installed effective Jest dependency trace and reporter source; Vitest recursive suite traversal | Source-only; no producer run |
| R2 — investigate phase overlap | Current inventory: 9 serial, 124 parallel, intersection zero | Default overlap disconfirmed at source level; override path unverified |
| R3 — distinguish reachability from arbitrary JSON | Existing synthetic duplicate acceptance explicitly separated from real discovery | VRE-F-006 stays unverified overall; no repair proposed as verified |
| R4 — bounded validation and unchanged historical audit | One admitted fast completion run; result recorded below | No tier escalation, DB work, product suites or new guards |

The assignment already identifies distinct downstream floor and cleanup work
(#2219 and #2200). Neither is re-proposed here. Unverified override reachability
is not converted into an implementation follow-up merely to fill a quota.

## Validation execution

**Local assessment: PASS for the investigation/report-only task.** The candidate
itself remains unverified; a passing validation run does not establish producer
reachability.

The supported completion resolver selected exactly `["test-fast"]`. Supported
completion context transport preserved the returned ID and revision. The one
registered run **`i1XIx-YDbF3ufqmr7QZvg` PASSED**, command exit **0**, service
duration **229.735 seconds**. Its log identifies the sealed task, revision 1 and
fast binding; the tier reports **44/44 steps passed**. In particular:

- `api-suite-floor-contract` passed.
- `validation-runtime-contract` passed.
- `public-repository-boundary` passed; it was not suppressed or retried.

The historical audit's failed scan is not rewritten or classified away. Its
reported fixture blob was `9bb3484988f0d5c09bf7bdce466add2d5d68b770`; the current
fixture blob is `745c565570adff8b1f1df2dba60ca8034407707f`, unchanged by this
investigation. The observed current pass neither proves the older failure was
intermittent nor supplies a baseline exemption.

Full environment-local log:
`.local/state/workflow-logs/i1XIx-YDbF3ufqmr7QZvg/validation.shell.exec.0`.
No additional producer probe or isolated test was run. Only validation-result
documentation was finalized after that run; no measured runtime, test,
configuration or dependency input was changed.

### Unexpected completion fan-out

The first completion callback did not reuse the selected passing run. It
automatically launched all four tiers as run `tiyx8E5erGTIpNAyDMClG`, outside the
fast-only assignment. A supported stop request succeeded once control returned;
the service reports terminal **STOPPED**. No retry of that fan-out is authorized.

Its logs show:

- `standard-plus` acquired the lock first in explicit ad-hoc/no-plan mode and
  completed 61/61 steps before the stop request. This unexpectedly included
  product tests, schema checks and API coverage. Those operations were launched
  by the completion service, not selected as investigation probes; their pass
  is **not admitted task evidence** or proof of the candidate.
- The additional fast command waited about 601.7 seconds, then was stopped
  during contracts. Heavy remained queued and was stopped.
- The standard observer's detached run
  `fc021342-1e70-4283-99ca-6a8d565e42b7` reports terminal FAILED because its worker
  exited without recording a terminal result; its log only shows a queued tier.
  Process inspection after stopping found no remaining observer/tier/validation
  lock processes.

Consequently, the investigation's admitted fast validation is **PASS**, while
the first native completion attempt is **not complete / STOPPED**. An audited
completion exception must reuse `i1XIx-YDbF3ufqmr7QZvg`, not represent the
automatic ad-hoc run as successful task validation. No source repair, tier change,
database diagnosis or cleanup is authorized to resolve this completion mismatch.

Application workflows, browser tests, screenshots, remote CI and deployments
were not separately exercised; only this report is a source deliverable.
