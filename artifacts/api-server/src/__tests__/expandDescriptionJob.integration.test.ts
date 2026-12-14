const originalAdminClerkUserId = process.env.ADMIN_CLERK_USER_ID;
process.env.ADMIN_PASSWORD = "jest-description-expansion-secret";

let releaseConcurrent: () => void = () => {};
let concurrentGate: Promise<void> = Promise.resolve();
let concurrentStarted: Promise<void> = Promise.resolve();
let signalConcurrentStarted: () => void = () => {};

function blockConcurrentExpansion(): void {
  concurrentStarted = new Promise<void>((resolve) => {
    signalConcurrentStarted = resolve;
  });
  concurrentGate = new Promise<void>((resolve) => {
    releaseConcurrent = resolve;
  });
}

type IndependentApiInstance = {
  app: typeof app;
};

let independentApiInstance: IndependentApiInstance | undefined;

function getIndependentApiInstance(): IndependentApiInstance {
  if (independentApiInstance) return independentApiInstance;

  // Keep a separate Express/router module graph while sharing the existing DB
  // module and pool, just as separate API processes share PostgreSQL.
  jest.doMock("@workspace/db", () => workspaceDb);
  try {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const isolatedApp = require("../app").default as typeof app;
      independentApiInstance = { app: isolatedApp };
    });
  } finally {
    jest.dontMock("@workspace/db");
  }
  if (!independentApiInstance) throw new Error("Could not create an independent API instance");
  return independentApiInstance;
}

jest.mock("../lib/poeBot", () => {
  const actual = jest.requireActual<typeof import("../lib/poeBot")>("../lib/poeBot");
  return {
    ...actual,
    callPoeBotWithChain: jest.fn(async (
      _feature: string,
      _systemPrompt: string,
      userPrompt: string,
    ) => {
      if (userPrompt.includes("JEST-ITG-DESC-EXACT")) {
        return JSON.stringify({ expandedDescription: "exact threshold result", confidence: 70 });
      }
      if (userPrompt.includes("JEST-ITG-DESC-LOW")) {
        return JSON.stringify({ expandedDescription: "low confidence result", confidence: 69 });
      }
      if (userPrompt.includes("JEST-ITG-DESC-CONCURRENT")) {
        signalConcurrentStarted();
        await concurrentGate;
        return JSON.stringify({ expandedDescription: "must not overwrite manual save", confidence: 95 });
      }
      if (userPrompt.includes("JEST-ITG-DESC-ERROR")) {
        throw new Error("fixture provider failure");
      }
      return JSON.stringify({ expandedDescription: "high confidence result", confidence: 95 });
    }),
    isPoeCallAuthError: jest.fn(() => false),
    isPoeCallTransientError: jest.fn(() => false),
  };
});

jest.mock("@workspace/integrations-openai-ai-server/batch", () => ({
  batchProcessWithSSE: jest.fn(),
  batchProcess: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));

// This suite does not exercise PDF routes. Keep their unrelated module graph
// (including PDF parsing) out of the expansion-job integration boundary.
jest.mock("../routes/catalogPdf", () => ({
  __esModule: true,
  default: jest.requireActual<typeof import("express")>("express").Router(),
}));

import supertest from "supertest";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import app from "../app";
import { signAdminToken } from "../../__tests__/helpers/adminAuth";
import { callPoeBotWithChain } from "../lib/poeBot";
import * as workspaceDb from "@workspace/db";
import {
  db,
  descriptionExpansionJobTable,
  inventoryTable,
  pool,
} from "@workspace/db";
import { cleanupTestUser, seedTestUser } from "../../__tests__/helpers/testDb";
import { acquireInventoryEligibilityLock } from "../../__tests__/helpers/inventoryEligibilityLock";

const testInvocationId = process.env.JEST_INVOCATION_ID ?? "local";
const descriptionExpansionLockKeys = [1812, 70] as const;
const catalogFor = (caseName: string) =>
  `JEST-ITG-DESC-${caseName}-${process.pid}-${testInvocationId}`;
const TEST_TIMEOUT_MS = 30_000;
const mockedCallPoeBotWithChain = jest.mocked(callPoeBotWithChain);

function makeAdminToken(): string {
  return signAdminToken();
}

async function waitForJobFinished(token: string): Promise<supertest.Response> {
  const deadline = Date.now() + TEST_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const response = await supertest(app)
      .get("/api/inventory/description-expansion/status")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    if (!response.body.running) {
      const client = await pool.connect();
      let ownsLock = false;
      let discardClient = false;
      try {
        const lock = await client.query<{ acquired: boolean }>(
          "SELECT pg_try_advisory_lock($1, $2) AS acquired",
          [...descriptionExpansionLockKeys],
        );
        ownsLock = lock.rows[0]?.acquired === true;
        if (ownsLock) {
          const unlocked = await client.query<{ unlocked: boolean }>(
            "SELECT pg_advisory_unlock($1, $2) AS unlocked",
            [...descriptionExpansionLockKeys],
          );
          ownsLock = false;
          if (!unlocked.rows[0]?.unlocked) {
            discardClient = true;
            throw new Error("Could not release the description expansion test lock");
          }
          return response;
        }
      } catch (error) {
        // A query error may leave the state of this session lock uncertain.
        discardClient = true;
        throw error;
      } finally {
        if (ownsLock) {
          try {
            await client.query(
              "SELECT pg_advisory_unlock($1, $2)",
              [...descriptionExpansionLockKeys],
            );
          } catch {
            discardClient = true;
          }
        }
        client.release(discardClient);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Description expansion job did not finish within the test timeout");
}

describe("database description expansion job", () => {
  let protectedNullIds: number[] = [];
  let fixtureIds: number[] = [];
  const ownedJobIds = new Set<number>();
  let releaseInventoryEligibilityLock: (() => Promise<void>) | undefined;
  const protectedDescription =
    `JEST-ITG-DESC-PROTECTED-${process.pid}-${testInvocationId}`;

  async function protectCurrentlyEligibleRows(): Promise<void> {
    const marked = await db
      .update(inventoryTable)
      .set({ expandedDescription: protectedDescription })
      .where(and(
        isNull(inventoryTable.expandedDescription),
        sql`${inventoryTable.id} NOT IN (${sql.join(fixtureIds.map((id) => sql`${id}`), sql`, `)})`,
      ))
      .returning({ id: inventoryTable.id });
    protectedNullIds.push(...marked.map((row) => row.id));
  }

  beforeAll(async () => {
    // The test DB insert trigger takes the shared eligibility lock, so seed
    // before taking its exclusive snapshot lock. Never wipe a shared prefix.
    const rows = await db
      .insert(inventoryTable)
      .values([
        { vendor: "TEST", catalog: catalogFor("EXACT"), description: "exact", binLocations: [], aiKeywords: [], enrichedAt: new Date("2000-01-01") },
        { vendor: "TEST", catalog: catalogFor("LOW"), description: "low", binLocations: [], aiKeywords: [], enrichedAt: new Date("2000-01-01") },
        { vendor: "TEST", catalog: catalogFor("HIGH"), description: "high", binLocations: [], aiKeywords: [], enrichedAt: new Date("2000-01-01") },
        { vendor: "TEST", catalog: catalogFor("CONCURRENT"), description: "concurrent", binLocations: [], aiKeywords: [], enrichedAt: new Date("2000-01-01") },
        { vendor: "TEST", catalog: catalogFor("ERROR"), description: "error", binLocations: [], aiKeywords: [], enrichedAt: new Date("2000-01-01") },
        {
          vendor: "TEST",
          catalog: catalogFor("EXISTING"),
          description: "existing",
          expandedDescription: "keep this value",
          binLocations: [],
          aiKeywords: [],
          enrichedAt: new Date("2000-01-01"),
        },
      ])
      .returning({ id: inventoryTable.id });
    fixtureIds = rows.map((row) => row.id);

    releaseInventoryEligibilityLock = await acquireInventoryEligibilityLock();
    await protectCurrentlyEligibleRows();
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    releaseConcurrent();
    const token = makeAdminToken();
    try {
      if (ownedJobIds.size > 0) {
        const active = await db.select({ id: descriptionExpansionJobTable.id })
          .from(descriptionExpansionJobTable)
          .where(and(
            inArray(descriptionExpansionJobTable.id, [...ownedJobIds]),
            inArray(descriptionExpansionJobTable.status, ["running", "stopping"]),
          ));
        if (active.length > 0) {
          const stop = await supertest(app)
            .delete("/api/inventory/description-expansion")
            .set("Authorization", `Bearer ${token}`);
          expect([200, 409]).toContain(stop.status);
          await waitForJobFinished(token);
        }
      }
    } finally {
      try {
        try {
          if (fixtureIds.length > 0) {
            await db.delete(inventoryTable).where(inArray(inventoryTable.id, fixtureIds));
          }
        } finally {
          await releaseInventoryEligibilityLock?.();
          releaseInventoryEligibilityLock = undefined;
          try {
            if (protectedNullIds.length > 0) {
              await db.update(inventoryTable)
                .set({ expandedDescription: null })
                .where(and(
                  inArray(inventoryTable.id, protectedNullIds),
                  eq(inventoryTable.expandedDescription, protectedDescription),
                ));
            }
          } finally {
            if (ownedJobIds.size > 0) {
              await db.delete(descriptionExpansionJobTable)
                .where(inArray(descriptionExpansionJobTable.id, [...ownedJobIds]));
            }
          }
        }
      } finally {
        try {
          await releaseInventoryEligibilityLock?.();
        } finally {
          if (originalAdminClerkUserId === undefined) {
            delete process.env.ADMIN_CLERK_USER_ID;
          } else {
            process.env.ADMIN_CLERK_USER_ID = originalAdminClerkUserId;
          }
        }
      }
    }
  }, TEST_TIMEOUT_MS);

  it("requires admin access and protects existing rows during a high-confidence run", async () => {
    blockConcurrentExpansion();
    await supertest(app)
      .get("/api/inventory/description-expansion/status")
      .expect(401);

    const token = makeAdminToken();
    const startResponse = await supertest(app)
      .post("/api/inventory/description-expansion")
      .set("Authorization", `Bearer ${token}`)
      .send({})
      .expect(202);
    const [started] = await db.select({ id: descriptionExpansionJobTable.id })
      .from(descriptionExpansionJobTable)
      .where(inArray(descriptionExpansionJobTable.status, ["running", "stopping"]));
    if (started) ownedJobIds.add(started.id);
    expect(startResponse.body.job.status).toBe("running");
    expect(startResponse.body.job.total).toBe(5);

    const duplicate = await supertest(app)
      .post("/api/inventory/description-expansion")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(duplicate.status).toBe(409);

    // The matching row has been selected and its generated result is now
    // paused, so the manual edit is guaranteed to land before the worker writes.
    await concurrentStarted;
    const concurrent = fixtureIds[3]!;
    await supertest(app)
      .patch(`/api/inventory/${concurrent}/expanded-description`)
      .set("Authorization", `Bearer ${token}`)
      .send({ expandedDescription: "manual save wins" })
      .expect(200);
    const [manualSave] = await db
      .select({ expandedDescription: inventoryTable.expandedDescription })
      .from(inventoryTable)
      .where(inArray(inventoryTable.id, [concurrent]));
    expect(manualSave?.expandedDescription).toBe("manual save wins");

    const stopResponse = await supertest(app)
      .delete("/api/inventory/description-expansion")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(stopResponse.body.job.status).toBe("stopping");
    releaseConcurrent();

    const finished = await waitForJobFinished(token);
    expect(finished.body.status).toBe("cancelled");
    expect(finished.body.processed).toBe(5);
    expect(finished.body.saved).toBe(2);
    expect(finished.body.discarded).toBe(2);
    expect(finished.body.errors).toBe(1);

    const rows = await db
      .select({
        catalog: inventoryTable.catalog,
        expandedDescription: inventoryTable.expandedDescription,
      })
      .from(inventoryTable)
      .where(inArray(inventoryTable.id, fixtureIds));
    const byCatalog = new Map(rows.map((row) => [row.catalog, row.expandedDescription]));
    expect(byCatalog.get(catalogFor("EXACT"))).toBe("exact threshold result");
    expect(byCatalog.get(catalogFor("HIGH"))).toBe("high confidence result");
    expect(byCatalog.get(catalogFor("LOW"))).toBeNull();
    expect(byCatalog.get(catalogFor("ERROR"))).toBeNull();
    expect(byCatalog.get(catalogFor("CONCURRENT"))).toBe("manual save wins");
    expect(byCatalog.get(catalogFor("EXISTING"))).toBe("keep this value");

    const persisted = await supertest(app)
      .get("/api/inventory/description-expansion/status")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(persisted.body.status).toBe("cancelled");
    expect(persisted.body.processed).toBe(5);
    expect(persisted.body.saved).toBe(2);
    expect(persisted.body.discarded).toBe(2);
    expect(persisted.body.errors).toBe(1);
    expect(persisted.body.remaining).toBe(2);
    expect(mockedCallPoeBotWithChain).toHaveBeenCalled();
  }, TEST_TIMEOUT_MS);

  it("claims one worker across separate API instances and preserves its live owner", async () => {
    const independent = getIndependentApiInstance();
    const token = makeAdminToken();
    const secondAdminId =
      `jest-description-expansion-admin-two-${process.pid}-${testInvocationId}`;
    blockConcurrentExpansion();
    const before = await db.select({ id: descriptionExpansionJobTable.id })
      .from(descriptionExpansionJobTable);
    const previousIds = new Set(before.map((row) => row.id));
    let workerStarted = false;
    let createdJobId: number | undefined;
    let finished: supertest.Response | undefined;
    try {
      await seedTestUser({ clerkUserId: secondAdminId, status: "approved", role: "admin" });
      // Match the state left by the manual-edit case, even when selected alone.
      await db.update(inventoryTable).set({ expandedDescription: "exact threshold result" })
        .where(eq(inventoryTable.id, fixtureIds[0]!));
      await db.update(inventoryTable).set({ expandedDescription: "high confidence result" })
        .where(eq(inventoryTable.id, fixtureIds[2]!));
      await releaseInventoryEligibilityLock?.();
      releaseInventoryEligibilityLock = undefined;
      await db.update(inventoryTable).set({ expandedDescription: null })
        .where(eq(inventoryTable.id, fixtureIds[3]!));
      releaseInventoryEligibilityLock = await acquireInventoryEligibilityLock();
      await protectCurrentlyEligibleRows();
      const instances = [
        { app, token },
        { app: independent.app, token: secondAdminId },
      ];
      const results = await Promise.all(instances.map((instance) =>
        supertest(instance.app).post("/api/inventory/description-expansion")
          .set("Authorization", `Bearer ${instance.token}`).send({})));
      const rows = await db.select({
        id: descriptionExpansionJobTable.id,
        status: descriptionExpansionJobTable.status,
        ownerId: descriptionExpansionJobTable.ownerId,
        leaseExpiresAt: descriptionExpansionJobTable.leaseExpiresAt,
      }).from(descriptionExpansionJobTable);
      const created = rows.filter((row) => !previousIds.has(row.id));
      for (const row of created) ownedJobIds.add(row.id);
      workerStarted = created.length > 0;
      expect(results.map((response) => response.status).sort()).toEqual([202, 409]);
      await concurrentStarted;
      expect(created).toHaveLength(1);
      expect(created[0]?.status).toBe("running");
      expect(created[0]?.ownerId).toEqual(expect.any(String));
      expect(created[0]?.leaseExpiresAt?.getTime()).toBeGreaterThan(Date.now());
      createdJobId = created[0]!.id;

      const observerIndex = results[0]!.status === 202 ? 1 : 0;
      const observer = instances[observerIndex]!;
      const observed = await supertest(observer.app)
        .get("/api/inventory/description-expansion/status")
        .set("Authorization", `Bearer ${observer.token}`).expect(200);
      expect(observed.body.status).toBe("running");
      expect(observed.body.running).toBe(true);

      await supertest(observer.app).post("/api/inventory/description-expansion")
        .set("Authorization", `Bearer ${observer.token}`).send({}).expect(409);
      const afterDuplicate = await db.select({
        status: descriptionExpansionJobTable.status,
        ownerId: descriptionExpansionJobTable.ownerId,
      }).from(descriptionExpansionJobTable)
        .where(eq(descriptionExpansionJobTable.id, created[0]!.id));
      expect(afterDuplicate[0]).toEqual({
        status: "running",
        ownerId: created[0]!.ownerId,
      });

      const stop = await supertest(observer.app).delete("/api/inventory/description-expansion")
        .set("Authorization", `Bearer ${observer.token}`).expect(200);
      expect(stop.body.job.status).toBe("stopping");
    } finally {
      releaseConcurrent();
      try {
        if (workerStarted) finished = await waitForJobFinished(token);
      } finally {
        await cleanupTestUser(secondAdminId);
      }
    }
    expect(finished?.body.processed).toBe(3);
    expect(finished?.body.saved).toBe(1);
    expect(finished?.body.discarded).toBe(1);
    expect(finished?.body.errors).toBe(1);
    const [terminal] = await db.select({
      status: descriptionExpansionJobTable.status,
      ownerId: descriptionExpansionJobTable.ownerId,
      processed: descriptionExpansionJobTable.processed,
    }).from(descriptionExpansionJobTable)
      .where(eq(descriptionExpansionJobTable.id, createdJobId!));
    expect(terminal).toEqual({
      status: "cancelled",
      ownerId: null,
      processed: 3,
    });
  }, TEST_TIMEOUT_MS);

  it("recovers only after a remote owner's persisted lease expires", async () => {
    const independent = getIndependentApiInstance();
    const client = await pool.connect();
    let ownsRemoteLock = false;
    let discardClient = false;
    let remoteId: number | undefined;
    try {
      const lock = await client.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock($1, $2) AS acquired",
        [...descriptionExpansionLockKeys],
      );
      ownsRemoteLock = lock.rows[0]?.acquired === true;
      expect(ownsRemoteLock).toBe(true);
      const [remote] = await db.insert(descriptionExpansionJobTable)
        .values({
          status: "running",
          ownerId: "live-owner-on-another-api-instance",
          leaseExpiresAt: sql`now() + interval '1 minute'`,
        })
        .returning({ id: descriptionExpansionJobTable.id });
      remoteId = remote!.id;
      ownedJobIds.add(remoteId);
      const token = makeAdminToken();
      const status = await supertest(independent.app)
        .get("/api/inventory/description-expansion/status")
        .set("Authorization", `Bearer ${token}`).expect(200);
      expect(status.body.status).toBe("running");
      expect(status.body.running).toBe(true);
      await supertest(independent.app).post("/api/inventory/description-expansion")
        .set("Authorization", `Bearer ${token}`).send({}).expect(409);
      const stop = await supertest(independent.app).delete("/api/inventory/description-expansion")
        .set("Authorization", `Bearer ${token}`).expect(200);
      expect(stop.body.job.status).toBe("stopping");
      expect(stop.body.job.stopRequested).toBe(true);
      const [stillLive] = await db.select({
        status: descriptionExpansionJobTable.status,
        ownerId: descriptionExpansionJobTable.ownerId,
        leaseExpiresAt: descriptionExpansionJobTable.leaseExpiresAt,
      })
        .from(descriptionExpansionJobTable)
        .where(eq(descriptionExpansionJobTable.id, remote!.id));
      expect(stillLive?.status).toBe("stopping");
      expect(stillLive?.ownerId).toBe("live-owner-on-another-api-instance");
      expect(stillLive?.leaseExpiresAt?.getTime()).toBeGreaterThan(Date.now());
    } finally {
      try {
        if (ownsRemoteLock) {
          const unlocked = await client.query<{ unlocked: boolean }>(
            "SELECT pg_advisory_unlock($1, $2) AS unlocked",
            [...descriptionExpansionLockKeys],
          );
          ownsRemoteLock = false;
          expect(unlocked.rows[0]?.unlocked).toBe(true);
        }
      } catch (error) {
        discardClient = true;
        throw error;
      } finally {
        // A connection with uncertain advisory-lock state must not re-enter
        // the shared pool and leak its session lock to another test invocation.
        client.release(discardClient);
      }
    }
    const token = makeAdminToken();
    const beforeExpiry = await supertest(independent.app)
      .get("/api/inventory/description-expansion/status")
      .set("Authorization", `Bearer ${token}`).expect(200);
    expect(beforeExpiry.body.status).toBe("stopping");
    expect(beforeExpiry.body.running).toBe(true);

    await db.update(descriptionExpansionJobTable)
      .set({ leaseExpiresAt: sql`now() - interval '1 second'` })
      .where(eq(descriptionExpansionJobTable.id, remoteId!));
    const afterExpiry = await supertest(independent.app)
      .get("/api/inventory/description-expansion/status")
      .set("Authorization", `Bearer ${token}`).expect(200);
    expect(afterExpiry.body.status).toBe("failed");
    expect(afterExpiry.body.running).toBe(false);
    const [recovered] = await db.select({
      ownerId: descriptionExpansionJobTable.ownerId,
      leaseExpiresAt: descriptionExpansionJobTable.leaseExpiresAt,
    }).from(descriptionExpansionJobTable)
      .where(eq(descriptionExpansionJobTable.id, remoteId!));
    expect(recovered).toEqual({ ownerId: null, leaseExpiresAt: null });
  }, TEST_TIMEOUT_MS);
});