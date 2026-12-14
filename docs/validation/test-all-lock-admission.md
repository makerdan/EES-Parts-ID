# `test-all.sh` lock admission

## Supported caller chain

The supported root test command is `pnpm test` → `bash scripts/test-all.sh`.
When run as part of the standard validation tier, the `test` step first runs
`scripts/serial-lock.mjs --resource shared-test-results --priority 2 -- pnpm
test`. The serial-lock wrapper exports the held PID, resource names, ownership
token, and lock-file path to its child after acquiring the lock. A directly
invoked `test-all.sh` is expected to acquire `shared-test-results` itself.

`SERIAL_LOCK_HELD_RESOURCES` is wrapper-produced internal context, not a
supported caller-supplied way to claim a lock. `test-all.sh` skips acquisition
only when the context names `shared-test-results` or `global`, the owner PID is
live and has not been reused, and the PID, process start tick, and token match
the current lock file. The lock file also records the acquired resource, so a
different live lock cannot be relabeled as one of the supported resources.

## Verified behavior

The private fixture in
`scripts/test/validation-runtime-contract.test.mjs` stops immediately after
the admission message and uses temporary lock and queue paths. It verified:

- A live `shared-test-results` or `global` serial-lock wrapper supplies the
  expected ownership context and `test-all.sh` does not reacquire the lock.
- Missing context invokes the wrapper.
- A live PID associated with only the `validation` resource invokes the
  wrapper.
- A stale PID paired with the `shared-test-results` label invokes the wrapper.
- A live owner for only the `validation` resource invokes the wrapper.

The fixture uses temporary lock and queue paths; it does not use package test
suites or real lock files. The root `pnpm test` entry and the standard
validation tier's outer `shared-test-results` lock remain unchanged.
