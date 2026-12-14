# New-user IFTTT alert setup

The API can send the generic text **“Parts ID: a new signup is awaiting approval.”** to one
configured IFTTT account when Clerk reports a newly created user. The IFTTT
Notifications applet is separate from Parts ID. This does not create a Parts ID
admin roster, a native app notification, or an app-owned notification tap.

## Configure IFTTT

1. In the IFTTT account that should receive the alert, create an applet with
   **Webhooks** as the trigger and **Notifications** as the action.
2. Use the standard **Receive a web request** trigger with event name `parts_id_new_signup`.
3. Set the fixed notification text to “Parts ID: a new signup is awaiting approval.”
   Alternatively use `{{Value1}}`. The API sends only the generic
   alert text as `Value1`; it does not send the new user's name, email, or ID.
4. Store the IFTTT Webhooks key in Replit Secrets as `IFTTT_WEBHOOK_KEY`. Do not
   put it in app code, client configuration, logs, or chat.

## Configure Clerk

1. Add a Clerk webhook endpoint at the API deployment's base URL followed by
   `/api/webhooks/clerk`.
2. Subscribe only to `user.created`.
3. Store the endpoint's signing secret in Replit Secrets as
   `CLERK_WEBHOOK_SIGNING_SECRET`.
4. Clerk must send the standard Svix signature headers and an unmodified JSON
   body. The endpoint rejects oversized or compressed request bodies.

The endpoint and IFTTT applet are **not configured by this code change**. Until
both secrets and the external applet/endpoint are configured, this notification
path responds with a retryable service-unavailable status. Other API
authentication and routes remain available.

References: [Clerk webhooks](https://clerk.com/docs/guides/development/webhooks/overview),
[Svix retries](https://docs.svix.com/retries), and
[IFTTT Webhooks](https://help.ifttt.com/hc/en-us/articles/115010230347-Webhooks-service-FAQ).

## Delivery and limits

The API records the Clerk event and alert intent before requesting IFTTT. It
uses a five-second request deadline, at most eight outbound attempts, a
48-hour event-age limit, and 30-day deduplication retention. An IFTTT
`Retry-After` is respected up to 24 hours.

The API remains on Autoscale; it does not use an in-process timer or an hourly
scheduled deployment as a background worker. Failed webhook responses rely on
Clerk/Svix redelivery, whose documented schedule is finite: immediately, then
after 5 seconds, 5 minutes, 30 minutes, 2 hours, 5 hours, 10 hours, and 10
hours. This is at-least-once retry behavior, not an indefinite worker. After
that window, automatic retry is not guaranteed.

A successful IFTTT response means the trigger accepted the request. It does
not prove that a phone displayed the notification. If IFTTT accepts a request
but its response is lost, a later Clerk redelivery can produce a duplicate
physical notification. Already-created IFTTT notifications cannot be recalled.
