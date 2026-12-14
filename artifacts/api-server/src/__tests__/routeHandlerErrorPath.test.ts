/**
 * Tests that an unhandled error thrown inside a *route handler* (not just auth
 * middleware) reaches the global Express error handler in app.ts and returns a
 * clean JSON 500 response — not a raw HTML stack trace or an Express default
 * plain-text body.
 *
 * Specifically, this exercises the path:
 *   route handler catches error → calls next(err)
 *   → global error handler in app.ts
 *   → { error: "Internal server error" } (no internal detail leaked)
 *   → logger.error() records bounded diagnostics (not the raw error)
 *
 * The route under test is GET /api/admin/ai-status (adminAiStatus.ts), which
 * calls getProbeSummary() and forwards any exception to next(err). The bootstrap
 * admin identity bypasses the real database so the only moving part is the route
 * handler itself.
 *
 * Pattern follows requireAppAuthErrorPath.test.ts.
 */

// ── Env vars — must be set before any module imports ─────────────────────────
const BOOTSTRAP_ADMIN_ID = "jest-route-err-bootstrap-admin";
const _origAdminClerkUserId = process.env.ADMIN_CLERK_USER_ID;
process.env.ADMIN_CLERK_USER_ID = BOOTSTRAP_ADMIN_ID;

afterAll(() => {
  if (_origAdminClerkUserId === undefined) delete process.env.ADMIN_CLERK_USER_ID;
  else process.env.ADMIN_CLERK_USER_ID = _origAdminClerkUserId;
});

// ── DB mock — must be declared before any module imports ─────────────────────
// The bootstrap admin path in requireAppAuth calls
//   db.insert(usersTable).values(...).onConflictDoUpdate(...)
// All other DB operations should be unreachable in this test, but the select
// chain is stubbed as a safety net.
const mockOnConflictDoUpdate = jest.fn().mockResolvedValue([]);
const mockInsertValues = jest.fn(() => ({ onConflictDoUpdate: mockOnConflictDoUpdate }));
const mockInsert = jest.fn(() => ({ values: mockInsertValues }));

const mockLimit = jest.fn().mockResolvedValue([]);
const mockWhere = jest.fn(() => ({ limit: mockLimit }));
const mockFrom = jest.fn(() => ({ where: mockWhere }));
const mockSelect = jest.fn(() => ({ from: mockFrom }));

jest.mock("@workspace/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: jest.fn(),
    execute: jest.fn().mockResolvedValue({ rows: [] }),
    transaction: jest.fn(),
    delete: jest.fn(),
  },
  pool: { connect: jest.fn() },
  inventoryTable: {},
  usersTable: {},
  misspellingMapTable: {},
  vendorMapTable: {},
  synonymMapTable: {},
  electricalSlangMapTable: {},
  measureEnrichJobTable: {},
  inventoryFtsVector: {},
  abbreviationMapTable: {},
  rateLimitBucketsTable: {},
  catalogPdfJobTable: {},
  warehouseZoneTable: {},
  adminPreferencesTable: {},
  collectKeywords: jest.fn(() => []),
  findNodeBySlug: jest.fn(),
  getAllTaxonomyKeywords: jest.fn(() => []),
  TAXONOMY: [],
}));

// ── AI provider mock ─────────────────────────────────────────────────────────
// getProbeSummary is the function that GET /admin/ai-status calls. We keep a
// reference so individual tests can make it throw.
const mockGetProbeSummary = jest.fn(() => ({}));

jest.mock("../lib/aiProvider", () => ({
  getProbeSummary: mockGetProbeSummary,
  getAllPoeModelNames: jest.fn(() => []),
  probeActivePoeModels: jest.fn().mockResolvedValue(undefined),
  probeSinglePoeBot: jest.fn().mockResolvedValue(undefined),
  getEnrichModel: jest.fn().mockReturnValue("test-model"),
  getOpenAIFallbackClient: jest.fn(),
  getOpenAIModelForFeature: jest.fn().mockReturnValue("gpt-4o"),
  getAiClient: jest.fn(),
  getProvider: jest.fn().mockReturnValue("openai"),
  setProvider: jest.fn(),
  callPoeBotWithChain: jest.fn(),
  tryPoeBotChain: jest.fn(),
  MAX_IMAGE_BYTES_CLAUDE_SONNET: 1_048_576,
  MAX_IMAGE_BYTES_GPT5_1: 1_048_576,
}));

// ── Peripheral mocks so app.ts (all route modules) can be imported ───────────
jest.mock("openai", () => {
  const { createOpenAIMock } = jest.requireActual(
    "../../__tests__/helpers/openaiMock",
  ) as typeof import("../../__tests__/helpers/openaiMock");
  return createOpenAIMock(jest);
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

jest.mock("../lib/rateLimiter", () => ({
  identifyLimiter:         { check: jest.fn().mockResolvedValue({ allowed: true }) },
  translateLimiter:        { check: jest.fn().mockResolvedValue({ allowed: true }) },
  partCardLimiter:         { check: jest.fn().mockResolvedValue({ allowed: true }) },
  referenceAskLimiter:     { check: jest.fn().mockResolvedValue({ allowed: true }) },
  catalogPdfUploadLimiter: { check: jest.fn().mockResolvedValue({ allowed: true }) },
  inventorySearchLimiter:  { check: jest.fn().mockResolvedValue({ allowed: true }) },
  adminQueryLimiter:       { check: jest.fn().mockResolvedValue({ allowed: true }) },
}));

jest.mock("../lib/answerCache", () => ({
  invalidateReferenceAnswerCache: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../lib/objectStorage", () => ({
  uploadCatalogImage: jest.fn(),
}));

jest.mock("../utils/generateKeywords", () => ({
  generateKeywords: jest.fn().mockResolvedValue([]),
  mergeWithPinned: jest.fn(() => []),
}));

import supertest from "supertest";

import app from "../app";
import { logger } from "../lib/logger";

const ROUTE_ERROR = Object.assign(new Error("SECRET_DB_CONNECTION_STRING_EXPOSED"), {
  code: "23505",
  stack: "SECRET_STACK_TRACE_EXPOSED",
});
const AUTH = `Bearer ${BOOTSTRAP_ADMIN_ID}`;
const REQUEST_ID = "middleware-error-path-test";

function loggedPayloads(spy: jest.SpyInstance): string {
  return JSON.stringify(spy.mock.calls);
}

beforeEach(() => {
  jest.clearAllMocks();
  // Restore insert chain (clearAllMocks wipes implementations).
  mockOnConflictDoUpdate.mockResolvedValue([]);
  mockInsertValues.mockReturnValue({ onConflictDoUpdate: mockOnConflictDoUpdate });
  mockInsert.mockReturnValue({ values: mockInsertValues });
  // Default: getProbeSummary succeeds (happy path). Individual tests override.
  mockGetProbeSummary.mockReturnValue({});
});

describe("route handler error path — global error handler (app.ts)", () => {
  it("returns 500 JSON and logs the error when a route handler calls next(err)", async () => {
    // Force the route handler to encounter an error it forwards to next(err).
    mockGetProbeSummary.mockImplementation(() => {
      throw ROUTE_ERROR;
    });

    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => logger);

    try {
      const response = await supertest(app)
        .get("/api/admin/ai-status")
        .set("Authorization", AUTH)
        .set("X-Request-Id", REQUEST_ID)
        .expect(500);

      // Body must be clean JSON — no stack trace, no Express HTML default.
      expect(response.body).toEqual({ error: "Internal server error", requestId: REQUEST_ID });
      expect(response.headers["x-request-id"]).toBe(REQUEST_ID);

      // Content-Type must be JSON (not text/html that Express sends by default).
      expect(response.headers["content-type"]).toMatch(/application\/json/);

      expect(errorSpy).toHaveBeenCalledWith(
        { requestId: REQUEST_ID, errorName: "Error", errorCode: "23505" },
        "Unhandled error reached the global error handler",
      );
      expect(loggedPayloads(errorSpy)).not.toContain(ROUTE_ERROR.message);
      expect(loggedPayloads(errorSpy)).not.toContain(ROUTE_ERROR.stack);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not leak internal error detail in the response body", async () => {
    mockGetProbeSummary.mockImplementation(() => {
      throw new Error("SECRET_DB_CONNECTION_STRING_EXPOSED");
    });

    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => logger);

    try {
      const response = await supertest(app)
        .get("/api/admin/ai-status")
        .set("Authorization", AUTH)
        .expect(500);

      const bodyText = JSON.stringify(response.body);
      expect(bodyText).not.toContain("SECRET_DB_CONNECTION_STRING_EXPOSED");
      expect(response.body).toHaveProperty("error", "Internal server error");
      expect(loggedPayloads(errorSpy)).not.toContain("SECRET_DB_CONNECTION_STRING_EXPOSED");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("records a bounded diagnostic when enrich-summary fails", async () => {
    mockSelect.mockImplementationOnce(() => { throw ROUTE_ERROR; });
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => logger);
    const childSpy = jest.spyOn(logger, "child").mockReturnValue(logger);
    try {
      const response = await supertest(app)
        .get("/api/inventory/enrich-summary")
        .set("Authorization", AUTH)
        .expect(500);
      expect(response.body).toEqual({ error: "Failed to fetch enrichment summary" });
      expect(errorSpy.mock.calls).toContainEqual([
        { errorName: "Error", errorCode: "23505" },
        "[inventory/enrich-summary] failed",
      ]);
      expect(loggedPayloads(errorSpy)).not.toMatch(/SECRET_DB_CONNECTION_STRING_EXPOSED|SECRET_STACK_TRACE_EXPOSED/);
    } finally {
      childSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("returns a safe 400 for malformed JSON without logging the input", async () => {
    const warning = jest.spyOn(logger, "warn").mockImplementation(() => logger);
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    const sentinel = "SECRET_BAD_JSON_BODY";
    try {
      const response = await supertest(app)
        .post("/api/inventory/search")
        .set("Authorization", AUTH)
        .set("X-Request-Id", REQUEST_ID)
        .set("Content-Type", "application/json")
        .send(`{"query":"${sentinel}"`)
        .expect(400);

      expect(response.body).toEqual({ error: "Invalid request body", requestId: REQUEST_ID });
      expect(response.headers["x-request-id"]).toBe(REQUEST_ID);
      expect(warning).toHaveBeenCalledWith(
        { requestId: REQUEST_ID, errorCategory: "invalid_body" },
        "Request rejected by middleware",
      );
      expect(error).not.toHaveBeenCalled();
      expect(loggedPayloads(warning)).not.toContain(sentinel);
    } finally {
      warning.mockRestore();
      error.mockRestore();
    }
  });

  it("returns a safe 413 for a supported route body over its limit", async () => {
    const warning = jest.spyOn(logger, "warn").mockImplementation(() => logger);
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    try {
      const response = await supertest(app)
        .post("/api/inventory/search")
        .set("Authorization", AUTH)
        .set("X-Request-Id", REQUEST_ID)
        .send({ query: "x".repeat(1024 * 1024) })
        .expect(413);

      expect(response.body).toEqual({ error: "Request body too large", requestId: REQUEST_ID });
      expect(warning).toHaveBeenCalledWith(
        { requestId: REQUEST_ID, errorCategory: "body_too_large" },
        "Request rejected by middleware",
      );
      expect(error).not.toHaveBeenCalled();
    } finally {
      warning.mockRestore();
      error.mockRestore();
    }
  });

  it.each([
    [
      "unsupported JSON charset",
      (request: ReturnType<typeof supertest>) =>
        request.set("Content-Type", "application/json; charset=iso-8859-1"),
      "unsupported_body_charset",
    ],
    [
      "unsupported JSON content encoding",
      (request: ReturnType<typeof supertest>) =>
        request.set("Content-Type", "application/json").set("Content-Encoding", "compress"),
      "unsupported_body_encoding",
    ],
  ])("returns a safe 415 for %s and preserves request-ID tracing", async (_description, setHeaders, category) => {
    const warning = jest.spyOn(logger, "warn").mockImplementation(() => logger);
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    try {
      const response = await setHeaders(
        supertest(app)
          .post("/api/inventory/search")
          .set("Authorization", AUTH)
          .set("X-Request-Id", REQUEST_ID),
      )
        .send("{}")
        .expect(415);

      expect(response.body).toEqual({
        error: expect.stringMatching(/^Unsupported request body/),
        requestId: REQUEST_ID,
      });
      expect(response.headers["x-request-id"]).toBe(REQUEST_ID);
      expect(warning).toHaveBeenCalledWith(
        { requestId: REQUEST_ID, errorCategory: category },
        "Request rejected by middleware",
      );
      expect(error).not.toHaveBeenCalled();
    } finally {
      warning.mockRestore();
      error.mockRestore();
    }
  });

  it("keeps strict top-level JSON null as a safe 400 parser rejection", async () => {
    const response = await supertest(app)
      .post("/api/inventory/search")
      .set("Authorization", AUTH)
      .set("X-Request-Id", REQUEST_ID)
      .set("Content-Type", "application/json")
      .send("null")
      .expect(400);

    expect(response.body).toEqual({ error: "Invalid request body", requestId: REQUEST_ID });
    expect(response.headers["x-request-id"]).toBe(REQUEST_ID);
  });

  it("classifies a denied origin as policy rejection without reflecting its value", async () => {
    const warning = jest.spyOn(logger, "warn").mockImplementation(() => logger);
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    const origin = "https://SECRET_DENIED_ORIGIN.example";
    try {
      const response = await supertest(app)
        .get("/api/livez")
        .set("Origin", origin)
        .set("X-Request-Id", REQUEST_ID)
        .expect(403);

      expect(response.body).toEqual({ error: "Origin not allowed", requestId: REQUEST_ID });
      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
      expect(warning).toHaveBeenCalledWith(
        { requestId: REQUEST_ID, errorCategory: "cors_denied" },
        "Request rejected by middleware",
      );
      expect(error).not.toHaveBeenCalled();
      expect(loggedPayloads(warning)).not.toContain(origin);
    } finally {
      warning.mockRestore();
      error.mockRestore();
    }
  });

  it("continues to allow an origin on the development allowlist", async () => {
    const response = await supertest(app)
      .get("/api/livez")
      .set("Origin", "http://localhost:3000")
      .expect(200);

    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
  });

  it("does not trust an unexpected route error's status or message", async () => {
    const routeError = Object.assign(new Error("SECRET_ROUTE_ERROR"), { status: 400 });
    mockGetProbeSummary.mockImplementation(() => { throw routeError; });
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    try {
      const response = await supertest(app)
        .get("/api/admin/ai-status")
        .set("Authorization", AUTH)
        .set("X-Request-Id", REQUEST_ID)
        .expect(500);
      expect(response.body).toEqual({ error: "Internal server error", requestId: REQUEST_ID });
      expect(loggedPayloads(error)).not.toContain("SECRET_ROUTE_ERROR");
    } finally {
      error.mockRestore();
    }
  });
});
