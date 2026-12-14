---
name: API wrapper startup-order tests
description: How to prove API test startup cleanup runs before a new Jest suite begins.
---

To verify work performed before Jest starts, seed durable test rows and launch the real wrapper with a narrow child probe that reads those rows as its first test. A direct test of the cleanup helper cannot establish wrapper ordering. Keep database-mutating fixtures in the serial Jest project and clean up every fixture row in teardown.

**Why:** A cleanup helper can work correctly in isolation while wrapper invocation order or cleanup flags regress.

**How to apply:** Use this pattern for API wrapper lifecycle contracts where a child test must observe state before suite code begins; assert both the intended cleanup and preservation of active or protected records.
