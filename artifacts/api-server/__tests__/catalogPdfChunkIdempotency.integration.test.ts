/**
 * Integration tests for the idempotency guard in the PDF resume endpoint.
 *
 * Covers:
 *   POST /api/admin/catalog-pdf/:jobId/resume — idempotency guard behaviour
 *     when a client retries a chunk that was already fully processed.
 *
 * Completed chunks replay without side effects; failed jobs must either
 * continue partial progress or roll back an uncertain fully-counted attempt.
 */

// ── Module mocks — must be declared before any imports ────────────────────────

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

jest.mock("../src/utils/pdfProcessor", () => ({
  extractPdfPages: jest.fn(),
  validatePdf: jest.fn(),
}));

jest.mock("../src/utils/catalogExtractor", () => {
  const actual = jest.requireActual<typeof import("../src/utils/catalogExtractor")>(
    "../src/utils/catalogExtractor",
  );
  return {
    ...actual,
    extractCatalogPage: jest.fn(),
  };
});

jest.mock("../src/utils/catalogMatcher", () => ({
  matchCatalogNumber: jest.fn(),
}));

jest.mock("../src/lib/objectStorage", () => ({
  uploadCatalogImage: jest.fn(),
}));

// ── Imports ───────────────────────────────────────────────────────────────────

import supertest from "supertest";
import app from "../src/app";
import { ADMIN_TEST_USER_ID, signAdminToken } from "./helpers/adminAuth";
import { db, catalogPdfJobTable, inventoryTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { bestEffortFixtureCleanup, cleanupTestUser, seedTestUser, workerQualifiedUserId } from "./helpers/testDb";
import { extractPdfPages } from "../src/utils/pdfProcessor";
import { extractCatalogPage } from "../src/utils/catalogExtractor";
import { SHUTDOWN_ERROR_MESSAGE, awaitJobTermination } from "../src/routes/catalogPdf";

// ── Typed mocks ───────────────────────────────────────────────────────────────

const mockExtractPdfPages = extractPdfPages as jest.MockedFunction<typeof extractPdfPages>;
const mockExtractCatalogPage = extractCatalogPage as jest.MockedFunction<typeof extractCatalogPage>;

// ── Shared constants ──────────────────────────────────────────────────────────

const ADMIN_SECRET = "jest-chunk-idempotency-secret";
const VENDOR = "JEST-IDEMPOTENCY-VENDOR";
const STUB_PDF_B64 = Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
const OTHER_ADMIN = workerQualifiedUserId("chunk-idempotency-other");

// ── State ─────────────────────────────────────────────────────────────────────

let adminToken: string;
const seededJobIds: number[] = [];
const seededInventoryIds: number[] = [];

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeFakePages(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    pageNum: i,
    text: `idempotency-page-${i}`,
    images: [] as Buffer[],
    isRendered: false,
    pageWidth: 0,
    pageHeight: 0,
  }));
}

async function seedJob(
  overrides: Partial<typeof catalogPdfJobTable.$inferInsert>,
): Promise<number> {
  const [row] = await db
    .insert(catalogPdfJobTable)
    .values({
      vendor: VENDOR,
      filename: "jest-idempotency.pdf",
      ownerClerkUserId: ADMIN_TEST_USER_ID,
      status: "failed",
      processedPages: 0,
      matchedParts: 0,
      ...overrides,
    })
    .returning({ id: catalogPdfJobTable.id });
  if (!row) throw new Error("Failed to seed job");
  seededJobIds.push(row.id);
  return row.id;
}

async function readJobRow(jobId: number) {
  const [row] = await db
    .select({
      status: catalogPdfJobTable.status,
      processedPages: catalogPdfJobTable.processedPages,
    })
    .from(catalogPdfJobTable)
    .where(eq(catalogPdfJobTable.id, jobId))
    .limit(1);
  if (!row) throw new Error(`Job ${jobId} not found`);
  return row;
}

async function seedInventory(jobId: number): Promise<number> {
  const [row] = await db.insert(inventoryTable).values({
    vendor: VENDOR,
    catalog: `JEST-IDEMPOTENCY-${jobId}`,
    description: "Existing catalog item",
    imageSource: "pdf_extraction",
    catalogPdfJobId: jobId,
    binLocations: [],
    aiKeywords: [],
  }).returning({ id: inventoryTable.id });
  if (!row) throw new Error("Failed to seed inventory");
  seededInventoryIds.push(row.id);
  return row.id;
}

async function inventoryIds(jobId: number): Promise<number[]> {
  const rows = await db.select({ id: inventoryTable.id }).from(inventoryTable)
    .where(eq(inventoryTable.catalogPdfJobId, jobId));
  return rows.map((row) => row.id);
}

// ── Setup / teardown ──────────────────────────────────────────────────────────

beforeAll(async () => {
  process.env.ADMIN_PASSWORD = ADMIN_SECRET;
  adminToken = signAdminToken(Date.now(), ADMIN_SECRET);
  await seedTestUser({ clerkUserId: OTHER_ADMIN, role: "admin" });
  mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });
}, 15_000);

afterEach(() => {
  jest.clearAllMocks();
  mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });
});

afterAll(async () => {
  await Promise.all(seededJobIds.map((jobId) => awaitJobTermination(jobId)));
  if (seededInventoryIds.length > 0) {
    await bestEffortFixtureCleanup("catalog PDF idempotency inventory", async () => {
      await db.delete(inventoryTable).where(inArray(inventoryTable.id, seededInventoryIds));
    });
  }
  if (seededJobIds.length > 0) {
    await bestEffortFixtureCleanup("catalog PDF idempotency jobs", async () => {
      await db.delete(catalogPdfJobTable).where(inArray(catalogPdfJobTable.id, seededJobIds));
    });
  }
  await cleanupTestUser(OTHER_ADMIN);
}, 15_000);

// -----------------------------------------------------------------------------
// Suite 1: Completed chunk retries are no-ops
// -----------------------------------------------------------------------------

describe("POST /api/admin/catalog-pdf/:jobId/resume — idempotency guard for duplicate chunk retry", () => {
  it(
    "returns 200 with no writes for a completed first chunk at offset zero",
    async () => {
      const jobId = await seedJob({
        status: "done",
        processedPages: 5,
        totalPages: 5,
      });
      const itemId = await seedInventory(jobId);

      const res = await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: 5 })
        .expect(200);

      expect(res.body.message).toBe("Chunk already processed, no-op");
      expect(res.body.jobId).toBe(String(jobId));
      expect(res.body.resumeFromPage).toBe(5);
      expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 5 });
      expect(await inventoryIds(jobId)).toEqual([itemId]);
      expect(mockExtractPdfPages).not.toHaveBeenCalled();
      expect(mockExtractCatalogPage).not.toHaveBeenCalled();
    },
    15_000,
  );

  it(
    "leaves a completed later chunk and its inventory untouched",
    async () => {
      const parentId = await seedJob({ status: "done", chunkCount: 2, processedPages: 10 });
      const jobId = await seedJob({
        status: "done",
        parentJobId: parentId,
        chunkIndex: 1,
        chunkCount: 2,
        processedPages: 10,
        totalPages: 5,
        pageOffset: 5,
      });
      const itemId = await seedInventory(jobId);

      const res = await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 5, chunkPageCount: 5 })
        .expect(200);

      expect(res.body).toMatchObject({ message: "Chunk already processed, no-op", resumeFromPage: 10 });
      expect(mockExtractPdfPages).not.toHaveBeenCalled();
      expect(mockExtractCatalogPage).not.toHaveBeenCalled();
      expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 10 });
      expect(await inventoryIds(jobId)).toEqual([itemId]);
    },
    15_000,
  );

  it("acknowledges a fully processed chunk with image errors without repeating any work", async () => {
    const jobId = await seedJob({
      status: "done_with_errors",
      processedPages: 5,
      totalPages: 5,
      errorMessage: "image_upload_failed",
    });
    const itemId = await seedInventory(jobId);

    const res = await supertest(app)
      .post(`/api/admin/catalog-pdf/${jobId}/resume`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: 5 })
      .expect(200);

    expect(res.body).toMatchObject({ message: "Chunk already processed, no-op", resumeFromPage: 5 });
    expect(await readJobRow(jobId)).toEqual({ status: "done_with_errors", processedPages: 5 });
    expect(await inventoryIds(jobId)).toEqual([itemId]);
    expect(mockExtractPdfPages).not.toHaveBeenCalled();
    expect(mockExtractCatalogPage).not.toHaveBeenCalled();
  }, 15_000);

  it(
    "does not expose an owned completed job to a different admin",
    async () => {
      const jobId = await seedJob({
        status: "done",
        processedPages: 5,
        totalPages: 5,
      });
      const itemId = await seedInventory(jobId);

      await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${OTHER_ADMIN}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: 5 })
        .expect(404);

      expect(mockExtractPdfPages).not.toHaveBeenCalled();
      expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 5 });
      expect(await inventoryIds(jobId)).toEqual([itemId]);
    },
    15_000,
  );
  it("still requires a PDF payload for completed replays", async () => {
    const jobId = await seedJob({ status: "done", processedPages: 5 });
    await supertest(app).post(`/api/admin/catalog-pdf/${jobId}/resume`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ chunkPageOffset: 0, chunkPageCount: 5 }).expect(400);
    expect(mockExtractPdfPages).not.toHaveBeenCalled();
    expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 5 });
  });
});

// -----------------------------------------------------------------------------
// Suite 2: Partial chunk — guard does NOT fire, normal processing continues
// -----------------------------------------------------------------------------

describe("POST /api/admin/catalog-pdf/:jobId/resume — partial chunk bypasses idempotency guard", () => {
  it("rolls back and reprocesses a failed chunk even when its page count looks complete", async () => {
    const jobId = await seedJob({
      status: "failed", processedPages: 3, totalPages: 3,
      errorMessage: "Last page failed to commit",
    });
    const staleItem = await seedInventory(jobId);
    mockExtractPdfPages.mockResolvedValueOnce(makeFakePages(3));

    const res = await supertest(app).post(`/api/admin/catalog-pdf/${jobId}/resume`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: 3 })
      .expect(200);
    expect(res.body).toMatchObject({ message: "Job resuming", resumeFromPage: 0 });
    await awaitJobTermination(jobId);
    expect(mockExtractPdfPages).toHaveBeenCalledTimes(1);
    expect(mockExtractCatalogPage).toHaveBeenCalledTimes(3);
    expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 3 });
    expect(await inventoryIds(jobId)).not.toContain(staleItem);
  }, 20_000);

  it(
    "processes remaining pages when processedPages < chunkPageOffset + chunkPageCount",
    async () => {
      // processedPages=2, chunkPageOffset=0, chunkPageCount=5 → 2 < 5, guard does not fire.
      // The chunk has 5 pages; the first 2 were already processed, so 3 remain.
      const CHUNK_PAGES = 5;
      const ALREADY_PROCESSED = 2;

      const jobId = await seedJob({
        status: "failed",
        processedPages: ALREADY_PROCESSED,
        totalPages: CHUNK_PAGES,
        errorMessage: SHUTDOWN_ERROR_MESSAGE,
      });

      mockExtractPdfPages.mockResolvedValueOnce(makeFakePages(CHUNK_PAGES));

      await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: CHUNK_PAGES })
        .expect(200);

      await awaitJobTermination(jobId);
      expect((await readJobRow(jobId)).status).toBe("done");

      // Processing should have resumed from page 2, so 3 pages are extracted.
      const remainingPages = CHUNK_PAGES - ALREADY_PROCESSED;
      expect(mockExtractCatalogPage).toHaveBeenCalledTimes(remainingPages);

      const row = await readJobRow(jobId);
      expect(row.processedPages).toBe(ALREADY_PROCESSED + remainingPages);
    },
    20_000,
  );

  it(
    "does not return 'Chunk already processed, no-op' for a partial chunk",
    async () => {
      // processedPages=1, chunkPageOffset=0, chunkPageCount=4 → 1 < 4, no guard.
      const jobId = await seedJob({
        status: "failed",
        processedPages: 1,
        totalPages: 4,
        errorMessage: "Early crash",
      });

      mockExtractPdfPages.mockResolvedValueOnce(makeFakePages(4));

      const res = await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: 4 })
        .expect(200);

      expect(res.body.message).not.toBe("Chunk already processed, no-op");
      expect(res.body.message).toBe("Job resuming");

      await awaitJobTermination(jobId);
      expect((await readJobRow(jobId)).status).toBe("done");
    },
    20_000,
  );
});

// -----------------------------------------------------------------------------
// Suite 3: Without a usable chunk count, failed attempts are never no-ops
// -----------------------------------------------------------------------------

describe("POST /api/admin/catalog-pdf/:jobId/resume — legacy client omitting chunkPageCount", () => {
  it(
    "bypasses the idempotency guard and resumes normally when chunkPageCount is absent",
    async () => {
      // The stored page count still identifies a fully counted failed attempt.
      const CHUNK_PAGES = 3;
      const ALREADY_PROCESSED = 3;

      const jobId = await seedJob({
        status: "failed",
        processedPages: ALREADY_PROCESSED,
        totalPages: CHUNK_PAGES,
        errorMessage: "Legacy client retry",
      });

      mockExtractPdfPages.mockResolvedValueOnce(makeFakePages(CHUNK_PAGES));

      const res = await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0 })
        .expect(200);

      // Must not return the no-op message — guard was bypassed.
      expect(res.body.message).not.toBe("Chunk already processed, no-op");
      expect(res.body.message).toBe("Job resuming");

      await awaitJobTermination(jobId);

      // extractPdfPages must have been called — the resume proceeded normally.
      expect(mockExtractPdfPages).toHaveBeenCalledTimes(1);
      expect(mockExtractCatalogPage).toHaveBeenCalledTimes(CHUNK_PAGES);
      expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 3 });
    },
    20_000,
  );

  it(
    "bypasses the guard when chunkPageCount is explicitly null",
    async () => {
      const jobId = await seedJob({
        status: "failed",
        processedPages: 5,
        totalPages: 5,
        errorMessage: "Null chunkPageCount retry",
      });

      mockExtractPdfPages.mockResolvedValueOnce(makeFakePages(5));

      const res = await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: null })
        .expect(200);

      expect(res.body.message).not.toBe("Chunk already processed, no-op");

      await awaitJobTermination(jobId);
      expect(mockExtractPdfPages).toHaveBeenCalledTimes(1);
      expect(mockExtractCatalogPage).toHaveBeenCalledTimes(5);
      expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 5 });
    },
    20_000,
  );

  it(
    "bypasses the guard when chunkPageCount is zero (treated as absent)",
    async () => {
      // chunkPageCount=0 is not a valid positive count so is treated as null.
      const jobId = await seedJob({
        status: "failed",
        processedPages: 5,
        totalPages: 5,
        errorMessage: "Zero chunkPageCount retry",
      });

      mockExtractPdfPages.mockResolvedValueOnce(makeFakePages(5));

      const res = await supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: STUB_PDF_B64, chunkPageOffset: 0, chunkPageCount: 0 })
        .expect(200);

      expect(res.body.message).not.toBe("Chunk already processed, no-op");

      await awaitJobTermination(jobId);
      expect(mockExtractPdfPages).toHaveBeenCalledTimes(1);
      expect(mockExtractCatalogPage).toHaveBeenCalledTimes(5);
      expect(await readJobRow(jobId)).toEqual({ status: "done", processedPages: 5 });
    },
    20_000,
  );
});
