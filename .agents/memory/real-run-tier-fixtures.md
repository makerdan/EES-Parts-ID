---
name: Real run-tier fixture prerequisites
description: What a disposable fixture needs before an accepted (sealed) run-tier start actually dispatches its first registered step.
---
A disposable fixture that lets a real `run-tier.mjs` claim a completion handoff
fails before step dispatch ("RECOVERY BLOCKED") unless it also provides:
a Git repository with at least one commit (source fingerprint uses ls-files and
HEAD), `node_modules/.modules.yaml` plus `node_modules/.pnpm/lock.yaml`
(dependency identity; stubs suffice, gitignore them with `.local/`), and
`scripts/validation-file-bootstrap.cjs` (steps load it via NODE_OPTIONS, so a
missing copy makes every Node step die silently with no stub output).

**Why:** a claimed run that never dispatches still exits non-zero, so a
"workload sentinel" assertion silently tests nothing unless these exist.

**How to apply:** keep race outputs (status files, sentinels) outside the fixture
checkout, or they count as source-input drift for the accepted run. Stub the
first registered step (node-runtime) to record the dispatching tier and exit 1.
