jest.mock("@workspace/integrations-openai-ai-server", () => ({
  openai: {
    chat: { completions: { create: jest.fn() } },
    audio: { transcriptions: { create: jest.fn() } },
  },
  generateImageBuffer: jest.fn(),
  editImages: jest.fn(),
  batchProcess: jest.fn(),
  batchProcessWithSSE: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));

jest.mock("@workspace/integrations-openai-ai-server/batch", () => ({
  batchProcess: jest.fn(),
  batchProcessWithSSE: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));

import { createHmac } from "node:crypto";

import {
  clerkWebhookEventsTable,
  db,
  newUserAlertOutboxTable,
  pool,
  usersTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import express from "express";
import supertest from "supertest";
import { Webhook } from "standardwebhooks";

import app from "../app";
import { logger } from "../lib/logger";
import {
  cleanupTestUser,
  seedTestUser,
  workerQualifiedUserId,
} from "../../__tests__/helpers/testDb";

const SIGNING_SECRET = "whsec_c2VjcmV0LWFwaS10ZXN0";
const IFTTT_KEY = "test-ifttt-key-not-a-real-credential";

type EventOptions = {
  userId: string;
  messageId?: string;
  eventType?: string;
  eventTimestamp?: number;
  signatureTime?: Date;
  email?: string;
};

const createdUserIds = new Set<string>();
const seededUserIds = new Set<string>();
const eventIds = new Set<string>();

function userCreatedPayload(options: EventOptions): string {
  const email = options.email ?? `${options.userId}@webhook.test.example`;
  return JSON.stringify({
    type: options.eventType ?? "user.created",
    timestamp: options.eventTimestamp ?? Date.now(),
    data: {
      id: options.userId,
      primary_email_address_id: "email_primary",
      email_addresses: [
        { id: "email_primary", email_address: email },
      ],
    },
  });
}

function signPayload(raw: string, messageId: string, signedAt: Date): string {
  return new Webhook(SIGNING_SECRET).sign(messageId, signedAt, raw);
}

async function postWebhook(
  options: EventOptions,
  rawOverride?: string,
  signatureRaw?: string,
) {
  const messageId = options.messageId ?? `msg_${crypto.randomUUID()}`;
  eventIds.add(messageId);
  if (
    (options.eventType === undefined || options.eventType === "user.created") &&
    !seededUserIds.has(options.userId)
  ) {
    createdUserIds.add(options.userId);
  }
  const raw = rawOverride ?? userCreatedPayload(options);
  const signedAt = options.signatureTime ?? new Date();
  const signature = signPayload(signatureRaw ?? raw, messageId, signedAt);

  return supertest(app)
    .post("/api/webhooks/clerk")
    .set("content-type", "application/json")
    .set("svix-id", messageId)
    .set("svix-timestamp", String(Math.floor(signedAt.getTime() / 1_000)))
    .set("svix-signature", signature)
    // With application/json, Superagent serializes Buffers as {type,data}.
    // Send the signed text unchanged instead of signing different wire bytes.
    .send(raw);
}

function independentSignature(raw: string, messageId: string, seconds: number): string {
  // Independently decoded fixture key; no production verifier/signing helper.
  return `v1,${createHmac("sha256", "secret-api-test")
    .update(`${messageId}.${seconds}.`, "utf8")
    .update(Buffer.from(raw, "utf8"))
    .digest("base64")}`;
}

function postSignedWire(raw: string, messageId: string, seconds: number, signature: string) {
  eventIds.add(messageId);
  return supertest(app)
    .post("/api/webhooks/clerk")
    .set("Content-Type", "application/json")
    .set("Svix-Id", messageId)
    .set("Svix-Timestamp", String(seconds))
    .set("Svix-Signature", signature)
    .send(raw);
}

async function cleanupFixtures(): Promise<void> {
  const allIds = [...new Set([...createdUserIds, ...seededUserIds])];
  if (allIds.length > 0) {
    await db
      .delete(newUserAlertOutboxTable)
      .where(inArray(newUserAlertOutboxTable.clerkUserId, allIds));
    await db
      .delete(clerkWebhookEventsTable)
      .where(inArray(clerkWebhookEventsTable.clerkUserId, allIds));
  }
  for (const messageId of eventIds) {
    await db
      .delete(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.messageId, messageId));
  }
  for (const clerkUserId of seededUserIds) {
    await cleanupTestUser(clerkUserId);
  }
  if (createdUserIds.size > 0) {
    await db
      .delete(usersTable)
      .where(inArray(usersTable.clerkUserId, [...createdUserIds]));
  }
  createdUserIds.clear();
  seededUserIds.clear();
  eventIds.clear();
}

const originalFetch = global.fetch;
const originalSigningSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET;
const originalIftttKey = process.env.IFTTT_WEBHOOK_KEY;
const originalBootstrapId = process.env.ADMIN_CLERK_USER_ID;

beforeEach(() => {
  process.env.CLERK_WEBHOOK_SIGNING_SECRET = SIGNING_SECRET;
  process.env.IFTTT_WEBHOOK_KEY = IFTTT_KEY;
  delete process.env.ADMIN_CLERK_USER_ID;
  global.fetch = jest.fn().mockResolvedValue(new Response("accepted", { status: 202 }));
});

afterEach(async () => {
  await cleanupFixtures();
  global.fetch = originalFetch;
  if (originalSigningSecret === undefined) delete process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  else process.env.CLERK_WEBHOOK_SIGNING_SECRET = originalSigningSecret;
  if (originalIftttKey === undefined) delete process.env.IFTTT_WEBHOOK_KEY;
  else process.env.IFTTT_WEBHOOK_KEY = originalIftttKey;
  if (originalBootstrapId === undefined) delete process.env.ADMIN_CLERK_USER_ID;
  else process.env.ADMIN_CLERK_USER_ID = originalBootstrapId;
});

describe("Clerk new-user webhook", () => {
  it("proves JSON Buffer serialization changes signed bytes while string transport preserves them", async () => {
    const raw = '{ "type": "wire.fixture", "text": "café 🚀", "n": 1e2 }\n';
    const probe = express();
    probe.post("/", express.raw({ type: "application/json" }), (req, res) => {
      res.json({
        exact: Buffer.isBuffer(req.body) && req.body.equals(Buffer.from(raw, "utf8")),
        length: req.body.length,
      });
    });
    const bufferResponse = await supertest(probe).post("/")
      .set("content-type", "application/json").send(Buffer.from(raw, "utf8"));
    expect(bufferResponse.body.exact).toBe(false);
    expect(bufferResponse.body.length).toBe(Buffer.byteLength(JSON.stringify(Buffer.from(raw, "utf8"))));
    const textResponse = await supertest(probe).post("/")
      .set("content-type", "application/json").send(raw);
    expect(textResponse.body).toEqual({ exact: true, length: Buffer.byteLength(raw, "utf8") });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("accepts the published Svix known-answer wire fixture through the real route", async () => {
    // Public example vector from docs.svix.com/receiving/verifying-payloads/how.
    // All values are synthetic/public fixture data, not application credentials.
    const raw = '{"test": 2432232314}';
    const messageId = "msg_p5jXN8AQM9LWM0D4loKWxJek";
    const seconds = 1614265330;
    const signature = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
    const publicProviderExample = Object.freeze({
      source: "https://docs.svix.com/receiving/verifying-payloads/how",
      signingSecret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
    });
    const SVIX_KNOWN_ANSWER_KEY = publicProviderExample.signingSecret;
    process.env.CLERK_WEBHOOK_SIGNING_SECRET = SVIX_KNOWN_ANSWER_KEY;
    const clock = jest.spyOn(Date, "now").mockReturnValue(seconds * 1_000);
    try {
      const response = await postSignedWire(raw, messageId, seconds, signature);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ received: true });
      expect(global.fetch).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
    expect(await db.select().from(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.messageId, messageId))).toHaveLength(0);
  });

  it("accepts independently signed noncanonical UTF-8 JSON and records a pending regular user", async () => {
    const userId = workerQualifiedUserId("jest-new-user-webhook-independent");
    const messageId = `msg_${crypto.randomUUID()}`;
    const seconds = Math.floor(Date.now() / 1_000);
    createdUserIds.add(userId);
    const raw = `{\n "extra": "café 🚀", "data": { "id": ${JSON.stringify(userId)},` +
      ` "email_addresses": [{"id":"primary","email_address":"${userId}@webhook.test.example"}],` +
      ` "primary_email_address_id":"primary" }, "timestamp":${seconds * 1_000}, "type":"user.created"\n}\n`;
    const response = await postSignedWire(raw, messageId, seconds, independentSignature(raw, messageId, seconds));
    expect(response.status).toBe(200);
    const [user] = await db.select().from(usersTable).where(eq(usersTable.clerkUserId, userId));
    expect(user).toMatchObject({ status: "pending", role: "user" });
    const [intent] = await db.select().from(newUserAlertOutboxTable)
      .where(eq(newUserAlertOutboxTable.clerkUserId, userId));
    expect(intent).toMatchObject({ status: "accepted", attemptCount: 1 });
    const [event] = await db.select().from(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.messageId, messageId));
    expect(event?.outcome).toBe("accepted");
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][0])
      .toContain("/trigger/parts_id_new_signup/with/key/");
    expect(JSON.parse(String((global.fetch as jest.Mock).mock.calls[0][1].body)))
      .toEqual({ value1: "Parts ID: a new signup is awaiting approval." });
  });

  it.each(["body", "id", "timestamp", "signature", "stale", "future", "missing"] as const)(
    "rejects independent wire fixture %s tampering before all writes and calls",
    async (mutation) => {
      const userId = workerQualifiedUserId(`jest-new-user-webhook-wire-${mutation}`);
      createdUserIds.add(userId);
      const messageId = `msg_${crypto.randomUUID()}`;
      const seconds = Math.floor(Date.now() / 1_000) +
        (mutation === "stale" ? -600 : mutation === "future" ? 600 : 0);
      const raw = userCreatedPayload({ userId });
      const signature = independentSignature(raw, messageId, seconds);
      const sentId = mutation === "id" ? `${messageId}_changed` : messageId;
      const response = await postSignedWire(
        mutation === "body" ? `${raw}\n` : raw,
        sentId,
        mutation === "timestamp" ? seconds + 1 : seconds,
        mutation === "signature" ? "v1,Zm9yZ2Vk" : mutation === "missing" ? "" : signature,
      );
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "Invalid webhook signature" });
      expect(await db.select().from(usersTable)
        .where(eq(usersTable.clerkUserId, userId))).toHaveLength(0);
      expect(await db.select().from(clerkWebhookEventsTable)
        .where(eq(clerkWebhookEventsTable.messageId, sentId))).toHaveLength(0);
      expect(await db.select().from(newUserAlertOutboxTable)
        .where(eq(newUserAlertOutboxTable.clerkUserId, userId))).toHaveLength(0);
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  it("creates a pending regular user and sends only the generic IFTTT alert", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-valid");
    const email = `${clerkUserId}@private.test.example`;
    const response = await postWebhook({ userId: clerkUserId, email });
    expect(response.status).toBe(200);

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, clerkUserId))
      .limit(1);
    expect(user).toMatchObject({ status: "pending", role: "user", email });

    const [outbox] = await db
      .select()
      .from(newUserAlertOutboxTable)
      .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId))
      .limit(1);
    expect(outbox).toMatchObject({ status: "accepted", attemptCount: 1 });
    expect(outbox!.retainedUntil.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1_000);

    const [event] = await db
      .select()
      .from(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId))
      .limit(1);
    expect(event?.outcome).toBe("accepted");
    expect(event!.retainedUntil.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1_000);

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0]!;
    expect(url).toContain("/trigger/parts_id_new_signup/with/key/");
    const sentBody = JSON.parse(String(init.body)) as Record<string, string>;
    expect(sentBody).toEqual({ value1: "Parts ID: a new signup is awaiting approval." });
    expect(JSON.stringify(sentBody)).not.toContain(clerkUserId);
    expect(JSON.stringify(sentBody)).not.toContain(email);
    expect(JSON.stringify(sentBody)).not.toContain("private");

    await supertest(app)
      .get("/api/auth/status")
      .set("Authorization", `Bearer ${clerkUserId}`)
      .expect(403, { code: "pending", error: "Your account is awaiting approval." });
  });

  it("rejects a modified signature and an expired signature before database writes", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-forged");
    const raw = userCreatedPayload({ userId: clerkUserId });
    const messageId = `msg_${crypto.randomUUID()}`;
    eventIds.add(messageId);
    const signedAt = new Date();
    const changed = raw.replace("email_primary", "email_changed");
    const invalid = await postWebhook(
      { userId: clerkUserId, messageId, signatureTime: signedAt },
      changed,
      raw,
    );
    expect(invalid.status).toBe(400);

    const missingHeaderUserId = workerQualifiedUserId("jest-new-user-webhook-missing-signature");
    const missingHeader = await supertest(app)
      .post("/api/webhooks/clerk")
      .set("content-type", "application/json")
      .send(Buffer.from(userCreatedPayload({ userId: missingHeaderUserId })));
    expect(missingHeader.status).toBe(400);

    const expiredUserId = workerQualifiedUserId("jest-new-user-webhook-signature-expired");
    const expiredAt = new Date(Date.now() - 10 * 60_000);
    const expired = await postWebhook({
      userId: expiredUserId,
      signatureTime: expiredAt,
    });
    expect(expired.status).toBe(400);

    const rows = await db
      .select()
      .from(usersTable)
      .where(inArray(usersTable.clerkUserId, [clerkUserId, missingHeaderUserId, expiredUserId]));
    expect(rows).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rejects business events older than 48 hours without creating state", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-stale");
    const response = await postWebhook({
      userId: clerkUserId,
      eventTimestamp: Date.now() - 49 * 60 * 60 * 1_000,
    });
    expect(response.status).toBe(400);
    expect(
      await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, clerkUserId)),
    ).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("deduplicates provider messages, account-creation identity, and concurrent deliveries", async () => {
    const userId = workerQualifiedUserId("jest-new-user-webhook-dedupe");
    const messageId = `msg_${crypto.randomUUID()}`;
    const raw = userCreatedPayload({ userId });
    const first = await postWebhook({ userId, messageId }, raw);
    expect(first.status).toBe(200);
    expect((await postWebhook({ userId, messageId }, raw)).status).toBe(200);
    expect((await postWebhook({ userId }, raw)).status).toBe(200);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    const concurrentUserId = workerQualifiedUserId("jest-new-user-webhook-concurrent");
    const [left, right] = await Promise.all([
      postWebhook({ userId: concurrentUserId }),
      postWebhook({ userId: concurrentUserId }),
    ]);
    expect([left.status, right.status].every((status) => status === 200 || status === 503)).toBe(true);
    expect(
      await db
        .select()
        .from(newUserAlertOutboxTable)
        .where(eq(newUserAlertOutboxTable.clerkUserId, concurrentUserId)),
    ).toHaveLength(1);
    expect(
      (global.fetch as jest.Mock).mock.calls.filter(([url]) =>
        String(url).includes("parts_id_new_signup"),
      ),
    ).toHaveLength(2);

    const concurrentMessageUserId = workerQualifiedUserId(
      "jest-new-user-webhook-concurrent-message",
    );
    const concurrentMessageId = `msg_${crypto.randomUUID()}`;
    const concurrentMessageRaw = userCreatedPayload({ userId: concurrentMessageUserId });
    const sameMessageResults = await Promise.all([
      postWebhook(
        { userId: concurrentMessageUserId, messageId: concurrentMessageId },
        concurrentMessageRaw,
      ),
      postWebhook(
        { userId: concurrentMessageUserId, messageId: concurrentMessageId },
        concurrentMessageRaw,
      ),
    ]);
    expect(sameMessageResults.every((result) => result.status === 200 || result.status === 503)).toBe(true);
    expect(
      await db
        .select()
        .from(clerkWebhookEventsTable)
        .where(eq(clerkWebhookEventsTable.messageId, concurrentMessageId)),
    ).toHaveLength(1);
    expect(
      (global.fetch as jest.Mock).mock.calls.filter(([url]) =>
        String(url).includes("parts_id_new_signup"),
      ),
    ).toHaveLength(3);

    const signupRaceUserId = workerQualifiedUserId("jest-new-user-webhook-signup-race");
    seededUserIds.add(signupRaceUserId);
    const signupRace = await Promise.all([
      seedTestUser({ clerkUserId: signupRaceUserId, status: "pending", role: "user" }),
      postWebhook({ userId: signupRaceUserId }),
    ]);
    expect(signupRace[1].status).toBe(200);
    expect(
      await db
        .select()
        .from(newUserAlertOutboxTable)
        .where(eq(newUserAlertOutboxTable.clerkUserId, signupRaceUserId)),
    ).toHaveLength(1);
    expect(
      (global.fetch as jest.Mock).mock.calls.filter(([url]) =>
        String(url).includes("parts_id_new_signup"),
      ),
    ).toHaveLength(4);
  });

  it("preserves approved, banned, and admin rows and the bootstrap-admin exception", async () => {
    const approvedAdminId = workerQualifiedUserId("jest-new-user-webhook-approved-admin");
    const bannedUserId = workerQualifiedUserId("jest-new-user-webhook-banned");
    const pendingUserId = workerQualifiedUserId("jest-new-user-webhook-pending-first");
    for (const [clerkUserId, status, role] of [
      [approvedAdminId, "approved", "admin"],
      [bannedUserId, "banned", "user"],
      [pendingUserId, "pending", "user"],
    ] as const) {
      seededUserIds.add(clerkUserId);
      await seedTestUser({ clerkUserId, status, role });
      expect((await postWebhook({ userId: clerkUserId })).status).toBe(200);
    }

    const [approved, banned] = await Promise.all(
      [approvedAdminId, bannedUserId].map(async (clerkUserId) => {
        const [row] = await db
          .select()
          .from(usersTable)
          .where(eq(usersTable.clerkUserId, clerkUserId))
          .limit(1);
        return row;
      }),
    );
    expect(approved).toMatchObject({ status: "approved", role: "admin" });
    expect(banned).toMatchObject({ status: "banned", role: "user" });
    await supertest(app)
      .get("/api/auth/status")
      .set("Authorization", `Bearer ${pendingUserId}`)
      .expect(403, { code: "pending", error: "Your account is awaiting approval." });
    expect((await postWebhook({ userId: pendingUserId })).status).toBe(200);
    const [pending] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, pendingUserId))
      .limit(1);
    expect(pending).toMatchObject({ status: "pending", role: "user" });
    expect(
      await db
        .select()
        .from(newUserAlertOutboxTable)
        .where(inArray(newUserAlertOutboxTable.clerkUserId, [approvedAdminId, bannedUserId])),
    ).toHaveLength(0);

    const bootstrapId = workerQualifiedUserId("jest-new-user-webhook-bootstrap");
    createdUserIds.add(bootstrapId);
    process.env.ADMIN_CLERK_USER_ID = bootstrapId;
    expect((await postWebhook({ userId: bootstrapId })).status).toBe(200);
    const [bootstrap] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, bootstrapId))
      .limit(1);
    expect(bootstrap).toMatchObject({ status: "approved", role: "admin" });
  });

  it("records an email collision without transferring either account or sending an alert", async () => {
    const existingId = workerQualifiedUserId("jest-new-user-webhook-collision-owner");
    const incomingId = workerQualifiedUserId("jest-new-user-webhook-collision-new");
    seededUserIds.add(existingId);
    createdUserIds.add(incomingId);
    await seedTestUser({ clerkUserId: existingId, status: "approved", role: "admin" });
    const [owner] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, existingId))
      .limit(1);
    const response = await postWebhook({ userId: incomingId, email: owner!.email });
    expect(response.status).toBe(503);

    const [unchangedOwner] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, existingId))
      .limit(1);
    const incomingRows = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, incomingId));
    const [event] = await db
      .select()
      .from(clerkWebhookEventsTable)
      .where(eq(clerkWebhookEventsTable.clerkUserId, incomingId))
      .limit(1);
    expect(unchangedOwner).toMatchObject({ clerkUserId: existingId, role: "admin" });
    expect(incomingRows).toHaveLength(0);
    expect(event?.outcome).toBe("reconciliation_required");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rolls back account, event, and intent together, then succeeds on redelivery", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-rollback");
    const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    const functionName = `jest_fail_new_user_${suffix}`;
    const triggerName = `jest_fail_new_user_trigger_${suffix}`;
    const messageId = `msg_${crypto.randomUUID()}`;
    const payload = userCreatedPayload({ userId: clerkUserId });
    eventIds.add(messageId);
    createdUserIds.add(clerkUserId);
    // The trigger is scoped to this unique user ID and this test database.
    await pool.query(`
      CREATE FUNCTION ${functionName}() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.clerk_user_id = '${clerkUserId}' THEN
          RAISE EXCEPTION 'test-only outbox failure';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER ${triggerName}
      BEFORE INSERT ON new_user_alert_outbox
      FOR EACH ROW EXECUTE FUNCTION ${functionName}()
    `);
    try {
      const failed = await postWebhook(
        { userId: clerkUserId, messageId },
        payload,
      );
      expect(failed.status).toBe(500);
      expect(
        await db.select().from(usersTable).where(eq(usersTable.clerkUserId, clerkUserId)),
      ).toHaveLength(0);
      expect(
        await db.select().from(clerkWebhookEventsTable).where(eq(clerkWebhookEventsTable.clerkUserId, clerkUserId)),
      ).toHaveLength(0);
      expect(
        await db.select().from(newUserAlertOutboxTable).where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId)),
      ).toHaveLength(0);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS ${triggerName} ON new_user_alert_outbox`);
      await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    }

    const recovered = await postWebhook(
      { userId: clerkUserId, messageId },
      payload,
    );
    expect(recovered.status).toBe(200);
    expect(
      await db.select().from(usersTable).where(eq(usersTable.clerkUserId, clerkUserId)),
    ).toHaveLength(1);
    expect(
      await db.select().from(newUserAlertOutboxTable).where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId)),
    ).toHaveLength(1);
  });

  it("keeps an intent when IFTTT is unconfigured, then sends it on a valid redelivery", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-no-ifttt");
    const messageId = `msg_${crypto.randomUUID()}`;
    const raw = userCreatedPayload({ userId: clerkUserId });
    delete process.env.IFTTT_WEBHOOK_KEY;
    const childSpy = jest.spyOn(logger, "child").mockReturnValue(logger);
    const warnSpy = jest.spyOn(logger, "warn").mockImplementation(() => logger);
    try {
      expect((await postWebhook({ userId: clerkUserId, messageId }, raw)).status).toBe(503);
      const serializedLogs = JSON.stringify(warnSpy.mock.calls);
      expect(serializedLogs).not.toContain(clerkUserId);
      expect(serializedLogs).not.toContain(`${clerkUserId}@webhook.test.example`);
      expect(serializedLogs).not.toContain(IFTTT_KEY);
      expect(serializedLogs).not.toContain(SIGNING_SECRET);
      expect(serializedLogs).not.toContain("svix-signature");
    } finally {
      childSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(
      await db
        .select()
        .from(newUserAlertOutboxTable)
        .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId)),
    ).toHaveLength(1);
    expect(global.fetch).not.toHaveBeenCalled();

    process.env.IFTTT_WEBHOOK_KEY = IFTTT_KEY;
    expect((await postWebhook({ userId: clerkUserId, messageId }, raw)).status).toBe(200);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("does not acknowledge a missing signing secret or act on verified irrelevant events", async () => {
    const missingSecretUser = workerQualifiedUserId("jest-new-user-webhook-no-signing-secret");
    delete process.env.CLERK_WEBHOOK_SIGNING_SECRET;
    const missingSecret = await postWebhook({ userId: missingSecretUser });
    expect(missingSecret.status).toBe(503);
    expect(
      await db.select().from(usersTable).where(eq(usersTable.clerkUserId, missingSecretUser)),
    ).toHaveLength(0);

    process.env.CLERK_WEBHOOK_SIGNING_SECRET = SIGNING_SECRET;
    const irrelevantId = workerQualifiedUserId("jest-new-user-webhook-irrelevant");
    const irrelevant = await postWebhook({ userId: irrelevantId, eventType: "session.created" });
    expect(irrelevant.status).toBe(200);
    expect(
      await db.select().from(usersTable).where(eq(usersTable.clerkUserId, irrelevantId)),
    ).toHaveLength(0);
  });

  it("honors provider Retry-After and never submits more than eight times", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-retry-after");
    const messageId = `msg_${crypto.randomUUID()}`;
    const raw = userCreatedPayload({ userId: clerkUserId });
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockResolvedValueOnce(
      new Response("provider unavailable", {
        status: 429,
        headers: { "retry-after": "3600" },
      }),
    );

    const failed = await postWebhook({ userId: clerkUserId, messageId }, raw);
    expect(failed.status).toBe(503);
    expect(failed.headers["retry-after"]).toBe("3600");
    const [delayed] = await db
      .select()
      .from(newUserAlertOutboxTable)
      .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId))
      .limit(1);
    expect(delayed?.attemptCount).toBe(1);
    expect(delayed!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect((await postWebhook({ userId: clerkUserId, messageId }, raw)).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await db
      .update(newUserAlertOutboxTable)
      .set({ nextAttemptAt: new Date(Date.now() - 60_000) })
      .where(eq(newUserAlertOutboxTable.clerkUserId, clerkUserId));
    expect((await postWebhook({ userId: clerkUserId, messageId }, raw)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const cappedUserId = workerQualifiedUserId("jest-new-user-webhook-attempt-cap");
    const cappedMessageId = `msg_${crypto.randomUUID()}`;
    const cappedRaw = userCreatedPayload({ userId: cappedUserId });
    fetchMock.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    expect(
      (await postWebhook({ userId: cappedUserId, messageId: cappedMessageId }, cappedRaw)).status,
    ).toBe(503);
    await db
      .update(newUserAlertOutboxTable)
      .set({ attemptCount: 8, nextAttemptAt: new Date(Date.now() - 60_000) })
      .where(eq(newUserAlertOutboxTable.clerkUserId, cappedUserId));
    const callsBeforeCap = fetchMock.mock.calls.length;
    expect(
      (await postWebhook({ userId: cappedUserId, messageId: cappedMessageId }, cappedRaw)).status,
    ).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeCap);
    const [expired] = await db
      .select()
      .from(newUserAlertOutboxTable)
      .where(eq(newUserAlertOutboxTable.clerkUserId, cappedUserId))
      .limit(1);
    expect(expired).toMatchObject({ status: "expired", attemptCount: 8 });
  });

  it.each(["provider_rejected", "transport"] as const)(
    "retains a finite first fallback retry after %s without Retry-After",
    async (category) => {
      const userId = workerQualifiedUserId(`jest-new-user-webhook-fallback-${category}`);
      const messageId = `msg_${crypto.randomUUID()}`;
      const raw = userCreatedPayload({ userId });
      const fetchMock = global.fetch as jest.Mock;
      if (category === "transport") fetchMock.mockRejectedValueOnce(new Error("fixture transport failure"));
      else fetchMock.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));

      const before = Date.now();
      const response = await postWebhook({ userId, messageId }, raw);
      expect(response.status).toBe(503);
      expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
      expect(Number(response.headers["retry-after"])).toBeLessThanOrEqual(5);
      const [intent] = await db.select().from(newUserAlertOutboxTable)
        .where(eq(newUserAlertOutboxTable.clerkUserId, userId));
      expect(intent).toMatchObject({
        status: "pending",
        attemptCount: 1,
        lastFailureCategory: category,
        leaseToken: null,
        leaseExpiresAt: null,
      });
      expect(intent!.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 4_000);
      expect(intent!.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now() + 5_000);
      expect((await postWebhook({ userId, messageId }, raw)).status).toBe(503);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await db.update(newUserAlertOutboxTable)
        .set({ nextAttemptAt: new Date(Date.now() - 60_000) })
        .where(eq(newUserAlertOutboxTable.clerkUserId, userId));
      expect((await postWebhook({ userId, messageId }, raw)).status).toBe(200);
      const [accepted] = await db.select().from(newUserAlertOutboxTable)
        .where(eq(newUserAlertOutboxTable.clerkUserId, userId));
      expect(accepted).toMatchObject({ status: "accepted", attemptCount: 2 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it("rejects compressed and oversized raw requests before any account writes", async () => {
    const clerkUserId = workerQualifiedUserId("jest-new-user-webhook-size");
    const compressed = await supertest(app)
      .post("/api/webhooks/clerk")
      .set("content-type", "application/json")
      .set("content-encoding", "gzip")
      .send("{}");
    expect(compressed.status).toBe(415);

    const oversized = await supertest(app)
      .post("/api/webhooks/clerk")
      .set("content-type", "application/json")
      .send(Buffer.from(JSON.stringify({ padding: "x".repeat(270 * 1_024) })));
    expect(oversized.status).toBe(413);
    expect(
      await db.select().from(usersTable).where(eq(usersTable.clerkUserId, clerkUserId)),
    ).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
