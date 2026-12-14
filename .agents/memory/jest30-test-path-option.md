---
name: Jest 30 test-path option
description: Compatibility note for selecting tests by path with Jest 30.
---

Use Jest 30's plural `--testPathPatterns` option to filter test files. The legacy singular `--testPathPattern` is rejected by this version, so a setup script can fail before the selected test starts.

**Why:** Post-merge setup repeatedly treated Jest's unsupported-option error as an SVG viewBox mismatch, obscuring the actual cause and blocking unrelated merges.

**How to apply:** When scripts invoke Jest directly, check the installed Jest CLI spelling and add a regression assertion for the supported option.
