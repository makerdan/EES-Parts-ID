# Validation observer log bounds

## Scope and execution context

The observer's existing 8 MiB per-run cap now applies while the command is
running, not just during terminal retention cleanup. The existing 30-day record
retention and 256 MiB terminal-log budget are unchanged.

This is validation-gate maintenance under the canonical Failure Gate Unified
maintenance exception: no application changes, new local task identity, ledger
changes or tier binding. Checks are maintenance evidence, not an ordinary
admitted task-tier PASS. The baseline catalog is version 1 with no records.
The intended workload remains `test-fast`, whose `validation-runtime-contract`
step owns the affected boundary.

Regression Guard classification: material resource-reliability and retained
evidence behavior. The assigned normal-form guard remains applicable under
`portable-enforcement-and-full-contract-revision`, normative digest
`1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
Separate read-only verification was not selected.

## Behavior

- Both child output pipes are drained continuously. Disk writes stop at the
  code-owned cap, including space for an explicit truncation marker.
- A fixed-size in-memory circular buffer retains recent output. At command
  close, a truncated log contains its original beginning, the marker, and its
  latest output, without creating an oversized temporary file.
- Terminal JSON records `logTruncated` separately from the process-derived
  status, exit code and signal. Output text is never evidence of success.
  Failure-step extraction still reads the retained end of the log.
- Write failures stop further log writes but not pipe draining. The actual
  command result is still recorded, together with a retention warning.
- Existing terminal compaction remains available for historical oversized logs.
- If the observer worker is killed, its capture pipes close and no later output
  can be retained by that worker. Status still reports durable worker-loss
  failure, never success inferred from a surviving command. The worker-loss
  fixtures now use independent completion files instead of expecting output
  capture to continue after its owner is dead.

## Requirement-to-delivery map

The implementation diff is in `scripts/observe-validation.mjs`; guards are in
`scripts/test/validation-runtime-contract.test.mjs`, the loop over child exits
`0` and `7` using the `observer-log-bound-` fixture.

| Requirement | Delivered guard |
| --- | --- |
| R1: verbose output cannot grow a live or terminal log beyond the cap | Emit twice the cap across stdout and stderr, hold the child open, and assert live and terminal file sizes remain bounded. The former direct-to-file implementation fails the live assertion. |
| R2: truncation must be visible without losing terminal diagnostics | Assert the live and terminal marker, `logTruncated`, preserved beginning/end sentinels, and retained failure-step exit `7`. |
| R3: truncation must not imply success or replace the actual exit result | Assert the record stays RUNNING while held open, then assert PASSED/0 and FAILED/7 records and CLI statuses. Both fixtures include failure-looking log text to prove status is independent of text. |

## Observed maintenance results

- `test-fast` run `reTB9dF5niz5bVDk3AyoG`: the complete
  `validation-runtime-contract` step passed, including both oversized-output
  cases and the worker-loss cases. The run then stopped with exit 4 in
  `public-repository-boundary`: the existing owned-worker supervision reported
  missing fixture/finalization files and retained the validation lock.
- Isolated `node scripts/test/public-repository-boundary.test.mjs` then exited 0
  without source changes. This establishes intermittency, not by itself
  pre-existing provenance. The failing supervision and boundary-test sources
  are unchanged, and that boundary check does not invoke the modified observer.
  The failure is assessed as outside this log-capture change; it is not ignored
  through a baseline entry and is not reported as a successful fast run.
- `node scripts/publish-failure-gate.mjs` verified all 58 required distribution
  entries after rebuilding the archive; `git diff --check` passed.

No assigned scope or required recurrence guard is deferred. The overall fast
workload remains unsuccessful, with later steps unexecuted. A fresh broad run
cannot safely proceed until the retained validation ownership is recovered
through its supported route; no lock was deleted or bypassed.
