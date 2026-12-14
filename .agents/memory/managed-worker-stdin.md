---
name: Managed worker standard input
description: Inline programs sent through stdin can disappear at a managed execution boundary and produce a misleading zero exit.
---

Do not rely on a here-document reaching a command dispatched through a managed
worker. Pass the inline program as an explicit argument or use a real script
file, and require workload-start plus terminal evidence.

**Why:** An observed managed launch returned zero with only the outer lock
message because the inline Node program received no input and did nothing.
Passing the same program as an argument actually dispatched the intended work.

**How to apply:** For supervised inline programs, check for the expected admission,
setup and workload markers. A wrapper's zero exit without those markers is not
evidence that tests or setup ran.
