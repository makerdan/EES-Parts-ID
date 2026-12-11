# Screen-view polling delivery

## Authorization and admission

The original assignment is a test-only repair. Before implementation, preflight
found that the scaffold and tier parser lacked the current contract's unique
reservation, immutable seal and tier-binding enforcement. The owner explicitly
authorized **scoped gate repair** in the task conversation. That maintenance was
performed outside application admission; it did not admit ordinary implementation
by implication. No existing plans, baseline entries or tier workloads were changed.

Maintenance checks passed in disposable fresh-process fixtures:
`node scripts/test/task-admission.test.mjs`, and
`node scripts/test/failure-gate-contract.test.mjs` (62 existing checks plus the
new admission fixtures). The tracked gate distribution was synchronized.
Workspace-restart and cross-worker propagation are not claimed.

The application task was then provisioned with retry key `task-2167`:

- Local identity: `d6659ac2-2009-4310-914b-3150bfee0ade`.
- Sealed revision: 1, retained under `.local/failure-gate/tasks/`.
- Plan: `.local/tasks/d6659ac2-2009-4310-914b-3150bfee0ade.md`.
- Bound workload: `test-standard`, defined by `scripts/validation-steps.mjs`.
- Governing full-package pins: `docs/validation/admission-contracts.json`.
- Regression classification: self-satisfying, because the application scope
  changes only the owning integration test's polling and its detecting assertions.
- Separate read-only verification: not selected.

## Baseline observations

The catalog was valid and empty. No ignore was added.
The admitted baseline focused suite actually failed: 1 suite, 14 passing cases
and 1 failing case. The valid screen-view case received zero rows at its
`toBeGreaterThan(0)` assertion. All three subsequent named isolated repeats
passed (one selected case per run). This establishes intermittency in this
environment; it does not independently establish provenance of historical runs.

## Requirement-to-delivery map

| Label | Requirement | Delivered coverage / evidence | Status |
|---|---|---|---|
| R1 | An empty first observation retries | Actual local helper is exercised with an empty array then matching rows; asserts exactly two observations and the exact returned array | Focused suite passed |
| R2 | Permanently missing persistence fails finitely | Same helper receives only empty arrays with controlled time; asserts actionable rejection at 250ms, four observations, no pending timer | Focused suite passed |
| R3 | Own Search event and keyed rotating hash | Existing integration query retains screen, keyed hash and database-ID watermark filters; existing nonempty/privacy assertions remain, with explicit screen/hash/watermark assertions | Focused suite and three named repeats passed |
| R4 | Preserve other suites' fixtures | Existing exact-owned-ID cleanup and foreign-user/contact/screen preservation case are unchanged | Focused suite passed |
| R5 | Production API unchanged | No changes to request handler, scheduling, privacy policy, rate limiter, schema or database cleanup scope | Source diff confirms |
| G1 | Unique safe provisioning/retry and retained failures | Exclusive UUID reservations, retry claims, immutable revisions; disposable fixtures exercise recovery without live ledger writes | Maintenance checks passed |
| G2 | Seal/context/tier and contract enforcement | Resolver/CLI checks reject tampering, wrong tier, stale revision and reference-only pin drift; immutable guard checks and explicit amendment/restore are exercised | Maintenance checks passed |
| G3 | Bound standard completion evidence | Registered run `_P3SWcwnf--KsJ38JhBck`, with sealed identity/revision logged by the runner | PASSED, 56/56 steps |

After the repair the focused integration run selected exactly one suite and
passed all 17 cases, including both new deterministic cases and fixture
preservation. All three post-repair isolated valid-event repetitions passed,
one selected case per run. The default 3000ms timeout and 100ms poll interval
were not increased. No production route or schema changed.

Focused invocations used `scripts/task-admission.mjs focused`, with the sealed
task identity, plan path, revision, test database package entrypoint, and suite
path supplied separately after `--runTestsByPath`.

## Evidence locations

During execution the baseline full-suite output was retained by the shell
tool; named baselines are `/tmp/screen-view-baseline-{1,2,3}.log`.
Post-repair logs are `/tmp/screen-view-fixed-suite.log` and
`/tmp/screen-view-fixed-{1,2,3}.log`. These are temporary local evidence,
not public runtime data or committed log artifacts. This handoff records the
observed results so it remains useful after temporary logs expire.

## Completion validation

**PASS:** registered validation run `_P3SWcwnf--KsJ38JhBck`, exactly one command
`test-standard`, returned terminal `PASSED` with exit 0. Its retained worker
`d10ef287-1806-47a9-8536-3112926aa19b` logged the admitted local identity,
revision 1 and bound standard tier before executing. All 56 steps passed.
The test workload included the API phases (9 suites / 96 cases and 122 suites /
1870 cases), with no failure ignores. Focused polling coverage passed earlier
as recorded above. No separate broad completion validation is requested.

Two earlier attempts did **not** pass and are not acceptance evidence:

1. `gV9a8zVFk3oZWVo5yckLu` stopped at `gate-guard`: the validation-command
   upsert automatically added `test-standard` to the single-entry Project gate.
2. `U89vVn7Rz4ZjsER_xN-WQ` stopped at `replit-config-contract`: a task-context
   prefix violated the exact registered-command contract.

Both were consequences of the context transport setup, not ignored test
failures. The original `.replit` configuration was restored exactly. Scoped
owner-authorized maintenance added and exercised a one-use context transport,
rechecked by the unchanged registered runner under its existing lock. The final
successful run used that route. Neither tier workloads nor assertions were
weakened; no heavier tier ran. The extra setup attempts are a deviation from
the intended single-attempt validation sequence, recorded rather than hidden.

The Parts ID preview screenshot showed its initial blank loading frame with no
browser error. It is not claimed as verification of authenticated UI behavior;
no application UI or production handler changed in this task.

## Native completion dispatch discrepancy

The first completion callback unexpectedly launched **all four** registered
tiers as run `p5nfyVmlHT07GFwR_ZPl1`, instead of accepting the already completed
one-command standard evidence. This was not requested tier escalation. The
callback returned only after that run had already executed work. As soon as
the discrepancy was observable, the executor stopped the duplicate run through
the validation service. Its terminal status is STOPPED, not PASS. Process
inspection found no remaining observer or tier-runner processes; the duplicate
standard observer recorded its interrupted worker as FAILED rather than
fabricating terminal success. No gate workload or registration was disabled to
work around the platform dispatch.

That unassigned standard-plus run reported one 5000ms timeout in
`src/__tests__/pinnedKeywordsEnrichment.test.ts`, case
`all pinned keywords appear in ai_keywords after the SSE enrich run`.
A supported, admitted diagnostic selected just that case: 1 suite passed,
1 case passed, 19 skipped. The retry establishes intermittency only.
Executor assessment attributes it to an unrelated intermittent test failure,
not the screen-view repair: the enrichment test, production enrichment path,
dependencies, database setup and tier workloads are unchanged; the polling
helper is local to a different Jest suite, and admission fixtures use disposable
filesystem directories. The required standard run already passed this entire
workload. This is contextual inference, not a recovered historical receipt, and
no baseline ignore was added.

The native automatic review reported APPROVED_WITH_COMMENTS. Its two
maintenance comments were repaired:

- The Failure Gate's sealed/reserved-plan skip now sits in the actual repair
  write loop. A damaged-plan negative control proves direct repair leaves bytes
  unchanged; checking only an already-complete plan would miss this defect.
- Disposable admission candidates are removed in a finally path on both success
  and failed guards; fixture assertions cover both paths.

The scoped maintenance checks were renewed after those fixes:
`scripts/test/failure-gate-contract.test.mjs` passed all 62 checks plus admission
fixtures, and the distribution was synchronized. The earlier standard results
are reused for unaffected application behavior; the only later executable
changes concern the two maintenance paths covered by this renewed check.
No additional broad run or separate reviewer was requested.

Native completion is being retried with an audited reason to reuse the successful
bound standard evidence instead of rerunning the platform's unscoped four-tier
configuration. This is not a skipped assigned-tier check: the assigned tier
already passed as `_P3SWcwnf--KsJ38JhBck`.
