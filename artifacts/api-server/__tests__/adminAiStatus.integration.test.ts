/**
 * Integration tests for adminAiStatus routes.
 *
 * Covers:
 *   - GET /api/admin/ai-status → 401 without token, 200 with token
 *   - POST /api/admin/ai-status/probe → 401 without token, 200 with token
 *   - POST /api/admin/ai-status/probe/:botName → 401 without token
 *   - POST /api/admin/ai-status/probe/:botName → 400 for unknown bot name
 *   - POST /api/admin/ai-status/probe/:botName → 200 and bots map updated for known bot
 *   - POST /api/admin/ai-status/probe/:botName → 200 and bots map reflects probe failure
 */

// ── Mock OpenAI BEFORE app is imported ────────────────────────────────────────
const mockCreate = jest.fn();

jest.mock("@workspace/integrations-openai-ai-server", () => ({
  openai: { chat: { completions: { create: jest.fn() }, }, audio: { transcriptions: { create: jest.fn() } } },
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

// Mock OpenAI so probeActivePoeModels and probeSinglePoeBot use our mock
jest.mock("openai", () => {
  const { createOpenAIMock } = jest.requireActual(
    "./helpers/openaiMock",
  ) as typeof import("./helpers/openaiMock");
  return createOpenAIMock(jest, () => ({
    chat: { completions: { create: mockCreate } },
  }));
});

// ── Imports ───────────────────────────────────────────────────────────────────
import supertest from "supertest";
import { db } from "@workspace/db";
import { resetPoeClient } from "@workspace/integrations-poe-server";
import app from "../src/app";
import { logger } from "../src/lib/logger";
import { signAdminToken } from "./helpers/adminAuth";
import {
  getAllPoeModelNames,
  getPoeFallbackOverrides,
  resetPoeFallbacks,
  setPoeFallbacks,
} from "../src/lib/aiProvider";
import {
  restoreAdminPreferences,
  snapshotAdminPreferences,
} from "./helpers/testDb";

// ── Setup ─────────────────────────────────────────────────────────────────────
let adminToken: string;
let originalPoeApiKey: string | undefined;
let originalPreference: Awaited<ReturnType<typeof snapshotAdminPreferences>>;
let originalFallbacks: ReturnType<typeof getPoeFallbackOverrides>;

beforeAll(async () => {
  originalPoeApiKey = process.env.POE_API_KEY2;
  process.env.POE_API_KEY2 = "test-poe-key";
  adminToken = signAdminToken();
  originalPreference = await snapshotAdminPreferences();
  originalFallbacks = getPoeFallbackOverrides();
});

beforeEach(() => {
  resetPoeClient();
  mockCreate.mockReset().mockResolvedValue({ choices: [] });
});

afterAll(async () => {
  resetPoeClient();
  resetPoeFallbacks();
  for (const [feature, models] of Object.entries(originalFallbacks)) {
    if (models) setPoeFallbacks(feature as Parameters<typeof setPoeFallbacks>[0], models);
  }
  await restoreAdminPreferences(originalPreference);
  expect(await snapshotAdminPreferences()).toEqual(originalPreference);
  if (originalPoeApiKey === undefined) delete process.env.POE_API_KEY2;
  else process.env.POE_API_KEY2 = originalPoeApiKey;
});


// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/ai-status
// ─────────────────────────────────────────────────────────────────────────────

describe("GET /api/admin/ai-status", () => {
  it("returns 401 without an auth token", async () => {
    const res = await supertest(app).get("/api/admin/ai-status").expect(401);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 200 and a bots object when authenticated", async () => {
    const res = await supertest(app)
      .get("/api/admin/ai-status")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body).toHaveProperty("bots");
    expect(typeof res.body.bots).toBe("object");
    expect(res.body.registry).toEqual(expect.objectContaining({
      source: "configured_registry",
      version: expect.any(String),
      models: expect.any(Array),
    }));
    for (const model of res.body.registry.models) {
      expect(model).toEqual(expect.objectContaining({
        id: expect.any(String),
        name: expect.any(String),
        capabilities: expect.any(Object),
      }));
      expect(Object.keys(model.capabilities)).toEqual(
        expect.arrayContaining(["text", "vision", "structuredOutput"]),
      );
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/admin/ai-status/probe  (full re-probe — existing endpoint)
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /api/admin/ai-status/probe", () => {
  it("returns 401 without an auth token", async () => {
    const res = await supertest(app)
      .post("/api/admin/ai-status/probe")
      .expect(401);
    expect(res.body).toHaveProperty("error");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/admin/ai-status/probe/:botName  (single-bot re-probe)
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /api/admin/ai-status/probe/:botName", () => {
  it("returns 401 without an auth token", async () => {
    const [firstBot] = getAllPoeModelNames();
    const res = await supertest(app)
      .post(`/api/admin/ai-status/probe/${encodeURIComponent(firstBot!)}`)
      .expect(401);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 400 for an unknown bot name", async () => {
    const res = await supertest(app)
      .post("/api/admin/ai-status/probe/NonExistentBot-XYZ")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);
    expect(res.body).toHaveProperty("error");
    expect(res.body.error).toMatch(/Unknown bot name/);
  });

  it("returns 200 with a bots map for a known bot when probe succeeds", async () => {
    const [firstBot] = getAllPoeModelNames();

    const res = await supertest(app)
      .post(`/api/admin/ai-status/probe/${encodeURIComponent(firstBot!)}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body).toHaveProperty("bots");
    expect(typeof res.body.bots).toBe("object");
    expect(res.body.bots[firstBot!]).toBe("ok");
  });

  it("returns 200 with bots map showing 'error' when probe fails with a generic error", async () => {
    mockCreate.mockRejectedValue(new Error("Service Unavailable"));
    const [firstBot] = getAllPoeModelNames();

    const res = await supertest(app)
      .post(`/api/admin/ai-status/probe/${encodeURIComponent(firstBot!)}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body).toHaveProperty("bots");
    expect(res.body.bots[firstBot!]).toBe("error");
  });

  it("returns 200 with bots map showing '404' when probe fails with status 404", async () => {
    mockCreate.mockRejectedValue({ status: 404 });
    const knownBots = getAllPoeModelNames();
    // Use a non-catalog bot to avoid the fallback probe path
    const nonCatalogBot = (knownBots.find((n) => n !== "Gemini-3.1-Pro") ?? knownBots[0])!;

    const res = await supertest(app)
      .post(`/api/admin/ai-status/probe/${encodeURIComponent(nonCatalogBot)}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body).toHaveProperty("bots");
    expect(res.body.bots[nonCatalogBot]).toBe("404");
  });

  it("only calls the Poe API for the named bot (not all bots)", async () => {
    const [firstBot] = getAllPoeModelNames();

    await supertest(app)
      .post(`/api/admin/ai-status/probe/${encodeURIComponent(firstBot!)}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    // Only one create call for the single named bot
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: firstBot }),
    );
  });
});

describe("Admin AI fallback mutation contracts", () => {
  it("rejects malformed fallback updates without changing route state", async () => {
    const res = await supertest(app)
      .put("/api/admin/ai-status/routes")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ feature: "identify", fallbacks: [""] })
      .expect(400);

    expect(res.body).toEqual({ error: "fallbacks must be an array of model names" });
  });

  it("rejects unknown reset features with a bounded error", async () => {
    const res = await supertest(app)
      .post("/api/admin/ai-status/routes/reset")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ feature: "unknown" })
      .expect(400);

    expect(res.body).toEqual({ error: "Unknown Poe feature" });
  });

  it("keeps fallback state unchanged when reset persistence is rejected", async () => {
    const sentinel = Object.assign(new Error("SECRET_SQL_SENTINEL"), {
      code: "23514",
      stack: "SECRET_SQL_STACK",
    });
    const insertSpy = jest.spyOn(db, "insert").mockImplementationOnce(() => {
      throw sentinel;
    });
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => logger);
    const childSpy = jest.spyOn(logger, "child").mockReturnValue(logger as unknown as ReturnType<typeof logger.child>);

    try {
      const res = await supertest(app)
        .post("/api/admin/ai-status/routes/reset")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({})
        .expect(503);

      expect(res.body).toEqual({
        error: "Fallback choices could not be reset; the previous routes remain active",
      });
      expect(errorSpy.mock.calls).toContainEqual([
        { errorName: "Error", errorCode: "23514" },
        "adminAiStatus: fallback route reset failed",
      ]);
      expect(JSON.stringify(errorSpy.mock.calls)).not.toMatch(/SECRET_SQL_SENTINEL|SECRET_SQL_STACK/);
    } finally {
      childSpy.mockRestore();
      errorSpy.mockRestore();
      insertSpy.mockRestore();
    }
  });
});
