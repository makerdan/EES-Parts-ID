/**
 * Tests that unexpected errors inside requireAppAuth are surfaced, not
 * silently swallowed.
 *
 * Two layers of coverage:
 *
 * 1. Unit: requireAppAuth is called directly with a mocked db whose user-lookup
 *    query rejects. The test asserts next(err) is called with that exact error
 *    (and that no response was written), so the error reaches Express's global
 *    error handler instead of becoming an unhandled rejection.
 *
 * 2. App-level: the real app from app.ts is mounted via supertest. The same DB
 *    failure is injected and the test asserts the global error handler in
 *    app.ts converts it to a 500 JSON response AND that the structured logger
 *    recorded the error (i.e. it is not silently swallowed).
 *
 * The peripheral mocks below (AI providers, rate limiter, object storage, etc.)
 * exist only so that importing app.ts — which pulls in every route module —
 * succeeds in the Jest CJS environment. requireAppAuth itself is intentionally
 * NOT mocked so the real middleware + real global error handler are exercised.
 */

// ── DB mock — must be declared before any module imports ─────────────────────
// requireAppAuth's non-bootstrap path calls db.select().from().where().limit().
// Make .limit() reject so the error propagates out of the middleware.
const mockLimit = jest.fn();
const mockWhere = jest.fn(() => ({ limit: mockLimit }));
const mockFrom = jest.fn(() => ({ where: mockWhere }));
const mockSelect = jest.fn(() => ({ from: mockFrom }));
const mockInsert = jest.fn();
const mockUpdate = jest.fn();
const mockTransaction = jest.fn();
let mockClerkMiddlewareError: Error | null = null;
let mockIdentityError: Error | null = null;

jest.mock("@clerk/express", () => {
  const actual = jest.requireActual(
    require("node:path").resolve(__dirname, "../../__mocks__/clerkExpress.cjs"),
  );
  return {
    ...actual,
    getAuth(req: Request) {
      if (mockIdentityError) throw mockIdentityError;
      return actual.getAuth(req);
    },
    clerkMiddleware: () => (_req: Request, _res: Response, next: NextFunction) => {
      next(mockClerkMiddlewareError ?? undefined);
    },
  };
});

jest.mock("@workspace/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    execute: jest.fn().mockResolvedValue({ rows: [] }),
    transaction: mockTransaction,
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

import { clerkClient } from "@clerk/express";
import { type NextFunction, type Request, type Response } from "express";
import supertest from "supertest";

import app from "../app";
import { approvalCheckDiagnostic, beginApprovalCheckDiagnostics } from "../lib/approvalCheckDiagnostics";
import { logger } from "../lib/logger";
import { requireAppAuth } from "../middlewares/requireAppAuth";

const DB_ERROR = new Error("simulated DB failure inside requireAppAuth");
const originalOwnerOverride = process.env.ADMIN_CLERK_USER_ID;

afterAll(() => {
  if (originalOwnerOverride === undefined) delete process.env.ADMIN_CLERK_USER_ID;
  else process.env.ADMIN_CLERK_USER_ID = originalOwnerOverride;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockClerkMiddlewareError = null;
  mockIdentityError = null;
  delete process.env.ADMIN_CLERK_USER_ID;
  mockLimit.mockRejectedValue(DB_ERROR);
});

describe("requireAppAuth — unexpected error handling (unit)", () => {
  it("calls next(err) with the thrown error and does not write a response", async () => {
    const statusMock = jest.fn().mockReturnThis();
    const jsonMock = jest.fn().mockReturnThis();

    const req = {
      path: "/inventory",
      headers: { authorization: "Bearer some-user-id" },
    } as unknown as Request;

    const res = {
      status: statusMock,
      json: jsonMock,
      locals: {},
    } as unknown as Response;

    const next = jest.fn() as unknown as NextFunction;

    await requireAppAuth(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(DB_ERROR);
    expect(statusMock).not.toHaveBeenCalled();
    expect(jsonMock).not.toHaveBeenCalled();
  });
});

describe("requireAppAuth — unexpected error handling (app.ts global handler)", () => {
  it("returns a 500 JSON response and logs the error", async () => {
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => logger);

    const childSpy = jest.spyOn(logger, "child").mockReturnValue(logger);
    try {
      const response = await supertest(app)
        .get("/api/inventory")
        .set("Authorization", "Bearer some-user-id")
        .expect(500);
      expect(response.body).toMatchObject({ error: "Internal server error" });
      expect(response.body.requestId).toEqual(expect.any(String));

      // The structured logger records a bounded diagnostic without the raw
      // database error or its stack.
      const handlerCall = errorSpy.mock.calls.find(
        ([payload, message]) =>
          message === "Unhandled error reached the global error handler" &&
          typeof payload === "object" &&
          payload !== null &&
          (payload as { errorName?: unknown }).errorName === DB_ERROR.name,
      );

      expect(handlerCall).toBeDefined();
      if (!handlerCall) {
        throw new Error("Global error handler did not log a bounded diagnostic");
      }
      const [payload] = handlerCall;
      expect(payload).toMatchObject({
        errorName: DB_ERROR.name,
        requestId: expect.any(String),
      });
      expect(payload).not.toHaveProperty("err");
      expect(payload).not.toHaveProperty("errorMessage");
      expect(JSON.stringify(payload)).not.toContain(DB_ERROR.message);
    } finally {
      childSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe("approval check failure stages and compatibility", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function captureLogs() {
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => logger);
    jest.spyOn(logger, "child").mockReturnValue(logger);
    return errorSpy;
  }

  function expectSafeLog(
    spy: ReturnType<typeof captureLogs>,
    stage: string,
    requestId?: string,
  ) {
    const call = spy.mock.calls.find(([payload]) =>
      (payload as { approvalCheckStage?: string })?.approvalCheckStage === stage,
    );
    expect(call).toBeDefined();
    const payload = call?.[0];
    expect(payload).toEqual({
      errorName: "Error",
      requestId: requestId ?? expect.any(String),
      approvalCheckStage: stage,
    });
    expect(JSON.stringify(payload)).not.toMatch(/private|Bearer|sql|stack|userId|@example/);
  }

  it.each(["clerk_session", "resolve_identity", "user_lookup"])(
    "logs %s failures with the original bounded 500 response",
    async (stage) => {
      const error = new Error("private-token sql private@example.invalid");
      if (stage === "clerk_session") mockClerkMiddlewareError = error;
      if (stage === "resolve_identity") mockIdentityError = error;
      if (stage === "user_lookup") mockLimit.mockRejectedValue(error);
      const spy = captureLogs();
      const response = await supertest(app)
        .get("/api/auth/status")
        .set("Authorization", "Bearer private-test-identity")
        .expect(500);
      expect(response.body).toEqual({
        error: "Internal server error",
        requestId: expect.any(String),
      });
      expectSafeLog(spy, stage, response.body.requestId);
    },
  );

  it("keeps unrelated route error logs free of approval metadata", async () => {
    const spy = captureLogs();
    await supertest(app).get("/api/inventory").set("Authorization", "Bearer test-user").expect(500);
    const handler = spy.mock.calls.find(([, message]) =>
      message === "Unhandled error reached the global error handler",
    );
    expect(handler).toBeDefined();
    expect(handler?.[0]).not.toHaveProperty("approvalCheckStage");
  });

  it("keeps the handled profile failure response and logs only bounded fields", async () => {
    mockLimit.mockResolvedValueOnce([]);
    jest.spyOn(clerkClient.users, "getUser").mockRejectedValueOnce(new Error("private profile"));
    const spy = captureLogs();
    const response = await supertest(app)
      .get("/api/auth/status")
      .set("Authorization", "Bearer private-test-identity")
      .expect(500);
    expect(response.body).toEqual({ error: "Failed to retrieve user profile. Please try again." });
    expectSafeLog(spy, "user_profile");
  });

  it.each([
    ["pending", 403, { code: "pending", error: "Your account is awaiting approval." }],
    ["banned", 403, { code: "banned", error: "Your account has been disabled." }],
    ["approved", 200, { status: "approved" }],
  ])("preserves the %s decision", async (status, httpStatus, body) => {
    mockLimit.mockResolvedValueOnce([{ clerkUserId: "test-user", status, role: "user" }]);
    const spy = captureLogs();
    const response = await supertest(app)
      .get("/api/auth/status")
      .set("Authorization", "Bearer test-user")
      .expect(httpStatus as number);
    expect(response.body).toEqual(body);
    expect(spy).not.toHaveBeenCalled();
  });

  it("preserves missing-session rejection", async () => {
    const response = await supertest(app)
      .get("/api/auth/status")
      .set("Authorization", "Bearer ")
      .expect(401);
    expect(response.body).toEqual({ error: "Authentication required" });
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("preserves bootstrap access if both profile retrieval and persistence fail", async () => {
    process.env.ADMIN_CLERK_USER_ID = "private-bootstrap-identity";
    jest.spyOn(clerkClient.users, "getUser").mockRejectedValueOnce(new Error("private profile"));
    mockInsert.mockImplementationOnce(() => { throw new Error("private database"); });
    const spy = captureLogs();
    const response = await supertest(app)
      .get("/api/auth/status")
      .set("Authorization", "Bearer private-bootstrap-identity")
      .expect(200);
    expect(response.body).toEqual({ status: "approved" });
    expectSafeLog(spy, "bootstrap_profile");
    expectSafeLog(spy, "bootstrap_persist");
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it.each(["email_lookup", "email_migration", "user_insert", "user_refetch"])(
    "retains the %s stage when a provisioning database operation fails",
    async (stage) => {
      mockLimit.mockResolvedValueOnce([]);
      jest.spyOn(clerkClient.users, "getUser").mockResolvedValueOnce({
        emailAddresses: [{ id: "primary", emailAddress: "private@example.invalid" }],
      } as Awaited<ReturnType<typeof clerkClient.users.getUser>>);
      const error = new Error("private sql failure");
      if (stage === "email_lookup") mockLimit.mockRejectedValueOnce(error);
      if (stage === "email_migration") {
        mockLimit.mockResolvedValueOnce([{ email: "private@example.invalid" }]);
        mockUpdate.mockImplementationOnce(() => { throw error; });
      }
      if (stage === "user_insert" || stage === "user_refetch") {
        mockLimit.mockResolvedValueOnce([]);
        if (stage === "user_insert") mockInsert.mockImplementationOnce(() => { throw error; });
        else {
          mockInsert.mockReturnValueOnce({
            values: () => ({ onConflictDoNothing: () => ({ returning: async () => [] }) }),
          });
          mockLimit.mockRejectedValueOnce(error);
        }
      }
      const spy = captureLogs();
      const response = await supertest(app)
        .get("/api/auth/status")
        .set("Authorization", "Bearer private-test-identity")
        .expect(500);
      expect(response.body.error).toBe("Internal server error");
      expectSafeLog(spy, stage, response.body.requestId);
    },
  );

  it("still forwards exactly the original error without replying in the guard", async () => {
    const req = { method: "GET", originalUrl: "/api/auth/status", path: "/auth/status",
      headers: { authorization: "Bearer test-user" } } as Request;
    const res = { locals: {}, status: jest.fn(), json: jest.fn() } as unknown as Response;
    beginApprovalCheckDiagnostics(req, res, jest.fn());
    const next = jest.fn();
    await requireAppAuth(req, res, next);
    expect(next).toHaveBeenCalledWith(DB_ERROR);
    expect(res.status).not.toHaveBeenCalled();
    expect(approvalCheckDiagnostic(res)).toEqual({ approvalCheckStage: "user_lookup" });
  });
});
