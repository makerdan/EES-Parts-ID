---
name: IFTTT signup alert configuration
description: User-reported external Applet setup and the fixed generic signup notification contract.
---

The user reports an enabled IFTTT Applet using the standard “Receive a web request” trigger with event `parts_id_new_signup` and fixed notification text: “Parts ID: a new signup is awaiting approval.”

**Why:** The user supplied the completed external setup; changing the event name would disconnect backend requests from that Applet.

**How to apply:** Match this event exactly when implementing the backend. Keep notifications generic. Treat external configuration as user-reported, not independently tested phone delivery. Never save the Webhooks key or key-bearing URL in project memory.
