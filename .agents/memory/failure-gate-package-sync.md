---
name: Failure Gate package synchronization
description: Validation-tier membership changes require refreshing the tracked Failure Gate distribution before validation.
---

Refresh the tracked Failure Gate archive explicitly before validation whenever
packaged support changes, including packaged documentation. The standard step's
historical sync name is misleading: it checks freshness and does not rewrite it.

**Why:** The failure-gate contract compares every packaged support file byte-for-byte
with the workspace. Even a guide update after publication makes that check fail;
it is not an intermittent test failure or an automatic synchronization step.

**How to apply:** Keep distributed sources canonical under `.agents` and the tracked
workspace paths. Run the publisher's explicit `--sync`, then `--check`, before
starting validation and freeze packaged files until it ends. Result-only guide
updates afterward also need explicit republishing and the focused freshness check.