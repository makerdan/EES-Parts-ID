/**
 * Integration tests verifying that POST /admin/catalog-pdf returns immediately
 * even when extractPdfPages and processPdfPages are slow.
 *
 * Both extractPdfPages (full PDF rendering) and the per-page AI loop
 * (extractCatalogPage) now run inside a setImmediate background task. The HTTP
 * handler only does a fast validatePdf check before responding with 200.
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
import { signAdminToken } from "./helpers/adminAuth";
import { db, catalogPdfJobTable } from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import { bestEffortFixtureCleanup } from "./helpers/testDb";
import { extractPdfPages } from "../src/utils/pdfProcessor";
import { extractCatalogPage } from "../src/utils/catalogExtractor";
import { awaitJobTermination } from "../src/routes/catalogPdf";

// ── Typed mock handles ─────────────────────────────────────────────────────────

const mockExtractPdfPages = extractPdfPages as jest.MockedFunction<typeof extractPdfPages>;
const mockExtractCatalogPage = extractCatalogPage as jest.MockedFunction<typeof extractCatalogPage>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function withDeferredWorker(
  release: () => void,
  run: (
    trackJob: (id: number) => void,
    trackRequest: (request: PromiseLike<unknown>) => void,
  ) => Promise<void>,
): Promise<void> {
  let jobId: number | undefined;
  const pendingRequests: Promise<void>[] = [];
  try {
    await run(
      (id) => { jobId = id; },
      (request) => {
        pendingRequests.push(Promise.resolve(request).then(() => undefined, () => undefined));
      },
    );
  } finally {
    release();
    await Promise.all(pendingRequests);
    if (jobId !== undefined) {
      // The response may arrive before setImmediate registers the background loop.
      await new Promise<void>((resolve) => setImmediate(resolve));
      await awaitJobTermination(jobId);
    }
  }
}

function withinDeadline<T>(
  promise: PromiseLike<T>,
  deadlineMs: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} exceeded ${deadlineMs}ms`)), deadlineMs);
  });
  return Promise.race([Promise.resolve(promise), deadline]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// ── Constants ─────────────────────────────────────────────────────────────────

const ADMIN_SECRET = "jest-bg-processing-secret";
const VENDOR = "JEST-BG-PROC-VENDOR";
const FAKE_PDF_BASE64 = Buffer.alloc(16).toString("base64");

const ONE_FAKE_PAGE = [
  { pageNum: 1, text: "page text", images: [], isRendered: false, pageWidth: 0, pageHeight: 0 },
];

const RESPONSE_DEADLINE_MS = 2_000;

// ── State ─────────────────────────────────────────────────────────────────────

let adminToken: string;
const seededJobIds: number[] = [];
const _origAdminPassword = process.env.ADMIN_PASSWORD;

// ── Setup / teardown ──────────────────────────────────────────────────────────

beforeAll(async () => {
  process.env.ADMIN_PASSWORD = ADMIN_SECRET;
  adminToken = signAdminToken(Date.now(), ADMIN_SECRET);
}, 15_000);

afterEach(async () => {
  try {
    const activeRows = await db
      .select({ id: catalogPdfJobTable.id })
      .from(catalogPdfJobTable)
      .where(and(
        eq(catalogPdfJobTable.ownerClerkUserId, adminToken),
        eq(catalogPdfJobTable.vendor, VENDOR),
        inArray(catalogPdfJobTable.status, ["pending", "processing"]),
      ));
    const activeIds = activeRows.map((row) => row.id);
    if (activeIds.length > 0) {
      await db
        .update(catalogPdfJobTable)
        .set({ status: "cancelled", finishedAt: new Date() })
        .where(and(
          inArray(catalogPdfJobTable.id, activeIds),
          inArray(catalogPdfJobTable.status, ["pending", "processing"]),
        ));
      await Promise.all(activeIds.map((jobId) => awaitJobTermination(jobId)));
    }
  } finally {
    jest.clearAllMocks();
  }
});

afterAll(async () => {
  if (seededJobIds.length > 0) {
    await bestEffortFixtureCleanup("catalog PDF background jobs cancellation", async () => {
      await db.update(catalogPdfJobTable)
        .set({ status: "cancelled", finishedAt: new Date() })
        .where(and(
          inArray(catalogPdfJobTable.id, seededJobIds),
          inArray(catalogPdfJobTable.status, ["pending", "processing"]),
        ));
    });
    await bestEffortFixtureCleanup("catalog PDF background jobs", async () => {
      await db
        .delete(catalogPdfJobTable)
        .where(inArray(catalogPdfJobTable.id, seededJobIds));
    });
  }

  if (_origAdminPassword === undefined) {
    delete process.env.ADMIN_PASSWORD;
  } else {
    process.env.ADMIN_PASSWORD = _origAdminPassword;
  }
}, 15_000);

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1: POST responds before extractPdfPages finishes
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /catalog-pdf — responds before extractPdfPages finishes", () => {
  it("responds within 2 seconds even when extractPdfPages never resolves within the test window", async () => {
    // validatePdf passes (mocked to no-op), extractPdfPages never resolves —
    // simulating a hung pdftoppm call for a very large PDF.
    const extraction = deferred<Awaited<ReturnType<typeof extractPdfPages>>>();
    const extractionStarted = deferred<void>();
    mockExtractPdfPages.mockImplementation(() => {
      extractionStarted.resolve(undefined);
      return extraction.promise;
    });
    mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });

    await withDeferredWorker(() => extraction.resolve(ONE_FAKE_PAGE), async (trackJob, trackRequest) => {
      const start = Date.now();
      const responsePromise = supertest(app)
        .post("/api/admin/catalog-pdf")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: FAKE_PDF_BASE64, vendor: VENDOR })
        .timeout(RESPONSE_DEADLINE_MS + 500);
      trackRequest(responsePromise);
      const res = await withinDeadline(responsePromise, RESPONSE_DEADLINE_MS, "Initial catalog upload");
      const elapsed = Date.now() - start;
      const jobId = Number(res.body.jobId);
      if (Number.isFinite(jobId)) {
        seededJobIds.push(jobId);
        trackJob(jobId);
      }

      expect(res.status).toBe(200);
      expect(res.body.jobId).toBe(String(jobId));
      expect(res.body.message).toMatch(/job started/i);
      expect(elapsed).toBeLessThan(RESPONSE_DEADLINE_MS);
      await withinDeadline(extractionStarted.promise, RESPONSE_DEADLINE_MS, "Background PDF extraction start");
    });
  });

  it("releases extraction and waits for its worker even if a response assertion fails", async () => {
    const extraction = deferred<Awaited<ReturnType<typeof extractPdfPages>>>();
    mockExtractPdfPages.mockReturnValue(extraction.promise);
    mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });
    let jobId: number | undefined;

    await expect(withDeferredWorker(() => extraction.resolve(ONE_FAKE_PAGE), async (trackJob, trackRequest) => {
      const responsePromise = supertest(app)
        .post("/api/admin/catalog-pdf")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: FAKE_PDF_BASE64, vendor: VENDOR })
        .timeout(RESPONSE_DEADLINE_MS + 500);
      trackRequest(responsePromise);
      const res = await responsePromise;
      jobId = Number(res.body.jobId);
      seededJobIds.push(jobId);
      trackJob(jobId);
      // Exercise the real assertion-failure path, not a manually thrown error.
      expect(res.status).toBe(418);
    })).rejects.toThrow();

    expect(jobId).toBeDefined();
    expect(mockExtractPdfPages).toHaveBeenCalledTimes(1);
    expect(mockExtractCatalogPage).toHaveBeenCalledTimes(1);
    const [row] = await db
      .select({ status: catalogPdfJobTable.status })
      .from(catalogPdfJobTable)
      .where(eq(catalogPdfJobTable.id, jobId!))
      .limit(1);
    expect(row?.status).toBe("done");
  });

  it("returns parent and child IDs before extraction completes when creating the first chunk", async () => {
    const extraction = deferred<Awaited<ReturnType<typeof extractPdfPages>>>();
    const extractionStarted = deferred<void>();
    mockExtractPdfPages.mockImplementation(() => {
      extractionStarted.resolve(undefined);
      return extraction.promise;
    });
    mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });

    await withDeferredWorker(() => extraction.resolve(ONE_FAKE_PAGE), async (trackJob, trackRequest) => {
      const start = Date.now();
      const responsePromise = supertest(app)
        .post("/api/admin/catalog-pdf")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          pdfBase64: FAKE_PDF_BASE64,
          vendor: VENDOR,
          chunkIndex: 0,
          chunkCount: 2,
        })
        .timeout(RESPONSE_DEADLINE_MS + 500);
      trackRequest(responsePromise);
      const res = await withinDeadline(responsePromise, RESPONSE_DEADLINE_MS, "Chunk catalog upload");
      const elapsed = Date.now() - start;
      const parentJobId = Number(res.body.jobId);
      const chunkJobId = Number(res.body.chunkJobId);
      if (Number.isFinite(parentJobId)) seededJobIds.push(parentJobId);
      if (Number.isFinite(chunkJobId)) {
        seededJobIds.push(chunkJobId);
        trackJob(chunkJobId);
      }

      expect(res.status).toBe(200);
      expect(res.body.jobId).toBe(String(parentJobId));
      expect(res.body.chunkJobId).toBe(String(chunkJobId));
      expect(elapsed).toBeLessThan(RESPONSE_DEADLINE_MS);
      const [createdChunk] = await db
        .select({ parentJobId: catalogPdfJobTable.parentJobId })
        .from(catalogPdfJobTable)
        .where(eq(catalogPdfJobTable.id, chunkJobId))
        .limit(1);
      expect(createdChunk?.parentJobId).toBe(parentJobId);
      await withinDeadline(extractionStarted.promise, RESPONSE_DEADLINE_MS, "Background chunk extraction start");
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2: POST responds before processPdfPages (extractCatalogPage) finishes
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /catalog-pdf — responds before processPdfPages finishes", () => {
  it("passes the manual fallback choice to the initial job's page extractor", async () => {
    mockExtractPdfPages.mockResolvedValueOnce(ONE_FAKE_PAGE);
    mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });

    const res = await supertest(app)
      .post("/api/admin/catalog-pdf")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("x-use-openai-fallback", "true")
      .send({ pdfBase64: FAKE_PDF_BASE64, vendor: VENDOR })
      .expect(200);
    seededJobIds.push(Number(res.body.jobId));
    await awaitJobTermination(Number(res.body.jobId));
    expect(mockExtractCatalogPage).toHaveBeenCalledWith(
      ONE_FAKE_PAGE[0]!.text, ONE_FAKE_PAGE[0]!.images, VENDOR, true,
    );
  });

  it("responds within 2 seconds even when extractCatalogPage never resolves", async () => {
    mockExtractPdfPages.mockResolvedValueOnce(ONE_FAKE_PAGE);
    const extraction = deferred<Awaited<ReturnType<typeof extractCatalogPage>>>();
    const pageExtractionStarted = deferred<void>();
    mockExtractCatalogPage.mockImplementation(() => {
      pageExtractionStarted.resolve(undefined);
      return extraction.promise;
    });

    await withDeferredWorker(() => extraction.resolve({ entries: [], rawText: "" }), async (trackJob, trackRequest) => {
      const start = Date.now();
      const responsePromise = supertest(app)
        .post("/api/admin/catalog-pdf")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: FAKE_PDF_BASE64, vendor: VENDOR })
        .timeout(RESPONSE_DEADLINE_MS + 500);
      trackRequest(responsePromise);
      const res = await withinDeadline(responsePromise, RESPONSE_DEADLINE_MS, "Upload with stalled page extraction");
      const elapsed = Date.now() - start;
      const jobId = Number(res.body.jobId);
      if (Number.isFinite(jobId)) {
        seededJobIds.push(jobId);
        trackJob(jobId);
      }
      expect(res.status).toBe(200);
      expect(res.body.jobId).toBe(String(jobId));
      expect(elapsed).toBeLessThan(RESPONSE_DEADLINE_MS);
      await withinDeadline(pageExtractionStarted.promise, RESPONSE_DEADLINE_MS, "Background page extractor start");
    });
  });

  it("job has status=processing immediately after the 200 response is received", async () => {
    mockExtractPdfPages.mockResolvedValueOnce(ONE_FAKE_PAGE);
    const processing = deferred<Awaited<ReturnType<typeof extractCatalogPage>>>();
    const pageExtractionStarted = deferred<void>();
    mockExtractCatalogPage.mockImplementation(() => {
      pageExtractionStarted.resolve(undefined);
      return processing.promise;
    });

    await withDeferredWorker(() => processing.resolve({ entries: [], rawText: "" }), async (trackJob, trackRequest) => {
      const responsePromise = supertest(app)
        .post("/api/admin/catalog-pdf")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: FAKE_PDF_BASE64, vendor: VENDOR })
        .timeout(RESPONSE_DEADLINE_MS + 500);
      trackRequest(responsePromise);
      const res = await withinDeadline(responsePromise, RESPONSE_DEADLINE_MS, "Upload with stalled page processing");
      const jobId = Number(res.body.jobId);
      if (Number.isFinite(jobId)) {
        seededJobIds.push(jobId);
        trackJob(jobId);
      }
      expect(res.status).toBe(200);
      expect(res.body.jobId).toBe(String(jobId));

      const [row] = await db
        .select({ status: catalogPdfJobTable.status })
        .from(catalogPdfJobTable)
        .where(eq(catalogPdfJobTable.id, jobId))
        .limit(1);

      expect(row?.status).toBe("processing");
      await withinDeadline(pageExtractionStarted.promise, RESPONSE_DEADLINE_MS, "Background page extractor start");
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3: Resume endpoint also responds immediately
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /catalog-pdf/:jobId/resume — responds immediately", () => {
  async function seedFailedJob(): Promise<number> {
    const [row] = await db
      .insert(catalogPdfJobTable)
      .values({
        ownerClerkUserId: adminToken,
        vendor: VENDOR,
        filename: "bg-resume-test.pdf",
        status: "failed",
        processedPages: 0,
        matchedParts: 0,
        errorMessage: "Simulated prior failure",
      })
      .returning({ id: catalogPdfJobTable.id });
    if (!row) throw new Error("Failed to seed job");
    seededJobIds.push(row.id);
    return row.id;
  }

  it("responds within 2 seconds even when extractPdfPages never resolves", async () => {
    const jobId = await seedFailedJob();
    const extraction = deferred<Awaited<ReturnType<typeof extractPdfPages>>>();
    const extractionStarted = deferred<void>();
    mockExtractPdfPages.mockImplementation(() => {
      extractionStarted.resolve(undefined);
      return extraction.promise;
    });
    mockExtractCatalogPage.mockResolvedValue({ entries: [], rawText: "" });

    await withDeferredWorker(() => extraction.resolve(ONE_FAKE_PAGE), async (trackJob, trackRequest) => {
      const start = Date.now();
      const responsePromise = supertest(app)
        .post(`/api/admin/catalog-pdf/${jobId}/resume`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pdfBase64: FAKE_PDF_BASE64 })
        .timeout(RESPONSE_DEADLINE_MS + 500);
      trackRequest(responsePromise);
      const res = await withinDeadline(responsePromise, RESPONSE_DEADLINE_MS, "Catalog PDF resume");
      const elapsed = Date.now() - start;
      trackJob(jobId);
      expect(res.status).toBe(200);
      expect(res.body.jobId).toBe(String(jobId));
      expect(elapsed).toBeLessThan(RESPONSE_DEADLINE_MS);
      await withinDeadline(extractionStarted.promise, RESPONSE_DEADLINE_MS, "Background resume extraction start");
    });
  });
});
