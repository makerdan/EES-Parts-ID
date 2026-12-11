---
name: Development preview port URLs
description: Use the current development domain with an explicit port for public-route observations, not an invented hostname suffix.
---

For finite public-port observations, use `https://<current REPLIT_DEV_DOMAIN>:<externalPort>/`.
Do not append a port suffix to the domain's first label.

**Why:** A generated development-domain label can already be at its DNS length
limit. Appending a suffix failed before any HTTP request, while the same current
domain with explicit public port 5000 served Parts ID HTML and JavaScript.

**How to apply:** Keep explicit public-route evidence separate from the managed
Expo-domain preview. Neither proves saved device links or private host
link-selection behavior changed.
