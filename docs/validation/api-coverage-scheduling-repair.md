# API coverage scheduling repair

## Authorization and proportionality

The owner approved serializing API coverage after read-only investigation of
the cleanup-count failure. This is runner/contract maintenance under the
canonical Failure Gate maintenance route, outside new task admission. The
existing history-preserving repair remains bound to Standard-plus, revision 2;
its identity, seal and binding are unchanged.

Current implementation comparison showed that ordinary API validation separates
the single-worker `db-serial` project from the parallel project, whereas coverage
used one all-project invocation with the root two-worker default. The cleanup
suite intentionally performs global cleanup and exact invocation-wide matching.
Other workers share the invocation identity and can create eligible rows.
This explains the observed count of two instead of one, though the specific
second row from the prior run was not captured.

- **Retain** global-cleanup assertions, production-data refusal, safe synthetic
  identity/email matching, complete coverage and a single combined report.
- **Simplify** scheduling: use one worker for the existing coverage invocation,
  rather than adding report-merging infrastructure or weakening cleanup tests.
- Normal split-project scheduling is unchanged. No validation steps or suites
  are removed; serialized coverage can take longer.

This is compatible with Unified Light. No application runtime, canonical skill,
task state, baseline exemption, workload membership or historical record changes
are included. No publication or production writes are authorized.

## Regression Guard delivery

**Covers:** Coverage must not overlap global database cleanup/canonical-state
suites with another worker's live fixtures, including focused coverage and
caller-supplied worker controls.

**Test location:** `scripts/test/api-suite-floor-contract.test.mjs`.

**What it checks:** A fake-child fixture exercises the real API wrapper and
rejects a coverage invocation unless it selects all projects once and supplies
one worker or `--runInBand`. Cases cover ordinary coverage, explicit run-in-band
and focused coverage. Conflicting long/short `--maxWorkers`/`-w` overrides fail
clearly instead of restoring concurrency. Pure phase-selection assertions cover
coverage combined with focus and explicit-worker flags. Existing normal phase
and evidence checks remain intact.

**Implementation:** `artifacts/api-server/scripts/run-tests.mjs` selects a
one-worker all-project phase for coverage, applies phase worker counts even when
no individual project is selected, and permits explicit `--runInBand` without
passing conflicting worker flags. Coverage rejects `--maxWorkers`/`-w` overrides
with an instruction to omit them or use `--runInBand`; this includes an explicit
value of one, keeping one supported scheduling rule.

## Observed checks

- Negative control: the new wrapper fixture failed against the original runner
  with “Coverage must use one worker in one all-project invocation.”
- After the change, the serialized API suite-floor contract passed, including
  the scheduling fixture and existing phase/evidence/floor contracts.
- `git diff --check` passed.
- The unchanged bound Standard-plus invocation completed with **exit 0:
  61/61 steps passed**, in **669.2 seconds** (about 11 minutes).
- The real coverage invocation logged `all projects, one worker` and passed
  **134 suites / 2,020 tests**, with **one intentionally skipped suite/test**.
  The formerly failing exact-invocation cleanup case passed.
- Normal aggregate tests, typecheck, lint, codegen, browser bundle, recovery
  contracts, proxy smoke, schema-check, verify-fts and security-audit passed.
  The final post-merge health contract passed **112 checks, zero failures**.

## Acceptance and release boundary

The coverage scheduling repair and the existing bound history-preserving repair
now have a complete passing Standard-plus result. No validation step was waived
or omitted; the intentionally skipped API probe is disclosed rather than counted
as executed coverage. Earlier failed and incomplete attempts remain historical
evidence.

The terminal run log is
`/tmp/replit-background-tasks/a97ecc86-f84f-4f1c-9c11-a67095aaa78d.log`
(temporary evidence; the outcome is retained here).

This is workspace validation, not proof that production sign-in has recovered.
No publishing or production writes were performed.

No independent review was selected. Earlier failed and incomplete attempts are
preserved rather than relabelled as successful.
