# Parts ID suite-identity check: owner-authorized maintenance

## Authorization and scope
The owner approved correcting the stale assertion, strengthening the existing
runner fixture, and rerunning validation. This is narrow gate-test maintenance
under the canonical Failure Gate maintenance exception, not a new application
task or a new admission. No ledger, task binding, baseline exemption, canonical
skill, runtime runner, tier membership or workload command was changed.
No deployment or production writes are authorized.

The approved change is compatible with Unified Light: retain per-invocation
result-file isolation and suite-identity enforcement; correct the assertion's
outdated variable name instead of restoring a shared file or removing the check.
Regression Guard classification is pure test-only self-satisfaction: the
delivered checks directly enforce the existing result-publication invariant;
no application or runtime behavior is being repaired in this maintenance.

## Delivered changes
- `scripts/test/validation-runtime-contract.test.mjs`: the Parts ID assertion
  still requires identity stamping before writing JSON, but matches the current
  per-invocation `resultsFile` variable rather than the retired `RESULTS_FILE`.
  The API-server assertion remains unchanged.
- `scripts/test/api-suite-floor-contract.test.mjs`: both published results in
  the existing overlapping-wrapper fixture must contain
  `validationSuite === "parts-id"`. Existing distinct-path, content ownership
  and independent cleanup assertions remain in place.

## Maintenance checks
The serialized maintenance command ran the existing suite-floor contract followed
by the existing validation-runtime contract:

    node scripts/serial-lock.mjs --resource validation --priority 2 -- bash -c \
      'node scripts/test/api-suite-floor-contract.test.mjs && node scripts/test/validation-runtime-contract.test.mjs'

- Suite-floor contract passed, including the strengthened published-result checks.
- Validation-runtime contract passed the repaired identity assertion, then failed
  at its separate hung-aggregate-report fixture. Its four-second outer deadline
  expired during `publication api-server` rather than the expected
  `aggregate report` phase. That fixture and its budgets were not changed.
- `git diff --check` subsequently passed.

These are maintenance observations, not a task-tier PASS. The earlier failed
history-fix validation in `history-identity-update-delivery.md` remains historical
evidence; this repair does not rewrite that result.

## Required-tier rerun outcome
The owner-authorized rerun used the existing history-fix admission and its unchanged
standard-plus binding. The repaired validation-runtime contract passed in this
rerun. The strengthened suite-floor contract, TypeScript checks, API-spec checks,
lint command, browser bundle checks and intervening checks completed before the
run reached `port-authority-contract`. The lint command exited successfully but
its library dead-export scan printed a mockup Vite PORT configuration error; this
is not evidence that every nested lint tool loaded without warnings.

The run then made no progress for over 35 minutes in the existing test:
`serial lock reclaims a stale-heartbeat worker group before successor execution`
(`scripts/test-port-authority.mjs`). This fixture and the runtime lock
implementation were not changed by this repair. Its holder wrapper and fixture
worker remained alive while the fixture awaited their results. This establishes
the observed stall, not a verified root cause.

After approximately 41 minutes overall, the Agent cancelled only its owned
background validation job using the host's task-stop operation. A subsequent
process inventory found none of the captured run/fixture processes or their
unique fixture-path matches. No application workflow was stopped or restarted.
The validation lease file remained with a no-longer-live recorded owner; it was
left untouched, not manually cleared or claimed as a healthy release.

**Current result:** the approved stale-assertion repair is delivered and its
corrected checks passed within the rerun. Standard-plus as a whole is
**INCOMPLETE** (cancelled after a confirmed stall), not PASS; release acceptance
remains **BLOCKED**. Downstream application tests, schema/security checks and
post-merge checks were not reached in this rerun. Earlier focused history
integration evidence remains separate and does not substitute for those checks.

No further broad run, unrelated fixture repair, lease deletion, validation
activation change, task-state change, or Agent-initiated publishing was performed.
Any repair of the separate stale-heartbeat fixture needs its own scoped
authorization and investigation before changing the fixture or runtime locking.
