---
name: Registered long validation observation
description: A registered validation observer cannot extend the service's roughly ten-minute lifetime.
---

Long-running registered validation requires separately monitored terminal evidence. Its initial result must be nonzero and explicitly pending if the underlying command has not finished. In this workspace, the observer may terminate detached descendants when its roughly nine-minute observation ends. Pending, stopped, and partial tier logs never establish a pass.

Do not retry the registered service merely with a single selected command after a polling timeout. A single standard command has the same short service lifetime. Use the supported task-locked background shell from the start for long tiers.

**Why:** A single-command retry was terminated during normally progressing supervision tests and stranded another same-boot lease without finalization proof. Reducing the selected command count did not repair the transport limitation.

**Why:** The service observation window is shorter than some standard-tier runs and has no documented extension setting. A standard run returned exit 75 after 540 seconds, and its worker disappeared with a log ending during `public-repository-boundary`. Reporting success on launch would disable the validation gate; treating a partial step log as a test failure would misclassify a test that never ran.

**How to apply:** Retain the run ID and inspect persisted status and logs after a pending observation. If the worker vanished without a terminal tier report, record a durable validation failure with the last known step, but keep the underlying test outcome unknown and the task incomplete. Re-run only through a separately tracked worker that can retain terminal status and logs; an exact command launched independently as a tracked background shell can outlive the observer, but does not rewrite the registered observation's failure. Keep the post-lock execution budget and queue-wait accounting unchanged; never infer success from pending.

Do not assume a tier named `fast` fits inside the registered observer window.
Choose its transport from observed full-workload duration, not its label.

**Why:** Even the unchanged fast workload has outlasted the service observer
while progressing normally, then passed under the same budget through the
task-locked background runner.

**How to apply:** Keep the intended tier and admission context; distinguish
transport interruption from test failure and retain the independent terminal
report without claiming the stopped service run passed.

The 600-poll service limit can stop the observer without a terminal tier report
and leave a current-boot lease still marked running, even when recorded owners
are absent. A previous exact-lease quarantine exception does not cover that new
incarnation.

**Why:** A standard run retained 41 successful steps, including typecheck/lint,
but lost observation during the runtime contract. No full-tier terminal or
authentic cleanup record followed; process absence could not release exclusion.

**How to apply:** Choose an authorized documented tracked-background transport
before dispatching a known-long tier. If the task mandates the registered service,
resolve that transport constraint with the owner rather than assuming its
observer can outlast the workload. Never extend a one-lease recovery exception,
manufacture cleanup proof or start competing work after an observation timeout.

For `standard-plus`, plan for a monitored background transport before execution
when authorized: a run can pass the main tests and still exceed the observer
window during its separate API coverage pass. The observer stopping that child
is not a coverage failure or a tier pass. Preserve task context and the full
execution budget; obtain any required retry permission before launching again.
