---
name: Focused Jest selector arguments
description: Use the correct Jest selector argument form and verify a supposedly focused run.
---

`--runTestsByPath` is a boolean Jest option; pass the test path as a separate positional argument, for example `--runTestsByPath __tests__/file.test.ts`. An equals-form value such as `--runTestsByPath=__tests__/file.test.ts` can be recognized as a focused run by the API suite wrapper while Jest still executes the full suite. Always verify the reported suite count before treating a retry as isolated.

**Why:** The API wrapper decides whether to disable its full-suite floor from selector-looking arguments, while Jest applies its own CLI semantics. The wrapper can therefore report “focused” even when the selector did not narrow execution.

**How to apply:** For an isolated API retry, set `DATABASE_ENV=test`, use the project’s database/serial-lock wrappers as appropriate, pass `--runTestsByPath` and the file path as separate arguments, and confirm the result reports only the selected suite. For registered validation commands, also check the host-tool contract and actual test count.