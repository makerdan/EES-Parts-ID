CREATE TABLE IF NOT EXISTS clerk_webhook_events (
  message_id text PRIMARY KEY,
  clerk_user_id text NOT NULL,
  event_type text NOT NULL,
  event_created_at timestamptz NOT NULL,
  outcome text NOT NULL DEFAULT 'received',
  retained_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clerk_webhook_events_retained_until_idx
  ON clerk_webhook_events (retained_until);

CREATE TABLE IF NOT EXISTS new_user_alert_outbox (
  clerk_user_id text PRIMARY KEY,
  first_message_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  retained_until timestamptz NOT NULL,
  lease_token text,
  lease_expires_at timestamptz,
  last_failure_category text,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS new_user_alert_outbox_retry_idx
  ON new_user_alert_outbox (status, next_attempt_at, lease_expires_at);

CREATE INDEX IF NOT EXISTS new_user_alert_outbox_retained_until_idx
  ON new_user_alert_outbox (retained_until);
