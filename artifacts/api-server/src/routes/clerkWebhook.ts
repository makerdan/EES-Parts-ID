import {
  clerkWebhookEventsTable,
  db,
  newUserAlertOutboxTable,
  usersTable,
} from "@workspace/db";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { type NextFunction, type Request, type Response, Router } from "express";
import { Webhook } from "standardwebhooks";

import { getLogger } from "../lib/logger";
import { MAX_RETRY_AFTER_MS, sendIftttNewUserAlert } from "../services/iftttNewUserDelivery";

const MAX_EVENT_AGE_MS = 48 * 60 * 60 * 1_000;
const DEDUPE_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const MAX_OUTBOUND_ATTEMPTS = 8;
const LEASE_MS = 15_000;
const DEFAULT_RETRY_DELAYS_MS = [5_000, 30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000, 60 * 60_000, 60 * 60_000];

type ClerkUserCreatedPayload = {
  type?: unknown;
  timestamp?: unknown;
  data?: {
    id?: unknown;
    primary_email_address_id?: unknown;
    email_addresses?: unknown;
  };
};

type EventIdentity = {
  messageId: string;
  clerkUserId: string;
  eventType: "user.created";
  eventCreatedAt: Date;
  email: string;
};

type PersistResult =
  | { kind: "eligible" }
  | { kind: "handled" }
  | { kind: "reconciliation" };

type ClaimResult =
  | { kind: "claimed"; leaseToken: string }
  | { kind: "handled" }
  | { kind: "retry"; retryAt?: Date }
  | { kind: "terminal" };

type SubmissionResult =
  | { kind: "accepted" }
  | { kind: "handled" }
  | { kind: "failed"; category: string; attemptCount: number; retryAt?: Date };

function readEventIdentity(payload: ClerkUserCreatedPayload, messageId: string): EventIdentity | null {
  const data = payload.data;
  const clerkUserId = typeof data?.id === "string" ? data.id.trim() : "";
  const timestamp = payload.timestamp;
  const timestampMs =
    typeof timestamp === "number" && Number.isFinite(timestamp)
      ? timestamp
      : typeof timestamp === "string" && /^\d{10,16}$/.test(timestamp)
        ? Number(timestamp)
        : NaN;
  const now = Date.now();
  if (
    !clerkUserId ||
    !Number.isSafeInteger(timestampMs) ||
    timestampMs < now - MAX_EVENT_AGE_MS ||
    timestampMs > now + 5 * 60_000
  ) {
    return null;
  }

  const addresses = Array.isArray(data?.email_addresses)
    ? data.email_addresses
    : [];
  const primaryId =
    typeof data?.primary_email_address_id === "string"
      ? data.primary_email_address_id
      : "";
  const primary = addresses.find(
    (entry): entry is { id?: unknown; email_address?: unknown } =>
      typeof entry === "object" &&
      entry !== null &&
      "id" in entry &&
      entry.id === primaryId,
  );
  const fallback = addresses.find(
    (entry): entry is { email_address?: unknown } =>
      typeof entry === "object" && entry !== null && "email_address" in entry,
  );
  const emailCandidate = primary?.email_address ?? fallback?.email_address;

  return {
    messageId,
    clerkUserId,
    eventType: "user.created",
    eventCreatedAt: new Date(timestampMs),
    email: typeof emailCandidate === "string" ? emailCandidate : "",
  };
}

async function pruneExpiredDedupeRows(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<void> {
  await tx.execute(sql`
    DELETE FROM clerk_webhook_events
    WHERE message_id IN (
      SELECT message_id
      FROM clerk_webhook_events
      WHERE retained_until < now()
      ORDER BY retained_until
      LIMIT 250
    )
  `);
  await tx.execute(sql`
    DELETE FROM new_user_alert_outbox
    WHERE clerk_user_id IN (
      SELECT clerk_user_id
      FROM new_user_alert_outbox
      WHERE retained_until < now()
      ORDER BY retained_until
      LIMIT 250
    )
  `);
}

async function persistEventAndIntent(identity: EventIdentity): Promise<PersistResult> {
  return db.transaction(async (tx) => {
    // All phases take the same transaction-scoped account lock before any
    // event/user/outbox row lock. Different provider message IDs can refer to
    // the same account; row locks alone previously formed opposing lock orders.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`clerk-new-user:${identity.clerkUserId}`}, 0))`);
    await pruneExpiredDedupeRows(tx);

    const [existingEvent] = await tx
      .select()
      .from(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.messageId, identity.messageId))
      .for("update")
      .limit(1);
    if (
      existingEvent &&
      (existingEvent.clerkUserId !== identity.clerkUserId ||
        existingEvent.eventType !== identity.eventType ||
        existingEvent.eventCreatedAt.getTime() !== identity.eventCreatedAt.getTime())
    ) {
      throw new Error("Webhook message identity conflict");
    }

    if (!existingEvent) {
      await tx
        .insert(clerkWebhookEventsTable)
        .values({
          messageId: identity.messageId,
          clerkUserId: identity.clerkUserId,
          eventType: identity.eventType,
          eventCreatedAt: identity.eventCreatedAt,
          retainedUntil: sql`now() + ${DEDUPE_RETENTION_MS} * interval '1 millisecond'`,
          outcome: "received",
        })
        .onConflictDoNothing();
    }

    const [storedEvent] = await tx
      .select()
      .from(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.messageId, identity.messageId))
      .for("update")
      .limit(1);
    if (!storedEvent) throw new Error("Webhook event could not be persisted");

    if (storedEvent.outcome === "accepted" || storedEvent.outcome === "suppressed" || storedEvent.outcome === "expired") {
      return { kind: "handled" };
    }

    let [user] = await tx
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, identity.clerkUserId))
      .for("update")
      .limit(1);

    if (!user) {
      const bootstrapAdmin =
        Boolean(process.env.ADMIN_CLERK_USER_ID) &&
        process.env.ADMIN_CLERK_USER_ID === identity.clerkUserId;
      const [inserted] = await tx
        .insert(usersTable)
        .values({
          clerkUserId: identity.clerkUserId,
          email: identity.email,
          status: bootstrapAdmin ? "approved" : "pending",
          role: bootstrapAdmin ? "admin" : "user",
        })
        .onConflictDoNothing()
        .returning();
      user = inserted;

      if (!user) {
        [user] = await tx
          .select()
          .from(usersTable)
          .where(eq(usersTable.clerkUserId, identity.clerkUserId))
          .for("update")
          .limit(1);
      }

      if (!user) {
        await tx
          .update(clerkWebhookEventsTable)
          .set({ outcome: "reconciliation_required" })
          .where(eq(clerkWebhookEventsTable.messageId, identity.messageId));
        return { kind: "reconciliation" };
      }
    }

    if (
      user.status !== "pending" ||
      user.role !== "user" ||
      user.clerkUserId === process.env.ADMIN_CLERK_USER_ID
    ) {
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome: "suppressed" })
        .where(eq(clerkWebhookEventsTable.messageId, identity.messageId));
      return { kind: "handled" };
    }

    await tx
      .insert(newUserAlertOutboxTable)
      .values({
        clerkUserId: identity.clerkUserId,
        firstMessageId: identity.messageId,
        status: "pending",
        attemptCount: 0,
        expiresAt: new Date(identity.eventCreatedAt.getTime() + MAX_EVENT_AGE_MS),
        retainedUntil: sql`now() + ${DEDUPE_RETENTION_MS} * interval '1 millisecond'`,
      })
      .onConflictDoNothing();

    const [outbox] = await tx
      .select()
      .from(newUserAlertOutboxTable)
      .where(eq(newUserAlertOutboxTable.clerkUserId, identity.clerkUserId))
      .for("update")
      .limit(1);
    if (!outbox) throw new Error("Alert intent could not be persisted");

    if (outbox.status === "accepted" || outbox.status === "suppressed" || outbox.status === "expired") {
      const outcome = outbox.status === "accepted" ? "accepted" : outbox.status;
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome })
        .where(eq(clerkWebhookEventsTable.messageId, identity.messageId));
      return { kind: "handled" };
    }

    await tx
      .update(clerkWebhookEventsTable)
      .set({ outcome: "queued" })
      .where(eq(clerkWebhookEventsTable.messageId, identity.messageId));
    return { kind: "eligible" };
  });
}

async function claimDelivery(clerkUserId: string, messageId: string): Promise<ClaimResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`clerk-new-user:${clerkUserId}`}, 0))`);
    const [clock] = (await tx.execute(sql`SELECT now() AS current_time`)).rows as Array<{
      current_time: Date | string;
    }>;
    const now = new Date(clock!.current_time);
    const [outbox] = await tx
      .select()
      .from(newUserAlertOutboxTable)
      .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId))
      .for("update")
      .limit(1);
    if (!outbox) return { kind: "handled" };

    const [user] = await tx
      .select({ status: usersTable.status, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, clerkUserId))
      .for("update")
      .limit(1);

    if (!user || user.status !== "pending" || user.role !== "user") {
      await tx
        .update(newUserAlertOutboxTable)
        .set({
          status: "suppressed",
          leaseToken: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome: "suppressed" })
        .where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId));
      return { kind: "handled" };
    }

    if (outbox.status === "accepted" || outbox.status === "suppressed") {
      return { kind: "handled" };
    }

    if (
      outbox.status === "expired" ||
      outbox.attemptCount >= MAX_OUTBOUND_ATTEMPTS ||
      outbox.expiresAt.getTime() <= now.getTime()
    ) {
      await tx
        .update(newUserAlertOutboxTable)
        .set({
          status: "expired",
          leaseToken: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome: "expired" })
        .where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId));
      return { kind: "terminal" };
    }

    if (outbox.nextAttemptAt.getTime() > now.getTime()) {
      return { kind: "retry", retryAt: outbox.nextAttemptAt };
    }
    if (
      outbox.status === "sending" &&
      outbox.leaseExpiresAt &&
      outbox.leaseExpiresAt.getTime() > now.getTime()
    ) {
      return { kind: "retry", retryAt: outbox.leaseExpiresAt };
    }

    const leaseToken = crypto.randomUUID();
    const [claimed] = await tx
      .update(newUserAlertOutboxTable)
      .set({
        status: "sending",
        leaseToken,
        leaseExpiresAt: sql`now() + ${LEASE_MS} * interval '1 millisecond'`,
        updatedAt: now,
      })
      .where(
        and(
          eq(newUserAlertOutboxTable.clerkUserId, clerkUserId),
          or(
            eq(newUserAlertOutboxTable.status, "pending"),
            and(
              eq(newUserAlertOutboxTable.status, "sending"),
              or(
                isNull(newUserAlertOutboxTable.leaseExpiresAt),
                lte(newUserAlertOutboxTable.leaseExpiresAt, now),
              ),
            ),
          ),
        ),
      )
      .returning();

    if (!claimed) {
      return outbox.leaseExpiresAt
        ? { kind: "retry", retryAt: outbox.leaseExpiresAt }
        : { kind: "retry" };
    }
    await tx
      .update(clerkWebhookEventsTable)
      .set({ outcome: "queued" })
      .where(eq(clerkWebhookEventsTable.messageId, messageId));
    return { kind: "claimed", leaseToken };
  });
}

async function submitDelivery(
  clerkUserId: string,
  leaseToken: string,
  iftttKey: string,
): Promise<SubmissionResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`clerk-new-user:${clerkUserId}`}, 0))`);
    const [clock] = (await tx.execute(sql`SELECT now() AS current_time`)).rows as Array<{
      current_time: Date | string;
    }>;
    const now = new Date(clock!.current_time);
    const [outbox] = await tx
      .select()
      .from(newUserAlertOutboxTable)
      .where(
        and(
          eq(newUserAlertOutboxTable.clerkUserId, clerkUserId),
          eq(newUserAlertOutboxTable.leaseToken, leaseToken),
        ),
      )
      .for("update")
      .limit(1);
    if (!outbox) return { kind: "handled" };

    const [user] = await tx
      .select({ status: usersTable.status, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, clerkUserId))
      .for("update")
      .limit(1);
    if (!user || user.status !== "pending" || user.role !== "user") {
      await tx
        .update(newUserAlertOutboxTable)
        .set({
          status: "suppressed",
          leaseToken: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome: "suppressed" })
        .where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId));
      return { kind: "handled" };
    }

    if (
      outbox.status !== "sending" ||
      outbox.attemptCount >= MAX_OUTBOUND_ATTEMPTS ||
      outbox.expiresAt.getTime() <= now.getTime()
    ) {
      return { kind: "handled" };
    }

    // Keep the user row locked through the bounded IFTTT request and outcome
    // write. An approval/ban update therefore happens either before the final
    // eligibility check or after submission has been recorded.
    const attemptCount = outbox.attemptCount + 1;
    await tx
      .update(newUserAlertOutboxTable)
      .set({ attemptCount, updatedAt: now })
      .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
    const result = await sendIftttNewUserAlert(iftttKey);

    if (result.accepted) {
      await tx
        .update(newUserAlertOutboxTable)
        .set({
          status: "accepted",
          acceptedAt: now,
          leaseToken: null,
          leaseExpiresAt: null,
          lastFailureCategory: null,
          updatedAt: now,
        })
        .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome: "accepted" })
        .where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId));
      return { kind: "accepted" };
    }

    const delayMs =
      result.retryAfterMs ??
      DEFAULT_RETRY_DELAYS_MS[
        Math.min(outbox.attemptCount, DEFAULT_RETRY_DELAYS_MS.length - 1)
      ]!;
    const terminal =
      attemptCount >= MAX_OUTBOUND_ATTEMPTS ||
      now.getTime() + Math.min(delayMs, MAX_RETRY_AFTER_MS) >= outbox.expiresAt.getTime();

    await tx
      .update(newUserAlertOutboxTable)
      .set({
        status: terminal ? "expired" : "pending",
        nextAttemptAt: sql`now() + ${Math.min(delayMs, MAX_RETRY_AFTER_MS)} * interval '1 millisecond'`,
        leaseToken: null,
        leaseExpiresAt: null,
        lastFailureCategory: result.category,
        updatedAt: now,
      })
      .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
    if (terminal) {
      await tx
        .update(clerkWebhookEventsTable)
        .set({ outcome: "expired" })
        .where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId));
    }
    const retryAt = terminal
      ? undefined
      : new Date(now.getTime() + Math.min(delayMs, MAX_RETRY_AFTER_MS));
    return {
      kind: "failed",
      category: result.category,
      attemptCount,
      ...(retryAt ? { retryAt } : {}),
    };
  });
}

function retryAfterHeader(retryAt?: Date): string | undefined {
  if (!retryAt) return undefined;
  const seconds = Math.max(1, Math.ceil((retryAt.getTime() - Date.now()) / 1_000));
  return String(Math.min(seconds, MAX_RETRY_AFTER_MS / 1_000));
}

function unavailable(res: Response, retryAt?: Date): void {
  const retryAfter = retryAfterHeader(retryAt);
  if (retryAfter) res.setHeader("Retry-After", retryAfter);
  res.status(503).json({ error: "Webhook processing is temporarily unavailable" });
}

const router = Router();

router.post("/clerk", async (req: Request, res: Response, next: NextFunction) => {
  const log = getLogger(res);
  const signingSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET?.trim();
  if (!signingSecret) {
    log.warn({ event: "clerk_webhook_unavailable", reason: "signing_secret_missing" });
    unavailable(res);
    return;
  }

  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    res.status(400).json({ error: "Invalid webhook request" });
    return;
  }

  const messageId = req.get("svix-id") ?? "";
  const timestamp = req.get("svix-timestamp") ?? "";
  const signature = req.get("svix-signature") ?? "";
  try {
    new Webhook(signingSecret).verify(req.body, {
      "webhook-id": messageId,
      "webhook-timestamp": timestamp,
      "webhook-signature": signature,
    });
  } catch {
    log.warn({ event: "clerk_webhook_rejected", reason: "signature_invalid" });
    res.status(400).json({ error: "Invalid webhook signature" });
    return;
  }

  let payload: ClerkUserCreatedPayload;
  try {
    payload = JSON.parse(req.body.toString("utf8")) as ClerkUserCreatedPayload;
  } catch {
    res.status(400).json({ error: "Invalid webhook payload" });
    return;
  }

  if (payload.type !== "user.created") {
    res.status(200).json({ received: true });
    return;
  }

  const identity = readEventIdentity(payload, messageId);
  if (!identity) {
    log.warn({ event: "clerk_webhook_rejected", reason: "event_invalid_or_stale" });
    res.status(400).json({ error: "Invalid or expired account-creation event" });
    return;
  }

  try {
    const persisted = await persistEventAndIntent(identity);
    if (persisted.kind === "handled") {
      res.status(200).json({ received: true });
      return;
    }
    if (persisted.kind === "reconciliation") {
      log.warn({ event: "clerk_webhook_reconciliation_required" });
      unavailable(res);
      return;
    }

    const iftttKey = process.env.IFTTT_WEBHOOK_KEY?.trim();
    if (!iftttKey) {
      log.warn({ event: "new_user_alert_unavailable", reason: "ifttt_key_missing" });
      unavailable(res);
      return;
    }

    const claim = await claimDelivery(identity.clerkUserId, identity.messageId);
    if (claim.kind === "handled") {
      res.status(200).json({ received: true });
      return;
    }
    if (claim.kind === "retry" || claim.kind === "terminal") {
      unavailable(res, claim.kind === "retry" ? claim.retryAt : undefined);
      return;
    }

    const submitted = await submitDelivery(
      identity.clerkUserId,
      claim.leaseToken,
      iftttKey,
    );
    if (submitted.kind === "handled") {
      res.status(200).json({ received: true });
      return;
    }
    if (submitted.kind === "failed") {
      log.warn({
        event: "new_user_alert_attempt_failed",
        failureCategory: submitted.category,
        attemptCount: submitted.attemptCount,
      });
      unavailable(res, submitted.retryAt);
      return;
    }

    res.status(200).json({ received: true });
  } catch (error) {
    next(error);
  }
});

export default router;
