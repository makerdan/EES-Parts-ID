/**
 * Integration tests for the reference routes:
 *  - POST /api/reference/ask (SSE streaming and JSON mode)
 *  - GET  /api/reference/ask-log (admin-only recent Q&A log)
 *  - GET  /api/reference/quick-lookups
 *  - GET  /api/reference/quick-lookups/:label
 *  - POST /api/reference/quick-lookups/:label (AI fallback + DB write-back)
 *
 * The reference route answers questions via Gemini-2.5-Flash
 * (@workspace/integrations-gemini-ai → ai.models.generateContent), so that
 * call is mocked here — no live API key or network access is needed.
 *
 * The answer cache (answerCache) is mocked so the /ask tests are deterministic
 * and never touch the reference_answer_cache table. The quick-lookup tests use
 * the real test DB (quick_lookup_cache table must exist).
 */

// ── Mocks — must be declared before any imports so Jest can hoist them ─────────

const mockGenerateContent = jest.fn();
const mockGetCachedAnswer = jest.fn<Promise<string | null>, [string]>();
const mockSetCachedAnswer = jest.fn<Promise<void>, [string, string, string, (boolean | undefined)?]>();

jest.mock("@workspace/integrations-gemini-ai", () => {
  const mockAi = { models: { generateContent: mockGenerateContent } };
  return {
    ai: mockAi,
    getAiClient: () => mockAi,
    generateImage: jest.fn(),
    batchProcess: jest.fn(),
    batchProcessWithSSE: jest.fn(),
    isRateLimitError: jest.fn(() => false),
  };
});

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

jest.mock("../src/lib/answerCache", () => ({
  normalizeQuestion: (q: string): string => q.toLowerCase().trim().replace(/\s+/g, " "),
  hashQuestion: (normalized: string): string => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("crypto").createHash("sha256").update(normalized).digest("hex");
  },
  getCachedAnswer: mockGetCachedAnswer,
  setCachedAnswer: mockSetCachedAnswer,
  invalidateReferenceAnswerCache: jest.fn(),
}));

const _origLogLevel = process.env.LOG_LEVEL;
process.env.LOG_LEVEL = "silent";
const _origReferenceGeminiTimeout = process.env.REFERENCE_GEMINI_TIMEOUT_MS;
process.env.REFERENCE_GEMINI_TIMEOUT_MS = "50";

afterAll(() => {
  if (_origLogLevel === undefined) delete process.env.LOG_LEVEL;
  else process.env.LOG_LEVEL = _origLogLevel;
  if (_origReferenceGeminiTimeout === undefined) {
    delete process.env.REFERENCE_GEMINI_TIMEOUT_MS;
  } else {
    process.env.REFERENCE_GEMINI_TIMEOUT_MS = _origReferenceGeminiTimeout;
  }
});

import supertest from "supertest";
import * as http from "node:http";
import app from "../src/app";
import { db } from "@workspace/db";
import { quickLookupCacheTable } from "@workspace/db";
import { referenceLogTable } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  cleanupTestUser,
  trackTestUser,
  workerQualifiedUserId,
} from "./helpers/testDb";
import { setTestEnv } from "./helpers/testEnv";
import { referenceAdminTestUserIdForWorker } from "../src/lib/adminTestUserCleanup";

const TEST_LABEL = workerQualifiedUserId("JEST-REF-TEST-LABEL");
const ASK_LOG_QUESTION = workerQualifiedUserId("JEST-REF-ASK-LOG-QUESTION");
const ASK_LOG_PAGINATION_NAMESPACE = workerQualifiedUserId(
  "JEST-REF-ASK-LOG-PAGINATION",
);
const MALFORMED_ASK_LOG_QUESTION = workerQualifiedUserId("JEST-REF-MALFORMED-QUESTION");
const SEARCH_BENCHMARK_PREFIX = workerQualifiedUserId("JEST-REF-SEARCH-BENCHMARK");
const SEARCH_BENCHMARK_QUESTION_TERM = "JEST-QUESTION-TARGET";
const SEARCH_BENCHMARK_ANSWER_TERM = "JEST-ANSWER-TARGET";
const SEARCH_BENCHMARK_ROW_COUNT = 10_000;
const SEARCH_LATENCY_TARGET_MS = 1_000;
const UNKNOWN_USER = workerQualifiedUserId("jest-reference-ask-log-unknown-user");
const NON_ADMIN_ASK_LOG_USER = workerQualifiedUserId(
  "jest-reference-ask-log-nonadmin",
);
const REFERENCE_ADMIN_USER = referenceAdminTestUserIdForWorker();
let restoreTestEnv: (() => void) | undefined;

const ADMIN_ONLY_REFERENCE_ENDPOINTS = [
  {
    name: "GET /api/reference/ask-log",
    request: () => supertest(app).get("/api/reference/ask-log"),
  },
  {
    name: "POST /api/reference/quick-lookups/:label",
    request: () =>
      supertest(app)
        .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
        .send({ question: "What is this?" }),
  },
  {
    name: "GET /api/reference/help/admin",
    request: () => supertest(app).get("/api/reference/help/admin"),
  },
] as const;

/**
 * Reconstruct the full answer text from an SSE response body by concatenating
 * every `data: {"content":"…"}` frame in order.
 */
function reconstructSseContent(body: string): string {
  const matches = [...body.matchAll(/data: (\{"content":.*?\})\n\n/g)];
  return matches
    .map((m) => (JSON.parse(m[1]!) as { content: string }).content)
    .join("");
}

async function ensureQuickLookupTable() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS quick_lookup_cache (
      label TEXT PRIMARY KEY,
      answer TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function cleanupTestLabel() {
  try {
    await db.delete(quickLookupCacheTable).where(eq(quickLookupCacheTable.label, TEST_LABEL));
  } catch {
    // Table may not exist yet — ignore
  }
}

beforeAll(async () => {
  // The auth middleware creates this row as a side effect of the first
  // authenticated request. Track it before that request so teardown removes
  // only this invocation's identity and restores any pre-existing row.
  await trackTestUser(REFERENCE_ADMIN_USER);
  restoreTestEnv = setTestEnv({
    ADMIN_CLERK_USER_ID: REFERENCE_ADMIN_USER,
    TEST_DEFAULT_AUTH_USER: REFERENCE_ADMIN_USER,
  });
  await db
    .insert(usersTable)
    .values({
      clerkUserId: NON_ADMIN_ASK_LOG_USER,
      email: `${NON_ADMIN_ASK_LOG_USER}@test.example`,
      status: "approved",
      role: "user",
    })
    .onConflictDoUpdate({
      target: usersTable.clerkUserId,
      set: { status: "approved", role: "user" },
    });
  await ensureQuickLookupTable();
  await cleanupTestLabel();
});

afterAll(async () => {
  restoreTestEnv?.();
  await cleanupTestLabel();
  await cleanupTestUser(REFERENCE_ADMIN_USER);
  await db
    .delete(usersTable)
    .where(eq(usersTable.clerkUserId, NON_ADMIN_ASK_LOG_USER));
});

beforeEach(() => {
  jest.clearAllMocks();
  // Cache miss by default so the AI path runs; individual tests override.
  mockGetCachedAnswer.mockResolvedValue(null);
  mockSetCachedAnswer.mockResolvedValue(undefined);
});

// ── POST /api/reference/ask ────────────────────────────────────────────────────

describe("POST /api/reference/ask", () => {
  it("returns 400 with JSON when question is missing", async () => {
    const res = await supertest(app)
      .post("/api/reference/ask")
      .send({})
      .expect(400);
    expect(res.body).toHaveProperty("error");
  });

  it.each([
    ["a number", 42],
    ["an object", { text: "what is THWN-2?" }],
  ])("returns 400 when question is %s", async (_description, question) => {
    const res = await supertest(app)
      .post("/api/reference/ask?stream=false")
      .send({ question })
      .expect(400);

    expect(res.body).toHaveProperty("error");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("error before headers: returns 500 JSON, never starts a stream", async () => {
    // getCachedAnswer runs before any SSE frame is written; a failure here
    // must surface as a clean 500 JSON response, not a partial stream.
    mockGetCachedAnswer.mockRejectedValueOnce(new Error("cache lookup blew up"));

    const res = await supertest(app)
      .post("/api/reference/ask")
      .send({ question: "what is THWN-2?" })
      .expect(500);

    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toHaveProperty("error");
    expect(JSON.stringify(res.body)).not.toMatch(/cache lookup blew up/);
  });

  it("error after headers: emits a terminal event:error SSE frame", async () => {
    // Cache miss → headers flush → Gemini call fails mid-request, so the error
    // arrives after the SSE headers have been sent.
    mockGenerateContent.mockRejectedValueOnce(new Error("upstream gemini broke"));

    const res = await supertest(app)
      .post("/api/reference/ask")
      .send({ question: "what is THWN-2?" })
      .expect(200);

    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    const body = res.text;
    expect(body).toContain("event: error");
    expect(body).toMatch(/data: \{"error":"[^"]+"\}/);
    expect(body).not.toMatch(/upstream gemini broke/);
  });

  it("happy path: streams content frames followed by done", async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: "**THWN-2** is a wire type." });

    const res = await supertest(app)
      .post("/api/reference/ask")
      .send({ question: "what is THWN-2?" })
      .expect(200);

    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    expect(reconstructSseContent(res.text)).toBe("**THWN-2** is a wire type.");
    expect(res.text).toContain('data: {"done":true}');
    expect(res.text).not.toContain("event: error");
  });

  it("JSON mode (?stream=false): returns { answer } as a single JSON object", async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: "**THWN-2** is a wire type." });

    const res = await supertest(app)
      .post("/api/reference/ask?stream=false")
      .send({ question: "what is THWN-2?" })
      .expect(200);

    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toEqual({ answer: "**THWN-2** is a wire type." });
  });

  it("JSON mode (Accept: application/json): returns { answer } as a single JSON object", async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: "Answer text." });

    const res = await supertest(app)
      .post("/api/reference/ask")
      .set("Accept", "application/json")
      .send({ question: "what is AWG?" })
      .expect(200);

    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toEqual({ answer: "Answer text." });
  });

  it(
    "returns a bounded 504 and aborts a provider call that never settles",
    async () => {
      let providerSignal: AbortSignal | undefined;
      let settleProvider: ((value: { text: string }) => void) | undefined;
      mockGenerateContent.mockImplementationOnce(
        (request: { config: { abortSignal: AbortSignal } }) => {
          providerSignal = request.config.abortSignal;
          return new Promise<{ text: string }>((resolve) => {
            settleProvider = resolve;
          });
        },
      );

      const response = await supertest(app)
        .post("/api/reference/ask?stream=false")
        .send({ question: "what is THWN-2?" })
        .expect(504);

      expect(response.body).toHaveProperty("error");
      expect(providerSignal?.aborted).toBe(true);

      // A transport that ignores abort may settle later. Its answer must not
      // write to the cache after the request has already timed out.
      settleProvider?.({ text: "late answer" });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(mockSetCachedAnswer).not.toHaveBeenCalled();
    },
    10_000,
  );

  it(
    "aborts a stalled SSE provider when the client disconnects and ignores late completion",
    async () => {
      let providerSignal: AbortSignal | undefined;
      let settleProvider: ((value: { text: string }) => void) | undefined;
      let markProviderStarted!: () => void;
      const providerStarted = new Promise<void>((resolve) => {
        markProviderStarted = resolve;
      });
      mockGenerateContent.mockImplementationOnce(
        (request: { config: { abortSignal: AbortSignal } }) => {
          providerSignal = request.config.abortSignal;
          markProviderStarted();
          return new Promise<{ text: string }>((resolve) => {
            settleProvider = resolve;
          });
        },
      );

      const server = app.listen(0, "127.0.0.1");
      try {
        await new Promise<void>((resolve, reject) => {
          server.once("listening", resolve);
          server.once("error", reject);
        });
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Could not determine test server port");
        }

        const clientRequest = http.request({
          host: "127.0.0.1",
          port: address.port,
          path: "/api/reference/ask",
          method: "POST",
          headers: { "content-type": "application/json" },
        });
        clientRequest.on("error", () => {
          // Destroying the client request is the disconnect being tested.
        });
        clientRequest.end(JSON.stringify({ question: "what is THWN-2?" }));
        await providerStarted;

        clientRequest.destroy();
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error("Provider signal was not aborted after disconnect")),
            2_000,
          );
          if (providerSignal?.aborted) {
            clearTimeout(timer);
            resolve();
            return;
          }
          providerSignal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });

        settleProvider?.({ text: "late answer" });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(mockSetCachedAnswer).not.toHaveBeenCalled();
      } finally {
        if (server.listening) {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          });
        }
      }
    },
    10_000,
  );
});

// ── Admin-only knowledge scoping (POST /api/reference/ask) ─────────────────────

/** Read the systemInstruction sent to Gemini from the first generateContent call. */
function firstSystemInstruction(): string {
  const arg = mockGenerateContent.mock.calls[0]![0] as {
    config?: { systemInstruction?: string };
  };
  return arg.config?.systemInstruction ?? "";
}

describe("POST /api/reference/ask — admin knowledge scoping", () => {
  const NON_ADMIN_USER = workerQualifiedUserId("jest-reference-nonadmin-user");

  beforeAll(async () => {
    // Seed an approved, non-admin user so requests authenticated as this user
    // pass requireAppAuth but resolve role='user'.
    await db.execute(sql`
      INSERT INTO users (clerk_user_id, email, status, role)
      VALUES (${NON_ADMIN_USER}, ${`${NON_ADMIN_USER}@test.example`}, 'approved', 'user')
      ON CONFLICT (clerk_user_id)
      DO UPDATE SET status = 'approved', role = 'user'
    `);
  });

  afterAll(async () => {
    await db.execute(sql`DELETE FROM users WHERE clerk_user_id = ${NON_ADMIN_USER}`);
  });

  it("admin request: system prompt INCLUDES admin-only knowledge", async () => {
    // The scoped default auth user is this suite's bootstrap admin.
    mockGenerateContent.mockResolvedValueOnce({ text: "Answer." });

    await supertest(app)
      .post("/api/reference/ask?stream=false")
      .send({ question: "how do I import a CSV?" })
      .expect(200);

    const prompt = firstSystemInstruction();
    expect(prompt).toContain("Admin-only features");
    expect(prompt).toContain("CSV / spreadsheet import");
    expect(prompt).toContain("Catalog PDF upload");
    expect(prompt).toContain("AI enrichment");
    expect(prompt).toContain("Measure tab (admin only");
  });

  it("non-admin request: system prompt EXCLUDES admin-only knowledge", async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: "Answer." });

    await supertest(app)
      .post("/api/reference/ask?stream=false")
      .set("Authorization", `Bearer ${NON_ADMIN_USER}`)
      .send({ question: "how do I import a CSV?" })
      .expect(200);

    const prompt = firstSystemInstruction();
    // Shared, worker-facing knowledge is still present…
    expect(prompt).toContain("Search tab (everyone)");
    // …but nothing from the admin-only section leaks through.
    expect(prompt).not.toContain("Admin-only features");
    expect(prompt).not.toContain("CSV / spreadsheet import");
    expect(prompt).not.toContain("Catalog PDF upload");
    expect(prompt).not.toContain("AI enrichment");
    expect(prompt).not.toContain("Measure tab (admin only");
    expect(prompt).not.toContain("SQL console");
  });
});

// ── GET /api/reference/ask-log — admin-only recent Q&A log ────────────────────

describe("GET /api/reference/ask-log", () => {
  beforeAll(async () => {
    await db
      .insert(referenceLogTable)
      .values([
        {
          question: ASK_LOG_QUESTION,
          answer: "Jest reference answer",
          matchedItemCount: 1,
        },
      ]);
  });

  afterAll(async () => {
    for (const question of [ASK_LOG_QUESTION, MALFORMED_ASK_LOG_QUESTION]) {
      await db.delete(referenceLogTable).where(eq(referenceLogTable.question, question));
    }
    await db
      .delete(usersTable)
      .where(eq(usersTable.clerkUserId, UNKNOWN_USER));
  });

  it("rejects requests without an authenticated session", async () => {
    const restoreAuth = setTestEnv({ TEST_DEFAULT_AUTH_USER: undefined });

    try {
      const res = await supertest(app).get("/api/reference/ask-log").expect(401);
      expect(res.body).toEqual({ error: "Authentication required" });
    } finally {
      restoreAuth();
    }
  });

  it("rejects an unknown identity without returning log rows", async () => {
    const unknownRes = await supertest(app)
      .get("/api/reference/ask-log")
      .set("Authorization", `Bearer ${UNKNOWN_USER}`)
      .expect(403);

    expect(unknownRes.body).not.toHaveProperty("rows");
    expect(unknownRes.body).not.toHaveProperty(ASK_LOG_QUESTION);
  });

  it("rejects an approved non-admin without returning log rows", async () => {
    const nonAdminRes = await supertest(app)
      .get("/api/reference/ask-log")
      .set("Authorization", `Bearer ${NON_ADMIN_ASK_LOG_USER}`)
      .expect(403);

    expect(nonAdminRes.body).toEqual({ error: "Admin access required" });
  });

  it("returns recent log rows to an authorized administrator", async () => {
    const res = await supertest(app)
      .get("/api/reference/ask-log")
      .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
      .expect(200);

    expect(res.body).toEqual(
      expect.objectContaining({
        page: 1,
        limit: 100,
        total: expect.any(Number),
        hasMore: expect.any(Boolean),
        rows: expect.arrayContaining([
        expect.objectContaining({
          question: ASK_LOG_QUESTION,
          answer: "Jest reference answer",
          matchedItemCount: 1,
        }),
        ]),
      }),
    );
  });

  it("searches on the server and paginates beyond the default latest window", async () => {
    const singletonQuestion = `${ASK_LOG_PAGINATION_NAMESPACE}-SECOND-QUESTION`;
    const secondPageQuestion = `${ASK_LOG_PAGINATION_NAMESPACE}-PAGE-02`;
    const thirdPageQuestion = `${ASK_LOG_PAGINATION_NAMESPACE}-PAGE-03`;
    const unrelatedQuestion = "Retained unrelated SECOND-QUESTION history";
    const fixtureRows = [
      {
        question: singletonQuestion,
        answer: `${ASK_LOG_PAGINATION_NAMESPACE} singleton answer`,
        matchedItemCount: 1,
      },
      {
        question: secondPageQuestion,
        answer: `${ASK_LOG_PAGINATION_NAMESPACE} second page answer`,
        matchedItemCount: 2,
      },
      {
        question: thirdPageQuestion,
        answer: `${ASK_LOG_PAGINATION_NAMESPACE} third page answer`,
        matchedItemCount: 3,
      },
      {
        question: unrelatedQuestion,
        answer: "Separately owned contamination fixture",
        matchedItemCount: 4,
      },
    ].map((row) => ({
      ...row,
      // Equal timestamps make the route's id tie-breaker determine page order.
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
    }));
    let ownedFixtureIds: number[] = [];

    try {
      const insertedRows = await db
        .insert(referenceLogTable)
        .values(fixtureRows)
        .returning({
          id: referenceLogTable.id,
          question: referenceLogTable.question,
        });
      ownedFixtureIds = insertedRows.map((row) => row.id);
      expect(insertedRows).toHaveLength(fixtureRows.length);

      const fixtureIdByQuestion = new Map(
        insertedRows.map((row) => [row.question, row.id]),
      );
      const singletonId = fixtureIdByQuestion.get(singletonQuestion);
      const unrelatedId = fixtureIdByQuestion.get(unrelatedQuestion);
      const expectedPageIds = [
        fixtureIdByQuestion.get(singletonQuestion),
        fixtureIdByQuestion.get(secondPageQuestion),
        fixtureIdByQuestion.get(thirdPageQuestion),
      ];
      expect(singletonId).toBeDefined();
      expect(unrelatedId).toBeDefined();
      expect(expectedPageIds.every((id) => id !== undefined)).toBe(true);
      const orderedPageIds = expectedPageIds
        .filter((id): id is number => id !== undefined)
        .sort((left, right) => right - left);

      const searchRes = await supertest(app)
        .get(
          `/api/reference/ask-log?search=${encodeURIComponent(singletonQuestion)}&limit=1&page=1`,
        )
        .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
        .expect(200);

      expect(searchRes.body).toEqual(
        expect.objectContaining({
          rows: [
            expect.objectContaining({
              id: singletonId,
              question: singletonQuestion,
              answer: `${ASK_LOG_PAGINATION_NAMESPACE} singleton answer`,
            }),
          ],
          page: 1,
          limit: 1,
          total: 1,
          hasMore: false,
        }),
      );

      for (const [index, expectedId] of orderedPageIds.entries()) {
        const page = index + 1;
        const pageRes = await supertest(app)
          .get(
            `/api/reference/ask-log?search=${encodeURIComponent(ASK_LOG_PAGINATION_NAMESPACE)}&limit=1&page=${page}`,
          )
          .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
          .expect(200);

        expect(pageRes.body).toEqual(
          expect.objectContaining({
            rows: [expect.objectContaining({ id: expectedId })],
            page,
            limit: 1,
            total: orderedPageIds.length,
            hasMore: page < orderedPageIds.length,
          }),
        );
      }

      const exhaustedPage = await supertest(app)
        .get(
          `/api/reference/ask-log?search=${encodeURIComponent(ASK_LOG_PAGINATION_NAMESPACE)}&limit=1&page=${orderedPageIds.length + 1}`,
        )
        .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
        .expect(200);
      expect(exhaustedPage.body).toEqual(
        expect.objectContaining({
          rows: [],
          page: orderedPageIds.length + 1,
          limit: 1,
          total: orderedPageIds.length,
          hasMore: false,
        }),
      );

      const [unrelatedFixture] = await db
        .select({ id: referenceLogTable.id })
        .from(referenceLogTable)
        .where(eq(referenceLogTable.id, unrelatedId!))
        .limit(1);
      expect(unrelatedFixture?.id).toBe(unrelatedId);
    } finally {
      if (ownedFixtureIds.length > 0) {
        await db
          .delete(referenceLogTable)
          .where(inArray(referenceLogTable.id, ownedFixtureIds));
      }
    }
  });

  it("keeps question and answer searches responsive across representative retained history", async () => {
    const benchmarkRows = Array.from({ length: SEARCH_BENCHMARK_ROW_COUNT }, (_, index) => ({
      question:
        index === 4_321
          ? `${SEARCH_BENCHMARK_PREFIX}-${index} ${SEARCH_BENCHMARK_QUESTION_TERM}`
          : `${SEARCH_BENCHMARK_PREFIX}-${index} question`,
      answer:
        index === 7_654
          ? `${SEARCH_BENCHMARK_PREFIX}-${index} ${SEARCH_BENCHMARK_ANSWER_TERM}`
          : `${SEARCH_BENCHMARK_PREFIX}-${index} answer`,
      matchedItemCount: index % 4,
    }));

    // A crashed run can leave rows behind for this process/worker identity.
    // Remove only this benchmark's namespace before seeding so stale rows
    // cannot change selectivity estimates or the route response totals.
    await db.delete(referenceLogTable).where(
      or(
        ilike(referenceLogTable.question, `${SEARCH_BENCHMARK_PREFIX}-%`),
        ilike(referenceLogTable.answer, `${SEARCH_BENCHMARK_PREFIX}-%`),
      ),
    );
    const insertedRows = await db.insert(referenceLogTable).values(benchmarkRows).returning({ id: referenceLogTable.id });

    try {
      const questionStart = performance.now();
      const questionResponse = await supertest(app)
        .get(`/api/reference/ask-log?search=${SEARCH_BENCHMARK_QUESTION_TERM}&limit=1`)
        .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
        .expect(200);
      const questionElapsed = performance.now() - questionStart;

      const answerStart = performance.now();
      const answerResponse = await supertest(app)
        .get(`/api/reference/ask-log?search=${SEARCH_BENCHMARK_ANSWER_TERM}&limit=1`)
        .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
        .expect(200);
      const answerElapsed = performance.now() - answerStart;

      expect(questionResponse.body.total).toBe(1);
      expect(questionResponse.body.rows).toHaveLength(1);
      expect(questionResponse.body.rows[0].question).toContain(SEARCH_BENCHMARK_QUESTION_TERM);
      expect(answerResponse.body.total).toBe(1);
      expect(answerResponse.body.rows).toHaveLength(1);
      expect(answerResponse.body.rows[0].answer).toContain(SEARCH_BENCHMARK_ANSWER_TERM);
      expect(questionElapsed).toBeLessThan(SEARCH_LATENCY_TARGET_MS);
      expect(answerElapsed).toBeLessThan(SEARCH_LATENCY_TARGET_MS);

      const explainResults = await db.transaction(async (tx) => {
        // A small test database may prefer a sequential scan on cost alone.
        // Force the planner to use an index for each branch independently.
        // Checking the branches separately avoids a BitmapOr plan choosing
        // only one index based on unrelated table statistics.
        await tx.execute(sql`SET LOCAL enable_seqscan = off`);
        const questionPlan = await tx.execute(sql`
          EXPLAIN (FORMAT TEXT)
          SELECT ${referenceLogTable.id}
          FROM ${referenceLogTable}
          WHERE ${referenceLogTable.question} ILIKE ${`%${SEARCH_BENCHMARK_QUESTION_TERM}%`}
        `);
        const answerPlan = await tx.execute(sql`
          EXPLAIN (FORMAT TEXT)
          SELECT ${referenceLogTable.id}
          FROM ${referenceLogTable}
          WHERE ${referenceLogTable.answer} ILIKE ${`%${SEARCH_BENCHMARK_ANSWER_TERM}%`}
        `);
        return { questionPlan, answerPlan };
      });

      const questionPlanText = explainResults.questionPlan.rows
        .map((row) => String((row as Record<string, unknown>)["QUERY PLAN"] ?? ""))
        .join("\n");
      const answerPlanText = explainResults.answerPlan.rows
        .map((row) => String((row as Record<string, unknown>)["QUERY PLAN"] ?? ""))
        .join("\n");

      expect(questionPlanText).toMatch(
        /(?:Bitmap Index Scan on|Index Scan using)\s+reference_log_question_trgm_idx\b/,
      );
      expect(answerPlanText).toMatch(
        /(?:Bitmap Index Scan on|Index Scan using)\s+reference_log_answer_trgm_idx\b/,
      );
    } finally {
      await db.delete(referenceLogTable).where(
        inArray(
          referenceLogTable.id,
          insertedRows.map((row) => row.id),
        ),
      );
    }
  });

  it.each([
    "limit=101",
    "page=21",
    "page=not-a-number",
    `search=${"x".repeat(201)}`,
  ])("rejects an unbounded or invalid query: %s", async (query) => {
    await supertest(app)
      .get(`/api/reference/ask-log?${query}`)
      .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
      .expect(400);
  });

  it("returns a safe error instead of malformed row contents", async () => {
    await db.insert(referenceLogTable).values({
      question: MALFORMED_ASK_LOG_QUESTION,
      answer: "This answer must not reach the client",
      matchedItemCount: -1,
    });

    const res = await supertest(app)
      .get("/api/reference/ask-log")
      .set("Authorization", `Bearer ${REFERENCE_ADMIN_USER}`)
      .expect(500);

    expect(res.body).toEqual({ error: "AI log contains invalid data" });
    expect(JSON.stringify(res.body)).not.toContain(MALFORMED_ASK_LOG_QUESTION);
    expect(JSON.stringify(res.body)).not.toContain("This answer must not reach the client");
  });
});

// ── Admin-only reference endpoint authorization contract ─────────────────────

describe("Admin-only reference endpoints", () => {
  it.each(ADMIN_ONLY_REFERENCE_ENDPOINTS)(
    "$name rejects an anonymous request",
    async ({ request }) => {
      const restoreAuth = setTestEnv({ TEST_DEFAULT_AUTH_USER: undefined });

      try {
        const res = await request().expect(401);
        expect(res.body).toEqual({ error: "Authentication required" });
      } finally {
        restoreAuth();
      }
    },
  );

  it.each(ADMIN_ONLY_REFERENCE_ENDPOINTS)(
    "$name rejects an approved non-admin",
    async ({ request }) => {
      const res = await request()
        .set("Authorization", `Bearer ${NON_ADMIN_ASK_LOG_USER}`)
        .expect(403);

      expect(res.body).toEqual({ error: "Admin access required" });
    },
  );
});

// ── GET /api/reference/quick-lookups ──────────────────────────────────────────

describe("GET /api/reference/quick-lookups", () => {
  it("returns an array (may be empty)", async () => {
    const res = await supertest(app)
      .get("/api/reference/quick-lookups")
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
  });

  it("includes a row that was seeded", async () => {
    await db
      .insert(quickLookupCacheTable)
      .values({ label: TEST_LABEL, answer: "Test answer" })
      .onConflictDoUpdate({
        target: quickLookupCacheTable.label,
        set: { answer: "Test answer", updatedAt: new Date() },
      });

    const res = await supertest(app)
      .get("/api/reference/quick-lookups")
      .expect(200);

    const row = res.body.find((r: { label: string }) => r.label === TEST_LABEL);
    expect(row).toBeDefined();
    expect(row.answer).toBe("Test answer");
  });
});

// ── GET /api/reference/quick-lookups/:label ───────────────────────────────────

describe("GET /api/reference/quick-lookups/:label", () => {
  it("returns 404 for an unknown label", async () => {
    await supertest(app)
      .get("/api/reference/quick-lookups/JEST-NONEXISTENT-LABEL")
      .expect(404);
  });

  it("returns { answer } for an existing label", async () => {
    await db
      .insert(quickLookupCacheTable)
      .values({ label: TEST_LABEL, answer: "Stored answer" })
      .onConflictDoUpdate({
        target: quickLookupCacheTable.label,
        set: { answer: "Stored answer", updatedAt: new Date() },
      });

    const res = await supertest(app)
      .get(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .expect(200);

    expect(res.body).toEqual({ answer: "Stored answer" });
  });

  it("does NOT call the AI when the answer is already in the DB", async () => {
    await db
      .insert(quickLookupCacheTable)
      .values({ label: TEST_LABEL, answer: "Pre-seeded answer" })
      .onConflictDoUpdate({
        target: quickLookupCacheTable.label,
        set: { answer: "Pre-seeded answer", updatedAt: new Date() },
      });

    const res = await supertest(app)
      .get(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .expect(200);

    expect(res.body).toEqual({ answer: "Pre-seeded answer" });
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("DB miss falls through to AI (POST); subsequent GET returns from DB without another AI call", async () => {
    await cleanupTestLabel();

    mockGenerateContent.mockResolvedValueOnce({ text: "Fresh AI answer." });

    // Layer 3: POST triggers AI and writes the answer to DB
    await supertest(app)
      .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .send({ question: "What is this?" })
      .expect(200);

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);

    // Layer 2: subsequent GET reads from DB — AI must NOT be called again
    const res = await supertest(app)
      .get(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .expect(200);

    expect(res.body).toEqual({ answer: "Fresh AI answer." });
    expect(mockGenerateContent).toHaveBeenCalledTimes(1); // still exactly 1 — no second AI call
  });
});

// ── POST /api/reference/quick-lookups/:label ──────────────────────────────────

describe("POST /api/reference/quick-lookups/:label", () => {
  it("returns 400 for a missing body without calling AI or writing the cache", async () => {
    await cleanupTestLabel();

    const response = await supertest(app)
      .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .expect(400);

    expect(response.body).toHaveProperty("error");
    expect(mockGenerateContent).not.toHaveBeenCalled();
    const rows = await db
      .select()
      .from(quickLookupCacheTable)
      .where(eq(quickLookupCacheTable.label, TEST_LABEL));
    expect(rows).toHaveLength(0);
  });

  it("returns 400 when question is missing", async () => {
    const res = await supertest(app)
      .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .send({})
      .expect(400);
    expect(res.body).toHaveProperty("error");
  });

  it.each([
    ["a number", 42],
    ["an object", { text: "What is this?" }],
  ])("returns 400 when question is %s", async (_description, question) => {
    const res = await supertest(app)
      .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .send({ question })
      .expect(400);

    expect(res.body).toHaveProperty("error");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("calls AI, returns answer, and writes to DB cache", async () => {
    await cleanupTestLabel();

    mockGenerateContent.mockResolvedValueOnce({ text: "AI generated answer." });

    const res = await supertest(app)
      .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .send({ question: "What is this?" })
      .expect(200);

    expect(res.body).toEqual({ answer: "AI generated answer." });

    // Verify it was written to the DB
    const rows = await db
      .select()
      .from(quickLookupCacheTable)
      .where(eq(quickLookupCacheTable.label, TEST_LABEL));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.answer).toBe("AI generated answer.");
  });

  it("upserts on second call (overwrites existing cache)", async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: "Updated answer." });

    const res = await supertest(app)
      .post(`/api/reference/quick-lookups/${TEST_LABEL}`)
      .send({ question: "What is this?" })
      .expect(200);

    expect(res.body).toEqual({ answer: "Updated answer." });

    const rows = await db
      .select()
      .from(quickLookupCacheTable)
      .where(eq(quickLookupCacheTable.label, TEST_LABEL));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.answer).toBe("Updated answer.");
  });
});
