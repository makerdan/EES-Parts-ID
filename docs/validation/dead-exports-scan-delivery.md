# Incomplete code-scan delivery

## Revision and scope

Native task 2216; local plan `7bb8e070-fd15-4bd3-931a-956d51093f30`,
initial admission revision 1, workload amendment revision 2, bound to
`test-standard-plus`.
Failure Gate contract:
`018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
Regression Guard:
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
Material reliability/validation-boundary repair; normal recurrence declaration.
Separate read-only verification: not selected.

Baseline catalog parsed successfully with zero records. Pre-implementation
admission and both plan guards passed. The added portable validation member
requires a workload-snapshot amendment before dispatch, with no tier change.

## Established failure

On installed Knip 6.24.0, running
`env -u PORT -u BASE_PATH artifacts/api-server/node_modules/.bin/knip --directory artifacts/mockup-sandbox --no-config-hints`
returned status **0** with:

```text
ERROR: Error loading vite.config.ts (PORT environment variable is required but was not provided.)
ERROR: Please fix or visit https://knip.dev/reference/known-issues
```

Knip's `WorkspaceWorker` catches plugin configuration exceptions, logs the above
diagnostic, and continues without the plugin's `resolveConfig` inputs. For Vite,
these inputs include configuration-derived aliases, library entry points, test
setup/environment/reporters and dependency hints. AST-based analysis still runs:
this is incomplete analysis, not proof that all analysis stopped.

The installed JSON reporter includes `issues` only, not configuration-load errors.
The runner therefore preserves the default report and matches the exact
`ERROR: Error loading … (…)` diagnostic, stripping terminal color codes. It
does not treat arbitrary stderr or ordinary warnings as fatal. Both output
streams remain visible, attributed to the package before the report.
Canvas receives its existing package-script context, `PORT=5000` and
`BASE_PATH=/__mockup`; no server is started and no port is bound.

## Requirement map

| Label | Requirement | Delivered case/assertion | Result |
|---|---|---|---|
| R1 | Incomplete configuration analysis must fail even with status zero | `scripts/test/dead-exports-scan-failure.test.mjs`: colorized configuration diagnostic on stdout and stderr, multiline cause; aggregate status must equal 1 | Focused fixtures passed, including multiline cause |
| R2 | Valid scans, including ordinary warnings, still pass | Same fixture: valid JSON issue evidence plus benign warning; aggregate status 0; output retained | Focused fixtures passed |
| R3 | Required workspace coverage and context remain intact | Same fixture: exact scan argument list for every workspace, continued scans after failure, Canvas-only context override | Focused fixtures passed; real installed Canvas scan passed |
| R4 | Child failures and unavailable tools fail closed | Same fixture: nonzero status, signal, absent executable, invalid executable interpreter all return status 1 | Focused fixtures passed |
| R5 | Existing dead-code and policy contracts remain enforced | Existing `dead-exports-contract` and `dead-code-policy-contract`; new portable member in `scripts/validation-steps.mjs` and CI coverage inventories | Both existing focused contracts passed |

Tests copy the actual runner into a disposable workspace and invoke real child
executables. They do not replace the live Knip installation or alter live
workspace policies. Under the former status-only implementation the zero-exit
configuration fixture would return 0, failing R1's assertion.

## Execution evidence

Revision 2 focused execution passed: new child fixtures, both existing contracts,
and the actual installed Canvas scan through the repaired runner. All were
bounded by a 180-second outer command after the admission check.
The workload amendment retains the original plan content, scope and tier while
sealing the new portable member in the workload snapshot.

The registered `test-standard-plus` completion selection ran once, under sealed
revision 2, and **FAILED** at `ci-validation-parity-revision-contract` before
reaching the lint or new fixture steps. Run ID:
`N3EJygnI1Mxdopwdmxd6R`. Full log:
`.local/state/workflow-logs/N3EJygnI1Mxdopwdmxd6R/validation.shell.exec.0`.
Expected repository revision:
`848b356985da44f465df5afa9aad7650e82af2df`;
report revision:
`2287d50ecb356a0082873ed3d0f5de6309e41cb2`.
An admitted, bounded isolated retry reproduced the same mismatch. This is an
observed required-check failure, not a successful tier result. The report's
revision header and the parity-revision checker are unchanged by this task;
the task adds only the new portable coverage row to the report. This supports
classifying the old report revision as pre-existing, but does not waive the
required tier or establish a pass.

The final focused new fixtures passed again after adding the multiline case.
The packaged Failure Gate distribution was refreshed through its supported
publisher and verified all 27 required entries, including the amended workload.
The owner then authorized refreshing the report and retrying. Current workflow,
tier, harness, package and platform-configuration mappings were inspected and
the report was refreshed for `48067f4443c189bced779cf7bd0e783055dccc84`.
Remote results remain unknown; historical provider observations were not relabeled.
The supported metadata refresh, revision contract and 62-member parity contract
all passed.

The authorized second registered run, `ff6-4B094hAJ0AYWrdIa0`, passed the
revision check but failed `github-actions-contract` on the new scan check being
incorrectly included in the suffix-only fast contract-name inventory. The added
entry was removed from that inventory; this does not remove the executable tier
member or its CI coverage row. This was an owned implementation error, not a
baseline failure.
The bounded isolated `github-actions-contract` retry passed after this fix:
three workflows, 62 validation surfaces and immutable action pins verified.

The owner authorized a third registered run, `PJOTK4EiO1T55g1fgbYVU`.
It passed the changed fixtures, lint, repository contracts, main package tests,
schema and FTS checks, and reached `api-server-coverage`. The validation service
then exhausted its 600-poll observation budget and stopped the command after
606 seconds. The API coverage child was terminated with SIGTERM, and the service
reported **STOPPED**, not PASSED. Coverage, security audit and post-merge health
therefore lack terminal evidence for this run. Process discovery afterward
found no remaining tier/test/coverage workers.

The admitted workload and its 45-minute execution budget remain unchanged.
The owner authorized an exact-command run in a tracked background shell.
That run completed with **exit 0** and the terminal report:

```text
[run-tier] tier standard-plus PASSED (62/62 steps).
```

The run checked sealed local plan revision 2 under the original `standard-plus`
binding. Queue wait was 208.5 seconds; execution after acquiring the lock was
765.5 seconds, within the unchanged 2700-second budget. Required scan fixtures,
lint, main test suites, API coverage, schema, FTS, security audit and post-merge
health checks all passed. All R1–R5 delivery rows are now validated by the bound
full tier, not just focused checks.

Persistent workspace log:
`.local/state/validation-runs/2216-standard-plus.log`.
The earlier registered run remains STOPPED; this successful owner-authorized
background run is separate terminal evidence, not a rewritten service result.
No further broad run is needed for unchanged implementation.

Two test-only follow-ups were proposed through the dedicated route:
an actual-installed-tool upgrade contract and output-buffer-overflow coverage.
Neither defers an acceptance requirement of this task.

Final local outcome: **PASS**. Separate read-only verification: not selected.
No application UI or running service behavior changes.

## Main-project synchronization

Completion encountered a documentation conflict with newer main-project parity
and diagnostic-retention reporting. The resolution preserves that reporting,
the new scan row and the 62-member coverage inventory; broken auto-merged prose
was reconstructed without changing remote-status claims. The report identifies
its analyzed pre-report checkout, and subsequent documentation commits leave it
explicitly historical rather than claiming a fresh provider observation.

After synchronization, the sealed revision-2 admission check still passed.
The runner and new fixture file are byte-for-byte unchanged from the successful
full-tier target. Focused scan fixtures, parity revision handling, parity
inventory and GitHub Actions contracts passed on the synchronized tree.
The full-tier evidence above is retained for unchanged implementation; no second
full validation is claimed for unrelated incoming main-project changes.
