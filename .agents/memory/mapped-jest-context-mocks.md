---
name: Mapped Jest context mocks
description: How to configure a Jest mock when moduleNameMapper resolves a project context to a manual mock file.
---

When Jest maps a project module directly to a manual mock file, configure the export from that mapped module instance. `jest.requireMock()` can yield a separate function from the one the component imports; an ordinary `require()` or import through the mapped module path keeps the test and component on the same instance.

**Why:** The screen and test can otherwise reference different mock instances, making role-sensitive or data-dependent branches behave as if the configured fixture were absent.

**How to apply:** Import or `require()` the mapped module itself, cast its exported mock to the appropriate Jest mock type, and configure that instance in each test setup.