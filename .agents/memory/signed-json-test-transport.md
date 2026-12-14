---
name: Signed JSON test transport
description: Preserve signed wire bytes when sending JSON fixtures through Superagent.
---

Send signed raw JSON text as a string, not a Buffer, when the HTTP fixture uses
Superagent with an application/json content type.

**Why:** Superagent JSON-serializes the Buffer into a different object on the
wire. Authentic signatures then fail even when raw-body parsing and verification
are correct. Agreement between a signing helper and a verifier alone misses
this transport boundary.

**How to apply:** Include a raw-byte round-trip assertion and an independent
provider-compatible vector when changing signed webhook tests. Preserve
whitespace and UTF-8, and do not weaken the production verifier to accommodate
incorrect fixture serialization.
