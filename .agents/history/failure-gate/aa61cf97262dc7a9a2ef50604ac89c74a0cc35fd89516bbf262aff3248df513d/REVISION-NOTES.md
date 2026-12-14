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
