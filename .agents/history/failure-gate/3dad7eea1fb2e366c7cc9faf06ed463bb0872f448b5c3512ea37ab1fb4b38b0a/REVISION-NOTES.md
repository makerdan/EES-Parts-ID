# Resumable validation revision

This revision builds on the bounded recovery and maintenance acceptance package with
normative fingerprint
5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b.

Adds the optional reference `references/resumable-validation.md`. When a project
adopts it, a long bound-tier run is launched through the host's managed background
mechanism and can be reattached by run ID. After an interruption with unchanged inputs,
the new attempt reuses passed test files and reruns the rest. Any input change means a
full rerun. A resumed run may count as PASS only when reused and rerun files exactly
equal the tier's normal file list under one fingerprint.

The core gains two pointers: one under Bounded execution, one under Completion.
Projects that do not adopt the capability behave as before: an interrupted run is
INCOMPLETE and reruns in full. The planning/publication and gate-maintenance
references are unchanged.

No project, runner, ledger, policy or library was modified by this delivery.
Package checks establish text structure, links and archive integrity, not runtime
enforcement or successful adoption.
