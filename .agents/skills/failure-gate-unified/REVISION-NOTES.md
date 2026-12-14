# Observed long runs revision

Builds on single-intermittent-failure. Adds "Observed long runs": long bound-tier
runs start in the background with keep-awake, arm one check-in, and report their
own result when they finish, so the owner no longer has to ask for status.
A check-in that finds no new output stops the run as stalled and records it
INCOMPLETE. Every validating turn first reports orphaned running records as
INTERRUPTED. Uses only the agent's own background tools; no watcher, recurring
AI check-in or notification service. A pointer was added under Bounded execution.

# Single intermittent failure revision

Builds on task-sync-boundary. Adds "Single intermittent failure" under Failure
classification: when one unlisted test fails in an otherwise complete bound-tier
run and passes on isolated retry, the run no longer restarts.

- Diff does not touch the test or what it exercises: classify intermittent, log
  it, no tier rerun.
- Diff touches it: rerun only its file or suite; a pass classifies it
  intermittent, a failure is a regression.
- Two or more failures, or a test already seen intermittent before: existing
  rules 4 and 5 apply.

PASS now allows at most one failure classified under this rule. The planning
template's flaky-test line points to it. Nothing else changed.

# Task sync boundary revision

Builds on standing-lock-recovery. One clarification in "Stale task environments
and execution handoff": Git or SSH against main or its subrepl-* remotes is not
supported synchronization. Task agents had treated a git pull over the platform's
internal SSH remote as "update from main"; it always fails authentication, and
owner authorization cannot fix it. No other rule changed.

# Standing lock recovery revision

This revision builds on the resumable validation package with normative fingerprint
245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f.

Adds two Bounded execution rules to the core:

- **Standing lock recovery.** The owner pre-authorizes the project's supported
  recovery commands for stranded gate locks, active tokens and interrupted attempts
  when the command itself proves the owner and its processes are gone. Agents no
  longer stop to ask in that case. Unprovable owners still block, nothing is deleted
  by age, no process is killed, and the recovered attempt stays INCOMPLETE.
- **Owner identity.** Owner records carry start time and, where available, the boot
  ID, so a restart can be proven instead of blocking on a reused PID or a shared
  container hostname. This is recovery identity, not an admission requirement.

Locks owned by other tools keep their own routes; the matching Port Authority
revision adds one for its validation lease. References are unchanged.

No project, runner, ledger, policy or library was modified by this delivery.
Package checks establish text structure, links and archive integrity, not runtime
enforcement or successful adoption.
