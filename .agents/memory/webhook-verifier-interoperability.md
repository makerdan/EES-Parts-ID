---
name: Webhook verifier interoperability
description: Keep module-format compatibility separate from real provider-signature compatibility.
---

Treat CommonJS loading and Clerk/Svix signature interoperability as separate contracts. A verifier package can load correctly while signed requests still fail at the route boundary.

**Why:** Replacing an ESM-only SDK with a CommonJS verifier cleared Jest's module-parse failure, but the full signed-route fixtures then rejected signatures. Package compatibility alone did not establish end-to-end protocol behavior.

**How to apply:** When changing webhook verifier packages, exercise the exact provider header mapping and raw-body route with signed fixtures before treating the substitution as complete.
