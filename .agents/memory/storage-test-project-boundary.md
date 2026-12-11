---
name: Storage test project boundary
description: Approved project boundary for real storage acceptance testing.
---

Run real storage acceptance tests in a separate Replit test project, not merely a second bucket in the production app's project.

**Why:** The user selected the separate-project option to distinguish configuration isolation from access isolation.

**How to apply:** Keep live acceptance blocked until the separate environment is available and its boundary is established. Do not access production objects to prove isolation. The choice of project boundary does not imply approval of an implementation design or resource provisioning.
