---
name: Expo startup capture timing
description: Fresh preview captures can remain blank while unchanged font and Clerk bootstrap gates load.
---

Do not diagnose a persistent blank-screen regression from a brief fresh-browser
capture alone when Metro successfully bundled and the browser reports no
exception.

**Why:** Repeated fresh captures were white even with a warm bundle. A single
persistent browser startup wait subsequently reached the login form without
code changes. Font and Clerk readiness both gate the application tree; the
observations did not attribute the delay to either resource individually.

**How to apply:** Check the current root readiness gates, then use a bounded
wait for an observable public screen in the same browser. Record resource
timings before assigning a specific cause. Server bundle readiness does not
establish that a fresh browser has finished its font and identity bootstrap.
