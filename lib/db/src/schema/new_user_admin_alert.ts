import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export type ClerkWebhookEventOutcome =
  | "received"
  | "queued"
  | "accepted"
  | "suppressed"
  | "reconciliation_required"
  | "expired";

export type NewUserAlertOutboxStatus =
  | "pending"
  | "sending"
  | "accepted"
  | "suppressed"
  | "expired";

export const clerkWebhookEventsTable = pgTable(
  "clerk_webhook_events",
  {
    messageId: text("message_id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    eventType: text("event_type").notNull(),
    eventCreatedAt: timestamp("event_created_at", { withTimezone: true }).notNull(),
    outcome: text("outcome").notNull().default("received").$type<ClerkWebhookEventOutcome>(),
    retainedUntil: timestamp("retained_until", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("clerk_webhook_events_retained_until_idx").on(table.retainedUntil)],
);

export const newUserAlertOutboxTable = pgTable(
  "new_user_alert_outbox",
  {
    clerkUserId: text("clerk_user_id").primaryKey(),
    firstMessageId: text("first_message_id").notNull(),
    status: text("status").notNull().default("pending").$type<NewUserAlertOutboxStatus>(),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    retainedUntil: timestamp("retained_until", { withTimezone: true }).notNull(),
    leaseToken: text("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastFailureCategory: text("last_failure_category"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("new_user_alert_outbox_retry_idx").on(
      table.status,
      table.nextAttemptAt,
      table.leaseExpiresAt,
    ),
    index("new_user_alert_outbox_retained_until_idx").on(table.retainedUntil),
  ],
);

export type ClerkWebhookEvent = typeof clerkWebhookEventsTable.$inferSelect;
export type NewUserAlertOutbox = typeof newUserAlertOutboxTable.$inferSelect;
