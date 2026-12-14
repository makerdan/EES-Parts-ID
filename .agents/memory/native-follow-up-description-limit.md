---
name: Native follow-up description limit
description: The native follow-up callback has a stricter description limit than a full task-plan file.
---

Keep each native follow-up description at or below 4,000 characters, including
all required draft, baseline, validation and regression declarations.

**Why:** The callback rejected complete longer plans at argument validation,
before publishing anything. Reading a plan file into the description does not
bypass this limit.

**How to apply:** Measure the complete serialized description before the one-shot
publication call. Write a concise but complete draft rather than truncating its
requirements or substituting a file pointer. Argument validation with an explicit
no-write result differs from an uncertain publication; reconcile uncertain writes
instead of blindly repeating them.
