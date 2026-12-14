---
name: Replit config validation drift
description: How .replit port-table changes interact with the configuration contract that gates every validation tier.
---

Owner decision (2026-12-05): Replit's environment setup may add its own service port mappings to `.replit`; the configuration contract accepts extra plain mappings whose local port is already registered in the shared dev-port contract's cleanup list; an unregistered local port still fails there. It still guards the single Parts ID preview binding and the retired preview alias.

**Why:** platform-added ports made every tier fail at the configuration contract before any project check ran; the user chose to allow them rather than delete them.

**How to apply:** do not delete platform-added port mappings to make validation pass. A failure in this contract now indicates real preview-binding drift or an unsafe mapping, or an extra service port that is not yet registered in the shared dev-port contract (register it there rather than deleting it).
