---
name: JSON fixture omission semantics
description: How to represent genuinely missing JSON fields in JavaScript contract fixtures.
---

When a contract fixture must test a missing JSON field, omit the key with a conditional object spread rather than assigning `undefined`.

**Why:** Passing `undefined` to a destructured parameter that has a default substitutes the default value before the fixture is serialized, so the test no longer exercises the missing-field case.

**How to apply:** Build fixture objects with conditional spreads for omission cases, then serialize and parse them through the same path as production data.
