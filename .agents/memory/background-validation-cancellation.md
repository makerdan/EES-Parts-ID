---
name: Background validation cancellation
description: Background cancellation, nested fixture ownership, and cleanup-proof lifetimes can leave validation unfinalized despite passing workload output.
---

Do not assume stopping a tracked background shell gives a serialized validation
run time to publish authentic cleanup proof.

**Why:** In this environment the background stop action ended both the serial
owner and its independent Python supervisor while the retained proof still said
running. No reaped record was published, so the retained lease correctly blocked
successor validation despite process absence.

**How to apply:** Prefer cooperative cancellation of the exact owned validation
wrapper, with verified process incarnation, while its cleanup supervisor remains
alive. Confirm positive owned finalization before treating cancellation as safe.
If the host stops the supervisor too, preserve the lease and report the blocker;
do not reconstruct proof or age-delete the lease. This is a host cancellation
boundary, not authority to reclaim pre-existing work.

A validation lease may also name an owner and worker from a different PID
namespace or boot ID that are absent from the current `/proc` view. Treat the
lock's "alive or unknown" refusal as unresolved ownership, not proof that the
holder is gone. Do not bypass it with a different lock path or an unsupervised
test command; resume the original owner or use the host's supported recovery
route before retrying.

**Why:** A prior validation attempt remained protected by a lease whose process
identities and boot ID were outside the current runtime's view. A separate
lock path would have allowed concurrent validation without proving the original
work had stopped.

**How to apply:** Compare the recorded owner/worker identity and boot or PID
namespace with the current `/proc` view. If they cannot be verified, preserve
the lease and block conflicting validation until the authorized owner/recovery
route resolves it.

Coordinated nested cancellation must preserve each resource's caller through
guarded release, not merely preserve its Python publisher. Nested finalization
evidence must outlive caller-disposable harness scratch.

**Why:** Killing a nested caller's release helpers strands its lease even when
the publisher survives. A package harness can also remove scratch immediately
after a step exits, before an ancestor has checked the nested proof.

**How to apply:** Keep finalizer lifetimes inside the existing finite parent
bound, retain authentic nested evidence with its owning ancestor, and test
scratch deletion as well as cancellation/escalation. Mixed old/new supervisor
trees are not established as coordinated merely by updating one script.
The same rule applies to package-test teardown: even successful nested
worker records must survive Jest's `afterEach`, because the last ancestor
reads them only after the package test process exits. Keep enrolled fixtures
outside disposable temporary scratch rather than relying on a longer timeout.

Distinguish a fixture workload's result from the enclosing supervisor's result.
An intentionally uncertain private resource is a successful negative test only
when its exclusion remains intact; it must not be reported as successful
finalization of that resource.

**Why:** Cleanup suites can print passing assertions and then correctly fail
outer finalization because an intentional fault or deleted fixture proof was
still enrolled as a dependency of the enclosing validation.

**How to apply:** Report workload, outer exit, and authentic cleanup proof
separately. Keep deliberate private faults within their fixture ownership
boundary without detaching them from kernel containment or weakening real
resource proof checks.

Do not use the background-shell stop tool to interrupt a locked validation run
merely to make another edit.

**Why:** The tool can stop the original supervisor before it writes its authentic
reaping record. The lease then correctly stays protected in the same boot even
though the tool reports the shell stopped, and ordinary safe recovery cannot
release it.

**How to apply:** Finish the coherent edit batch before launching validation.
If an improvement is discovered during a finite run, let that run finish before
editing and rerunning, or use a documented cooperative cancellation route that
preserves the supervisor and its finalization evidence.

For modules that are both fixture entrypoints and imported helper libraries,
scope the private enrollment reset to the standalone entrypoint.

**Why:** Resetting ownership when shared exports are imported can hide the real
nested dependency whose missing proof the regression is meant to detect.

**How to apply:** Observe real child enrollment under the immediate fixture
supervisor before treating an ancestor's successful exit as lifetime coverage.
Keep standalone private-fault isolation without changing shared-import context.

Scope injected startup barriers and collision environments to the intended
workload, not the acquiring wrapper's entire environment.

**Why:** Acquiring wrappers also launch owned helper processes before dispatch.
A generic Python startup barrier or inherited occupied evidence pointer can
target those helpers instead of the nested command the fixture intends to test.

**How to apply:** Identify the intended command in barrier predicates and apply
fault-specific environment at workload dispatch. Publish readiness content
atomically before observers treat file existence as a completed result.
