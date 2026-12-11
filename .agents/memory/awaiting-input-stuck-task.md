---
name: Task waiting for input and UI controls
description: Do not assume that a task refresh control is available in every Replit interface.
---

# Task waiting for input and UI controls

Do not prescribe “Update from main” as a universal recovery or checkout-refresh
action. A task waiting for input is not necessarily ready for review, and that
status alone does not establish a crash or a stale checkout.

**Why:** The user reported that the prescribed button was absent. The earlier
note's universal UI instruction and crash diagnosis were not established by
current platform evidence.

**How to apply:** Inspect the actual task workflow and status, consult current
Replit documentation, and ask for the task screen or visible action labels when
the available controls cannot be observed. Distinguish replying to a task from
refreshing its isolated source. Do not claim either occurred based on a plan
edit or a main-workspace merge.
