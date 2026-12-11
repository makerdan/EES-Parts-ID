/**
 * Integration tests for POST /api/track/screen-view and the /api/contact routes.
 *
 * Exercises the real database (screen_view_log, contact_messages) with
 * JEST-prefixed fixture values that are cleaned up afterwards.
 */

// ── Mock OpenAI BEFORE app is imported ────────────────────────────────────────
jest.mock("@workspace/integrations-openai-ai-server", () => ({
  openai: { chat: { completions: { create: jest.fn() } }, audio: { transcriptions: { create: jest.fn() } } },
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

// ── Imports ───────────────────────────────────────────────────────────────────
import { contactMessagesTable, db, screenViewLogTable, usersTable } from "@workspace/db";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import supertest from "supertest";

import app from "../src/app";
import { contactLimiter, screenViewLimiter } from "../src/lib/rateLimiter";
import { deriveRotatingVisitorHash } from "../src/lib/screenViewPrivacy";
import { ADMIN_TEST_USER_ID } from "./helpers/adminAuth";
import { cleanupTestUser, seedTestUser } from "./helpers/testDb";
import { setTestEnv } from "./helpers/testEnv";

const TEST_INSTANCE = `${process.pid}-${process.env.JEST_WORKER_ID ?? "single"}`;
const NON_ADMIN_USER = `jest-trackcontact-user-${TEST_INSTANCE}`;
const SUBJECT_PREFIX = "JEST-CONTACT-";
const SCREEN_TEST_IP = `2001:db8:${((process.pid >>> 16) & 0xffff).toString(16)}:${(
  process.pid & 0xffff
).toString(16)}::1`;
let screenTestVisitorHash: string | null = null;
let restoreTestEnv: (() => void) | undefined;

const seededContactMessageIds = new Set<number>();
const seededScreenViewIds = new Set<number>();

function trackContactMessage(id: unknown): asserts id is number {
  if (typeof id !== "number") throw new Error("Expected contact message id");
  seededContactMessageIds.add(id);
}

async function cleanupTrackContactFixtures(): Promise<void> {
  await cleanupTestUser(NON_ADMIN_USER);

  const contactMessageIds = [...seededContactMessageIds];
  if (contactMessageIds.length > 0) {
    await db.delete(contactMessagesTable).where(inArray(contactMessagesTable.id, contactMessageIds));
  }

  const screenViewIds = [...seededScreenViewIds];
  if (screenViewIds.length > 0) {
    await db.delete(screenViewLogTable).where(inArray(screenViewLogTable.id, screenViewIds));
  }
}

/** Wait for the request-scoped query to observe persistence, not a truthy array. */
async function waitForScreenViewRows<T>(
  fn: () => Promise<T[]>,
  timeoutMs = 3000,
  wait: (delayMs: number) => Promise<void> = (delayMs) =>
    new Promise((resolve) => setTimeout(resolve, delayMs)),
): Promise<T[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await fn();
    if (result.length > 0) return result;
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for this request's persisted Search screen view (last observation: 0 rows)`,
      );
    }
    await wait(Math.min(100, remainingMs));
  }
}

beforeAll(async () => {
  restoreTestEnv = setTestEnv({
    ADMIN_CLERK_USER_ID: ADMIN_TEST_USER_ID,
    TEST_DEFAULT_AUTH_USER: ADMIN_TEST_USER_ID,
    VISITOR_PRIVACY_SECRET: "jest-track-contact-privacy-secret",
  });
  screenTestVisitorHash = deriveRotatingVisitorHash(SCREEN_TEST_IP);
  await seedTestUser({ clerkUserId: NON_ADMIN_USER, status: "approved", role: "user" });
});

afterAll(async () => {
  await cleanupTrackContactFixtures();
  restoreTestEnv?.();
}, 15_000);

beforeEach(async () => {
  await screenViewLimiter.reset();
  await contactLimiter.reset();
});

afterEach(() => {
  // clearAllMocks resets call history on jest.fn() instances (restoreAllMocks
  // only reverts jest.spyOn() spies, leaving jest.fn() call counts intact).
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/track/screen-view
// ─────────────────────────────────────────────────────────────────────────────

describe("screen-view persistence polling", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("retries an empty observation and returns the later matching rows", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    const matchingRows = [{ id: 123, screenName: "Search" }];
    const pendingPollTimers = new Set<ReturnType<typeof setTimeout>>();
    const wait = jest.fn(
      (delayMs: number) =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            pendingPollTimers.delete(timer);
            resolve();
          }, delayMs);
          pendingPollTimers.add(timer);
        }),
    );
    const observe = jest.fn<Promise<typeof matchingRows>, []>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(matchingRows);

    const pending = waitForScreenViewRows(observe, 3000, wait);
    expect(observe).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(100);

    await expect(pending).resolves.toBe(matchingRows);
    expect(observe).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(pendingPollTimers.size).toBe(0);
  });

  it("rejects missing persistence at the finite deadline with a meaningful failure", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    const observe = jest.fn<Promise<unknown[]>, []>().mockResolvedValue([]);
    const start = Date.now();
    const pending = waitForScreenViewRows(observe, 250);
    const rejection = expect(pending).rejects.toThrow(
      "Timed out after 250ms waiting for this request's persisted Search screen view (last observation: 0 rows)",
    );

    await jest.advanceTimersByTimeAsync(250);
    await rejection;
    expect(Date.now() - start).toBe(250);
    expect(observe).toHaveBeenCalledTimes(4);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("POST /api/track/screen-view", () => {
  it("returns 204 and logs a valid screen view with a rotating keyed visitor id", async () => {
    if (!screenTestVisitorHash) throw new Error("Screen-view test requires keyed visitor material");
    const expectedVisitorHash = screenTestVisitorHash;
    const [latestScreenView] = await db
      .select({ id: screenViewLogTable.id })
      .from(screenViewLogTable)
      .orderBy(desc(screenViewLogTable.id))
      .limit(1);
    const previousMaxId = latestScreenView?.id ?? 0;

    await supertest(app)
      .post("/api/track/screen-view")
      .send({ version: 1, event: "screen_view", screen: "Search" })
      .set("X-Forwarded-For", SCREEN_TEST_IP)
      .expect(204);

    // Insert is fire-and-forget via setImmediate — poll until visible
    const rows = await waitForScreenViewRows(async () => {
      const found = await db
        .select()
        .from(screenViewLogTable)
        .where(
          and(
            eq(screenViewLogTable.screenName, "Search"),
            eq(screenViewLogTable.visitorHash, expectedVisitorHash),
            gt(screenViewLogTable.id, previousMaxId),
          ),
        );
      return found;
    });

    expect(rows.length).toBeGreaterThan(0);
    seededScreenViewIds.add(rows[0]!.id);
    expect(rows[0]!.screenName).toBe("Search");
    expect(rows[0]!.id).toBeGreaterThan(previousMaxId);
    expect(rows[0]!.visitorHash).toBe(expectedVisitorHash);
    expect(rows[0]!.visitorHash).toMatch(/^[0-9a-f]{64}$/);
    // Raw IP must never be stored
    expect(rows[0]!.visitorHash).not.toContain(".");
  });

  it("rejects missing, unknown, oversized, and client-identified events", async () => {
    await supertest(app).post("/api/track/screen-view").send({}).expect(400);
    await supertest(app)
      .post("/api/track/screen-view")
      .send({ version: 1, event: "screen_view", screen: "Unknown Screen" })
      .expect(400);
    await supertest(app)
      .post("/api/track/screen-view")
      .send({ version: 1, event: "screen_view", screen: "Search", visitorId: "client-id" })
      .expect(400);
    await supertest(app)
      .post("/api/track/screen-view")
      .send({ version: 2, event: "screen_view", screen: "Search" })
      .expect(400);
  });

  it("returns 429 when the rate limiter rejects the request", async () => {
    jest
      .spyOn(screenViewLimiter, "check")
      .mockResolvedValueOnce({ allowed: false, retryAfterMs: 9000 });

    const res = await supertest(app)
      .post("/api/track/screen-view")
      .send({ screen: "JEST-SCREEN-limited" })
      .expect(429);

    expect(res.body.error).toMatch(/too many/i);
    expect(res.body.retryAfterMs).toBe(9000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// /api/contact
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /api/contact", () => {
  it("returns 400 for a missing body without creating a message", async () => {
    const insertSpy = jest.spyOn(db, "insert");

    const response = await supertest(app)
      .post("/api/contact")
      .set("Authorization", `Bearer ${NON_ADMIN_USER}`)
      .expect(400);

    expect(response.body).toHaveProperty("error");
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("creates a message and returns 201 with its id", async () => {
    const subject = `${SUBJECT_PREFIX}submit-${Date.now()}`;

    const res = await supertest(app)
      .post("/api/contact")
      .send({ subject, body: "Test message body", senderToken: "jest-sender" })
      .expect(201);

    trackContactMessage(res.body.id);

    const [row] = await db
      .select()
      .from(contactMessagesTable)
      .where(eq(contactMessagesTable.id, res.body.id));
    expect(row).toBeDefined();
    expect(row!.subject).toBe(subject);
    expect(row!.body).toBe("Test message body");
    expect(row!.senderToken).toBe("jest-sender");
    expect(row!.readAt).toBeNull();
  });

  it("defaults senderToken to 'anonymous' when omitted", async () => {
    const subject = `${SUBJECT_PREFIX}anon-${Date.now()}`;

    const res = await supertest(app)
      .post("/api/contact")
      .send({ subject, body: "Anon body" })
      .expect(201);

    trackContactMessage(res.body.id);
    const [row] = await db
      .select()
      .from(contactMessagesTable)
      .where(eq(contactMessagesTable.id, res.body.id));
    expect(row!.senderToken).toBe("anonymous");
  });

  it("returns 400 when subject is missing", async () => {
    const res = await supertest(app)
      .post("/api/contact")
      .send({ body: "no subject" })
      .expect(400);
    expect(res.body.error).toMatch(/subject/i);
  });

  it("returns 400 when body is missing", async () => {
    const res = await supertest(app)
      .post("/api/contact")
      .send({ subject: `${SUBJECT_PREFIX}nobody` })
      .expect(400);
    expect(res.body.error).toMatch(/body/i);
  });

  it("returns 429 when the rate limiter rejects the request", async () => {
    jest
      .spyOn(contactLimiter, "check")
      .mockResolvedValueOnce({ allowed: false, retryAfterMs: 7000 });

    const res = await supertest(app)
      .post("/api/contact")
      .send({ subject: `${SUBJECT_PREFIX}limited`, body: "x" })
      .expect(429);

    expect(res.body.retryAfterMs).toBe(7000);
  });
});

describe("GET /api/contact (admin only)", () => {
  it("returns 403 for an approved non-admin user", async () => {
    const res = await supertest(app)
      .get("/api/contact")
      .set("Authorization", `Bearer ${NON_ADMIN_USER}`)
      .expect(403);
    expect(res.body).toHaveProperty("error");
  });

  it("returns all messages newest-first for an admin", async () => {
    const older = `${SUBJECT_PREFIX}older-${Date.now()}`;
    const newer = `${SUBJECT_PREFIX}newer-${Date.now()}`;
    const r1 = await supertest(app).post("/api/contact").send({ subject: older, body: "b1" }).expect(201);
    trackContactMessage(r1.body.id);
    // Ensure distinct createdAt ordering
    await new Promise((r) => setTimeout(r, 20));
    const r2 = await supertest(app).post("/api/contact").send({ subject: newer, body: "b2" }).expect(201);
    trackContactMessage(r2.body.id);

    const res = await supertest(app)
      .get("/api/contact")
      .set("Authorization", `Bearer ${ADMIN_TEST_USER_ID}`)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    const ids = res.body.map((m: { id: number }) => m.id);
    expect(ids).toContain(r1.body.id);
    expect(ids).toContain(r2.body.id);
    // Newest first
    expect(ids.indexOf(r2.body.id)).toBeLessThan(ids.indexOf(r1.body.id));
  });
});

describe("PATCH /api/contact/:id/read (admin only)", () => {
  it("marks a message read and returns its id", async () => {
    const subject = `${SUBJECT_PREFIX}read-${Date.now()}`;
    const created = await supertest(app)
      .post("/api/contact")
      .send({ subject, body: "to be read" })
      .expect(201);
    trackContactMessage(created.body.id);

    const res = await supertest(app)
      .patch(`/api/contact/${created.body.id}/read`)
      .set("Authorization", `Bearer ${ADMIN_TEST_USER_ID}`)
      .expect(200);

    expect(res.body.id).toBe(created.body.id);

    const [row] = await db
      .select()
      .from(contactMessagesTable)
      .where(eq(contactMessagesTable.id, created.body.id));
    expect(row!.readAt).not.toBeNull();
  });

  it("returns 400 for a non-numeric id", async () => {
    const res = await supertest(app)
      .patch("/api/contact/not-a-number/read")
      .set("Authorization", `Bearer ${ADMIN_TEST_USER_ID}`)
      .expect(400);
    expect(res.body.error).toMatch(/invalid/i);
  });

  it("returns 404 for a nonexistent message id", async () => {
    const res = await supertest(app)
      .patch("/api/contact/999999999/read")
      .set("Authorization", `Bearer ${ADMIN_TEST_USER_ID}`)
      .expect(404);
    expect(res.body.error).toMatch(/not found/i);
  });

  it("returns 403 for a non-admin user", async () => {
    await supertest(app)
      .patch("/api/contact/1/read")
      .set("Authorization", `Bearer ${NON_ADMIN_USER}`)
      .expect(403);
  });
});

describe("contact tracking fixture cleanup", () => {
  it("does not remove same-prefix rows owned by another suite", async () => {
    const otherSuiteUser = `jest-trackcontact-other-suite-${TEST_INSTANCE}`;
    const otherSuiteSubject = `${SUBJECT_PREFIX}other-suite-${TEST_INSTANCE}`;
    const otherSuiteScreen = "Search";
    const otherSuiteVisitorHash = "f".repeat(64);

    await seedTestUser({ clerkUserId: otherSuiteUser, status: "approved", role: "user" });
    const [otherMessage] = await db
      .insert(contactMessagesTable)
      .values({ senderToken: "other-suite", subject: otherSuiteSubject, body: "keep me" })
      .returning({ id: contactMessagesTable.id });
    const [otherScreenView] = await db
      .insert(screenViewLogTable)
      .values({ screenName: otherSuiteScreen, visitorHash: otherSuiteVisitorHash })
      .returning({ id: screenViewLogTable.id });

    try {
      await cleanupTrackContactFixtures();

      const [remainingUser] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, otherSuiteUser));
      const [remainingMessage] = await db
        .select()
        .from(contactMessagesTable)
        .where(eq(contactMessagesTable.id, otherMessage!.id));
      const [remainingScreenView] = await db
        .select()
        .from(screenViewLogTable)
        .where(eq(screenViewLogTable.id, otherScreenView!.id));

      expect(remainingUser?.clerkUserId).toBe(otherSuiteUser);
      expect(remainingMessage?.subject).toBe(otherSuiteSubject);
      expect(remainingScreenView?.screenName).toBe(otherSuiteScreen);
      expect(remainingScreenView?.visitorHash).toBe(otherSuiteVisitorHash);
    } finally {
      await cleanupTestUser(otherSuiteUser);
      await db.delete(contactMessagesTable).where(eq(contactMessagesTable.id, otherMessage!.id));
      await db.delete(screenViewLogTable).where(eq(screenViewLogTable.id, otherScreenView!.id));
    }
  });
});
