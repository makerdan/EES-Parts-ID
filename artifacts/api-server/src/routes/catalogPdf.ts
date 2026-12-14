/**
 * POST /api/admin/catalog-pdf
 *   Accept a base64-encoded PDF + vendor name. Supports both single-chunk
 *   (legacy) and multi-chunk uploads. For multi-chunk uploads the client
 *   sends chunkIndex / chunkCount / parentJobId / pageOffset fields; the
 *   server creates one parent job and one child job per chunk. Returns a
 *   jobId for polling (always the parent job ID for multi-chunk uploads).
 *
 * GET /api/admin/catalog-pdf/:jobId/status
 *   Return the current progress of a running or completed job. For parent
 *   jobs, aggregates progress across all child jobs in real time.
 *
 * GET /api/admin/catalog-pdf/reviews
 *   List all inventory items where imageSource = 'pdf_extraction', grouped
 *   by job. Supports ?jobId=<n> to filter to a single session.
 *
 * POST /api/admin/catalog-pdf/reviews/:id/revert
 *   Revert a single inventory item: restore previousDescription, clear
 *   imageUrl/imageSource/imageConfidence/catalogPdfJobId.
 */

import { catalogPdfJobTable, db, inventoryTable } from "@workspace/db";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { Router } from "express";

import {
  catalogPdfOwnerWhere,
  isCatalogPdfLegacyOwner,
  ownedCatalogPdfChildWhere,
  ownedCatalogPdfJobWhere,
} from "../lib/catalogPdfOwnership";
import {
  boundedErrorDiagnostic,
  boundedErrorStatus,
  boundedStoredErrorStatus,
  getLogger,
  logger,
} from "../lib/logger";
import { deletePrivateObjects, uploadCatalogImage } from "../lib/objectStorage";
import { PoeBotChainExhaustedError } from "../lib/poeBot";
import { catalogPdfUploadLimiter } from "../lib/rateLimiter";
import { getAdminClerkUserId, requireAdminAuth } from "../middlewares/requireAdminAuth";
import { isProviderPayloadTooLargeError } from "../utils/aiHelpers";
import { createBoundedPdfQueue } from "../utils/boundedPdfQueue";
import type { ImageRegion } from "../utils/catalogExtractor";
import { CatalogAiError, extractCatalogPage } from "../utils/catalogExtractor";
import { matchCatalogNumber } from "../utils/catalogMatcher";
import { extractPdfPages, MAX_CATALOG_PDF_BYTES, validatePdf } from "../utils/pdfProcessor";

// ── Background-job concurrency semaphore ──────────────────────────────────────
// Limits the number of PDF processing jobs that can run simultaneously in the
// background to prevent a single admin (or a stolen admin token) from
// enqueuing unlimited parallel AI and pdftoppm work.
const configuredPdfJobs = Number(process.env.MAX_CONCURRENT_PDF_JOBS ?? 2);
const MAX_CONCURRENT_PDF_JOBS = Number.isSafeInteger(configuredPdfJobs)
  ? Math.min(3, Math.max(1, configuredPdfJobs))
  : 2;
let activePdfJobs = 0;
const MAX_QUEUED_PDF_JOBS = 2;
const MAX_QUEUED_PDF_BYTES = MAX_QUEUED_PDF_JOBS * MAX_CATALOG_PDF_BYTES;
const queuedPdfJobs = createBoundedPdfQueue<{
  jobId: number; pdfBuffer: Buffer; vendor: string; log: typeof logger;
  onStarted?: () => Promise<void>;
}>(MAX_QUEUED_PDF_JOBS, MAX_QUEUED_PDF_BYTES);
const queuedPdfJobIds = new Set<number>();
const runningDurablePdfJobIds = new Set<number>();
let reservedPdfJobs = 0;
let reservedPdfBytes = 0;

/** Reserve admission before the durable completion transaction assembles the PDF. */
export function reserveCatalogPdfCapacity(bytes: number): (() => void) | null {
  const waiting = queuedPdfJobs.length + reservedPdfJobs;
  if (activePdfJobs + waiting >= MAX_CONCURRENT_PDF_JOBS + MAX_QUEUED_PDF_JOBS ||
      (waiting >= MAX_QUEUED_PDF_JOBS && activePdfJobs >= MAX_CONCURRENT_PDF_JOBS) ||
      (activePdfJobs >= MAX_CONCURRENT_PDF_JOBS && queuedPdfJobs.bytes + reservedPdfBytes + bytes > MAX_QUEUED_PDF_BYTES)) {
    return null;
  }
  reservedPdfJobs++;
  reservedPdfBytes += bytes;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    reservedPdfJobs--;
    reservedPdfBytes -= bytes;
  };
}

function drainPdfQueue(): void {
  while (activePdfJobs < MAX_CONCURRENT_PDF_JOBS && queuedPdfJobs.length) {
    const next = queuedPdfJobs.take()!;
    queuedPdfJobIds.delete(next.jobId);
    launchCatalogPdfBuffer(next.jobId, next.pdfBuffer, next.vendor, next.log, next.onStarted);
  }
}

// ── In-memory AI raw log store (in-session only, not persisted to DB) ─────────
// Keyed by job ID (child job or single-upload job). Entries are appended as
// each page is processed. The status endpoint aggregates across child jobs for
// parent (multi-chunk) jobs.
//
// Each record carries a createdAt timestamp so the TTL sweep below can evict
// orphaned entries (e.g. jobs whose client never polled for their logs).
interface AiRawLogRecord {
  createdAt: number;
  entries: Array<{ page: number; text: string }>;
}
const aiRawLogStore = new Map<number, AiRawLogRecord>();

function appendAiRawLog(jobId: number, page: number, text: string): void {
  let record = aiRawLogStore.get(jobId);
  if (!record) {
    record = { createdAt: Date.now(), entries: [] };
    aiRawLogStore.set(jobId, record);
  }
  record.entries.push({ page, text });
}

// Evict entries older than 1 hour every 10 minutes to bound memory on
// long-lived server instances (jobs whose client never polled for their logs).
const AI_RAW_LOG_TTL_MS = 60 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [jobId, record] of aiRawLogStore) {
    if (now - record.createdAt > AI_RAW_LOG_TTL_MS) {
      aiRawLogStore.delete(jobId);
    }
  }
}, 10 * 60 * 1000).unref();

const router = Router();

async function cleanupPrivateObjects(
  paths: Array<string | null | undefined>,
): Promise<void> {
  // Isolated route tests may provide a reduced storage mock. Production always
  // has the helper, while this guard keeps those tests focused on DB behavior.
  if (typeof deletePrivateObjects === "function") {
    await deletePrivateObjects(paths);
  }
}

async function cleanupReplacedPhotos(paths: Array<string | null | undefined>): Promise<void> {
  for (const path of new Set(paths.filter((value): value is string => Boolean(value)))) {
    // A photo may be used by both slots or another item. Never delete an
    // object while any committed inventory reference still points to it.
    const referenced = await db.select({ id: inventoryTable.id })
      .from(inventoryTable)
      .where(or(
        eq(inventoryTable.imageUrl, path),
        eq(inventoryTable.imageUrl2, path),
        and(eq(inventoryTable.previousPhotoSnapshot, true), or(
          eq(inventoryTable.previousImageUrl, path),
          eq(inventoryTable.previousImageUrl2, path),
        )),
      ))
      .limit(1);
    if (referenced.length === 0) await cleanupPrivateObjects([path]);
  }
}
type PageCtx = {
  isRendered: boolean;
  images: Array<Buffer>;
  pageWidth: number;
  pageHeight: number;
};
async function cropOrSelectImage(
  page: PageCtx,
  imageRegion: ImageRegion | null,
  imageIndex: number,
  log: typeof logger = logger,
): Promise<Buffer | null> {
  if (page.isRendered) {
    const srcImg = page.images[0];
    if (!srcImg || !imageRegion || page.pageWidth <= 0 || page.pageHeight <= 0) return null;
    const { x, y, width, height } = imageRegion;
    if (width * height < 0.02 || width * height > 0.85) return null;
    try {
      const left = Math.max(0, Math.round(x * page.pageWidth));
      const top = Math.max(0, Math.round(y * page.pageHeight));
      const w = Math.min(page.pageWidth - left, Math.max(1, Math.round(width * page.pageWidth)));
      const h = Math.min(page.pageHeight - top, Math.max(1, Math.round(height * page.pageHeight)));
      const sharp = await import("sharp");
      return await (sharp.default ?? sharp)(srcImg)
        .extract({ left, top, width: w, height: h })
        .png()
        .toBuffer();
    } catch (cropErr) {
      log.warn(boundedErrorDiagnostic(cropErr), "[catalog-pdf] Crop failed, skipping image");
      return null;
    }
  } else {
    if (imageIndex < 0 || imageIndex >= page.images.length) return null;
    return page.images[imageIndex] ?? null;
  }
}

// ── Parent-job finalisation (atomic) ──────────────────────────────────────────
// After a child job reaches a terminal state, check whether all siblings are
// also terminal. If so, set the aggregate outcome only while the parent is
// pending or processing, preserving the first accepted terminal transition.
async function finalizeParentIfComplete(parentId: number, log: typeof logger = logger): Promise<void> {
  try {
    await db.execute(sql`
      WITH child_agg AS (
        SELECT
          COUNT(*)                                                                         AS total,
          SUM(CASE WHEN status NOT IN ('done','done_with_errors','failed','cancelled') THEN 1 ELSE 0 END) AS still_running,
          SUM(CASE WHEN status = 'failed'                                              THEN 1 ELSE 0 END) AS failed_count,
          SUM(CASE WHEN status = 'done_with_errors'                                   THEN 1 ELSE 0 END) AS partial_count,
          SUM(CASE WHEN status = 'cancelled'                                          THEN 1 ELSE 0 END) AS cancelled_count,
          COALESCE(SUM(processed_pages), 0)                                              AS sum_pages,
          COALESCE(SUM(parts_found),     0)                                              AS sum_found,
          COALESCE(SUM(matched_parts),   0)                                              AS sum_matched,
          COALESCE(SUM(images_matched),  0)                                              AS sum_images,
          (SELECT error_message FROM catalog_pdf_job
            WHERE parent_job_id = ${parentId} AND status IN ('failed', 'done_with_errors')
            LIMIT 1)                                                                      AS first_error
        FROM catalog_pdf_job
        WHERE parent_job_id = ${parentId}
      ),
      parent_info AS (
        SELECT chunk_count FROM catalog_pdf_job WHERE id = ${parentId}
      )
      UPDATE catalog_pdf_job
      SET
        status           = CASE WHEN ca.failed_count > 0 THEN 'failed'
                                WHEN ca.partial_count > 0 THEN 'done_with_errors'
                                WHEN ca.cancelled_count = ca.total THEN 'cancelled'
                                ELSE 'done' END,
        error_message    = CASE WHEN ca.failed_count > 0 THEN 'child_job_failed'
                                WHEN ca.partial_count > 0 THEN 'child_job_partial_failure'
                                ELSE NULL END,
        processed_pages  = ca.sum_pages,
        parts_found      = ca.sum_found,
        matched_parts    = ca.sum_matched,
        images_matched   = ca.sum_images,
        finished_at      = NOW()
      FROM child_agg ca, parent_info pi
      WHERE catalog_pdf_job.id = ${parentId}
        AND ca.still_running   = 0
        AND ca.total           = pi.chunk_count
        AND catalog_pdf_job.status IN ('pending', 'processing')
    `);
  } catch (err) {
    log.error(
      { ...boundedErrorDiagnostic(err), parentId },
      "[catalog-pdf] finalizeParentIfComplete failed",
    );
  }
}

// Maximum number of unmatched parts to store per job (prevents unbounded JSON blobs).
const MAX_UNMATCHED_STORED = 300;
// Check for cancellation before every page so a cancel stops work within at
// most 1 page (the page whose AI call is already in flight). Each page already
// involves at least one AI round-trip, so one extra lightweight DB read per
// page is negligible.
const CANCEL_CHECK_INTERVAL = 1;

// ── Active background-loop registry ──────────────────────────────────────────
// Maps jobId → a promise that settles only when the background processing loop
// for that job has fully terminated (including its cleanup/finally block).
// Lets callers (primarily integration tests, but also graceful-shutdown hooks)
// await true loop termination instead of inferring it from job status, which
// can flip to a terminal state while the loop is still draining.
const activeJobLoops = new Map<number, Promise<void>>();

function trackJobLoop(jobId: number, loop: Promise<void>): void {
  const settled = loop
    .catch((err) => {
      logger.error(
        { ...boundedErrorDiagnostic(err), jobId },
        "[catalog-pdf] unhandled background loop failure",
      );
    })
    .finally(() => {
      activeJobLoops.delete(jobId);
    });
  activeJobLoops.set(jobId, settled);
}

function scheduleJobLoop(jobId: number, run: () => Promise<void>): void {
  const loop = new Promise<void>((resolve, reject) => {
    setImmediate(() => {
      void Promise.resolve().then(run).then(resolve, reject);
    });
  });
  trackJobLoop(jobId, loop);
}
/**
 * Resolves once the background processing loop for the given job has fully
 * terminated. Resolves immediately if no loop is currently running.
 */
export function awaitJobTermination(jobId: number): Promise<void> {
  return activeJobLoops.get(jobId) ?? Promise.resolve();
}

// ── Graceful shutdown ─────────────────────────────────────────────────────────
// When the server receives SIGTERM/SIGINT, `shutdownCatalogPdfLoops` flips this
// flag so every in-flight page loop stops at its next page boundary, waits
// (bounded) for the loops to drain, and then marks any job still stuck in
// "processing" as failed with a resumable message. This means admins never see
// jobs permanently stuck in "processing" after a deploy/restart.
let shuttingDown = false;

/** True once graceful shutdown has been requested (test/introspection helper). */
export function isShuttingDown(): boolean {
  return shuttingDown;
}

/** Test-only: reset the shutdown flag between test cases. */
export function resetShutdownStateForTests(): void {
  shuttingDown = false;
}

/** Test-only: register a fake background loop in the registry. */
export function registerJobLoopForTests(jobId: number, loop: Promise<void>): void {
  trackJobLoop(jobId, loop);
}

export const SHUTDOWN_ERROR_MESSAGE = "server_shutdown_interrupted";

/**
 * Requests shutdown of all active catalog-pdf background loops.
 * - Signals loops to stop at the next page boundary.
 * - Waits up to `timeoutMs` for tracked loops to fully terminate.
 * - Marks any affected job still in "processing" as failed with a resumable
 *   message so nothing stays stuck in "processing" across the restart.
 */
export async function shutdownCatalogPdfLoops(timeoutMs = 10_000): Promise<void> {
  shuttingDown = true;
  const jobIds = [...activeJobLoops.keys()];
  if (jobIds.length === 0) return;

  logger.info({ jobIds, timeoutMs }, "[catalog-pdf] shutdown requested — draining background loops");

  let timer: NodeJS.Timeout | undefined;
  const timedOut = await Promise.race([
    Promise.allSettled([...activeJobLoops.values()]).then(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), timeoutMs);
    }),
  ]);
  if (timer) clearTimeout(timer);

  try {
    const stillProcessing = await db
      .update(catalogPdfJobTable)
      .set({ status: "failed", errorMessage: SHUTDOWN_ERROR_MESSAGE, finishedAt: new Date() })
      .where(
        and(
          inArray(catalogPdfJobTable.id, jobIds),
          inArray(catalogPdfJobTable.status, ["pending", "processing"]),
        ),
      )
      .returning({ id: catalogPdfJobTable.id });
    if (stillProcessing.length > 0) {
      logger.warn(
        { jobIds: stillProcessing.map((r) => r.id), timedOut },
        "[catalog-pdf] marked in-flight jobs as failed (resumable) during shutdown",
      );
    }
  } catch (err) {
    logger.error(
      { ...boundedErrorDiagnostic(err), jobIds },
      "[catalog-pdf] failed to mark in-flight jobs during shutdown",
    );
  }
}

// ── Session-items rollback helper ──────────────────────────────────────────────
// Reverts every inventory row updated by a job, restoring the durable photo
// snapshot before removing newly uploaded objects.
async function revertSessionItems(jobId: number, log: typeof logger = logger): Promise<void> {
    const rows = await db
      .select({
        id: inventoryTable.id,
        imageUrl: inventoryTable.imageUrl,
        imageUrl2: inventoryTable.imageUrl2,
      })
      .from(inventoryTable)
      .where(
        and(
          eq(inventoryTable.catalogPdfJobId, jobId),
          sql`${inventoryTable.imageSource} = 'pdf_extraction'`,
        ),
      );

    await db
      .update(inventoryTable)
      .set({
        description: sql`COALESCE(${inventoryTable.previousDescription}, ${inventoryTable.description})`,
        previousDescription: null,
        imageUrl: sql`CASE WHEN ${inventoryTable.previousPhotoSnapshot} THEN ${inventoryTable.previousImageUrl} ELSE NULL END`,
        imageUrl2: sql`CASE WHEN ${inventoryTable.previousPhotoSnapshot} THEN ${inventoryTable.previousImageUrl2} ELSE NULL END`,
        imageSource: sql`CASE WHEN ${inventoryTable.previousPhotoSnapshot} THEN ${inventoryTable.previousImageSource} ELSE NULL END`,
        imageConfidence: sql`CASE WHEN ${inventoryTable.previousPhotoSnapshot} THEN ${inventoryTable.previousImageConfidence} ELSE NULL END`,
        catalogPdfJobId: sql`CASE WHEN ${inventoryTable.previousPhotoSnapshot} THEN ${inventoryTable.previousCatalogPdfJobId} ELSE NULL END`,
        previousImageUrl: null,
        previousImageUrl2: null,
        previousImageSource: null,
        previousImageConfidence: null,
        previousCatalogPdfJobId: null,
        previousPhotoSnapshot: false,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(inventoryTable.catalogPdfJobId, jobId),
          sql`${inventoryTable.imageSource} = 'pdf_extraction'`,
        ),
      );
    await cleanupReplacedPhotos(
      rows.flatMap((row) => [row.imageUrl, row.imageUrl2]),
    ).catch((err: unknown) => {
      // The database rollback has committed; a private-object deletion error
      // must not turn it into a retry of already-reverted inventory rows.
      log.error({ ...boundedErrorDiagnostic(err), jobId }, "[catalog-pdf] reverted items but private-object cleanup failed");
    });
}

const ROLLBACK_FAILED = "catalog_pdf_rollback_failed";
const STATUS_WRITE_FAILED = "catalog_pdf_status_write_failed";

class CatalogPdfFinalizationError extends Error {
  constructor() {
    super("Catalog PDF finalization failed");
    this.name = "CatalogPdfFinalizationError";
  }
}

async function handlePdfWorkerFailure(
  jobId: number,
  err: unknown,
  log: typeof logger,
  parentJobId: number | null = null,
): Promise<void> {
  const isCatalogAiError = err instanceof Error && err.name === "CatalogAiError";
  const errorCode = err instanceof PoeBotChainExhaustedError
    ? "poe_chain_exhausted"
    : !isCatalogAiError && isProviderPayloadTooLargeError(err)
      ? "ai_payload_too_large"
      : boundedErrorStatus(err);
  log.error({ ...boundedErrorDiagnostic(err), jobId }, "[catalog-pdf] background processing failed");

  let processedPages: number | undefined;
  try {
    const [job] = await db.select({ processedPages: catalogPdfJobTable.processedPages })
      .from(catalogPdfJobTable)
      .where(eq(catalogPdfJobTable.id, jobId))
      .limit(1);
    processedPages = job?.processedPages;
  } catch (readErr) {
    log.error({ ...boundedErrorDiagnostic(readErr), jobId }, "[catalog-pdf] failed to read worker progress");
  }

  let rollbackAttempted = false;
  let rollbackFailed = false;
  const rollbackBeforeFailure = err instanceof CatalogPdfFinalizationError || processedPages === 0;
  const rollback = async () => {
    rollbackAttempted = true;
    try {
      await revertSessionItems(jobId, log);
    } catch (rollbackErr) {
      rollbackFailed = true;
      log.error({ ...boundedErrorDiagnostic(rollbackErr), jobId }, "[catalog-pdf] failed to revert worker session items");
    }
  };
  if (rollbackBeforeFailure) await rollback();

  let statusWriteFailed = false;
  try {
    await db.update(catalogPdfJobTable)
      .set({
        status: "failed",
        errorMessage: rollbackFailed ? ROLLBACK_FAILED : errorCode,
        finishedAt: new Date(),
      })
      .where(and(eq(catalogPdfJobTable.id, jobId), inArray(catalogPdfJobTable.status, ["pending", "processing"])));
  } catch (writeErr) {
    statusWriteFailed = true;
    log.error({ ...boundedErrorDiagnostic(writeErr), jobId }, "[catalog-pdf] failed to persist worker terminal status");
  }

  // Ordinary failures retain completed pages for Resume. Only when the failed
  // status could not be persisted is ownership uncertain; roll back before
  // publishing a recoverable terminal state so Resume cannot overlap cleanup.
  if (statusWriteFailed && !rollbackAttempted) await rollback();

  if (rollbackFailed || statusWriteFailed) {
    try {
      await db.update(catalogPdfJobTable)
        .set({
          status: "failed",
          errorMessage: rollbackFailed ? ROLLBACK_FAILED : STATUS_WRITE_FAILED,
          finishedAt: new Date(),
        })
        .where(and(eq(catalogPdfJobTable.id, jobId), inArray(catalogPdfJobTable.status, ["pending", "processing", "failed"])));
    } catch (recoveryErr) {
      log.error({ ...boundedErrorDiagnostic(recoveryErr), jobId }, "[catalog-pdf] failed to persist recoverable worker state");
    }
  }

  if (parentJobId !== null) {
    try {
      await db.execute(sql`
        UPDATE catalog_pdf_job SET status = 'failed', error_message = ${errorCode}, finished_at = NOW()
        WHERE id = ${parentJobId} AND status IN ('pending', 'processing')
      `);
    } catch (parentErr) {
      log.error({ ...boundedErrorDiagnostic(parentErr), jobId, parentJobId }, "[catalog-pdf] failed to persist parent worker status");
    }
  }
}

async function finishCancelledPdfJob(
  jobId: number,
  processedPages: number,
  pageOffset: number,
  parentJobId: number | null,
  log: typeof logger,
): Promise<void> {
  try {
    await revertSessionItems(jobId, log);
  } catch (err) {
    log.error({ ...boundedErrorDiagnostic(err), jobId }, "[catalog-pdf] cancellation rollback failed");
    try {
      await db.update(catalogPdfJobTable)
        .set({ status: "failed", errorMessage: ROLLBACK_FAILED, finishedAt: new Date() })
        .where(and(eq(catalogPdfJobTable.id, jobId), eq(catalogPdfJobTable.status, "cancelled")));
      if (parentJobId !== null) {
        await db.update(catalogPdfJobTable)
          .set({ status: "failed", errorMessage: "child_job_failed", finishedAt: new Date() })
          .where(and(eq(catalogPdfJobTable.id, parentJobId), eq(catalogPdfJobTable.status, "cancelled")));
      }
    } catch (writeErr) {
      log.error({ ...boundedErrorDiagnostic(writeErr), jobId }, "[catalog-pdf] cancellation recovery status write failed");
      // Startup reconciliation detects cancelled jobs with remaining items.
    }
    return;
  }
  await db.update(catalogPdfJobTable)
    .set({ finishedAt: new Date() })
    .where(eq(catalogPdfJobTable.id, jobId));
  log.info({ jobId, processedPages, pageOffset }, "[catalog-pdf] job cancelled — session items reverted");
  if (parentJobId !== null) await finalizeParentIfComplete(parentJobId, log);
}
/** Reconcile legacy in-flight workers after restart, excluding staged uploads
 * which have retained bytes and are relaunched by upload-session recovery. */
export async function recoverInterruptedCatalogPdfJobs(): Promise<void> {
  await db.execute(sql`
    UPDATE catalog_pdf_job AS job
    SET status = 'failed', error_message = ${ROLLBACK_FAILED}, finished_at = NOW()
    WHERE (job.status = 'processing'
      AND NOT EXISTS (
        SELECT 1 FROM catalog_pdf_upload_session AS upload
        WHERE upload.processing_job_id = job.id
          AND upload.status = 'completed' AND upload.cleanup_at IS NULL
      ))
      OR (job.status = 'cancelled' AND EXISTS (
        SELECT 1 FROM inventory AS item
        WHERE item.catalog_pdf_job_id = job.id AND item.image_source = 'pdf_extraction'
      ))
  `);
}

// ── Core per-page processing loop ─────────────────────────────────────────────
// Shared by both the POST (new job) and POST /resume routes.
async function processPdfPages(
  jobId: number,
  pages: Awaited<ReturnType<typeof extractPdfPages>>,
  startPage: number,
  normalizedVendor: string,
  parentJobId: number | null,
  pageOffset: number,
  useOpenAiFallback = false,
  processedPagesBase?: number,
  log: typeof logger = logger,
): Promise<void> {
  let processedPages = processedPagesBase ?? startPage;
  let partsFound = 0;
  let matchedParts = 0;
  let imagesMatched = 0;
  let wasCancelled = false;
  let hadImageUploadFailure = false;
  const unmatchedPartsList: Array<{ catalogNumber: string; description: string }> = [];

  // Load existing counters for resume path
  if ((processedPagesBase ?? startPage) > 0) {
    const [existing] = await db
      .select({
        partsFound: catalogPdfJobTable.partsFound,
        matchedParts: catalogPdfJobTable.matchedParts,
        imagesMatched: catalogPdfJobTable.imagesMatched,
        unmatchedParts: catalogPdfJobTable.unmatchedParts,
      })
      .from(catalogPdfJobTable)
      .where(eq(catalogPdfJobTable.id, jobId))
      .limit(1);
    partsFound = existing?.partsFound ?? 0;
    matchedParts = existing?.matchedParts ?? 0;
    imagesMatched = existing?.imagesMatched ?? 0;
    if (Array.isArray(existing?.unmatchedParts)) {
      unmatchedPartsList.push(...existing.unmatchedParts);
    }
  }

  const remainingPages = pages.slice(startPage);
  let cancelledCached = false;

  for (let pageIndex = 0; pageIndex < remainingPages.length; pageIndex++) {
    const page = remainingPages[pageIndex]!;
    if (shuttingDown) {
      // Server is shutting down: persist progress and mark the job failed with
      // a resumable message. Do NOT revert session items — the resume path
      // continues from processedPages and keeps partial work.
      await db
        .update(catalogPdfJobTable)
        .set({
          status: "failed",
          errorMessage: SHUTDOWN_ERROR_MESSAGE,
          processedPages,
          partsFound,
          matchedParts,
          imagesMatched,
          unmatchedParts: unmatchedPartsList.length > 0 ? unmatchedPartsList : null,
          finishedAt: new Date(),
        })
        .where(and(
          eq(catalogPdfJobTable.id, jobId),
          inArray(catalogPdfJobTable.status, ["pending", "processing"]),
        ));
      log.info({ jobId, processedPages, pageOffset }, "[catalog-pdf] loop stopped for server shutdown — job marked resumable");
      return;
    }
    if (pageIndex % CANCEL_CHECK_INTERVAL === 0) {
      const [currentRow] = await db
        .select({ status: catalogPdfJobTable.status })
        .from(catalogPdfJobTable)
        .where(eq(catalogPdfJobTable.id, jobId))
        .limit(1);
      cancelledCached = currentRow?.status === "cancelled";
    }
    if (cancelledCached) {
      wasCancelled = true;
      break;
    }

    const textPreview = page.text.slice(0, 200).replace(/\n/g, " ");
    log.info(
      { jobId, page: page.pageNum + pageOffset, textChars: page.text.length, images: page.images.length, preview: textPreview },
      "[catalog-pdf] processing page",
    );

    let entries: Awaited<ReturnType<typeof extractCatalogPage>>["entries"];
    try {
      const result = await extractCatalogPage(page.text, page.images, normalizedVendor, useOpenAiFallback);
      entries = result.entries;
      appendAiRawLog(jobId, page.pageNum + pageOffset, result.rawText);
    } catch (err) {
      if (err instanceof PoeBotChainExhaustedError) {
        log.warn({ jobId, page: page.pageNum + pageOffset }, "[catalog-pdf] poe_chain_exhausted");
        throw err;
      }
      // Payload-too-large: re-throw to fail the entire job (image size won't
      // change on other pages, so all would fail anyway).
      // Transient AI error: log and skip this page so the rest of the job continues.
      if (err instanceof CatalogAiError && err.code !== "ai_payload_too_large") {
        log.warn(
          {
            ...boundedErrorDiagnostic(err),
            jobId,
            page: page.pageNum + pageOffset,
          },
          "[catalog-pdf] transient ai_error — skipping page",
        );
        processedPages++;
        await db.update(catalogPdfJobTable).set({ processedPages }).where(eq(catalogPdfJobTable.id, jobId));
        continue;
      }
      throw err;
    }

    // Count all AI-extracted entries toward partsFound (before confidence filter)
    partsFound += entries.length;

    for (const entry of entries) {
      if (entry.confidence < 0.4) continue;

      const match = await matchCatalogNumber(normalizedVendor, entry.catalogNumber);
      if (!match) {
        // Track unmatched parts (AI found it but no inventory row)
        if (unmatchedPartsList.length < MAX_UNMATCHED_STORED) {
          unmatchedPartsList.push({
            catalogNumber: entry.catalogNumber,
            description: entry.description,
          });
        }
        continue;
      }

      const [existing] = await db
        .select({
          id: inventoryTable.id,
          description: inventoryTable.description,
          imageSource: inventoryTable.imageSource,
          imageUrl: inventoryTable.imageUrl,
          imageUrl2: inventoryTable.imageUrl2,
          imageConfidence: inventoryTable.imageConfidence,
          catalogPdfJobId: inventoryTable.catalogPdfJobId,
          previousImageUrl: inventoryTable.previousImageUrl,
          previousImageUrl2: inventoryTable.previousImageUrl2,
          previousImageSource: inventoryTable.previousImageSource,
          previousImageConfidence: inventoryTable.previousImageConfidence,
          previousCatalogPdfJobId: inventoryTable.previousCatalogPdfJobId,
          previousPhotoSnapshot: inventoryTable.previousPhotoSnapshot,
        })
        .from(inventoryTable)
        .where(eq(inventoryTable.id, match.inventoryId))
        .limit(1);

      if (!existing) continue;
      const sameJobSnapshot = existing.catalogPdfJobId === jobId && existing.previousPhotoSnapshot;

      let imageUrl: string | null = null;
      let imageUrl2: string | null = null;
      if (entry.hasPartImage && page.images.length > 0) {
        const buf1 = await cropOrSelectImage(page, entry.imageRegion, entry.imageIndex, log);
        if (buf1) {
          try { imageUrl = await uploadCatalogImage(buf1, "image/png"); }
          catch (err) {
            hadImageUploadFailure = true;
            log.warn(
              { ...boundedErrorDiagnostic(err), jobId },
              "[catalog-pdf] Image 1 upload failed",
            );
            await db
              .update(catalogPdfJobTable)
              .set({ errorMessage: "image_upload_failed" })
              .where(eq(catalogPdfJobTable.id, jobId));
          }
        }
        const buf2 = await cropOrSelectImage(page, entry.imageRegion2, entry.imageIndex2, log);
        if (buf2) {
          try { imageUrl2 = await uploadCatalogImage(buf2, "image/png"); }
          catch (err) {
            hadImageUploadFailure = true;
            log.warn(
              { ...boundedErrorDiagnostic(err), jobId },
              "[catalog-pdf] Image 2 upload failed",
            );
            await db
              .update(catalogPdfJobTable)
              .set({ errorMessage: "image_upload_failed" })
              .where(eq(catalogPdfJobTable.id, jobId));
          }
        }
      }

      const incomingConfidence = match.similarityScore * entry.confidence;
      let updated: { id: number } | undefined;
      try {
        [updated] = await db
          .update(inventoryTable)
          .set({
            description: entry.description || existing.description,
            previousDescription: sameJobSnapshot
              ? sql`${inventoryTable.previousDescription}`
              : existing.description,
            imageUrl: imageUrl ?? existing.imageUrl,
            imageUrl2: imageUrl2 ?? existing.imageUrl2,
            previousImageUrl: sameJobSnapshot ? existing.previousImageUrl : existing.imageUrl,
            previousImageUrl2: sameJobSnapshot ? existing.previousImageUrl2 : existing.imageUrl2,
            previousImageSource: sameJobSnapshot ? existing.previousImageSource : existing.imageSource,
            previousImageConfidence: sameJobSnapshot ? existing.previousImageConfidence : existing.imageConfidence,
            previousCatalogPdfJobId: sameJobSnapshot ? existing.previousCatalogPdfJobId : existing.catalogPdfJobId,
            previousPhotoSnapshot: true,
            imageSource: "pdf_extraction",
            imageConfidence: incomingConfidence,
            catalogPdfJobId: jobId,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(inventoryTable.id, match.inventoryId),
              or(
                isNull(inventoryTable.imageConfidence),
                lt(inventoryTable.imageConfidence, incomingConfidence),
                // An earlier attempt may have committed the description while
                // failing to upload a photo. A retry at equal confidence can
                // replace it, but a higher-confidence result still wins.
                existing.imageSource === "pdf_extraction" && (imageUrl || imageUrl2)
                  ? and(
                      eq(inventoryTable.imageSource, "pdf_extraction"),
                      eq(inventoryTable.imageConfidence, incomingConfidence),
                    )
                  : undefined,
              ),
            ),
          )
          .returning({ id: inventoryTable.id });
      } catch (err) {
        // Neither new reference committed. Never delete an existing photo here.
        await cleanupPrivateObjects([imageUrl, imageUrl2]).catch(() => {});
        throw err;
      }

      if (!updated) {
        // A lower-confidence result can lose the conditional update. Do not
        // leave newly generated private images orphaned in that case.
        await cleanupPrivateObjects([imageUrl, imageUrl2]).catch(() => {});
      } else {
        // Keep the pre-job references until the entire job is terminal: a
        // later page can still fail and need the original photos for rollback.
        if (sameJobSnapshot) {
          await cleanupReplacedPhotos([
            imageUrl && existing.imageUrl !== existing.previousImageUrl ? existing.imageUrl : null,
            imageUrl2 && existing.imageUrl2 !== existing.previousImageUrl2 ? existing.imageUrl2 : null,
          ]).catch(() => {});
        }
      }

      if (imageUrl) imagesMatched++;
      matchedParts++;
    }

    processedPages++;
    await db
      .update(catalogPdfJobTable)
      .set({
        processedPages,
        partsFound,
        matchedParts,
        imagesMatched,
        unmatchedParts: unmatchedPartsList.length > 0 ? unmatchedPartsList : null,
      })
      .where(eq(catalogPdfJobTable.id, jobId));
  }

  if (wasCancelled) {
    await finishCancelledPdfJob(jobId, processedPages, pageOffset, parentJobId, log);
    return;
  }

  const finalStatus = hadImageUploadFailure ? "done_with_errors" : "done";
  let finalization:
    | { kind: "cancelled" }
    | { kind: "skipped" }
    | {
        kind: "completed";
        snapshots: Array<{ previousImageUrl: string | null; previousImageUrl2: string | null }>;
      };
  try {
    finalization = await db.transaction(async (tx) => {
      // Lock the job before touching snapshots so a concurrent cancellation
      // cannot leave a cancelled job without the photos needed for rollback.
      const [current] = await tx.select({ status: catalogPdfJobTable.status })
        .from(catalogPdfJobTable)
        .where(eq(catalogPdfJobTable.id, jobId))
        .for("update");
      if (current?.status === "cancelled") return { kind: "cancelled" as const };
      if (current?.status !== "pending" && current?.status !== "processing") {
        return { kind: "skipped" as const };
      }

      const snapshots = await tx.select({
        previousImageUrl: inventoryTable.previousImageUrl,
        previousImageUrl2: inventoryTable.previousImageUrl2,
      }).from(inventoryTable).where(and(
        eq(inventoryTable.catalogPdfJobId, jobId),
        eq(inventoryTable.previousPhotoSnapshot, true),
      ));
      await tx.update(inventoryTable).set({
        previousImageUrl: null,
        previousImageUrl2: null,
        previousImageSource: null,
        previousImageConfidence: null,
        previousCatalogPdfJobId: null,
        previousPhotoSnapshot: false,
      }).where(and(
        eq(inventoryTable.catalogPdfJobId, jobId),
        eq(inventoryTable.previousPhotoSnapshot, true),
      ));
      await tx.update(catalogPdfJobTable)
        .set({
          status: finalStatus,
          processedPages,
          partsFound,
          matchedParts,
          imagesMatched,
          unmatchedParts: unmatchedPartsList.length > 0 ? unmatchedPartsList : null,
          finishedAt: new Date(),
        })
        .where(and(
          eq(catalogPdfJobTable.id, jobId),
          inArray(catalogPdfJobTable.status, ["pending", "processing"]),
        ));
      return { kind: "completed" as const, snapshots };
    });
  } catch (err) {
    log.error({ ...boundedErrorDiagnostic(err), jobId }, "[catalog-pdf] finalization transaction failed");
    throw new CatalogPdfFinalizationError();
  }

  if (finalization.kind === "cancelled") {
    await finishCancelledPdfJob(jobId, processedPages, pageOffset, parentJobId, log);
    return;
  }
  if (finalization.kind === "completed") {
    await cleanupReplacedPhotos(finalization.snapshots.flatMap((row) => [
      row.previousImageUrl, row.previousImageUrl2,
    ])).catch((err: unknown) => {
      log.error({ ...boundedErrorDiagnostic(err), jobId }, "[catalog-pdf] completed job but private-object cleanup failed");
    });
  }

  log.info(
    { jobId, status: finalization.kind === "completed" ? finalStatus : "unchanged", pages: processedPages, found: partsFound, matched: matchedParts, images: imagesMatched, unmatched: unmatchedPartsList.length, pageOffset },
    "[catalog-pdf] job complete",
  );

  if (parentJobId !== null) {
    await finalizeParentIfComplete(parentJobId, log);
  }
}

/**
 * Starts extraction for a durably completed upload. The upload-session route
 * owns the manifest and job creation; this function owns only the existing
 * extraction handoff so legacy jobs and new jobs use the same worker.
 */
export function launchCatalogPdfBuffer(
  jobId: number,
  pdfBuffer: Buffer,
  normalizedVendor: string,
  log: typeof logger = logger,
  onStarted?: () => Promise<void>,
): boolean {
  if (queuedPdfJobIds.has(jobId) || runningDurablePdfJobIds.has(jobId)) return true;
  if (activePdfJobs >= MAX_CONCURRENT_PDF_JOBS) {
    if (!queuedPdfJobs.enqueue({
      jobId, pdfBuffer, vendor: normalizedVendor, log,
      ...(onStarted ? { onStarted } : {}),
    })) return false;
    queuedPdfJobIds.add(jobId);
    log.info({ jobId }, "[catalog-pdf] durable job queued behind concurrency limit");
    return true;
  }
  activePdfJobs++;
  runningDurablePdfJobIds.add(jobId);
  scheduleJobLoop(jobId, async () => {
    try {
      const [claimed] = await db.update(catalogPdfJobTable)
        .set({ status: "processing", startedAt: new Date() })
        .where(and(eq(catalogPdfJobTable.id, jobId), inArray(catalogPdfJobTable.status, ["pending", "processing"])))
        .returning({ id: catalogPdfJobTable.id });
      if (!claimed) return; // Cancelled while waiting; release the buffer and slot.
      // Keep staged parts available across restarts until a worker actually
      // claims the queued job. The active worker now owns the assembled buffer.
      await onStarted?.();
      const pages = await extractPdfPages(pdfBuffer);
      await db.update(catalogPdfJobTable).set({ totalPages: pages.length })
        .where(eq(catalogPdfJobTable.id, jobId));
      await processPdfPages(jobId, pages, 0, normalizedVendor, null, 0, false, undefined, log);
    } catch (err) {
      await handlePdfWorkerFailure(jobId, err, log);
    } finally {
      runningDurablePdfJobIds.delete(jobId);
      activePdfJobs--;
      drainPdfQueue();
    }
  });
  return true;
}

// ── POST /admin/catalog-pdf ───────────────────────────────────────────────────
router.post("/catalog-pdf", requireAdminAuth, async (req, res) => {
    const reqLogger = getLogger(res);
  // Per-admin upload rate limit: prevents a compromised admin account from
  // flooding the background processing queue with many rapid uploads.
  const adminUserId = getAdminClerkUserId(req, res);
  const uploadRateCheck = await catalogPdfUploadLimiter.check(adminUserId, res.locals.requestId as string | undefined);
  if (!uploadRateCheck.allowed) {
    res.set("Retry-After", String(Math.ceil(uploadRateCheck.retryAfterMs / 1000)));
    return void res.status(429).json({ error: "Too many catalog upload requests. Please slow down." });
  }

  // Concurrency check: reject if too many background jobs are already running.
  // Increment the counter immediately (no await between check and increment) so
  // concurrent requests cannot both pass the gate before either one registers.
  if (activePdfJobs >= MAX_CONCURRENT_PDF_JOBS) {
    return void res.status(429).json({
      error: `Too many catalog processing jobs are already running (max ${MAX_CONCURRENT_PDF_JOBS}). Please wait for a job to finish before starting another.`,
    });
  }
  // Reserve the slot immediately (before any await) so concurrent requests
  // cannot both pass the gate. A try/finally below releases it on any early
  // exit (validation failure, DB error, etc.); the setImmediate background
  // job takes ownership of the slot once it is launched.
  activePdfJobs++;
  let backgroundLaunched = false;
  try {

  const {
    pdfBase64,
    vendor,
    filename = "catalog.pdf",
    chunkIndex: rawChunkIndex,
    chunkCount: rawChunkCount,
    parentJobId: rawParentJobId,
    pageOffset: rawPageOffset,
  } = req.body as {
    pdfBase64?: string;
    vendor?: string;
    filename?: string;
    chunkIndex?: number;
    chunkCount?: number;
    parentJobId?: string | number;
    pageOffset?: number;
  };

  if (!pdfBase64 || typeof pdfBase64 !== "string") {
    return void res.status(400).json({ error: "Missing pdfBase64 field" });
  }
  if (!vendor || typeof vendor !== "string") {
    return void res.status(400).json({ error: "Missing vendor field" });
  }

  if (pdfBase64.length > 35_000_000) {
    return void res.status(413).json({ error: "PDF too large (max ~25 MB per chunk)" });
  }

  const isChunked = rawChunkIndex !== undefined && rawChunkIndex !== null;
  const chunkIndex = isChunked ? Number(rawChunkIndex) : null;
  const chunkCount = isChunked ? Number(rawChunkCount) : null;
  const pageOffset = isChunked ? (Number(rawPageOffset) || 0) : 0;
  const normalizedVendor = vendor.trim().toUpperCase();

  // ── Validate chunk parameters ──────────────────────────────────────────────
  if (isChunked) {
    if (
      !Number.isFinite(chunkIndex) ||
      !Number.isFinite(chunkCount) ||
      chunkCount! < 1 ||
      chunkIndex! < 0 ||
      chunkIndex! >= chunkCount!
    ) {
      return void res.status(400).json({
        error: `Invalid chunkIndex (${chunkIndex}) or chunkCount (${chunkCount})`,
      });
    }
  }

  // ── Lightweight synchronous pre-validation ────────────────────────────────
  // validatePdf checks magic bytes and encryption in microseconds (no spawned
  // processes, no heavy parsing). Corrupt or encrypted uploads get an immediate
  // 400 before any DB record is written. Full page rendering (extractPdfPages)
  // runs in the background after the 200 response has been sent.
  const pdfBuffer = Buffer.from(pdfBase64, "base64");
  try {
    validatePdf(pdfBuffer);
  } catch (preErr) {
    const msg = preErr instanceof Error ? preErr.message : String(preErr);
    reqLogger.warn({ msg }, "[catalog-pdf] PDF pre-validation failed");
    return void res.status(400).json({ error: msg });
  }

  // ── Parent job handling ────────────────────────────────────────────────────
  let resolvedParentJobId: number | null = null;

  if (isChunked) {
    if (chunkIndex === 0 && (rawParentJobId === undefined || rawParentJobId === null)) {
      // First chunk with no parent yet — create the parent job
      const [parentRow] = await db
        .insert(catalogPdfJobTable)
        .values({
          ownerClerkUserId: adminUserId,
          vendor: normalizedVendor,
          filename: filename.trim(),
          status: "pending",
          processedPages: 0,
          matchedParts: 0,
          chunkCount: chunkCount!,
        })
        .returning({ id: catalogPdfJobTable.id });
      if (!parentRow) {
        return void res.status(500).json({ error: "Failed to create parent job record" });
      }
      resolvedParentJobId = parentRow.id;
    } else {
      // Subsequent chunks validate their parent inside the transaction below,
      // where its row lock is held through child creation.
      const pid = Number(rawParentJobId);
      if (!Number.isFinite(pid)) {
        return void res.status(400).json({ error: "Invalid parentJobId" });
      }

      resolvedParentJobId = pid;
    }
  }

  // ── Create a chunk under the locked parent, or create a legacy job ─────────
  // Holding the parent row lock until the child is inserted and started
  // serializes this route with cancellation's parent status update. A cancel
  // that wins the lock is observed below; a chunk that wins it is visible to
  // the cancellation cascade before that cascade can complete.
  let jobRow: { id: number } | undefined;
  let chunkStartedInTransaction = false;

  if (isChunked && resolvedParentJobId !== null && chunkIndex !== null) {
    const result = await db.transaction(async (tx) => {
      const [parentRow] = await tx
        .select({
          id: catalogPdfJobTable.id,
          chunkCount: catalogPdfJobTable.chunkCount,
          status: catalogPdfJobTable.status,
        })
        .from(catalogPdfJobTable)
        .where(ownedCatalogPdfJobWhere(resolvedParentJobId!, adminUserId))
        .limit(1)
        .for("update");

      if (!parentRow) {
        return { kind: "error" as const, status: 404, error: "Parent job not found" };
      }

      // Failed parents remain eligible for the existing explicit chunk retry
      // flow. Successful and cancelled parents cannot accept another chunk.
      if (!["pending", "processing", "failed"].includes(parentRow.status)) {
        return {
          kind: "error" as const,
          status: 409,
          error: `Cannot upload a chunk to a parent job with status "${parentRow.status}".`,
        };
      }

      if (chunkIndex >= (parentRow.chunkCount ?? 0)) {
        return {
          kind: "error" as const,
          status: 400,
          error: `chunkIndex ${chunkIndex} is out of range for chunkCount ${parentRow.chunkCount}`,
        };
      }

      // Delete only a failed/cancelled child with no processed pages; it has
      // not written inventory data and can safely be replaced by this retry.
      await tx
        .delete(catalogPdfJobTable)
        .where(
          and(
            eq(catalogPdfJobTable.parentJobId, resolvedParentJobId),
            eq(catalogPdfJobTable.chunkIndex, chunkIndex),
            catalogPdfOwnerWhere(adminUserId),
            inArray(catalogPdfJobTable.status, ["failed", "cancelled"]),
            eq(catalogPdfJobTable.processedPages, 0),
          ),
        );

      await tx
        .update(catalogPdfJobTable)
        .set({ status: "processing", errorMessage: null, finishedAt: null })
        .where(and(
          eq(catalogPdfJobTable.id, resolvedParentJobId),
          catalogPdfOwnerWhere(adminUserId),
          eq(catalogPdfJobTable.status, "failed"),
        ));

      const [created] = await tx
        .insert(catalogPdfJobTable)
        .values({
          ownerClerkUserId: adminUserId,
          vendor: normalizedVendor,
          filename: filename.trim(),
          status: "pending",
          processedPages: 0,
          matchedParts: 0,
          parentJobId: resolvedParentJobId,
          chunkIndex,
          chunkCount: chunkCount!,
          pageOffset,
        })
        .onConflictDoNothing()
        .returning({ id: catalogPdfJobTable.id });

      if (!created) {
        const [existing] = await tx
          .select({ id: catalogPdfJobTable.id, status: catalogPdfJobTable.status })
          .from(catalogPdfJobTable)
          .where(and(
            eq(catalogPdfJobTable.parentJobId, resolvedParentJobId),
            eq(catalogPdfJobTable.chunkIndex, chunkIndex),
            catalogPdfOwnerWhere(adminUserId),
          ))
          .limit(1);

        if (!existing) {
          return { kind: "error" as const, status: 500, error: "Failed to create or find job record" };
        }
        return { kind: "existing" as const, existing };
      }

      const [started] = await tx
        .update(catalogPdfJobTable)
        .set({ status: "processing", startedAt: new Date() })
        .where(and(
          ownedCatalogPdfJobWhere(created.id, adminUserId),
          eq(catalogPdfJobTable.status, "pending"),
        ))
        .returning({ id: catalogPdfJobTable.id });

      if (!started) {
        throw new Error("New chunk job could not be marked as processing");
      }

      return { kind: "created" as const, jobRow: created };
    });

    if (result.kind === "error") {
      return void res.status(result.status).json({ error: result.error });
    }
    if (result.kind === "existing") {
      return void res.json({
        jobId: String(resolvedParentJobId),
        chunkJobId: String(result.existing.id),
        status: result.existing.status,
        message: "Chunk already submitted",
      });
    }

    jobRow = result.jobRow;
    chunkStartedInTransaction = true;
  } else {
    const [created] = await db
      .insert(catalogPdfJobTable)
      .values({
        ownerClerkUserId: adminUserId,
        vendor: normalizedVendor,
        filename: filename.trim(),
        status: "pending",
        processedPages: 0,
        matchedParts: 0,
      })
      .returning({ id: catalogPdfJobTable.id });

    if (!created) {
      return void res.status(500).json({ error: "Failed to create job record" });
    }
    jobRow = created;
  }

  if (!jobRow) {
    return void res.status(500).json({ error: "Failed to create job record" });
  }

  const jobId = String(jobRow.id);

  const useOpenAiFallback = req.headers["x-use-openai-fallback"] === "true";

  // ── Mark legacy job as processing ─────────────────────────────────────────
  if (!chunkStartedInTransaction) {
    const [startedJob] = await db
      .update(catalogPdfJobTable)
      .set({ status: "processing", startedAt: new Date() })
      .where(and(
        ownedCatalogPdfJobWhere(jobRow.id, adminUserId),
        eq(catalogPdfJobTable.status, "pending"),
      ))
      .returning({ id: catalogPdfJobTable.id });

    if (!startedJob) {
      return void res.status(409).json({ error: "Job status changed before processing could start" });
    }
  }

  // ── Respond immediately ────────────────────────────────────────────────────
  // Processing continues in the background; the client polls the status endpoint.
  if (isChunked) {
    res.json({ jobId: String(resolvedParentJobId), chunkJobId: String(jobId), message: "Chunk job started" });
  } else {
    res.json({ jobId, message: "Job started" });
  }

  // ── Background processing ──────────────────────────────────────────────────
  // extractPdfPages (full rendering via pdftoppm) runs here, off the request
  // thread. pdfBuffer was decoded synchronously before the 200 response, so
  // no re-parsing of the base64 payload is needed.
  // Transfer ownership of the reserved slot to the background job. Setting
  // backgroundLaunched=true before the setImmediate call (synchronous here)
  // ensures the outer try/finally does NOT decrement the counter — the
  // setImmediate's own finally is responsible for releasing it.
  backgroundLaunched = true;
  scheduleJobLoop(jobRow.id, async () => {
    try {
      const pages = await extractPdfPages(pdfBuffer);
      await db
        .update(catalogPdfJobTable)
        .set({ totalPages: pages.length })
        .where(eq(catalogPdfJobTable.id, jobRow.id));

      await processPdfPages(
        jobRow.id,
        pages,
        0,
        normalizedVendor,
        resolvedParentJobId,
        pageOffset,
        useOpenAiFallback,
        undefined,
        reqLogger,
      );
    } catch (err) {
      await handlePdfWorkerFailure(jobRow.id, err, reqLogger, resolvedParentJobId);
    } finally {
      activePdfJobs--;
      drainPdfQueue();
      if (activePdfJobs < 0) {
        reqLogger.error({ activePdfJobs }, "[catalog-pdf] activePdfJobs went negative — counter drift detected");
      }
    }
  });

  } finally {
    // Release the reserved slot on any early exit (validation failure, DB error,
    // thrown exception). If backgroundLaunched=true, the setImmediate's finally
    // block is responsible for the decrement instead.
    if (!backgroundLaunched) {
      activePdfJobs--;
      if (activePdfJobs < 0) {
        reqLogger.error({ activePdfJobs }, "[catalog-pdf] activePdfJobs went negative — counter drift detected");
      }
    }
  }
});

// ── POST /admin/catalog-pdf/:jobId/cancel ─────────────────────────────────────
router.post("/catalog-pdf/:jobId/cancel", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  const ownerClerkUserId = getAdminClerkUserId(req, res);
  const jobId = Number(req.params["jobId"]);
  if (!Number.isFinite(jobId)) {
    res.status(400).json({ error: "Invalid jobId" });
    return;
  }

  try {
    const [jobRow] = await db
      .select({
        id: catalogPdfJobTable.id,
        status: catalogPdfJobTable.status,
        parentJobId: catalogPdfJobTable.parentJobId,
      })
      .from(catalogPdfJobTable)
      .where(ownedCatalogPdfJobWhere(jobId, ownerClerkUserId))
      .limit(1);

    if (!jobRow) {
      res.status(404).json({ error: "Job not found" });
      return;
    }

    if (jobRow.status !== "pending" && jobRow.status !== "processing") {
      res.status(409).json({
        error: `Cannot cancel a job with status "${jobRow.status}". Only pending or processing jobs can be cancelled.`,
      });
      return;
    }

    const [cancelledJob] = await db
      .update(catalogPdfJobTable)
      .set({ status: "cancelled", finishedAt: new Date() })
      .where(and(
        ownedCatalogPdfJobWhere(jobId, ownerClerkUserId),
        inArray(catalogPdfJobTable.status, ["pending", "processing"]),
      ))
      .returning({ id: catalogPdfJobTable.id });

    if (!cancelledJob) {
      res.status(409).json({
        error: "Job status changed before cancellation could be accepted.",
      });
      return;
    }

    await db
      .update(catalogPdfJobTable)
      .set({ status: "cancelled", finishedAt: new Date() })
      .where(and(
        eq(catalogPdfJobTable.parentJobId, jobId),
        catalogPdfOwnerWhere(ownerClerkUserId),
        inArray(catalogPdfJobTable.status, ["pending", "processing"]),
      ));

    if (jobRow.parentJobId !== null) {
      await finalizeParentIfComplete(jobRow.parentJobId, reqLogger);
    }

    reqLogger.info({ jobId }, "[catalog-pdf] cancel requested");
    res.json({ ok: true, jobId: String(jobId) });
  } catch (err) {
    reqLogger.error(
      { ...boundedErrorDiagnostic(err), jobId },
      "[catalog-pdf] cancel handler DB error",
    );
    res.status(500).json({ error: "Cancel failed", requestId: res.locals.requestId });
  }
});

// ── GET /admin/catalog-pdf/:jobId/status ──────────────────────────────────────
router.get("/catalog-pdf/:jobId/status", requireAdminAuth, async (req, res) => {
  const jobId = Number(req.params["jobId"]);
  const ownerClerkUserId = getAdminClerkUserId(req, res);
  if (!Number.isFinite(jobId)) {
    return void res.status(400).json({ error: "Invalid jobId" });
  }

  const [row] = await db
    .select()
    .from(catalogPdfJobTable)
    .where(ownedCatalogPdfJobWhere(jobId, ownerClerkUserId))
    .limit(1);

  if (!row) {
    return void res.status(404).json({ error: "Job not found" });
  }

  // ── Parent job: aggregate progress from children ──────────────────────────
  if (row.chunkCount !== null && row.parentJobId === null) {
    const children = await db
      .select({
        id: catalogPdfJobTable.id,
        chunkIndex: catalogPdfJobTable.chunkIndex,
        status: catalogPdfJobTable.status,
        totalPages: catalogPdfJobTable.totalPages,
        processedPages: catalogPdfJobTable.processedPages,
        partsFound: catalogPdfJobTable.partsFound,
        matchedParts: catalogPdfJobTable.matchedParts,
        imagesMatched: catalogPdfJobTable.imagesMatched,
        unmatchedParts: catalogPdfJobTable.unmatchedParts,
        errorMessage: catalogPdfJobTable.errorMessage,
      })
      .from(catalogPdfJobTable)
      .where(ownedCatalogPdfChildWhere(Number(jobId), ownerClerkUserId));

    const totalPages = children.reduce((s, c) => s + (c.totalPages ?? 0), 0);
    const processedPages = children.reduce((s, c) => s + c.processedPages, 0);
    const partsFound = children.reduce((s, c) => s + c.partsFound, 0);
    const matchedParts = children.reduce((s, c) => s + c.matchedParts, 0);
    const imagesMatched = children.reduce((s, c) => s + c.imagesMatched, 0);

    // Aggregate unmatched parts from all children (cap total at MAX_UNMATCHED_STORED)
    const aggregatedUnmatched: Array<{ catalogNumber: string; description: string }> = [];
    for (const child of children) {
      if (Array.isArray(child.unmatchedParts)) {
        for (const p of child.unmatchedParts) {
          if (aggregatedUnmatched.length >= MAX_UNMATCHED_STORED) break;
          aggregatedUnmatched.push(p);
        }
      }
    }

    // Derive aggregated status
    let aggStatus = row.status;
    if (row.status === "pending" || row.status === "processing") {
      const anyProcessing = children.some(
        (c) => c.status === "processing" || c.status === "pending",
      );
      if (anyProcessing) {
        aggStatus = "processing";
      } else if (children.length > 0) {
        // All children are terminal. Compute the parent's effective status from
        // them — guards against the race where finalizeParentIfComplete failed
        // or hasn't run yet, which would leave the parent stuck at "processing".
        const anyFailed = children.some((c) => c.status === "failed");
        const anyDoneWithErrors = children.some(
          (c) => c.status === "done_with_errors",
        );
        const allCancelled = children.every((c) => c.status === "cancelled");
        aggStatus = anyFailed
          ? "failed"
          : anyDoneWithErrors
            ? "done_with_errors"
            : allCancelled
              ? "cancelled"
              : "done";
      }
    }

    // Aggregation uses a child snapshot, so refresh the parent status before
    // responding. A cancellation or worker may have committed after `row` was
    // read but before the child aggregation completed.
    const [latestParent] = await db
      .select({ status: catalogPdfJobTable.status })
      .from(catalogPdfJobTable)
      .where(ownedCatalogPdfJobWhere(Number(jobId), ownerClerkUserId))
      .limit(1);
    if (
      latestParent &&
      (
        (latestParent.status !== "pending" && latestParent.status !== "processing") ||
        row.status === "done" ||
        row.status === "done_with_errors" ||
        row.status === "failed" ||
        row.status === "cancelled"
      )
    ) {
      aggStatus = latestParent.status;
    }

    const failedChild = children.find((c) => c.status === "failed");
    const errorMessage = boundedStoredErrorStatus(
      failedChild?.errorMessage ?? row.errorMessage,
    );

    // Expose which chunk jobs failed so the client can offer targeted retry
    const failedChunks = children
      .filter((c) => c.status === "failed")
      .map((c) => ({ chunkJobId: String(c.id), chunkIndex: c.chunkIndex }));

    // Aggregate AI raw log from all child jobs, ordered by page number
    const aggregatedAiRawLog: Array<{ page: number; text: string; chunkJobId: string }> = [];
    for (const child of children) {
      const childRecord = aiRawLogStore.get(child.id);
      if (childRecord) {
        aggregatedAiRawLog.push(
          ...childRecord.entries.map((e) => ({ ...e, chunkJobId: String(child.id) })),
        );
      }
    }
    aggregatedAiRawLog.sort((a, b) => a.page - b.page);

    res.json({
      jobId: String(jobId),
      vendor: row.vendor,
      status: aggStatus,
      totalPages: totalPages > 0 ? totalPages : null,
      processedPages,
      partsFound,
      matchedParts,
      imagesMatched,
      unmatchedParts: aggregatedUnmatched,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      errorMessage,
      aiRawLog: aggregatedAiRawLog,
      ...(failedChunks.length > 0 ? { failedChunks } : {}),
    });

    // Evict child log entries once the parent reaches a terminal state and
    // we have served the aggregated logs to the client.
    if (aggStatus === "done" || aggStatus === "failed" || aggStatus === "cancelled") {
      for (const child of children) {
        aiRawLogStore.delete(child.id);
      }
    }
    return;
  }

  // ── Non-parent (child or legacy) job: return directly ────────────────────
  const directRecord = aiRawLogStore.get(Number(jobId));
  const directLog = (directRecord?.entries ?? []).map((e) => ({ ...e, chunkJobId: jobId }));
  res.json({
    jobId: String(jobId),
    vendor: row.vendor,
    status: row.status,
    totalPages: row.totalPages,
    processedPages: row.processedPages,
    partsFound: row.partsFound,
    matchedParts: row.matchedParts,
    imagesMatched: row.imagesMatched,
    unmatchedParts: row.unmatchedParts ?? [],
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    errorMessage: boundedStoredErrorStatus(row.errorMessage),
    aiRawLog: directLog,
  });

  // Evict the log entry once the job is terminal and the client has the data.
  if (row.status === "done" || row.status === "done_with_errors" || row.status === "failed" || row.status === "cancelled") {
    aiRawLogStore.delete(Number(jobId));
  }
});

// ── GET /admin/catalog-pdf/failed-jobs ────────────────────────────────────────
// Returns jobs in `failed` or `cancelled` status that are not dismissed and not child jobs
// (child jobs are hidden — only the parent appears in admin-facing lists).
router.get("/catalog-pdf/failed-jobs", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  const ownerClerkUserId = getAdminClerkUserId(req, res);
  try {
    const rows = await db
      .select({
        id: catalogPdfJobTable.id,
        vendor: catalogPdfJobTable.vendor,
        filename: catalogPdfJobTable.filename,
        status: catalogPdfJobTable.status,
        errorMessage: catalogPdfJobTable.errorMessage,
        createdAt: catalogPdfJobTable.createdAt,
        finishedAt: catalogPdfJobTable.finishedAt,
        processedPages: catalogPdfJobTable.processedPages,
        totalPages: catalogPdfJobTable.totalPages,
        matchedParts: catalogPdfJobTable.matchedParts,
      })
      .from(catalogPdfJobTable)
      .where(and(
        inArray(catalogPdfJobTable.status, ["failed", "done_with_errors", "cancelled"]),
        eq(catalogPdfJobTable.dismissed, false),
        isNull(catalogPdfJobTable.parentJobId),
        catalogPdfOwnerWhere(ownerClerkUserId),
      ))
      .orderBy(desc(catalogPdfJobTable.createdAt));

    res.json({
      jobs: rows.map((row) => ({
        ...row,
        errorMessage: boundedStoredErrorStatus(row.errorMessage),
      })),
    });
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[catalog-pdf] Failed to fetch failed jobs",
    );
    res.status(500).json({ error: "Failed to fetch failed jobs" });
  }
});

// ── POST /admin/catalog-pdf/:jobId/resume ─────────────────────────────────────
router.post("/catalog-pdf/:jobId/resume", requireAdminAuth, async (req, res) => {
  // Rate limit (same per-admin limiter as upload: each resume triggers heavy work).
  const resumeAdminUserId = getAdminClerkUserId(req, res);
  const resumeRateCheck = await catalogPdfUploadLimiter.check(resumeAdminUserId);
  if (!resumeRateCheck.allowed) {
    res.set("Retry-After", String(Math.ceil(resumeRateCheck.retryAfterMs / 1000)));
    return void res.status(429).json({ error: "Too many catalog requests. Please slow down." });
  }

  const jobId = Number(req.params["jobId"]);
  if (!Number.isFinite(jobId)) {
    res.status(400).json({ error: "Invalid jobId" });
    return;
  }

  // ── Job lookup and status checks come first so 404/409 are unambiguous ──────
  const [jobRow] = await db
    .select()
    .from(catalogPdfJobTable)
    .where(ownedCatalogPdfJobWhere(jobId, resumeAdminUserId))
    .limit(1);

  if (!jobRow) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  // Parent jobs cannot be resumed — each chunk would need to be re-uploaded individually
  if (jobRow.chunkCount !== null && jobRow.parentJobId === null) {
    res.status(409).json({
      error: "Cannot resume a multi-chunk parent job. Re-upload the affected chunk(s) individually.",
    });
    return;
  }

  // ── Parse chunkPageOffset early so the status guard can allow chunked continuation ──
  // When the client resumes a large file by splitting it into chunks, each chunk is
  // posted sequentially. After chunk N−1 completes the job reaches 'done'; the status
  // guard must allow 'done' so chunk N can continue from where the last chunk left off.
  const { pdfBase64, chunkPageOffset: rawChunkPageOffset, chunkPageCount: rawChunkPageCount } = req.body as { pdfBase64?: string; chunkPageOffset?: number; chunkPageCount?: number };
  const isChunkedContinuation =
    typeof rawChunkPageOffset === "number" && rawChunkPageOffset > 0;
  const chunkPageOffset = typeof rawChunkPageOffset === "number" && rawChunkPageOffset >= 0 ? rawChunkPageOffset : 0;
  const chunkPageCount = typeof rawChunkPageCount === "number" && Number.isSafeInteger(rawChunkPageCount) && rawChunkPageCount > 0
    ? rawChunkPageCount : null;
  const isCompletedReplay = (jobRow.status === "done" || jobRow.status === "done_with_errors") &&
    typeof rawChunkPageOffset === "number" && rawChunkPageOffset >= 0 &&
    chunkPageCount !== null && (jobRow.processedPages ?? 0) >= chunkPageOffset + chunkPageCount;

  if (jobRow.status !== "failed" && !(jobRow.status === "done" && isChunkedContinuation) && !isCompletedReplay) {
    res.status(409).json({
      error: `Cannot resume a job with status "${jobRow.status}". Only failed jobs or completed chunk continuations can be resumed.`,
    });
    return;
  }

  // Validate the payload even when a completed chunk can be returned as a no-op.
  if (!pdfBase64 || typeof pdfBase64 !== "string") {
    res.status(400).json({ error: "Missing pdfBase64 field" });
    return;
  }
  if (pdfBase64.length > 35_000_000) {
    res.status(413).json({ error: "PDF too large (max ~25 MB)" });
    return;
  }

  const recordedChunkEnd = chunkPageCount !== null
    ? chunkPageOffset + chunkPageCount
    : jobRow.totalPages !== null && jobRow.totalPages > 0
      ? (typeof rawChunkPageOffset === "number" && rawChunkPageOffset >= 0
          ? rawChunkPageOffset : (jobRow.pageOffset ?? 0)) + jobRow.totalPages
      : null;
  const retryRollback = jobRow.status === "failed" &&
    (jobRow.errorMessage === ROLLBACK_FAILED || jobRow.errorMessage === STATUS_WRITE_FAILED ||
      (recordedChunkEnd !== null && (jobRow.processedPages ?? 0) >= recordedChunkEnd));
  let resumeFromPage = retryRollback ? 0 : (jobRow.processedPages ?? 0);
  let startPageWithinChunk = Math.max(0, resumeFromPage - chunkPageOffset);
  const normalizedVendor = jobRow.vendor;
  const pageOffset = chunkPageOffset > 0 ? chunkPageOffset : (jobRow.pageOffset ?? 0);
  const parentJobId = jobRow.parentJobId ?? null;

  if (isCompletedReplay) {
    res.json({ jobId: String(jobId), message: "Chunk already processed, no-op", resumeFromPage });
    return;
  }

  // Reserve capacity only for work that will actually resume.
  if (activePdfJobs >= MAX_CONCURRENT_PDF_JOBS) {
    return void res.status(429).json({
      error: `Too many catalog processing jobs are already running (max ${MAX_CONCURRENT_PDF_JOBS}). Please wait for a job to finish before resuming.`,
    });
  }
  activePdfJobs++;
  let resumeBackgroundLaunched = false;
  try {

  const [resumingJob] = await db
    .update(catalogPdfJobTable)
    .set({ status: "processing", errorMessage: null, finishedAt: null })
    .where(and(
      ownedCatalogPdfJobWhere(jobId, resumeAdminUserId),
      eq(catalogPdfJobTable.status, jobRow.status),
    ))
    .returning({ id: catalogPdfJobTable.id });

  if (!resumingJob) {
    res.status(409).json({ error: "Job status changed before processing could resume" });
    return;
  }

  // The conditional transition above owns this job exclusively. Do not
  // inspect or clear inventory before the claim: a duplicate Resume must not
  // roll back the first worker's newly written items.
  if (retryRollback) {
    try {
      await revertSessionItems(jobId, getLogger(res));
      await db.update(catalogPdfJobTable).set({
        processedPages: 0, partsFound: 0, matchedParts: 0,
        imagesMatched: 0, unmatchedParts: null,
      }).where(and(
        ownedCatalogPdfJobWhere(jobId, resumeAdminUserId),
        eq(catalogPdfJobTable.status, "processing"),
      ));
      resumeFromPage = 0;
      startPageWithinChunk = 0;
    } catch (err) {
      getLogger(res).error({ ...boundedErrorDiagnostic(err), jobId }, "[catalog-pdf] resume rollback retry failed");
      try {
        await db.update(catalogPdfJobTable)
          .set({ status: "failed", errorMessage: ROLLBACK_FAILED, finishedAt: new Date() })
          .where(and(ownedCatalogPdfJobWhere(jobId, resumeAdminUserId), eq(catalogPdfJobTable.status, "processing")));
      } catch (writeErr) {
        getLogger(res).error({ ...boundedErrorDiagnostic(writeErr), jobId }, "[catalog-pdf] resume recovery status write failed");
      }
      return void res.status(503).json({ error: "Session cleanup unavailable; retry Resume later" });
    }
  }

  if (jobRow.parentJobId !== null) {
    await db.update(catalogPdfJobTable)
      .set({ status: "processing", errorMessage: null, finishedAt: null })
      .where(and(
        eq(catalogPdfJobTable.id, jobRow.parentJobId),
        catalogPdfOwnerWhere(resumeAdminUserId),
        eq(catalogPdfJobTable.status, "failed"),
      ));
  }

  const useOpenAiFallbackResume = req.headers["x-use-openai-fallback"] === "true";

  res.json({ jobId: String(jobId), message: "Job resuming", resumeFromPage });

  // ── Async resume processing ────────────────────────────────────────────────
  resumeBackgroundLaunched = true;
  scheduleJobLoop(jobId, async () => {
    try {
      const pdfBuffer = Buffer.from(pdfBase64, "base64");
      const pages = await extractPdfPages(pdfBuffer);

      await db
        .update(catalogPdfJobTable)
        .set({ totalPages: pages.length })
        .where(ownedCatalogPdfJobWhere(jobId, resumeAdminUserId));

      const resumeLogger = getLogger(res);
      await processPdfPages(
        jobId,
        pages,
        startPageWithinChunk,
        normalizedVendor,
        parentJobId,
        pageOffset,
        useOpenAiFallbackResume,
        resumeFromPage,
        resumeLogger,
      );
    } catch (err) {
      const resumeLogger = getLogger(res);
      await handlePdfWorkerFailure(jobId, err, resumeLogger, parentJobId);
    } finally {
      activePdfJobs--;
      drainPdfQueue();
    }
  });

  } finally {
    if (!resumeBackgroundLaunched) activePdfJobs--;
  }
});

// ── POST /admin/catalog-pdf/:jobId/dismiss ────────────────────────────────────
// Marks a failed or cancelled job as dismissed so it no longer appears in the
// failed-jobs list.
router.post("/catalog-pdf/:jobId/dismiss", requireAdminAuth, async (req, res) => {
    const reqLogger = getLogger(res);
  const ownerClerkUserId = getAdminClerkUserId(req, res);
  const jobId = Number(req.params["jobId"]);
  if (!Number.isFinite(jobId)) {
    res.status(400).json({ error: "Invalid jobId" });
    return;
  }
  try {
    const updated = await db
      .update(catalogPdfJobTable)
      .set({ dismissed: true })
      .where(and(
        eq(catalogPdfJobTable.id, jobId),
        catalogPdfOwnerWhere(ownerClerkUserId),
        inArray(catalogPdfJobTable.status, ["failed", "cancelled"]),
      ))
      .returning({ id: catalogPdfJobTable.id });

    if (updated.length === 0) {
      res.status(404).json({ error: "Job not found or not in a dismissible state" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[catalog-pdf] Failed to dismiss job",
    );
    res.status(500).json({ error: "Failed to dismiss job" });
  }
});

// ── GET /admin/catalog-pdf/reviews ────────────────────────────────────────────
router.get("/catalog-pdf/reviews", requireAdminAuth, async (req, res) => {
    const reqLogger = getLogger(res);
  const ownerClerkUserId = getAdminClerkUserId(req, res);
  try {
    const jobIdFilter = req.query["jobId"] ? Number(req.query["jobId"]) : null;

    if (jobIdFilter !== null && isNaN(jobIdFilter)) {
      res.status(400).json({ error: "Invalid jobId" });
      return;
    }

    // When a jobId filter is provided, we need to include inventory rows that
    // were won by a different chunk in a multi-chunk race.  The optimistic-lock
    // update (lower confidence loses) sets catalogPdfJobId to the *winning
    // child* job, not the parent.  To avoid silently hiding those rows from the
    // parent job's review screen we match against both the requested jobId
    // directly *and* any child job whose parent_job_id equals the requested
    // jobId.
    let effectiveJobIds: Array<number>;
    if (jobIdFilter !== null) {
      const [requestedJob] = await db
        .select({ id: catalogPdfJobTable.id })
        .from(catalogPdfJobTable)
        .where(ownedCatalogPdfJobWhere(jobIdFilter, ownerClerkUserId))
        .limit(1);
      if (!requestedJob) {
        return void res.status(404).json({ error: "Job not found" });
      }

      const childRows = await db
        .select({ id: catalogPdfJobTable.id })
        .from(catalogPdfJobTable)
        .where(ownedCatalogPdfChildWhere(jobIdFilter, ownerClerkUserId));

      effectiveJobIds = [jobIdFilter, ...childRows.map((c) => c.id)];
    } else {
      const ownedJobs = await db
        .select({ id: catalogPdfJobTable.id })
        .from(catalogPdfJobTable)
        .where(catalogPdfOwnerWhere(ownerClerkUserId));
      effectiveJobIds = ownedJobs.map((job) => job.id);
    }

    if (effectiveJobIds.length === 0) {
      return void res.json({ items: [], total: 0 });
    }

    const rows = await db
      .select({
        id: inventoryTable.id,
        vendor: inventoryTable.vendor,
        catalog: inventoryTable.catalog,
        description: inventoryTable.description,
        previousDescription: inventoryTable.previousDescription,
        imageUrl: inventoryTable.imageUrl,
        imageSource: inventoryTable.imageSource,
        imageConfidence: inventoryTable.imageConfidence,
        catalogPdfJobId: inventoryTable.catalogPdfJobId,
        updatedAt: inventoryTable.updatedAt,
      })
      .from(inventoryTable)
      .where(
        and(
          sql`${inventoryTable.imageSource} = 'pdf_extraction'`,
          inArray(inventoryTable.catalogPdfJobId, effectiveJobIds),
        ),
      )
      .orderBy(desc(inventoryTable.catalogPdfJobId), desc(inventoryTable.updatedAt));

    const jobIds = [...new Set(rows.map((r) => r.catalogPdfJobId).filter(Boolean))] as Array<number>;
    let jobs: Array<{ id: number; vendor: string; filename: string; status: string; createdAt: Date; parentJobId: number | null }> = [];
    if (jobIds.length > 0) {
      jobs = await db
        .select({
          id: catalogPdfJobTable.id,
          vendor: catalogPdfJobTable.vendor,
          filename: catalogPdfJobTable.filename,
          status: catalogPdfJobTable.status,
          createdAt: catalogPdfJobTable.createdAt,
          parentJobId: catalogPdfJobTable.parentJobId,
        })
        .from(catalogPdfJobTable)
        .where(and(
          inArray(catalogPdfJobTable.id, jobIds),
          catalogPdfOwnerWhere(ownerClerkUserId),
        ));
    }

    const jobMap = new Map(jobs.map((j) => [j.id, j]));

    // When a jobId filter is active, resolve the display job for each row to
    // the parent job (when the row's catalogPdfJobId is a child job).  This
    // ensures the review screen always shows the parent-level job metadata
    // rather than an opaque child job ID that the admin never directly browsed.
    let parentJobCache: Map<number, { id: number; vendor: string; filename: string; status: string; createdAt: Date; parentJobId: number | null }> = new Map();
    if (jobIdFilter !== null) {
      const parentIds = [...new Set(
        jobs.map((j) => j.parentJobId).filter((pid): pid is number => pid !== null),
      )];
      if (parentIds.length > 0) {
        const parentRows = await db
          .select({
            id: catalogPdfJobTable.id,
            vendor: catalogPdfJobTable.vendor,
            filename: catalogPdfJobTable.filename,
            status: catalogPdfJobTable.status,
            createdAt: catalogPdfJobTable.createdAt,
            parentJobId: catalogPdfJobTable.parentJobId,
          })
          .from(catalogPdfJobTable)
          .where(and(
            inArray(catalogPdfJobTable.id, parentIds),
            catalogPdfOwnerWhere(ownerClerkUserId),
          ));
        parentJobCache = new Map(parentRows.map((p) => [p.id, p]));
      }
    }

    res.json({
      items: rows.map((r) => {
        const directJob = r.catalogPdfJobId ? (jobMap.get(r.catalogPdfJobId) ?? null) : null;
        // If the row's job is a child job and a jobId filter is active, surface
        // the parent job as the display job so the review screen stays coherent.
        const displayJob =
          directJob?.parentJobId != null
            ? (parentJobCache.get(directJob.parentJobId) ?? directJob)
            : directJob;
        return {
          ...r,
          job: displayJob,
          isLowConfidence: (r.imageConfidence ?? 1) < 0.6,
        };
      }),
      total: rows.length,
    });
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[catalog-pdf] Failed to fetch reviews",
    );
    res.status(500).json({ error: "Failed to fetch reviews" });
  }
});

// ── POST /admin/catalog-pdf/reviews/:id/revert ────────────────────────────────
router.post("/catalog-pdf/reviews/:id/revert", requireAdminAuth, async (req, res) => {
  const ownerClerkUserId = getAdminClerkUserId(req, res);
  const id = Number(req.params["id"]);
  if (!id || isNaN(id)) {
    return void res.status(400).json({ error: "Invalid item ID" });
  }

  // Optional: the caller may pass the jobId of the review screen they are
  // reverting from.  When present, we confirm the item belongs to that job
  // (or one of its child jobs in a multi-chunk upload) before proceeding.
  // This closes the loop for chunk-race winners, where catalogPdfJobId points
  // to a child job rather than the parent, and prevents cross-session reverts
  // when two review tabs are open simultaneously.
  // req.body is undefined (not {}) when the request has no JSON body — e.g. a
  // bare POST with no Content-Type — so guard with optional chaining.
  const rawJobId = (req.body as { jobId?: unknown } | undefined)?.jobId;
  const jobIdContext = rawJobId !== undefined ? Number(rawJobId) : null;
  if (jobIdContext !== null && (!Number.isFinite(jobIdContext) || jobIdContext <= 0)) {
    return void res.status(400).json({ error: "Invalid jobId" });
  }

  try {
    let effectiveJobIds: Set<number> | null = null;
    if (jobIdContext !== null) {
      const [contextJob] = await db
        .select({ id: catalogPdfJobTable.id })
        .from(catalogPdfJobTable)
        .where(ownedCatalogPdfJobWhere(jobIdContext, ownerClerkUserId))
        .limit(1);
      if (!contextJob) {
        return void res.status(404).json({ error: "Item not found" });
      }

      const childRows = await db
        .select({ id: catalogPdfJobTable.id })
        .from(catalogPdfJobTable)
        .where(ownedCatalogPdfChildWhere(jobIdContext, ownerClerkUserId));
      effectiveJobIds = new Set([jobIdContext, ...childRows.map((child) => child.id)]);
    }

    const [row] = await db
      .select({
        id: inventoryTable.id,
        previousDescription: inventoryTable.previousDescription,
        imageSource: inventoryTable.imageSource,
        catalogPdfJobId: inventoryTable.catalogPdfJobId,
      })
      .from(inventoryTable)
      .where(eq(inventoryTable.id, id))
      .limit(1);

    if (!row) {
      return void res.status(404).json({ error: "Item not found" });
    }

    const catalogPdfJobId = row.catalogPdfJobId;
    if (catalogPdfJobId === null) {
      if (!isCatalogPdfLegacyOwner(ownerClerkUserId)) {
        return void res.status(404).json({ error: "Item not found" });
      }
      if (jobIdContext !== null) {
        return void res.status(400).json({ error: "Item does not belong to the specified job" });
      }
    } else {
      const [ownedJob] = await db
        .select({ id: catalogPdfJobTable.id })
        .from(catalogPdfJobTable)
        .where(ownedCatalogPdfJobWhere(catalogPdfJobId, ownerClerkUserId))
        .limit(1);
      if (!ownedJob) {
        return void res.status(404).json({ error: "Item not found" });
      }

      // Guard: when a jobId context was provided, verify the item's
      // catalogPdfJobId is either the job itself or one of its child jobs.
      if (jobIdContext !== null && !effectiveJobIds?.has(catalogPdfJobId)) {
        return void res.status(400).json({ error: "Item does not belong to the specified job" });
      }
    }

    if (row.imageSource !== "pdf_extraction") {
      return void res.status(400).json({ error: "Item was not updated by PDF extraction" });
    }

    const jobIdMatch = catalogPdfJobId === null
      ? isNull(inventoryTable.catalogPdfJobId)
      : eq(inventoryTable.catalogPdfJobId, catalogPdfJobId);
    const reverted = await db
      .update(inventoryTable)
      .set({
        description: row.previousDescription ?? "",
        previousDescription: null,
        imageUrl: null,
        imageUrl2: null,
        imageSource: null,
        imageConfidence: null,
        catalogPdfJobId: null,
        updatedAt: new Date(),
      })
      .where(and(
        eq(inventoryTable.id, id),
        jobIdMatch,
        sql`${inventoryTable.imageSource} = 'pdf_extraction'`,
      ))
      .returning({ id: inventoryTable.id });

    if (reverted.length === 0) {
      return void res.status(404).json({ error: "Item not found" });
    }

    res.json({ ok: true });
  } catch (err) {
    const reqLogger = getLogger(res);
    reqLogger.error(
      { ...boundedErrorDiagnostic(err), id },
      "[catalog-pdf] revert handler DB error",
    );
    res.status(500).json({ error: "Revert failed", requestId: res.locals.requestId });
  }
});

export default router;
