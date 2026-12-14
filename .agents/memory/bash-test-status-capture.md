---
name: Bash test child-status capture
description: Why shell test suites must reset the captured exit status before every child invocation.
---
`out=$(cmd) || rc=$?; rc=${rc:-0}` keeps an earlier nonzero `rc` when a later child unexpectedly succeeds, and `out=$(cmd); rc=$?` under `set -e` aborts instead of recording a FAIL. Reset `rc=0` immediately before each capture (one helper per suite).

**Why:** a tier-linter suite reported all-pass while a denied case actually exited 0.

**How to apply:** for any shell suite asserting child exit codes, prove detection with a disposable forced-status helper; test real entrypoints in fixture copies, not inline replicas.
