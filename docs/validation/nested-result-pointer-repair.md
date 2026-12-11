# Nested result-pointer repair

Owner authorized this separate validation-tooling repair and continuation of the
report rebuild on 2026-11-15. This is Failure Gate owner-directed maintenance,
not a new live admission or an application change. Separate review was not
selected. The report task retains its existing fast-tier binding.

## Failure and scope

An admitted tier supplies a result pointer for each step. The owned-command
wrapper passed that pointer into the workload, where nested serial-lock helpers
tried to create the same immutable binding file. The report contract failed
with EEXIST in both full attempt 66fc4cee-44c4-45a2-8a63-a19ee06d6294 and
diagnostic b82517a2-eaee-46c7-9c07-44a304367fd2. Neither is waived or a PASS.
The earlier no-plan run did not exercise that pointer-bearing path.

## Regression Guard
**Covers:** A nested supervised workload must not claim its parent's result files.
**Test location:** scripts/test/ci-validation-parity-contract.test.mjs, two
real outer owned-command wrappers around the harness fixture.
**What it checks:** Both wrappers finish with zero, retain distinct
token-matched pointer/binding/output records and authentic finalization, and
each harness retains its nine independently bound command records. The old
pointer inheritance makes the first nested helper fail before dispatch.

## Delivery and evidence

| Requirement | Delivery | Evidence |
|---|---|---|
| Result ownership | owned-command removes only OWNED_COMMAND_STATE_POINTER from its child's environment; its own publication remains unchanged | Real nested-wrapper regression passed twice |
| Containment and identity | Parent enrollment, step token, lease context and all immutable publication checks remain intact | Existing harness assertions check token, state, finalization and process termination; new assertions check the outer wrapper |
| Distribution | Prepared archive explicitly outside validation | publish-failure-gate --check verified 62 required entries |

The first expanded fixture run exceeded its old 15-second workload and
35-second outer allowance while two real harnesses serialized. That attempt
failed with 124, not a product pass. Fixture-only limits now allow 45 seconds
per workload, 70 seconds in queue and 120 seconds for each outer wrapper;
production limits and tier membership are unchanged.

Final maintenance command, run twice consecutively without manual cleanup:
`node scripts/owned-command.mjs 180000 1000 node scripts/test/ci-validation-parity-contract.test.mjs`
Both returned zero. These are maintenance results, not the report's full-tier
acceptance. The remaining admitted fast-tier result is recorded in the Main
report handoff after completion. Existing failed-run records remain intact.
