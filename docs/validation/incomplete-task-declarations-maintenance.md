# Incomplete task declaration maintenance

## Scope and governing contract

Task 2222, 2026-11-05: narrow repair of F-001/F-002 in
[`bug-audit-current-admission.md`](bug-audit-current-admission.md).
The assigned plan authorizes gate maintenance outside live task admission under
the canonical Failure Gate maintenance exception. This maintenance task was not
provisioned or rebound in the live ledger. All lifecycle tests allocate only
disposable fixture identities.

Rechecked canonical `.agents/skills/failure-gate/` and
`.agents/skills/regression-guard/` core files and normative references,
`replit.md`, current guard callers, tests and baseline documentation.
`currentContracts()` confirms unchanged full-package pins:

- Failure Gate: `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`
- Regression Guard: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`

The successfully inspected baseline catalog remains version 1, zero records.
No baseline entries, pins, tier workloads, historical seals or application code
changed. The older broad gate-upgrade draft was not adopted.

Classification: material error-path and admission/data-integrity repair;
**normal Regression Guard coverage**, not self-satisfying test-only work.
Separate read-only verification: **not selected**.

## Requirement-to-delivery map

| Requirement | Planned guard | Delivered assertions and boundary | Result / residual gap |
|---|---|---|---|
| R1 / F-001: Empty normal guard fields must not be admitted | Each field individually empty or whitespace-only, and all fields empty | `scripts/check-regression-guard.mjs` extracts each normal field's value through the next normal label. `scripts/test/task-admission.test.mjs` has eight blank-field candidates, each rejected through real provision and amend. `scripts/test/failure-gate-contract.test.mjs` also checks twelve standalone combinations, including blank continuation lines. | Delivered. Multiline values, including bold prose, remain accepted. Semantic adequacy still belongs to the accountable executor. |
| R2 / F-002: Malformed ignored/owned ownership must not disappear | Unquoted/missing/empty ID, missing/invalid suffix, malformed marker formatting | `scripts/lib/failure-baseline.mjs` recognizes anchored ownership intent separately from exact parsing. Sixteen malformed ownership candidates reject through provision and amend; helper cases assert no parsed declaration and one diagnostic with the correct line. Intent outside the baseline section also rejects. | Delivered. Ordinary prose remains accepted. Exact catalog matching and lifecycle/authority checks remain unchanged. |
| R3: Invalid candidates preserve existing admission and reservation state | Check actual filesystem records after each CLI rejection | All 24 negative candidates assert provision exit 2, diagnostic, identical retry claim and reservation, no published plan or revision; amend exit 2, identical old plan/reservation/revision bytes, sole revision 1, retained standard tier despite fast candidate, removed temporary candidate, and absent workload sentinel. Correcting the failed draft reuses its reserved ID. | Delivered in isolated temporary roots; no live-ledger negative probe. |
| R4: Supported forms round-trip | Provision, check, amend, check with exact content | Seven CLI controls: normal, multiline normal, self-satisfying, N/A, ignored baseline, owned repair and ordinary prose. Amend preserves identity, appends revision 2, retains standard and publishes candidate bytes unchanged. Baseline controls use a fixture-only authoritative catalog. Helper controls retain exact suite/test/signature mismatch rejection. | Delivered. Declaration structure is not proof that a task's claimed N/A or coverage is semantically adequate. |
| R5: Distribute the actual repaired support files | Existing package synchronization and byte checks | Refreshed `artifacts/failure-gate-skill.zip` using the existing publisher. The full contract verifies all 27 required entries and stale-package rejection/recovery. | Delivered locally; propagation to other workspaces or already-running workers is not claimed. |

## Executed maintenance checks

Commands were bounded and reported as maintenance checks, not ordinary task-tier
validation:

1. `node scripts/publish-failure-gate.mjs --sync` — succeeded; all 27 required
   entries matched the current sources.
2. `timeout 240s node scripts/test/failure-gate-contract.test.mjs` — succeeded:
   **68 contract checks**, importing the disposable admission suite with
   **24 provision and 24 amend rejections**, **7 valid form round trips**, and
   existing identity/context/tier/tamper/restore/recovery assertions.
3. Isolated old-behavior controls: copied the support files into fresh temporary
   roots, replaced only the Regression Guard checker with its pre-repair HEAD
   source, and ran the new admission tests. They failed on the all-empty
   candidate as expected. A second fresh root with only the baseline helper
   replaced by its pre-repair HEAD source failed on unquoted ignored ownership
   as expected. Each process had a 180-second limit; neither touched live state.
   These demonstrate detection of both original defects, not a passing retry
   or historical-failure waiver.
4. `git diff --check` — succeeded.
5. Read-only `currentContracts()` and catalog inspection — succeeded with the
   pins and empty catalog recorded above.

During fixture development, adding the no-workload sentinel initially intercepted
the existing host preflight's `pnpm --version` probe and caused the suite to stop
before provisioning. This was a fixture failure, not an ignored baseline or
product regression. The shim now delegates version probing to the discovered real
pnpm binary and records only attempted workload dispatch. The final maintenance
run includes this corrected fixture; the failed development run is not PASS evidence.

The standard workload contains `failure-gate-contract` in
`scripts/validation-steps.mjs` and imports the admission fixtures. The plan's
`test-standard` label describes intended ordinary coverage, not a live binding.
No `test-standard` broad run or other tier was launched: the governing exception
requires the gate's own bounded tests instead of admission of this maintenance
task. No ordinary task-tier PASS or registered completion run is claimed.

## Delivery and limits

Implementation and maintenance checks are complete for F-001/F-002 in this
working tree. Existing CLI guard calls reject these candidates before revision
publication; the admission transaction itself needed no rewrite. Explicit draft
checks use the same strict guard scripts. This does not install a native approval
hook or intercept arbitrary editor/platform actions.

The distributed support archive is synchronized. Activation in the main app
awaits merge; other workers and destinations were not tested. No host restart,
application/UI test or historical-ledger rewrite was needed for these script
changes. Existing stale-context/retry-success and historical-contract findings
remain outside this repair and already have their own tasks (2223 and 2224);
no duplicate follow-ups are proposed.
