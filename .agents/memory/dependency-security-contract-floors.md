---
name: Dependency security contract floors
description: Why raising a pnpm override floor for an audit fix also breaks the dependency-security contract test.
---
The dependency-security contract asserts exact pnpm override strings and per-package minimums. Raising an override floor to clear `pnpm audit` makes that contract fail even though security improved.

**Why:** standard-plus runs the contract early (fail-fast) and the audit near the end, so an audit fix costs a full extra tier run if the contract is not updated together with the override.

**How to apply:** whenever audit remediation changes root overrides or a direct dependency floor, update the contract's minimums/expected ranges in the same change and run it directly before starting the tier.
