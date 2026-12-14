---
name: Lease proof retention
description: Rules for pruning historical serial-lock proof directories and why references must be scanned across resources.
---
Historical `<lease>.workers/<sha>` proofs are pruned only under the guard after release/reclaim, and only when finalized, old (24h), outside the newest window, and unreferenced. Any unreadable reference set skips the whole pass.
**Why:** a running validation ancestor rereads nested proofs (sometimes in a sibling resource's workers dir) at its own finalization, and retained validation attempts reread owner/step proofs to decide resume. Deleting either breaks finalization or resume.
**How to apply:** when adding a new consumer that stores a proof path, add it to the retention reference scan; new lock-helper imports must be added to every fixture workspace copy list and the Failure Gate distribution.
