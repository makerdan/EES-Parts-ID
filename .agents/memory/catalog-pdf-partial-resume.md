---
name: Catalog PDF partial resume decision
description: Why ordinary PDF job failures retain progress while cancellation and uncertain cleanup do not
---

The user explicitly chose partial-page continuation for a failed catalog PDF job instead of rolling back completed pages and starting over. An ordinary worker failure should retain its durable page count and inventory changes so Resume skips completed pages; a fully processed chunk retry remains a no-op.

**Why:** Retrying completed pages can discard useful work and unnecessarily repeat extraction. The user preferred continuation after the tradeoff was explained.

**How to apply:** Keep this distinction when changing PDF error handling. Cancellation still rolls back; failed rollback or an uncertain terminal-status write still needs cleanup before retry. Do not generalize the continuation rule to those states without a separate data-integrity decision.

A failed job whose progress counter already reaches the requested chunk's end is not proof of success: roll that attempt back and reprocess it. Only a terminal successful job with a usable chunk count can return an idempotent no-op.

**Why:** The final page count can be persisted before a later failure prevents the chunk from committing successfully; skipping it would falsely acknowledge failed work.

**How to apply:** Preserve partial-page continuation for ordinary failures below the chunk end, but distinguish failed full-count retries from completed replays whenever changing the resume guard.