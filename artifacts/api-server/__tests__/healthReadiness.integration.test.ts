import { HealthCheckResponse } from "@workspace/api-zod";
import express from "express";
import supertest from "supertest";

const mockExecute = jest.fn();
const mockPoolConnect = jest.fn();
const mockPoolRelease = jest.fn();
const mockGetProbeSummary = jest.fn();
const mockGetStartupReadiness = jest.fn();
const mockCheckRequiredSchema = jest.fn();

jest.mock("@workspace/db", () => ({
  db: { execute: mockExecute },
  pool: {
    idleCount: 2,
    totalCount: 3,
    connect: mockPoolConnect,
  },
}));
jest.mock("../src/lib/aiProvider", () => ({
  getProbeSummary: mockGetProbeSummary,
}));
jest.mock("../src/lib/readiness", () => ({
  appReadiness: { get: mockGetStartupReadiness },
  checkRequiredSchema: mockCheckRequiredSchema,
}));

import healthRouter from "../src/routes/health";

const app = express().use("/api", healthRouter);

describe("application liveness and readiness", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStartupReadiness.mockReturnValue({ status: "ready" });
    mockGetProbeSummary.mockReturnValue({});
    mockPoolConnect.mockResolvedValue({ release: mockPoolRelease });
    mockCheckRequiredSchema.mockResolvedValue(true);
    mockExecute
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ usable: true }] });
  });

  it("reports process liveness without querying dependencies", async () => {
    await supertest(app).get("/api/livez").expect(200, { status: "ok" });
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockGetProbeSummary).not.toHaveBeenCalled();
  });

  it.each(["pending", "timed_out", "failed"] as const)(
    "returns a bounded 503 while required startup is %s",
    async (startupStatus) => {
      mockGetStartupReadiness.mockReturnValue({ status: startupStatus });
      const response = await supertest(app).get("/api/healthz").expect(503);
      expect(response.body).toEqual({
        status: "error",
        detail: "startup_not_ready",
        startup_status: startupStatus,
      });
      expect(mockExecute).not.toHaveBeenCalled();
    },
  );

  it("returns a safe 503 when the database is unreachable", async () => {
    mockExecute.mockReset().mockRejectedValue(new Error("secret database detail"));
    await supertest(app)
      .get("/api/healthz")
      .expect(503, { status: "error", detail: "database_unreachable" });
  });

  it("returns a safe 503 when required schema is unavailable", async () => {
    mockExecute
      .mockReset()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ usable: false }] });
    mockCheckRequiredSchema.mockResolvedValue(false);
    const response = await supertest(app)
      .get("/api/healthz")
      .expect(503, { status: "error", detail: "schema_unavailable" });
    expect(response.body).not.toEqual(
      expect.objectContaining({
        table: expect.anything(),
        tables: expect.anything(),
        sql: expect.anything(),
        query: expect.anything(),
      }),
    );
    expect(response.text).not.toMatch(
      /inventory|users|admin_preferences|warehouse_zone|select|to_regclass/i,
    );
  });

  it("returns the documented unavailable response when the schema probe times out", async () => {
    mockCheckRequiredSchema.mockImplementation(
      () => new Promise<boolean>(() => undefined),
    );

    await supertest(app)
      .get("/api/healthz")
      .expect(503, { status: "error", detail: "database_unreachable" });
    expect(mockPoolRelease).toHaveBeenCalledWith(expect.any(Error));
  });

  it("recovers when the required schema becomes available", async () => {
    mockExecute
      .mockReset()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    mockCheckRequiredSchema
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const unavailable = await supertest(app).get("/api/healthz").expect(503);
    expect(unavailable.body).toEqual({
      status: "error",
      detail: "schema_unavailable",
    });

    const recovered = await supertest(app).get("/api/healthz").expect(200);
    expect(recovered.body).toMatchObject({
      status: "ok",
      pool_idle: 2,
      pool_total: 3,
    });

    const internalDetails = /inventory|users|admin_preferences|warehouse_zone|migration/i;
    expect(unavailable.text).not.toMatch(internalDetails);
    expect(recovered.text).not.toMatch(internalDetails);
  });

  it("recovers after required startup becomes ready", async () => {
    mockGetStartupReadiness.mockReturnValueOnce({ status: "failed" });
    await supertest(app).get("/api/healthz").expect(503);
    await supertest(app).get("/api/healthz").expect(200);
  });

  it.each(["ok", "timeout", "404", "error", "budget_limited"] as const)(
    "keeps optional AI status %s non-blocking",
    async (providerStatus) => {
      mockGetProbeSummary.mockReturnValue({ optionalBot: providerStatus });
      const response = await supertest(app).get("/api/healthz").expect(200);
      expect(response.body).toMatchObject({
        status: "ok",
        bots: { optionalBot: providerStatus },
      });
      expect(HealthCheckResponse.safeParse(response.body).success).toBe(true);
      expect(mockGetProbeSummary).toHaveBeenCalledTimes(1);
      expect(mockPoolRelease).toHaveBeenCalledWith(undefined);
    },
  );

  it("accepts mixed passive provider results in the generated response contract", () => {
    const payload = {
      status: "ok",
      db_latency_ms: 1,
      pool_idle: 2,
      pool_total: 3,
      bots: {
        available: "ok",
        slow: "timeout",
        missing: "404",
        failed: "error",
        deferred: "budget_limited",
      },
    };
    expect(HealthCheckResponse.parse(payload)).toEqual(payload);

    // Isolated negative control: restore only the old enum, never live probes.
    const oldProviderStatus = HealthCheckResponse.shape.bots
      .unwrap().valueType.exclude(["budget_limited"]);
    const oldContract = HealthCheckResponse.extend({
      bots: HealthCheckResponse.shape.bots.superRefine((bots, context) => {
        for (const [name, status] of Object.entries(bots ?? {})) {
          if (!oldProviderStatus.safeParse(status).success) {
            context.addIssue({
              code: "custom",
              path: [name],
              message: "Status rejected by the old provider enum",
            });
          }
        }
      }),
    });
    const rejected = oldContract.safeParse(payload);
    expect(rejected.success).toBe(false);
    if (!rejected.success) {
      expect(rejected.error.issues).toEqual([
        expect.objectContaining({ path: ["bots", "deferred"] }),
      ]);
    }
  });

  it("does not accept an unknown provider state", () => {
    expect(
      HealthCheckResponse.safeParse({
        status: "ok",
        bots: { optionalBot: "unknown" },
      }).success,
    ).toBe(false);
  });

  it.each(["database", "schema unavailable", "schema error"] as const)(
    "preserves the %s failure response with a budget-limited provider",
    async (failure) => {
      mockGetProbeSummary.mockReturnValue({ optionalBot: "budget_limited" });
      if (failure === "database") {
        mockExecute.mockReset().mockRejectedValue(new Error("private database detail"));
      } else if (failure === "schema unavailable") {
        mockCheckRequiredSchema.mockResolvedValue(false);
      } else {
        mockCheckRequiredSchema.mockRejectedValue(new Error("private schema detail"));
      }

      await supertest(app).get("/api/healthz").expect(503, {
        status: "error",
        detail: failure === "schema unavailable" ? "schema_unavailable" : "database_unreachable",
      });
      expect(mockGetProbeSummary).not.toHaveBeenCalled();
    },
  );
});