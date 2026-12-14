# Validation evidence integrity maintenance

## Authority and scope

The owner approved both fixes from the validation-focused bug audit:
reject contradictory suite failure evidence and separate archive preparation
from validation. This is owner-directed gate maintenance, outside live task
admission. No IDs, bindings, historical seals, application code or baseline
records are changed. Independent review was not selected.

## Design and Regression Guard

Classification: material validation correctness and reliability fixes.

| Requirement | Delivered behavior | Regression guard |
| --- | --- | --- |
| R1: Explicit nested suite failures cannot be reported as passing | Reject a failed suite with zero aggregate failed/runtime-error suites; preserve legitimate failed reports and Jest/Vitest optional fields | `scripts/test/validation-evidence-integrity.test.mjs`: both reporter formats, passed/skipped controls, contradictory publication rejection, direct report rejection, legitimate failure control |
| R2: Validation cannot refresh its own fingerprinted package | Historical `failure-gate-package-sync` step now invokes `--check`; stale checks print explicit preparation instructions | Same test: disposable stale archive remains byte-identical after rejection, explicit sync prepares it, successful check preserves its hash; all cumulative tiers use `--check` |

The focused test is imported by the existing validation-runtime contract,
so no extra tier or step is introduced. The Failure Gate contract also asserts
the exact read-only command and its existing ordering.

## Operating instructions

After intentional packaged-source changes, explicitly run
`node scripts/publish-failure-gate.mjs --sync` **before** starting validation.
Validation runs `--check` and does not repair the archive. Source-change
fingerprints remain strict. Existing admitted workload bindings are not silently
updated; affected plans use the supported amendment route.

The revision-bound historical CI parity report is preserved unchanged, not
relabeled as current evidence. Current coverage guidance records the read-only
command in `github-actions-coverage.md`. The new regression cases execute through
the existing portable validation-runtime contract; no remote workflow was changed
or triggered, and remote execution was not observed.

## Maintenance verification

The focused evidence-integrity regression and full validation-runtime contract
passed. The Failure Gate contract passed all 71 checks, including historical
contract preservation and package content verification.

The parity-contract check failed with `CI parity report revision cannot be
isolated: mismatch`. An attempted coverage-row edit was removed to preserve
historical provenance, but the same check still failed. Read-only comparison
confirmed the report, revision resolver and parity-contract test all match HEAD
exactly. The existing report declares `d9c69dd1d2908334cf0fc86758c8d6375da738ff`,
while the resolver expects `92acdd68cba5eddfb1d00bf6817a79109a93a789`.
This is an existing provenance mismatch, not a passing check or an ignored
baseline entry. No report revision was relabeled and no remote evidence was
invented. Repair of that separate issue is outside the approved two fixes.

The final archive check passed with 59 required entries, and `git diff --check`
passed. The combined maintenance batch exited 1 because of the parity check;
the focused fixes, runtime contract and 71-check gate contract passed.
These are gate maintenance results, not an ordinary admitted task-tier PASS.
