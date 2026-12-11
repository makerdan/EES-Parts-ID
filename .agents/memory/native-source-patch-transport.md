---
name: Native source patch transport
description: Normalize patch chunk endings before hashing and publishing source handoffs.
---

Normalize each captured diff chunk to end in a newline before concatenating,
hashing and embedding a complete patch in a native task description.

**Why:** The sandbox shell callback can return diff output without its final
newline. Joining those outputs directly can put the next diff header on a hunk
line and corrupt an otherwise complete handoff.

**How to apply:** Validate the complete combined patch with a read-only parser
such as git apply --numstat before publishing. Hash the exact embedded UTF-8
bytes, not the individual command outputs. Include complete source rather than
assuming separate task forks share files or Git objects.

Native-description transport can also alter PostgreSQL dollar-quote delimiters.
Verify both the whole patch and affected file fingerprints on receipt.

**Why:** A companion executor reported changed dollar-quote delimiters after
native transport; restoring them reproduced the supplied whole-patch hash and
the original test-file blob exactly.

**How to apply:** Treat a fingerprint mismatch as source transport corruption,
not evidence of a new application defect. Reconstruct only when the full
provided source and its published hashes establish the intended bytes.
