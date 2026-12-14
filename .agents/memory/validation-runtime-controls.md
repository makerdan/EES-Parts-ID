---
name: Validation runtime controls
description: Durable audit lessons for serialization timeout, watchdog, process cleanup, and result evidence.
---

Validation serialization is only trustworthy when timeout and watchdog escalation terminate the complete owned process tree, live-holder recovery cannot overlap work, and result publication is treated as required evidence rather than optional diagnostics.

Watchdog diagnostics must tolerate broken output pipes.

**Why:** A wrapper can disappear before its independent supervisor writes a
cleanup diagnostic. Letting that write throw can kill the supervisor before
it finishes cleanup and publishes final ownership evidence.

**How to apply:** Keep diagnostic delivery separate from lifecycle decisions.
Exercise wrapper loss with closed readers; diagnostic failure must not skip
cleanup or imply that owned work stopped.

Inherited lease supervision must retain the issuing owner's timing policy.

**Why:** Nested resource callers can legitimately select shorter heartbeat
limits. Applying those child limits to the parent's inherited lease falsely
terminates otherwise healthy work, especially when contract fixtures run
inside a broad validation tier.

**How to apply:** Bind the monitoring deadline with the owning lease context,
not whichever resource settings happen to be in a descendant's environment.
Test nested resource policies under a real ancestor supervisor.

**Why:** A direct-child timeout can leave descendants running after the lock is released; a live max-hold reclaim can start a second holder; a process-group watchdog can terminate its own escalation stage; and stale or missing JSON can make a report look clean.

**How to apply:** For future validation-control changes, test normal completion, cancellation, crash, timeout, signal-ignoring descendants, live max-hold expiry, and missing/corrupt/stale result files. Force timeout outcomes nonzero and fail closed when result evidence is absent.

Nested serialized commands are reentrant only when the inner wrapper names the same resource as its ancestor.

**Why:** A package test wrapper using the default global resource can queue behind a root harness holding shared-test-results, turning a valid standard run into a self-deadlock instead of exercising its completion evidence.

**How to apply:** When a validation harness wraps package scripts, pass the ancestor’s explicit resource and priority through every nested serialization boundary, then cover the package script contract.

Smoke harnesses that own HTTP servers must track their sockets and bound shutdown as well as bound requests; `server.close()` waits on keep-alive or stalled connections and can otherwise strand the next validation step.

**Why:** A stalled proxy fixture kept the stub server open after the client request timed out, so graceful close alone was not enough to guarantee cleanup.

**How to apply:** Add an absolute request deadline, destroy the request on timeout, and force-close tracked sockets from an outer cleanup path with its own deadline.

Shell helpers that wait for owned child processes must capture `wait` failures without
temporarily enabling `errexit`; otherwise a nonzero child can terminate the caller
before the phase-specific status classifier runs.

**Why:** A preflight child exiting with an ordinary failure code bypassed its
caller’s diagnostic branch when the helper restored `set -e` before returning.

**How to apply:** Use a conditional `wait ... || exit_code=$?` and leave errexit
ownership with the caller, which can then distinguish ordinary failures from timeouts.

Watchdog cleanup must terminate the watchdog’s descendant timer processes, not
only the background subshell, because descendants can keep captured stdout or
stderr open after the harness has already classified a failure.

**Why:** An ordinary preflight failure returned promptly but its long-lived
watchdog sleep kept the parent’s output pipe open until the watchdog budget expired.

**How to apply:** Reuse the harness process-tree terminator from the normal exit
trap before removing runtime state.

Process-group cleanup on Linux must treat zombie members as terminated when
checking whether an owned group is gone; `kill(-pgid, 0)` can continue to
report a group containing only unreaped zombies as alive.

**Why:** Waiting on the signal probe alone can keep a timed-out wrapper alive
after SIGKILL has already terminated every runnable descendant.

**How to apply:** Inspect `/proc/<pid>/stat` process-group and state fields
before deciding that a killed validation group still owns runnable work.

Registered validation polling includes time spent waiting for the serialization
lock, not just tier execution time.

**Why:** A fast run queued for several minutes passed its changed contract step,
but the validation service stopped polling before the entire tier completed.
The same selected tier passed when run after the lock cleared.

**How to apply:** For a poll-budget error, inspect the run's actual terminal
status, queue-wait time, and log before assigning a test failure. If the queue
consumed the polling window, retry only the originally selected tier when the
lock is clear; do not escalate to another tier.

Watchdog registration and its private IPC replies should tolerate host startup
delays using an explicit finite bound; user work must remain blocked until
registration succeeds and the execution deadline is rechecked.

**Why:** A fixed two-second handshake cutoff can turn ordinary process-start
contention into false validation failures, while an unbounded wait or dispatch
before registration would weaken supervision.

**How to apply:** Tie startup waits to an existing validated finite budget,
preserve the no-dispatch-before-registration rule, and test both delayed
successful registration and rejected/expired registration paths.

Late-zero fixtures must cross the recorded lease deadline while leaving time
for the owner to resume before the independent watchdog's cleanup deadline.

**Why:** Sleeping a fixed duration from command startup adds variable startup
time to the pause and can make the watchdog kill the owner before the fixture
reports the deadline race it was intended to test.

**How to apply:** Derive the forced pause from the actual lease deadline,
retain finite cleanup limits, and keep the raw-zero, failed-run, and lease
release assertions.

Development-port checks in this workspace cannot assume `ss` or
`/proc/net/tcp6` is available.

**Why:** Both were absent during a workflow-pause verification, so a piped
socket command initially appeared to show no listeners without proving it.

**How to apply:** Check workflow states and inspect `/proc/net/tcp` for
listening sockets (state `0A`); inspect `/proc/net/tcp6` only if present. Make
the probe fail on unexpected read errors instead of treating them as no ports.

Validation host-tool probes need a finite but load-tolerant startup allowance;
an overly short probe can misclassify an installed tool as unavailable before
the command reaches the serialization queue.

**Why:** Concurrent tier startup caused the valid pnpm version probe to exceed
its two-second limit and block validation before any project checks ran.

**How to apply:** Keep probe deadlines finite, test both a hanging tool and a
valid but slow startup, and preserve the fail-closed rule that no work is
queued when a required tool truly fails its bounded probe.

Timeout cleanup fixtures must prove their target actually started; a matching
timeout status and phase label alone cannot establish that cleanup was exercised.

**Why:** A whole-harness deadline can be consumed by earlier setup and stub
suites, then produce the expected later-phase timeout without dispatching that
phase at all. This can mask the intended cleanup coverage behind missing PID
evidence or falsely accepted timeout output.

**How to apply:** Require target/descendant readiness before claiming cleanup
coverage, keep pre-dispatch expiry as a distinct negative case, and preserve
finite execution and cleanup bounds rather than accepting absent startup evidence.
Inject publication/storage faults only after that readiness barrier: a subreaper
can also finalize a never-dispatched handshake, which exercises a different path.
Use the normal finite queue window for successful recovery controls, not the
short window chosen to demonstrate blocked successors.

**Why:** A short helper deadline caused a finalization fault fixture to fail
before command dispatch; a short negative-case queue window later expired during
valid guarded recovery. Neither observation established a runtime overlap.

Durable state writes can consume the signal-grace interval before the next
cleanup loop; finalizer time must be accounted for even without nested workers.

**Why:** A controlled delay in cleaning-state publication reproduced premature
uncertain exit before a signal-ignoring child could be killed and reaped.

**How to apply:** Test slow publication as well as slow child exit. Keep signal
escalation deadlines separate from the existing outer finalizer allowance,
honor inherited deadlines, and never substitute elapsed time for reaping proof.