---
name: Pino HTTP automatic 5xx stacks
description: Why a bounded route error log can still coexist with an automatic stack in HTTP access logs.
---

Pino HTTP creates an Error with a stack for every response whose status is at least 500, even when the route never passes the original error to the logger. Its default error object includes that stack. Override the automatic error object with explicitly selected response metadata.

**Why:** A route's allowlisted error-class diagnostic does not prevent a second, automatic access-log stack on the same failure.

**How to apply:** When changing the API's logging configuration or upgrading pino-http, check the automatic 5xx path as well as explicit route catches; keep request correlation and status without serializing Error objects.