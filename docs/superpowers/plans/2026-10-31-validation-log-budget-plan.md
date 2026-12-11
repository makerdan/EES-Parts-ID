# Implementation Plan: Validation Log Storage Budget

## Source Spec
- Spec file: `docs/superpowers/specs/2026-10-31-validation-log-budget-design.md`
- Approved by user: 2026-10-31

## Classification
Reliability, retention, and cleanup lifecycle behavior. Existing retained output can grow without bound, and size cleanup could otherwise remove evidence from active or current runs.

## Dependencies
- No new packages, services, environment variables, or migrations.
- Existing Node.js filesystem APIs and the fast validation tier.

## Tasks

### T001: Preserve bounded failure diagnostics before compacting terminal logs
- **Blocked by**: []
- **Files**: `scripts/observe-validation.mjs`
- **Details**: Define the 8 MiB per-run log cap and 64 KiB diagnostic excerpt cap. Before altering a completed failed log, extract the failed step and step exit information from the complete output, prefer the final `Jest failure diagnostics` section, and otherwise retain its tail. Store the bounded excerpt in the terminal JSON record and include it in `status` output. For oversized terminal logs, keep a truncation marker plus the beginning and tail while staying within the cap. Do not change active-run output.
- **Done when**: A terminal oversized failed run has a bounded log and JSON record, and status still reports its failure step, exit status, named Jest failure, assertion, and stack.

### T002: Enforce expiration and aggregate terminal-log limits safely
- **Blocked by**: [T001]
- **Files**: `scripts/observe-validation.mjs`
- **Details**: Keep 30-day expiration, then enforce a 256 MiB aggregate budget over eligible terminal logs by evicting oldest logs first. Preserve their small terminal JSON records until normal age expiry. Exclude RUNNING, malformed, and unclassified evidence; protect the newest terminal run during each cleanup pass. Cleanup must never unlink active or current run evidence.
- **Done when**: Cleanup leaves eligible terminal log bytes at or below 256 MiB where possible, without removing active/current evidence or terminal status records merely to meet the byte budget.

### T003: Regression hardening — catch log-budget evidence loss
- **Blocked by**: [T001, T002]
- **Files**: `scripts/test/validation-runtime-contract.test.mjs`
- **Details**: Add deterministic fixture coverage for per-run compaction, aggregate oldest-first eviction, 30-day expiry, bounded diagnostics containing a named Jest failure and stack, and status output after raw-log eviction. Assert byte limits and verify active, newest/current, malformed, and unclassified evidence is preserved.
- **Done when**: The validation runtime contract test fails if active/current evidence is changed or removed, if retained terminal logs exceed their caps, or if failure diagnostics disappear under compaction/eviction.

## Regression Guard
**Covers:** An oversized or over-budget terminal validation log must not erase active/current run evidence or the failed step, exit status, named Jest failure, assertion, and stack.
**Test location:** `scripts/test/validation-runtime-contract.test.mjs` — synthetic retention fixtures.
**What it checks:** Assert the per-run and aggregate byte limits, oldest-first log eviction, preservation of active/current records and logs, and availability of bounded failure diagnostics through status after compaction or raw-log eviction.

## Requirement-to-delivery handoff
- **R1 — Active/current safety:** T002/T003; verify current/active record and log bytes are unchanged after cleanup.
- **R2 — Bounded terminal storage:** T001/T002/T003; verify per-run and total eligible log bytes against the named caps.
- **R3 — Retained failure evidence:** T001/T003; verify failed step, exit status, named Jest test, assertion, and stack remain available from status after compaction and eviction.

## Validation
- Run `node scripts/test/validation-runtime-contract.test.mjs` for focused coverage.
- Run the configured `test-fast` validation tier before delivery.
