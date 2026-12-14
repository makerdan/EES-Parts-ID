import { randomUUID } from "node:crypto";

import { getAuth } from "@clerk/express";
import {
  AddPartConflictResponse,
  AddPartResponse,
  AiDimensionsResponseSchema,
  type AiEnrichmentResponse,
  AiEnrichmentResponseSchema,
  DescriptionExpansionJobStatusSchema,
  EstimateDimensionsResponse,
  ListInventoryResponse,
  LookupByBarcodeResponse,
  PatchExpandedDescriptionBody,
  ReenrichItemResponse,
  SearchInventoryBody as SearchInventoryBodySchema,
  SearchInventoryResponse,
  UpdateItemBarcodesResponse,
  UpdateItemBinsResponse,
  UpdateItemDescriptionResponse,
  UpdateItemDimensionsResponse,
  UpdateItemKeywordsResponse,
  UpdateItemOrderBody,
  UpdateItemOrderResponse,
  UpdateItemSizeResponse,
  UploadItemPhotoResponse,
  UpsertBatchPreviewResponse,
} from "@workspace/api-zod";
import { db, pool } from "@workspace/db";
import {
  abbreviationMapTable,
  bulkEnrichJobTable,
  descriptionExpansionJobTable,
  electricalSlangMapTable,
  inventoryFtsVector,
  inventoryTable,
  measureEnrichJobTable,
  misspellingMapTable,
  synonymMapTable,
  vendorMapTable,
} from "@workspace/db";
import { collectKeywords, findNodeBySlug, getAllTaxonomyKeywords,TAXONOMY } from "@workspace/db";
import { batchProcessWithSSE } from "@workspace/integrations-openai-ai-server/batch";
import { and, desc, eq, inArray, lt, lte, or, sql } from "drizzle-orm";
import { Router } from "express";
import Fuse from "fuse.js";
import type { PoolClient } from "pg";

import { getEnrichModel } from "../lib/aiProvider";
import { invalidateReferenceAnswerCache } from "../lib/answerCache";
import { inventoryBatchRowError } from "../lib/inventoryBatchValidation";
import { createInventorySnapshotLocked, withInventorySnapshotLock } from "../lib/inventorySnapshot";
import {
  boundedErrorDiagnostic,
  boundedErrorStatus,
  boundedStoredErrorStatus,
  getLogger,
  type InventoryResponseDiagnostic,
  logger,
  logInventoryResponseSchemaFailure,
} from "../lib/logger";
import {
  deletePrivateObjects,
  isPrivateObjectPath,
  readPrivateObject,
  uploadCatalogImage,
} from "../lib/objectStorage";
import {
  callOpenAIFallbackWithBoundary,
  callPoeBotWithChain,
  PoeBotChainExhaustedError,
  tryPoeBotChain,
} from "../lib/poeBot";
import { MAX_IMAGE_BYTES_CLAUDE_SONNET, MAX_IMAGE_BYTES_GPT5_1 } from "../lib/poeModelLimits";
import { inventorySearchLimiter } from "../lib/rateLimiter";
import { buildReverseVendorMap } from "../lib/vendorMap";
import { requireAdminAuth, requireApprovedAdminAuth } from "../middlewares/requireAdminAuth";
import { requireAppAuth } from "../middlewares/requireAppAuth";
import {
  estimateImageBytes,
  MalformedAiResponseError,
  parseAiResponse,
  parseAiResponseOr,
} from "../utils/aiHelpers";
import { generateKeywords, mergeWithPinned } from "../utils/generateKeywords";
import { resizeImages } from "../utils/imageResize";
import { expandMeasurements } from "../utils/measurementConversion";
import {
  applyVendorBoost,
  blendPgScore,
  catalogScore,
  fuseConfidence,
  shouldUpdateScore,
} from "../utils/scoreHelpers";
import {
  buildChipFilterRegexes,
  compareBySize,
  correctMisspelling,
  getSeriesBase,
  itemFullText,
  matchesChipFilters,
  normalizeMeasurement,
  parseCatalogNumber,
  tokenMatch,
} from "../utils/searchHelpers";

const enrichSystemPrompt =
  "You are an electrical supplies identifier with a degree in English language specializing in keyword and abbreviation expansion. Convert a single catalog description line into one clear, inventory-friendly sentence. Requirements:\n" +
  "- Use imperial units where applicable (inches, feet, pounds, \u00b0F).\n" +
  "- Fix spacing errors (add missing spaces after commas and around units).\n" +
  "- Expand all abbreviations and jargon into plain language (e.g., kVA, XFMR \u2192 transformer; 3PH \u2192 three-phase; Y \u2192 wye; FPT/MPT \u2192 female/male pipe thread; AWG \u2192 American Wire Gauge).\n" +
  "- Express electrical quantities with standard compact notation \u2014 no space between the number and unit: volts as V (e.g. 120V), amps as A (e.g. 10A), watts as W (e.g. 500W), hertz as Hz (e.g. 60Hz). For slash-separated voltages, apply the unit to each segment (e.g. 120/240V \u2192 120V/240V). Wye notation such as 208Y/120V is already correct \u2014 leave it unchanged.\n" +
  "- Include essential keywords where present: capacity, phase, primary voltage, secondary voltage, connection (delta/wye), efficiency standard, temperature rise (report both \u00b0C and \u00b0F), enclosure/venting if stated, and any ratings (A, kVA, etc.).\n" +
  "- Do not add unsupported technical specs or assumptions. If you must infer a missing spec, put the inference in parentheses.\n" +
  "- Do not include the phrase 'inventory item' or any meta commentary.\n" +
  "- Output exactly one concise sentence per input line.\n" +
  "- Describe each item with no preamble or commentary — output the sentence only.\n" +
  '- Use standard unit abbreviations for dimensions: double quotes (") for inches, single apostrophe (\') for feet.\n\n' +
  "WIRE CATALOG CODE DECODING\n" +
  "If the catalog code matches a wire/cable pattern, decode it precisely using the rules below before writing the description.\n\n" +
  "Single-conductor wire structure: [WIRE TYPE][GAUGE][CONDUCTOR TYPE (optional)][COLOR][FOOTAGE]\n" +
  "Try the longest matching wire-type prefix first. Known wire type prefixes: THHN, XHHW, THWN-2, THWN, THW, TW, USE-2, USE, XHHW-2, UF, BARE, SEOOW, SJEW, SJEOO, LT, LTNM, TC, RX, SER, URD, TRIPLEX, ALF, MHF.\n\n" +
  "Gauge decoding (the numeric segment immediately after the wire type):\n" +
  "- Single AWG digits: 1, 2, 3, 4, 6, 8, 10, 12, 14 \u2192 state as '[gauge] AWG'\n" +
  "- Aught sizes: 10 \u2192 1/0 AWG, 20 \u2192 2/0 AWG, 30 \u2192 3/0 AWG, 40 \u2192 4/0 AWG\n" +
  "- KCMIL values (250, 300, 350, 400, 500, 600, 700, 750, 900) \u2192 state as '[value] KCMIL'\n\n" +
  "Conductor type codes (optional, appears between gauge and color): SOL \u2192 solid, STR \u2192 stranded.\n\n" +
  "Color codes (single-conductor types only): BK=black, WH=white, GY=gray, BL=blue, RD=red, YL=yellow, OR=orange, GN=green, BR=brown, PR=purple, PK=pink.\n\n" +
  "Types with NO color segment (omit color from description): TC, RX, URD, SER, TRIPLEX, UF, ALF, LT, LTNM, BARE, SEOOW.\n\n" +
  "Conductor material — determine from vendor code suffix or wire type:\n" +
  "- COP, COR, PRI suffix \u2192 copper\n" +
  "- ALU, ALF suffix \u2192 aluminum\n" +
  "- URD, SER, TRIPLEX, MHF \u2192 always aluminum\n" +
  "- BARE, RX (Romex/NM-B), TC \u2192 always copper\n" +
  "- THHN, THWN, XHHW and similar single-conductor types \u2192 copper unless an ALU/ALF vendor suffix is present\n\n" +
  "Trailing numeric segment \u2192 footage in feet (express as '[footage]\\'' or '[footage] ft').\n\n" +
  "Multi-conductor cable formats:\n" +
  "- Romex/NM-B (RX): RX{gauge}{conductors}WG{footage} \u2192 '[footage] ft roll of {gauge}/{conductors} with ground Romex (NM-B) cable.'\n" +
  "- Tray Cable (TC): TC{gauge}{conductors}WG{footage} or TC{gauge}{conductors}{footage} \u2192 '[footage] ft of {gauge} AWG {conductors}-conductor copper tray cable (TC-ER).'\n" +
  "- SER: SER{gauge}{footage} or SER{g1}{g2}{footage} \u2192 '[footage] ft of SER aluminum service entrance cable, {gauge} AWG.'\n" +
  "- URD: URD{gauge}{footage} \u2192 '[footage] ft of {gauge} AWG aluminum URD underground cable.' Three-conductor: URD{g1}{g2}{g3}{footage}.\n" +
  "- TRIPLEX: {gauge}TRIPLEX{footage} \u2192 '[footage] ft reel of {gauge} AWG aluminum TRIPLEX 3-conductor cable.'\n" +
  "- MHF: MHF{phase}{neutral}{ground}{footage} \u2192 '[footage] ft of MHF aluminum mobile home feeder cable.'\n\n" +
  "Example\n" +
  "Input: 225KVA VENTD XFMR DOE2016 EFF 3PH 480-208Y/120 150 (temp rise)\n" +
  "Output: 225 kVA ventilated three-phase transformer, DOE 2016 efficiency compliant, primary 480V, secondary 208Y/120V, 302 \u00b0F (150 \u00b0C) temperature rise.\n\n" +
  "OUTPUT FORMAT\n" +
  "Always respond with a single JSON object on one line. No markdown fences, no extra text.\n" +
  '{ "expandedDescription": "<one sentence>", "confidence": <integer 0-100> }\n' +
  "`confidence` is your estimate (0–100) of how accurate and complete the expansion is:\n" +
  "- 90–100: catalog code is unambiguous; all specs decoded directly.\n" +
  "- 70–89: minor inference required (e.g., implied conductor material).\n" +
  "- 50–69: significant assumptions made or ambiguous abbreviations.\n" +
  "- 0–49: description is too vague to expand reliably.\n\n" +
  "Example\n" +
  "Input: THHN12SOLBL500\n" +
  'Output: { "expandedDescription": "500\' spool of blue THHN-insulated solid copper wire, 12 AWG.", "confidence": 98 }\n\n' +
  "Example\n" +
  "Input: XHHW40BK1000\n" +
  'Output: { "expandedDescription": "1000\' spool of black XHHW-insulated aluminum wire, 4/0 AWG.", "confidence": 97 }\n\n' +
  "Example\n" +
  "Input: THHN350OR2500\n" +
  'Output: { "expandedDescription": "2500\' spool of orange THHN-insulated copper wire, 350 KCMIL.", "confidence": 97 }\n\n' +
  "Example\n" +
  "Input: RX122WG1000\n" +
  'Output: { "expandedDescription": "1000 ft roll of 12/2 with ground Romex (NM-B) cable.", "confidence": 96 }\n\n' +
  "Example\n" +
  "Input: 4TRIPLEX1500\n" +
  'Output: { "expandedDescription": "1500 ft reel of 4 AWG aluminum TRIPLEX 3-conductor cable.", "confidence": 95 }\n\n' +
  "Example\n" +
  "Input: 225KVA VENTD XFMR DOE2016 EFF 3PH 480-208Y/120 150 (temp rise)\n" +
  'Output: { "expandedDescription": "225 kVA ventilated three-phase transformer, DOE 2016 efficiency compliant, primary 480V, secondary 208Y/120V, 302 °F (150 °C) temperature rise.", "confidence": 95 }';

const router = Router();

/** Validate the whole path segment against the inventory serial column's range. */
function parseInventoryId(raw: unknown): number | null {
  if (typeof raw !== "string" || raw.length === 0 || /[^0-9]/.test(raw)) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

type InventoryImageFields = {
  id: number;
  imageUrl?: string | null;
  thumbnailUrl?: string | null;
  imageUrl2?: string | null;
  thumbnailUrl2?: string | null;
  imageUrl3?: string | null;
  thumbnailUrl3?: string | null;
  imageUrl4?: string | null;
  thumbnailUrl4?: string | null;
  imageUrl5?: string | null;
  thumbnailUrl5?: string | null;
};

type PhotoSlot = 1 | 2 | 3 | 4 | 5;
type PhotoFieldName =
  | "imageUrl" | "thumbnailUrl"
  | "imageUrl2" | "thumbnailUrl2"
  | "imageUrl3" | "thumbnailUrl3"
  | "imageUrl4" | "thumbnailUrl4"
  | "imageUrl5" | "thumbnailUrl5";
type PhotoFieldNames = {
  image: PhotoFieldName;
  thumbnail: PhotoFieldName;
};

const PHOTO_SLOT_FIELDS: Record<PhotoSlot, PhotoFieldNames> = {
  1: { image: "imageUrl", thumbnail: "thumbnailUrl" },
  2: { image: "imageUrl2", thumbnail: "thumbnailUrl2" },
  3: { image: "imageUrl3", thumbnail: "thumbnailUrl3" },
  4: { image: "imageUrl4", thumbnail: "thumbnailUrl4" },
  5: { image: "imageUrl5", thumbnail: "thumbnailUrl5" },
};

function parsePhotoSlot(
  value: unknown,
  defaultToPrimary = false,
  allowQueryString = false,
): PhotoSlot | null {
  if (value === undefined && defaultToPrimary) return 1;
  const parsed = typeof value === "number"
    ? value
    : allowQueryString && typeof value === "string" && /^[1-5]$/.test(value)
      ? Number(value)
      : NaN;
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 5
    ? parsed as PhotoSlot
    : null;
}

function privateImageDeliveryUrl(
  itemId: number,
  objectPath: string | null | undefined,
  slot: PhotoSlot,
  variant: "full" | "thumbnail",
): string | null {
  // Legacy external URLs are intentionally not returned. They are not under
  // this server's access-control boundary and must be migrated or re-uploaded.
  if (
    !objectPath ||
    typeof isPrivateObjectPath !== "function" ||
    !isPrivateObjectPath(objectPath)
  ) {
    return null;
  }
  return `/api/inventory/${itemId}/photo?slot=${slot}&variant=${variant}`;
}

/** Convert database object references into authenticated client references. */
function toClientInventoryItem<T extends InventoryImageFields>(item: T): T {
  const clientItem: Record<string, unknown> = { ...item };
  for (const slot of [1, 2, 3, 4, 5] as const) {
    const fields = PHOTO_SLOT_FIELDS[slot];
    clientItem[fields.image] = privateImageDeliveryUrl(item.id, item[fields.image], slot, "full");
    clientItem[fields.thumbnail] = privateImageDeliveryUrl(item.id, item[fields.thumbnail], slot, "thumbnail");
  }
  return clientItem as T;
}

function toClientPhotoUrls(
  itemId: number,
  item: Partial<Record<PhotoFieldName, string | null | undefined>>,
): Record<string, string | null> {
  const urls: Record<string, string | null> = {};
  for (const slot of [1, 2, 3, 4, 5] as const) {
    const fields = PHOTO_SLOT_FIELDS[slot];
    urls[fields.image] = privateImageDeliveryUrl(itemId, item[fields.image], slot, "full");
    urls[fields.thumbnail] = privateImageDeliveryUrl(itemId, item[fields.thumbnail], slot, "thumbnail");
  }
  return urls;
}

class InventoryResponseSchemaError extends Error {
  readonly diagnostic: InventoryResponseDiagnostic;

  constructor(diagnostic: InventoryResponseDiagnostic) {
    super("Inventory response schema validation failed");
    this.name = "InventoryResponseSchemaError";
    this.diagnostic = diagnostic;
  }
}

function safeInventoryFields(
  issues: Array<{ path: Array<PropertyKey> }>,
): Array<string> {
  const fields = new Set<string>();
  for (const issue of issues) {
    const field = [...issue.path]
      .reverse()
      .find((part): part is string => typeof part === "string");
    fields.add(field ?? "row");
  }
  return [...fields].slice(0, 8);
}

function assertInventoryResponseItem(
  item: unknown,
  diagnostic: Omit<InventoryResponseDiagnostic, "fields">,
): void {
  const parsed = LookupByBarcodeResponse.safeParse(item);
  if (!parsed.success) {
    throw new InventoryResponseSchemaError({
      ...diagnostic,
      fields: safeInventoryFields(parsed.error.issues),
    });
  }
}

function toValidatedClientInventoryItem(
  item: unknown,
  diagnostic: Omit<InventoryResponseDiagnostic, "fields">,
): ReturnType<typeof LookupByBarcodeResponse.parse> {
  assertInventoryResponseItem(item, diagnostic);

  const clientItem = toClientInventoryItem(item as InventoryImageFields);
  const parsed = LookupByBarcodeResponse.safeParse(clientItem);
  if (!parsed.success) {
    throw new InventoryResponseSchemaError({
      ...diagnostic,
      fields: safeInventoryFields(parsed.error.issues),
    });
  }
  return parsed.data;
}

function imageObjectPaths(item: InventoryImageFields): Array<string | null | undefined> {
  return ([1, 2, 3, 4, 5] as const).flatMap((slot) => {
    const fields = PHOTO_SLOT_FIELDS[slot];
    return [item[fields.image], item[fields.thumbnail]];
  });
}

async function cleanupInventoryPhotoSlot(
  item: InventoryImageFields,
  slot: PhotoSlot,
  log: typeof logger,
): Promise<void> {
  if (typeof deletePrivateObjects !== "function") return;
  const fields = PHOTO_SLOT_FIELDS[slot];
  try {
    await deletePrivateObjects([item[fields.image], item[fields.thumbnail]]);
  } catch (err) {
    log.error(
      { ...boundedErrorDiagnostic(err), itemId: item.id, slot },
      "[inventory] private image cleanup failed",
    );
  }
}

async function cleanupInventoryImages(item: InventoryImageFields, log: typeof logger): Promise<void> {
  if (typeof deletePrivateObjects !== "function") return;
  try {
    await deletePrivateObjects(imageObjectPaths(item));
  } catch (err) {
    // DB references are cleared independently. Cleanup is idempotent and can
    // be retried by an operator without exposing the old object to clients.
    log.error(
      { ...boundedErrorDiagnostic(err), itemId: item.id },
      "[inventory] private image cleanup failed",
    );
  }
}

async function cleanupUploadedPaths(paths: Array<string>): Promise<void> {
  if (typeof deletePrivateObjects === "function") {
    await deletePrivateObjects(paths);
  }
}

async function uploadInventoryPhotoPair(
  fullBuffer: Buffer,
  thumbnailBuffer: Buffer,
  uploadedPaths: Array<string>,
): Promise<[string, string]> {
  // Upload serially so a failed thumbnail never hides a successfully stored full image.
  const full = await uploadCatalogImage(fullBuffer, "image/jpeg");
  uploadedPaths.push(full);
  const thumbnail = await uploadCatalogImage(thumbnailBuffer, "image/jpeg");
  uploadedPaths.push(thumbnail);
  return [full, thumbnail];
}

/**
 * Normalise electrical unit notation in AI-generated descriptions.
 * Collapses spelt-out or spaced unit forms to compact notation:
 *   120 volts -> 120V, 10 amps -> 10A, 500 watts -> 500W, 60 hertz -> 60Hz
 *   120 V -> 120V, 10 A -> 10A
 *   120/240V -> 120V/240V  (slash-separated voltages)
 *   208Y/120V is left unchanged (wye notation, not a plain slash)
 */
function normalizeElectricalUnits(text: string): string {
  // Collapse spelled-out unit names to compact abbreviations
  let result = text
    .replace(/(\d+(?:\.\d+)?)\s+volts?\b/gi, "$1V")
    .replace(/(\d+(?:\.\d+)?)\s+amps?\b/gi, "$1A")
    .replace(/(\d+(?:\.\d+)?)\s+watts?\b/gi, "$1W")
    .replace(/(\d+(?:\.\d+)?)\s+hertz\b/gi, "$1Hz");

  // Collapse spaced-unit forms: '120 V' -> '120V', '10 A' -> '10A'
  // Guard A against AWG: only collapse standalone A (not followed by W or G)
  result = result
    .replace(/(\d+(?:\.\d+)?)\s+V\b/g, "$1V")
    .replace(/(\d+(?:\.\d+)?)\s+A\b(?![WG])/g, "$1A");

  // Normalise slash-separated voltages: 120/240V -> 120V/240V
  // The left segment is pure digits, so wye notation like 208Y/120V is
  // unaffected (its left part ends with 'Y', not matched by \d+\/\d+V).
  result = result.replace(/(\d+)\/(\d+V)\b/g, "$1V/$2");

  return result;
}

function parseEnrichmentResponse(rawText: string): {
  expandedDescription: string;
  confidence: number;
} {
  const parsed = parseAiResponse<AiEnrichmentResponse>(
    rawText,
    AiEnrichmentResponseSchema,
    "description enrichment",
  );
  return {
    expandedDescription: normalizeElectricalUnits(parsed.expandedDescription),
    confidence: parsed.confidence,
  };
}

function safeEnrichmentErrorMessage(err: unknown): string {
  return err instanceof MalformedAiResponseError
    ? "AI response was invalid"
    : "Enrichment failed";
}

// ── Module-level dictionary cache ─────────────────────────────────────────────
// These tables are static lookup data that never changes at runtime. Loading
// them once and reusing the result avoids 5 DB round-trips on every /search call.
interface DictionaryCache {
  correctionMap: Map<string, string>;
  abbrevMap: Map<string, Array<string>>;
  vendorMapData: Map<string, Array<string>>;
  synonymMapLookup: Map<string, Array<string>>;
  slangMap: Map<string, Array<string>>;
  reverseVendorMap: Map<string, string>;
}

const DICTIONARY_LOAD_MAX_ATTEMPTS = 2;
const DICTIONARY_RETRY_DELAY_MS = 25;
// Keep database cancellation shorter than the loader deadline so a real
// stalled statement has time to reject and let Drizzle roll back/release its
// transaction client before the outer guard fires.
const DICTIONARY_STATEMENT_TIMEOUT_MS = 1_500;
const DICTIONARY_LOAD_DEADLINE_MS = 2_000;
// A database driver should normally settle the transaction after the
// statement timeout. Keep the safety wait bounded anyway so a driver or pool
// regression cannot turn a timed-out search into an unbounded request.
const DICTIONARY_CLEANUP_TIMEOUT_MS = 500;
let _initPromise: Promise<DictionaryCache> | null = null;

class DictionaryLoadTimeoutError extends Error {
  readonly code = "DICTIONARY_LOAD_TIMEOUT";

  constructor() {
    super("Search dictionary initialization exceeded its deadline");
    this.name = "DictionaryLoadTimeoutError";
  }
}

class DictionaryLoadCleanupTimeoutError extends Error {
  readonly code = "DICTIONARY_LOAD_CLEANUP_TIMEOUT";

  constructor() {
    super("Search dictionary cleanup exceeded its safety bound");
    this.name = "DictionaryLoadCleanupTimeoutError";
  }
}

function dictionaryErrorDetails(error: unknown): {
  errorName: string;
  errorCode?: string;
  timeoutPhase?: "outer_deadline" | "cleanup";
} {
  const details = boundedErrorDiagnostic(error);
  if (error instanceof DictionaryLoadTimeoutError) {
    return { ...details, timeoutPhase: "outer_deadline" };
  }
  if (error instanceof DictionaryLoadCleanupTimeoutError) {
    return { ...details, timeoutPhase: "cleanup" };
  }
  return details;
}

function waitForDictionaryRetry(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, DICTIONARY_RETRY_DELAY_MS));
}

async function withDictionaryLoadDeadline<T>(
  operation: Promise<T>,
  onDeadline: () => void,
): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      onDeadline();
      reject(new DictionaryLoadTimeoutError());
    }, DICTIONARY_LOAD_DEADLINE_MS);
  });

  try {
    return await Promise.race([operation, deadline]);
  } catch (error) {
    if (error instanceof DictionaryLoadTimeoutError) {
      // Do not report the outer timeout until the transaction promise settles,
      // but do not wait forever if cancellation is delayed or a driver fails
      // to settle the transaction. The rejection handler also owns the late
      // operation rejection after the fail-safe path returns.
      let cleanupTimeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const cleanup = operation.then(
        () => true,
        () => true,
      );
      const cleanupDeadline = new Promise<boolean>(resolve => {
        cleanupTimeoutHandle = setTimeout(
          () => resolve(false),
          DICTIONARY_CLEANUP_TIMEOUT_MS,
        );
      });

      try {
        const cleanupCompleted = await Promise.race([cleanup, cleanupDeadline]);
        if (!cleanupCompleted) {
          throw new DictionaryLoadCleanupTimeoutError();
        }
      } finally {
        if (cleanupTimeoutHandle !== undefined) clearTimeout(cleanupTimeoutHandle);
      }
    }
    throw error;
  } finally {
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
  }
}

async function readDictionaries(): Promise<DictionaryCache> {
  // Keep all five reads on one checked-out client. Promise.all previously
  // requested five clients at once, which could fail during concurrent Jest
  // workloads even though the configured pool budget was healthy.
  return db.transaction(async tx => {
    // The outer deadline bounds mocked or otherwise non-settling operations;
    // this transaction-local timeout is what cancels a real PostgreSQL query
    // and lets Drizzle roll back and release the checked-out client.
    await tx.execute(sql`select set_config(
      'statement_timeout',
      ${String(DICTIONARY_STATEMENT_TIMEOUT_MS)},
      true
    )`);

    // Keep the statements sequential as well: node-postgres queues queries on
    // a transaction client, and serial reads avoid leaving work in flight if
    // one dictionary query fails.
    const misspellings = await tx.select().from(misspellingMapTable);
    const abbreviations = await tx.select().from(abbreviationMapTable);
    const vendors = await tx.select().from(vendorMapTable);
    const synonyms = await tx.select().from(synonymMapTable);
    const slang = await tx.select().from(electricalSlangMapTable);

    const correctionMap = new Map(misspellings.map(m => [m.misspelling, m.correction]));
    const abbrevMap = new Map(abbreviations.map(a => [a.abbreviation, a.expansions]));
    const vendorMapData = new Map(vendors.map(v => [v.code, v.names]));
    const synonymMapLookup = new Map(synonyms.map(s => [s.term, s.synonyms]));
    const slangMap = new Map(slang.map(s => [s.slangTerm, s.standardTerms]));
    const reverseVendorMap = buildReverseVendorMap(vendors);

    return {
      correctionMap,
      abbrevMap,
      vendorMapData,
      synonymMapLookup,
      slangMap,
      reverseVendorMap,
    };
  });
}

async function loadDictionaries(): Promise<DictionaryCache> {
  if (_initPromise) return _initPromise;

  const initPromise = (async () => {
    let attempts = 0;
    let deadlineExceeded = false;
    try {
      return await withDictionaryLoadDeadline((async () => {
        for (let attempt = 1; attempt <= DICTIONARY_LOAD_MAX_ATTEMPTS; attempt += 1) {
          attempts = attempt;
          try {
            return await readDictionaries();
          } catch (error) {
            if (deadlineExceeded) throw error;
            if (attempt < DICTIONARY_LOAD_MAX_ATTEMPTS) {
              await waitForDictionaryRetry();
              continue;
            }
            throw error;
          }
        }

        throw new Error("Search dictionary initialization failed");
      })(), () => {
        deadlineExceeded = true;
      });
    } catch (error) {
      const cleanupFailed = error instanceof DictionaryLoadCleanupTimeoutError;
      logger.error(
        {
          event: "inventory_dictionary_load_failed",
          errorCategory: cleanupFailed
            ? "dictionary_cleanup_failure"
            : "dictionary_database_failure",
          attempts: attempts || 1,
          ...dictionaryErrorDetails(error),
        },
        "Failed to load search dictionary tables within retry/deadline budget",
      );
      throw error;
    }
  })();

  _initPromise = initPromise;
  // Clear only this failed generation. A later request may retry, while
  // concurrent callers that joined the failed generation receive the same
  // bounded failure.
  initPromise.catch(() => {
    if (_initPromise === initPromise) _initPromise = null;
  });

  return initPromise;
}

// ── GET /inventory ────────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const page = Math.max(1, parseInt(req.query["page"] as string) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(req.query["limit"] as string) || 50));
    const offset = (page - 1) * limit;
    const parseCursorId = (value: unknown): number | null =>
      typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) &&
      Number.isSafeInteger(Number(value)) && Number(value) <= 2_147_483_647
        ? Number(value) : null;
    const isExport = req.query["after_id"] !== undefined;
    const afterId = parseCursorId(req.query["after_id"]);
    const suppliedThroughId = req.query["through_id"];
    const throughId = parseCursorId(suppliedThroughId);
    if ((isExport && (afterId === null || page !== 1 ||
        (afterId === 0 && suppliedThroughId !== undefined) ||
        (afterId > 0 && (throughId === null || throughId < afterId)))) ||
        (!isExport && suppliedThroughId !== undefined)) {
      res.status(400).json({ error: "Invalid inventory export cursor." });
      return;
    }
    // Offset pagination is retained for existing clients, but cannot be used to
    // discard an arbitrarily large prefix of the catalog.
    if (!Number.isSafeInteger(offset) || (!isExport && offset > 10_000)) {
      res.status(400).json({ error: "Inventory page offset exceeds 10000; narrow your request." });
      return;
    }
    const suppliedTotal = req.query["total"];
    const reusedTotal = typeof suppliedTotal === "string" && /^(0|[1-9]\d*)$/.test(suppliedTotal)
      ? Number(suppliedTotal) : null;
    if (suppliedTotal !== undefined && (reusedTotal === null || !Number.isSafeInteger(reusedTotal))) {
      res.status(400).json({ error: "total must be a non-negative safe integer from the first page." });
      return;
    }

    const minLength   = req.query["minLength"]   != null ? parseFloat(req.query["minLength"]   as string) : null;
    const maxLength   = req.query["maxLength"]   != null ? parseFloat(req.query["maxLength"]   as string) : null;
    const minWidth    = req.query["minWidth"]    != null ? parseFloat(req.query["minWidth"]    as string) : null;
    const maxWidth    = req.query["maxWidth"]    != null ? parseFloat(req.query["maxWidth"]    as string) : null;
    const minHeight   = req.query["minHeight"]   != null ? parseFloat(req.query["minHeight"]   as string) : null;
    const maxHeight   = req.query["maxHeight"]   != null ? parseFloat(req.query["maxHeight"]   as string) : null;
    const minDiameter = req.query["minDiameter"] != null ? parseFloat(req.query["minDiameter"] as string) : null;
    const maxDiameter = req.query["maxDiameter"] != null ? parseFloat(req.query["maxDiameter"] as string) : null;

    const binPrefix = typeof req.query["binPrefix"] === "string" && req.query["binPrefix"].trim()
      ? req.query["binPrefix"].trim()
      : null;

    // Build optional dimension WHERE conditions using the same expression pattern
    // as the indexed columns so Postgres can use the expression indexes.
    const dimConditions = and(
      ...[
        minLength   != null && !isNaN(minLength)   ? sql`(dimensions->>'length')::numeric   >= ${minLength}`   : undefined,
        maxLength   != null && !isNaN(maxLength)   ? sql`(dimensions->>'length')::numeric   <= ${maxLength}`   : undefined,
        minWidth    != null && !isNaN(minWidth)    ? sql`(dimensions->>'width')::numeric    >= ${minWidth}`    : undefined,
        maxWidth    != null && !isNaN(maxWidth)    ? sql`(dimensions->>'width')::numeric    <= ${maxWidth}`    : undefined,
        minHeight   != null && !isNaN(minHeight)   ? sql`(dimensions->>'height')::numeric   >= ${minHeight}`   : undefined,
        maxHeight   != null && !isNaN(maxHeight)   ? sql`(dimensions->>'height')::numeric   <= ${maxHeight}`   : undefined,
        minDiameter != null && !isNaN(minDiameter) ? sql`(dimensions->>'diameter')::numeric >= ${minDiameter}` : undefined,
        maxDiameter != null && !isNaN(maxDiameter) ? sql`(dimensions->>'diameter')::numeric <= ${maxDiameter}` : undefined,
        // Bin-prefix filter: match any row whose bin_locations array contains at
        // least one entry starting with the given prefix (case-insensitive).
        //
        // immutable_array_to_string() is an IMMUTABLE wrapper around
        // array_to_string(arr, sep) — required because PostgreSQL only allows
        // IMMUTABLE functions in index expressions. The trigram GIN index
        // idx_inventory_bin_locs_prefix_trgm is defined on this same expression,
        // so queries must use the wrapper function to get the index scan.
        // Two ILIKE branches cover all positions in the array:
        //   - First element:  string starts with prefix (no leading wildcard)
        //   - Later elements: string contains '\n' + prefix (leading wildcard, but
        //     pg_trgm can still use trigrams when the prefix is ≥3 chars)
        binPrefix != null
          ? sql`(
              immutable_array_to_string(${inventoryTable.binLocations}, E'\n') ILIKE ${binPrefix + '%'}
              OR immutable_array_to_string(${inventoryTable.binLocations}, E'\n') ILIKE ${'%\n' + binPrefix + '%'}
            )`
          : undefined,
      ].filter((c): c is NonNullable<typeof c> => c !== undefined),
    );

    // Freeze the upper id at the first export request so later inserts do not
    // extend a running export. ID ordering is unique even for duplicate names.
    const exportThroughId = isExport
      ? (afterId === 0
        ? (await db.select({ id: inventoryTable.id }).from(inventoryTable)
            .orderBy(desc(inventoryTable.id)).limit(1))[0]?.id ?? 0
        : throughId!)
      : undefined;
    const where = and(
      dimConditions,
      isExport ? sql`${inventoryTable.id} > ${afterId} AND ${inventoryTable.id} <= ${exportThroughId}` : undefined,
    );
    const [items, countResult] = await Promise.all([
      db.select().from(inventoryTable)
        .where(where)
        .limit(limit)
        .orderBy(...(isExport ? [inventoryTable.id] : [inventoryTable.vendor, inventoryTable.catalog]))
        .offset(isExport ? 0 : offset),
      reusedTotal === null
        ? db.select({ count: sql<number>`count(*)` }).from(inventoryTable).where(
            and(dimConditions, isExport ? lte(inventoryTable.id, exportThroughId!) : undefined),
          )
        : Promise.resolve([{ count: reusedTotal }]),
    ]);

    res.json(ListInventoryResponse.parse({
      items: items.map(item =>
        toValidatedClientInventoryItem(item, {
          responseFamily: "list",
          rowRole: "primary",
        }),
      ),
      total: Number(countResult[0]?.count ?? 0),
      page,
      limit,
      ...(isExport ? { throughId: exportThroughId } : {}),
    }));
  } catch (err) {
    if (err instanceof InventoryResponseSchemaError) {
      logInventoryResponseSchemaFailure(reqLogger, err.diagnostic);
    } else {
      reqLogger.error(
        { event: "inventory_list_failed", errorCategory: "list_failed" },
        "[inventory/list] Failed to list inventory",
      );
    }
    res.status(500).json({ error: "Failed to list inventory" });
  }
});

// ── POST /inventory/search ────────────────────────────────────────────────────
// ── 16 required chip dimensions (must mirror FilterPanel.tsx CHIP_DIMS) ───────
const CHIP_DIMS_SERVER = [
  { key: "category",      options: ["Receptacle","Switch","Breaker","Wire","Conduit","Fitting","Box","Panel","Transformer","Fuse","Lighting","Motor","Connector","Dimmer","Sensor","Enclosure"] },
  { key: "amperage",      options: ["15A","20A","30A","40A","50A","60A","100A","150A","200A","400A"] },
  { key: "colorChip",     options: ["White","Black","Gray","Ivory","Almond","Red","Blue","Brown","Orange","Yellow"] },
  { key: "manufacturer",  options: ["Eaton","Square D","Hubbell","Leviton","Siemens","GE","Legrand","Cooper","Lutron","3M","Panduit","T&B","Belden","Southwire","ABB","Rockwell"] },
  { key: "sizeChip",      options: ['1/2"','3/4"','1"','1-1/4"','1-1/2"','2"','2-1/2"','3"','4"','6"'] },
  { key: "rating",        options: ["NEMA 1","NEMA 3R","NEMA 4","NEMA 4X","NEMA 12","NEMA 7","IP65","IP67","UL Listed","CSA"] },
  { key: "wireType",      options: ["THHN","THWN","NM-B","MC","UF","SER","Armored","Plenum","URD","USE"] },
  { key: "wireGauge",     options: ["#14","#12","#10","#8","#6","#4","#2","1/0","2/0","3/0","4/0","350","500"] },
  { key: "conduitType",   options: ["EMT","PVC","RMC","IMC","FMC","LFMC","ENT","HDPE","RTRC","GRC"] },
  { key: "conduitSize",   options: ['1/2"','3/4"','1"','1-1/4"','1-1/2"','2"','2-1/2"','3"','4"'] },
  { key: "boxType",       options: ["New Work","Old Work","Junction","Weatherproof","Fan Box","Handy","Pull Box","Extension"] },
  { key: "boxGangCount",  options: ["1-Gang","2-Gang","3-Gang","4-Gang","Multi-Gang"] },
  { key: "mountingType",  options: ["Surface","Flush","DIN Rail","Panel Mount","Pole Mount","Pendant","Track"] },
  { key: "environment",   options: ["Indoor","Outdoor","Wet","Damp","Plenum","Direct Burial","Hazardous"] },
  { key: "voltage",       options: ["120V","240V","208V","277V","480V","24V","12V","600V"] },
  { key: "poleCount",     options: ["1 Pole","2 Pole","3 Pole","4 Pole"] },
] as const;

router.post("/search", async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const rlKey = getAuth(req)?.userId ?? String(req.ip ?? "unknown");
    const rateCheck = await inventorySearchLimiter.check(rlKey, res.locals.requestId as string | undefined);
    if (!rateCheck.allowed) {
      res.set("Retry-After", String(Math.ceil(rateCheck.retryAfterMs / 1000)));
      return void res.status(429).json({ error: "Too many search requests. Please slow down." });
    }

    const bodyParsed = SearchInventoryBodySchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return void res.status(400).json({ error: bodyParsed.error.issues[0]?.message ?? "Invalid request body" });
    }

    const {
      keywords = "",
      catalog: catalogInput = "",
      vendor: vendorInput = "",
      color = "",
      size = "",
      material = "",
      textNumbers = "",
      confidenceThreshold = 50,  // 0–100 percentage; divided by 100 for internal comparison
      // 16 structured chip dimensions (AND-logic applied post-FTS)
      category = "",
      amperage = "",
      colorChip = "",
      manufacturer = "",
      sizeChip = "",
      rating = "",
      wireType = "",
      wireGauge = "",
      conduitType = "",
      conduitSize = "",
      boxType = "",
      boxGangCount = "",
      mountingType = "",
      environment = "",
      voltage = "",
      poleCount = "",
      categorySlug = "",
      minLength,
      maxLength,
      minWidth,
      maxWidth,
      minHeight,
      maxHeight,
      minDiameter,
      maxDiameter,
      includeNullDimensions = true,
    } = bodyParsed.data;

    // Normalize length bounds — body takes precedence; fall back to query string so
    // callers can pass ?minLength=30&maxLength=60 on the URL as well.
    const _minRaw = minLength ?? (req.query["minLength"] != null ? parseFloat(req.query["minLength"] as string) : null);
    const _maxRaw = maxLength ?? (req.query["maxLength"] != null ? parseFloat(req.query["maxLength"] as string) : null);
    const lenMin: number | null = (_minRaw != null && !isNaN(Number(_minRaw))) ? Number(_minRaw) : null;
    const lenMax: number | null = (_maxRaw != null && !isNaN(Number(_maxRaw))) ? Number(_maxRaw) : null;

    // Normalize width bounds the same way.
    const _widMinRaw = minWidth ?? (req.query["minWidth"] != null ? parseFloat(req.query["minWidth"] as string) : null);
    const _widMaxRaw = maxWidth ?? (req.query["maxWidth"] != null ? parseFloat(req.query["maxWidth"] as string) : null);
    const widMin: number | null = (_widMinRaw != null && !isNaN(Number(_widMinRaw))) ? Number(_widMinRaw) : null;
    const widMax: number | null = (_widMaxRaw != null && !isNaN(Number(_widMaxRaw))) ? Number(_widMaxRaw) : null;

    // Normalize height bounds the same way.
    const _hgtMinRaw = minHeight ?? (req.query["minHeight"] != null ? parseFloat(req.query["minHeight"] as string) : null);
    const _hgtMaxRaw = maxHeight ?? (req.query["maxHeight"] != null ? parseFloat(req.query["maxHeight"] as string) : null);
    const hgtMin: number | null = (_hgtMinRaw != null && !isNaN(Number(_hgtMinRaw))) ? Number(_hgtMinRaw) : null;
    const hgtMax: number | null = (_hgtMaxRaw != null && !isNaN(Number(_hgtMaxRaw))) ? Number(_hgtMaxRaw) : null;

    // Normalize diameter bounds the same way.
    const _diaMinRaw = minDiameter ?? (req.query["minDiameter"] != null ? parseFloat(req.query["minDiameter"] as string) : null);
    const _diaMaxRaw = maxDiameter ?? (req.query["maxDiameter"] != null ? parseFloat(req.query["maxDiameter"] as string) : null);
    const diaMin: number | null = (_diaMinRaw != null && !isNaN(Number(_diaMinRaw))) ? Number(_diaMinRaw) : null;
    const diaMax: number | null = (_diaMaxRaw != null && !isNaN(Number(_diaMaxRaw))) ? Number(_diaMaxRaw) : null;

    // Reusable helper: builds the SQL fragment that uses the expression index on
    // ((dimensions->>'length')::numeric). Returns sql`` (no-op) when no bound is set.
    const buildLengthClause = (alias: "i" | "" = "i") => {
      const col = alias ? sql`(${sql.raw(alias)}.dimensions->>'length')::numeric` : sql`(dimensions->>'length')::numeric`;
      if (lenMin !== null && lenMax !== null) return sql`AND ${col} BETWEEN ${lenMin} AND ${lenMax}`;
      if (lenMin !== null) return sql`AND ${col} >= ${lenMin}`;
      if (lenMax !== null) return sql`AND ${col} <= ${lenMax}`;
      return sql``;
    };

    // Reusable helper: builds the SQL fragment for width bounds.
    const buildWidthClause = (alias: "i" | "" = "i") => {
      const col = alias ? sql`(${sql.raw(alias)}.dimensions->>'width')::numeric` : sql`(dimensions->>'width')::numeric`;
      if (widMin !== null && widMax !== null) return sql`AND ${col} BETWEEN ${widMin} AND ${widMax}`;
      if (widMin !== null) return sql`AND ${col} >= ${widMin}`;
      if (widMax !== null) return sql`AND ${col} <= ${widMax}`;
      return sql``;
    };

    // Reusable helper: builds the SQL fragment for height bounds.
    const buildHeightClause = (alias: "i" | "" = "i") => {
      const col = alias ? sql`(${sql.raw(alias)}.dimensions->>'height')::numeric` : sql`(dimensions->>'height')::numeric`;
      if (hgtMin !== null && hgtMax !== null) return sql`AND ${col} BETWEEN ${hgtMin} AND ${hgtMax}`;
      if (hgtMin !== null) return sql`AND ${col} >= ${hgtMin}`;
      if (hgtMax !== null) return sql`AND ${col} <= ${hgtMax}`;
      return sql``;
    };

    // Reusable helper: builds the SQL fragment for diameter bounds.
    const buildDiameterClause = (alias: "i" | "" = "i") => {
      const col = alias ? sql`(${sql.raw(alias)}.dimensions->>'diameter')::numeric` : sql`(dimensions->>'diameter')::numeric`;
      if (diaMin !== null && diaMax !== null) return sql`AND ${col} BETWEEN ${diaMin} AND ${diaMax}`;
      if (diaMin !== null) return sql`AND ${col} >= ${diaMin}`;
      if (diaMax !== null) return sql`AND ${col} <= ${diaMax}`;
      return sql``;
    };

    const activeChipFilters: Array<{ key: string; value: string }> = [
      { key: "category",     value: category },
      { key: "amperage",     value: amperage },
      { key: "colorChip",    value: colorChip },
      { key: "manufacturer", value: manufacturer },
      { key: "sizeChip",     value: sizeChip },
      { key: "rating",       value: rating },
      { key: "wireType",     value: wireType },
      { key: "wireGauge",    value: wireGauge },
      { key: "conduitType",  value: conduitType },
      { key: "conduitSize",  value: conduitSize },
      { key: "boxType",      value: boxType },
      { key: "boxGangCount", value: boxGangCount },
      { key: "mountingType", value: mountingType },
      { key: "environment",  value: environment },
      { key: "voltage",      value: voltage },
      { key: "poleCount",    value: poleCount },
    ].filter(f => f.value.trim() !== "");

    // Load dictionaries from module-level cache (populated once, reused forever)
    const {
      correctionMap,
      abbrevMap,
      vendorMapData,
      synonymMapLookup,
      slangMap,
      reverseVendorMap,
    } = await loadDictionaries();

    // Resolve taxonomy category if categorySlug is provided
    // All three slugs in the uncategorized branch trigger inverse-match logic
    const isCategoryUncategorized =
      categorySlug === "uncategorized" ||
      categorySlug === "needs-review" ||
      categorySlug === "unclassified-items";
    const categoryNode = (categorySlug && !isCategoryUncategorized)
      ? findNodeBySlug(TAXONOMY, categorySlug)
      : null;
    const categoryKeywords = categoryNode ? collectKeywords(categoryNode) : [];

    // allSearchText uses the raw keywords — no sampling heuristic for category browse
    const allSearchText = [keywords, catalogInput, vendorInput, color, size, material, textNumbers]
      .filter(Boolean).join(" ");

    // Build category regex for SQL pre-filter (non-uncategorized categories)
    const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const catSqlRegex = (!isCategoryUncategorized && categoryKeywords.length > 0)
      ? categoryKeywords.map(escapeRegex).join("|")
      : null;

    const hasSizeFilter = lenMin !== null || lenMax !== null || widMin !== null || widMax !== null || hgtMin !== null || hgtMax !== null || diaMin !== null || diaMax !== null;

    if (!allSearchText.trim() && !categorySlug && !hasSizeFilter) {
      return void res.json(SearchInventoryResponse.parse({
        results: [],
        totalMatches: 0,
        belowThreshold: 0,
      }));
    }

    // Dedicated path: non-uncategorized category browse with no text query.
    // Returns every item whose chip text matches the node's keyword union via
    // a SQL-literal regex so the GIN trigram index can be used.
    // Length-range and diameter-range filters (if any) are pushed into SQL.
    if (categorySlug && !isCategoryUncategorized && catSqlRegex && !allSearchText.trim()) {
      const catLengthClause = buildLengthClause("");
      const catWidthClause = buildWidthClause("");
      const catHeightClause = buildHeightClause("");
      const catDiameterClause = buildDiameterClause("");
      const catHasLenFilter = lenMin !== null || lenMax !== null;
      const catHasDiaFilter = diaMin !== null || diaMax !== null;
      const catItems = await db
        .select()
        .from(inventoryTable)
        .where(sql`inventory_chip_text(vendor, catalog, description, ai_keywords) ~* ${catSqlRegex} ${catLengthClause} ${catWidthClause} ${catHeightClause} ${catDiameterClause}`)
        .orderBy(inventoryTable.vendor, inventoryTable.catalog)
        .limit(200);

      // When a size filter is active and the caller opted in, also collect category items with no relevant dimension data.
      let catSizeUnknownItems: Array<typeof inventoryTable.$inferSelect> = [];
      if (hasSizeFilter && includeNullDimensions) {
        const catNullDimWhere = catHasLenFilter && catHasDiaFilter
          ? sql`inventory_chip_text(vendor, catalog, description, ai_keywords) ~* ${catSqlRegex} AND (dimensions->>'length') IS NULL AND (dimensions->>'diameter') IS NULL`
          : catHasLenFilter
            ? sql`inventory_chip_text(vendor, catalog, description, ai_keywords) ~* ${catSqlRegex} AND (dimensions->>'length') IS NULL`
            : sql`inventory_chip_text(vendor, catalog, description, ai_keywords) ~* ${catSqlRegex} AND (dimensions->>'diameter') IS NULL`;
        catSizeUnknownItems = await db
          .select()
          .from(inventoryTable)
          .where(catNullDimWhere)
          .orderBy(inventoryTable.vendor, inventoryTable.catalog)
          .limit(200);
      }

      const toResult = (item: typeof inventoryTable.$inferSelect, matchReason: string) => ({
        item: toValidatedClientInventoryItem(item, {
          responseFamily: "search",
          rowRole: "primary",
        }),
        confidence: 1.0,
        matchReason,
        seriesBase: getSeriesBase(item.vendor, item.catalog, item.description)?.key ?? null,
        seriesLabel: getSeriesBase(item.vendor, item.catalog, item.description)?.label ?? null,
        variants: [],
      });
      return void res.json(SearchInventoryResponse.parse({
        results: catItems.map(item => toResult(item, "category browse")),
        totalMatches: catItems.length + catSizeUnknownItems.length,
        belowThreshold: 0,
        sizeUnknownResults: catSizeUnknownItems.map(item => toResult(item, "category browse")),
        sizeUnknownCount: catSizeUnknownItems.length,
      }));
    }

    // Special path: uncategorized browse with no search text — return all items that
    // don't match any taxonomy keyword. The taxonomy exclusion is pushed down to SQL
    // so the full table is never loaded into Node.js memory.
    if (isCategoryUncategorized && !allSearchText.trim()) {
      const uncatHasLenFilter = lenMin !== null || lenMax !== null;
      const uncatHasDiaFilter = diaMin !== null || diaMax !== null;

      // Build SQL exclusion condition using a NOT IN subquery.
      //
      // WHY the old LIKE ANY was slow:
      //   NOT lower(vendor || ' ' || catalog || ... || immutable_array_to_string(...))
      //     LIKE ANY(ARRAY['%kw1%', ...])
      //   Leading wildcards can't use a B-tree index. String concatenation
      //   prevents standard GIN. Result: sequential scan of every row.
      //
      // WHY this rewrite is fast:
      //   inventory_fulltext_trgm_idx is a GIN trigram index on the exact same
      //   lower(concat) expression. pg_trgm can use it for regex (~) patterns,
      //   so the inner positive SELECT becomes a Bitmap Index Scan. The outer
      //   NOT IN then becomes a Hash Anti Join — no sequential scan of the full
      //   table.
      //
      //   EXPLAIN ANALYZE on this path should show:
      //     Hash Anti Join
      //       ->  Bitmap Index Scan on inventory_fulltext_trgm_idx
      //   rather than "Seq Scan on inventory".
      //
      // Semantic parity: lower(concat) ~ 'kw' is equivalent to
      //   lower(concat) LIKE '%kw%' for escaped literal patterns.
      //   escapeRegex() escapes all regex metacharacters so taxonomy keywords
      //   are matched as plain substrings, identical to the old LIKE ANY.
      //   Keywords are lowercased to match the lower() expression.
      //
      // Index defined in:
      //   lib/db/drizzle/0032_inventory_fulltext_trgm_idx.sql
      //   lib/db/src/schema/inventory.ts  (inventory_fulltext_trgm_idx)
      const allTaxKws = getAllTaxonomyKeywords(TAXONOMY);
      const allKwsRegex = allTaxKws.map(kw => escapeRegex(kw.toLowerCase())).join("|");
      const lowerFullText = sql`lower(vendor || ' ' || catalog || ' ' || description || ' ' || coalesce(expanded_description, '') || ' ' || immutable_array_to_string(ai_keywords, ' '))`;
      const taxExcludeCondition = allTaxKws.length > 0
        ? sql`id NOT IN (
            SELECT id FROM inventory
            WHERE ${lowerFullText} ~ ${allKwsRegex}
          )`
        : sql`TRUE`;

      const uncatSizeConditions = [
        lenMin !== null ? sql`(dimensions->>'length')::numeric >= ${lenMin}` : undefined,
        lenMax !== null ? sql`(dimensions->>'length')::numeric <= ${lenMax}` : undefined,
        widMin !== null ? sql`(dimensions->>'width')::numeric >= ${widMin}` : undefined,
        widMax !== null ? sql`(dimensions->>'width')::numeric <= ${widMax}` : undefined,
        hgtMin !== null ? sql`(dimensions->>'height')::numeric >= ${hgtMin}` : undefined,
        hgtMax !== null ? sql`(dimensions->>'height')::numeric <= ${hgtMax}` : undefined,
        diaMin !== null ? sql`(dimensions->>'diameter')::numeric >= ${diaMin}` : undefined,
        diaMax !== null ? sql`(dimensions->>'diameter')::numeric <= ${diaMax}` : undefined,
      ].filter((c): c is NonNullable<typeof c> => c !== undefined);

      const uncatWhere = uncatSizeConditions.length > 0
        ? and(taxExcludeCondition, ...uncatSizeConditions)
        : taxExcludeCondition;

      const uncatItems = await db
        .select()
        .from(inventoryTable)
        .where(uncatWhere)
        .orderBy(inventoryTable.vendor, inventoryTable.catalog);

      // When a size filter is active and the caller opted in, also fetch uncategorized items with no relevant dimension.
      let uncatSizeUnknownItems: Array<typeof inventoryTable.$inferSelect> = [];
      if (hasSizeFilter && includeNullDimensions) {
        const nullDimConditions = [
          uncatHasLenFilter ? sql`(dimensions->>'length') IS NULL` : undefined,
          uncatHasDiaFilter ? sql`(dimensions->>'diameter') IS NULL` : undefined,
        ].filter((c): c is NonNullable<typeof c> => c !== undefined);
        // Items must be missing ALL of the filtered dimensions (not just one)
        const nullDimWhere = nullDimConditions.length > 1
          ? and(...nullDimConditions)
          : nullDimConditions[0];
        if (nullDimWhere) {
          uncatSizeUnknownItems = await db
            .select()
            .from(inventoryTable)
            .where(and(taxExcludeCondition, nullDimWhere))
            .orderBy(inventoryTable.vendor, inventoryTable.catalog);
        }
      }

      const toUncatResult = (item: typeof inventoryTable.$inferSelect) => ({
        item: toValidatedClientInventoryItem(item, {
          responseFamily: "search",
          rowRole: "primary",
        }),
        confidence: 1.0,
        matchReason: "uncategorized browse",
        seriesBase: getSeriesBase(item.vendor, item.catalog, item.description)?.key ?? null,
        seriesLabel: getSeriesBase(item.vendor, item.catalog, item.description)?.label ?? null,
        variants: [],
      });
      return void res.json(SearchInventoryResponse.parse({
        results: uncatItems.map(toUncatResult),
        totalMatches: uncatItems.length + uncatSizeUnknownItems.length,
        belowThreshold: 0,
        sizeUnknownResults: uncatSizeUnknownItems.map(toUncatResult),
        sizeUnknownCount: uncatSizeUnknownItems.length,
      }));
    }

    // Dedicated path: size-range filter with no text query and no category.
    // Scans the table using the expression indexes on length and/or diameter.
    if (hasSizeFilter && !allSearchText.trim() && !categorySlug) {
      const sizeOnlyLengthClause = buildLengthClause("");
      const sizeOnlyWidthClause = buildWidthClause("");
      const sizeOnlyHeightClause = buildHeightClause("");
      const sizeOnlyDiameterClause = buildDiameterClause("");
      const hasLenFilter = lenMin !== null || lenMax !== null;
      const hasWidFilter = widMin !== null || widMax !== null;
      const hasHgtFilter = hgtMin !== null || hgtMax !== null;
      const hasDiaFilter = diaMin !== null || diaMax !== null;
      // Require the relevant dimension to be non-null so the expression index fires.
      const presenceParts: Array<ReturnType<typeof sql>> = [];
      if (hasLenFilter) presenceParts.push(sql`(dimensions->>'length')::numeric IS NOT NULL`);
      if (hasWidFilter) presenceParts.push(sql`(dimensions->>'width')::numeric IS NOT NULL`);
      if (hasHgtFilter) presenceParts.push(sql`(dimensions->>'height')::numeric IS NOT NULL`);
      if (hasDiaFilter) presenceParts.push(sql`(dimensions->>'diameter')::numeric IS NOT NULL`);
      const dimPresenceClause = presenceParts.length > 1
        ? sql`(${sql.join(presenceParts, sql` OR `)})`
        : presenceParts[0];
      const orderClause = hasLenFilter
        ? sql`ORDER BY (dimensions->>'length')::numeric ASC`
        : hasWidFilter
          ? sql`ORDER BY (dimensions->>'width')::numeric ASC`
          : hasHgtFilter
            ? sql`ORDER BY (dimensions->>'height')::numeric ASC`
            : sql`ORDER BY (dimensions->>'diameter')::numeric ASC`;

      // Null-dimension clause: items missing ALL of the filtered dimension(s)
      const nullDimParts: Array<ReturnType<typeof sql>> = [];
      if (hasLenFilter) nullDimParts.push(sql`(dimensions->>'length') IS NULL`);
      if (hasWidFilter) nullDimParts.push(sql`(dimensions->>'width') IS NULL`);
      if (hasHgtFilter) nullDimParts.push(sql`(dimensions->>'height') IS NULL`);
      if (hasDiaFilter) nullDimParts.push(sql`(dimensions->>'diameter') IS NULL`);
      const nullDimPresenceClause = nullDimParts.length > 1
        ? sql`(${sql.join(nullDimParts, sql` AND `)})`
        : nullDimParts[0];

      const [sizeItems, nullDimItems] = await Promise.all([
        db.execute(sql`
          SELECT
            id,
            vendor,
            catalog,
            order_purchase AS "orderPurchase",
            order_quantity AS "orderQuantity",
            total_op_oq AS "totalOpOq",
            description,
            bin_locations AS "binLocations",
            ai_keywords AS "aiKeywords",
            pinned_keywords AS "pinnedKeywords",
            barcodes,
            enriched_at AS "enrichedAt",
            image_url AS "imageUrl",
            thumbnail_url AS "thumbnailUrl",
            image_url_2 AS "imageUrl2",
            thumbnail_url_2 AS "thumbnailUrl2",
            image_url_3 AS "imageUrl3",
            thumbnail_url_3 AS "thumbnailUrl3",
            image_url_4 AS "imageUrl4",
            thumbnail_url_4 AS "thumbnailUrl4",
            image_url_5 AS "imageUrl5",
            thumbnail_url_5 AS "thumbnailUrl5",
            expanded_description AS "expandedDescription",
            size,
            dimensions,
            created_at AS "createdAt",
            updated_at AS "updatedAt"
          FROM inventory
          WHERE ${dimPresenceClause}
          ${sizeOnlyLengthClause}
          ${sizeOnlyWidthClause}
          ${sizeOnlyHeightClause}
          ${sizeOnlyDiameterClause}
          ${orderClause}
          LIMIT 200
        `),
        includeNullDimensions
          ? db.select().from(inventoryTable)
              .where(nullDimPresenceClause)
              .orderBy(inventoryTable.vendor, inventoryTable.catalog)
              .limit(200)
          : Promise.resolve([] as Array<typeof inventoryTable.$inferSelect>),
      ]);


      const sizeRows = (sizeItems as { rows: Array<unknown> }).rows as Array<typeof inventoryTable.$inferSelect>;
      const toSizeResult = (item: typeof inventoryTable.$inferSelect, matchReason: string) => ({
        item: toValidatedClientInventoryItem(item, {
          responseFamily: "search",
          rowRole: "primary",
        }),
        confidence: 1.0,
        matchReason,
        seriesBase: getSeriesBase((item as { vendor: string }).vendor, (item as { catalog: string }).catalog, (item as { description: string }).description)?.key ?? null,
        seriesLabel: getSeriesBase((item as { vendor: string }).vendor, (item as { catalog: string }).catalog, (item as { description: string }).description)?.label ?? null,
        variants: [],
      });
      return void res.json(SearchInventoryResponse.parse({
        results: sizeRows.map(item => toSizeResult(item, "size-range scan")),
        totalMatches: sizeRows.length + nullDimItems.length,
        belowThreshold: 0,
        // Dimension facet counts are not computed in the size-only path (no
        // FTS pipeline runs), so return an empty object to keep the response
        // shape consistent with the full-text search path.
        dimensionCounts: {},
        sizeUnknownResults: nullDimItems.map(item => toSizeResult(item, "size-range scan")),
        sizeUnknownCount: nullDimItems.length,
      }));
    }

    // Normalize, correct misspellings, expand terms
    const normalized = normalizeMeasurement(allSearchText);
    const words = normalized.split(/\s+/).filter(w => w.length > 1);
    const corrected = words.map(w => correctMisspelling(w, correctionMap));

    const expandedTerms = new Set<string>(corrected);
    for (const word of corrected) {
      const wl = word.toLowerCase();
      abbrevMap.get(wl)?.forEach(e => expandedTerms.add(e));
      synonymMapLookup.get(wl)?.forEach(e => expandedTerms.add(e));
      slangMap.get(wl)?.forEach(e => expandedTerms.add(e));
      const vendorCode = reverseVendorMap.get(wl);
      if (vendorCode) expandedTerms.add(vendorCode);
      vendorMapData.get(word.toUpperCase())?.forEach(n => expandedTerms.add(n));
    }

    const catalogTerms = catalogInput ? parseCatalogNumber(catalogInput) : [];
    const keywordCatalogTerms = keywords ? parseCatalogNumber(keywords) : [];
    catalogTerms.forEach(t => expandedTerms.add(t));
    keywordCatalogTerms.forEach(t => expandedTerms.add(t));

    // Inject cross-unit measurement conversions (mm ↔ inch, cm → inch, m ↔ ft)
    // so that e.g. "10mm conduit" surfaces parts described as "3/8 inch conduit"
    for (const mt of expandMeasurements(normalized)) expandedTerms.add(mt);

    const rawVendorInput = vendorInput.trim();
    const resolvedVendorCode = reverseVendorMap.get(rawVendorInput.toLowerCase());
    const vendorFilter = resolvedVendorCode ?? rawVendorInput.toUpperCase();
    const allTermsArr = Array.from(expandedTerms).filter(t => t.length >= 2);
    // Build a websearch_to_tsquery input string. websearch_to_tsquery is the
    // hardened parser that never raises on stray operator characters and
    // accepts an explicit "OR" connector, so we no longer need to hand-build
    // a tsquery string with `|` (which was only safe by virtue of the strip
    // regex below). We still pre-strip non-word characters and drop tokens
    // that would degrade ranking (pure numbers, lone stopwords) but the
    // resulting query is parsed safely by Postgres regardless.
    const FTS_STOPWORDS = new Set(["in", "at", "on", "of", "to", "by", "as", "an", "or", "it"]);
    const ftsTokens = allTermsArr
      .flatMap(t => t.replace(/[^\w\s]/g, " ").trim().split(/\s+/).filter(Boolean))
      .filter(t =>
        t.length >= 2 &&
        /^[a-zA-Z]/.test(t) &&
        !FTS_STOPWORDS.has(t.toLowerCase()),
      );
    // websearch_to_tsquery: "term1 OR term2 OR term3" → (term1 | term2 | term3)
    const tsQuery = ftsTokens.join(" OR ");

    // ─── PG FTS + trigram ranked search (server-side) ───────────────────────
    type RawRow = Record<string, unknown>;

    const rawSearchRowToInventoryItem = (
      row: RawRow,
    ): typeof inventoryTable.$inferSelect => {
      const item = {
        id: row.id,
        vendor: row.vendor,
        catalog: row.catalog,
        orderPurchase: row.order_purchase,
        orderQuantity: row.order_quantity,
        totalOpOq: row.total_op_oq,
        description: row.description,
        binLocations: row.bin_locations,
        aiKeywords: row.ai_keywords,
        pinnedKeywords: row.pinned_keywords,
        barcodes: row.barcodes,
        enrichedAt: row.enriched_at ?? null,
        imageUrl: row.image_url ?? null,
        thumbnailUrl: row.thumbnail_url ?? null,
        imageUrl2: row.image_url_2 ?? null,
        thumbnailUrl2: row.thumbnail_url_2 ?? null,
        imageUrl3: row.image_url_3 ?? null,
        thumbnailUrl3: row.thumbnail_url_3 ?? null,
        imageUrl4: row.image_url_4 ?? null,
        thumbnailUrl4: row.thumbnail_url_4 ?? null,
        imageUrl5: row.image_url_5 ?? null,
        thumbnailUrl5: row.thumbnail_url_5 ?? null,
        expandedDescription: row.expanded_description ?? null,
        size: row.size ?? null,
        imageSource: null,
        imageConfidence: null,
        previousDescription: null,
        catalogPdfJobId: null,
        dimensions: row.dimensions ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };

      assertInventoryResponseItem(item, {
        responseFamily: "search",
        rowRole: "primary",
      });
      return item as typeof inventoryTable.$inferSelect;
    };

    const rawKeywords = keywords.trim();
    const kwLike = rawKeywords ? `%${rawKeywords}%` : null;

    // Push chip-filter predicates into SQL so the LIMIT 200 cap applies
    // AFTER chip filtering, not before. Without this, a less-common
    // attribute filter (e.g. colorChip="Red") could silently drop matching
    // items that ranked outside the top 200 candidates.
    const chipRegexes = buildChipFilterRegexes(activeChipFilters);

    let pgResults: Array<{ row: RawRow; item: typeof inventoryTable.$inferSelect }> = [];
    try {
      if (tsQuery.trim() || kwLike) {
        // Pass raw keyword string alongside expanded terms for catalog trigram scoring
        const catalogTrgmTerms = [
          rawKeywords,
          ...allTermsArr.slice(0, 3),
        ].filter(Boolean).join(" ").trim() || allTermsArr.slice(0, 3).join(" ");

        const chipText = sql`lower(
          coalesce(i.vendor,'') || ' ' || coalesce(i.catalog,'') || ' ' ||
          coalesce(i.description,'') || ' ' ||
          coalesce(i.expanded_description,'') || ' ' ||
          coalesce(array_to_string(i.ai_keywords, ' '), '')
        )`;
        const chipClauses = chipRegexes.length
          ? sql`AND ${sql.join(
              chipRegexes.map(rx => sql`${chipText} ~* ${rx}`),
              sql` AND `,
            )}`
          : sql``;

        const catClause = catSqlRegex
          ? sql`AND (${chipText} ~* ${catSqlRegex})`
          : sql``;

        // Push length-range filter into SQL so the LIMIT 200 cap applies after
        // filtering, not before — mirrors the chip-filter pattern above.
        // When includeNullDimensions is true we also pass through rows with no
        // length value so they can be collected as sizeUnknown by the JS layer.
        const lengthSqlClause = (() => {
          const minVal = minLength != null && !isNaN(Number(minLength)) ? Number(minLength) : null;
          const maxVal = maxLength != null && !isNaN(Number(maxLength)) ? Number(maxLength) : null;
          if (minVal == null && maxVal == null) return sql``;
          const parts = [];
          if (minVal != null) parts.push(sql`(i.dimensions->>'length')::numeric >= ${minVal}`);
          if (maxVal != null) parts.push(sql`(i.dimensions->>'length')::numeric <= ${maxVal}`);
          if (includeNullDimensions) {
            return sql`AND ((i.dimensions->>'length') IS NULL OR ((i.dimensions->>'length') IS NOT NULL AND ${sql.join(parts, sql` AND `)}))`;
          }
          return sql`AND (i.dimensions->>'length') IS NOT NULL AND ${sql.join(parts, sql` AND `)}`;
        })();

        // Push width-range filter into SQL so it hits the expression index
        // added in migration 0011: (dimensions->>'width')::numeric
        const widthSqlClause = (() => {
          if (widMin == null && widMax == null) return sql``;
          const parts = [];
          if (widMin != null) parts.push(sql`(i.dimensions->>'width')::numeric >= ${widMin}`);
          if (widMax != null) parts.push(sql`(i.dimensions->>'width')::numeric <= ${widMax}`);
          if (includeNullDimensions) {
            return sql`AND ((i.dimensions->>'width') IS NULL OR ((i.dimensions->>'width') IS NOT NULL AND ${sql.join(parts, sql` AND `)}))`;
          }
          return sql`AND (i.dimensions->>'width') IS NOT NULL AND ${sql.join(parts, sql` AND `)}`;
        })();

        // Push height-range filter into SQL so it hits the expression index
        // added in migration 0011: (dimensions->>'height')::numeric
        const heightSqlClause = (() => {
          if (hgtMin == null && hgtMax == null) return sql``;
          const parts = [];
          if (hgtMin != null) parts.push(sql`(i.dimensions->>'height')::numeric >= ${hgtMin}`);
          if (hgtMax != null) parts.push(sql`(i.dimensions->>'height')::numeric <= ${hgtMax}`);
          if (includeNullDimensions) {
            return sql`AND ((i.dimensions->>'height') IS NULL OR ((i.dimensions->>'height') IS NOT NULL AND ${sql.join(parts, sql` AND `)}))`;
          }
          return sql`AND (i.dimensions->>'height') IS NOT NULL AND ${sql.join(parts, sql` AND `)}`;
        })();

        // Push diameter-range filter into SQL so it hits the expression index
        // added in migration 0010: (dimensions->>'diameter')::numeric
        const diameterSqlClause = (() => {
          const minVal = minDiameter != null && !isNaN(Number(minDiameter)) ? Number(minDiameter) : null;
          const maxVal = maxDiameter != null && !isNaN(Number(maxDiameter)) ? Number(maxDiameter) : null;
          if (minVal == null && maxVal == null) return sql``;
          const parts = [];
          if (minVal != null) parts.push(sql`(i.dimensions->>'diameter')::numeric >= ${minVal}`);
          if (maxVal != null) parts.push(sql`(i.dimensions->>'diameter')::numeric <= ${maxVal}`);
          if (includeNullDimensions) {
            return sql`AND ((i.dimensions->>'diameter') IS NULL OR ((i.dimensions->>'diameter') IS NOT NULL AND ${sql.join(parts, sql` AND `)}))`;
          }
          return sql`AND (i.dimensions->>'diameter') IS NOT NULL AND ${sql.join(parts, sql` AND `)}`;
        })();

        // Wrap in a subquery so ORDER BY can reference the computed column aliases.
        // PostgreSQL only resolves aliases in ORDER BY when used as direct references
        // (not inside arithmetic expressions like fts_rank * 0.6 + trgm_sim * 0.4).
        const pgQueryResult = await db.execute(sql`
          SELECT * FROM (
            SELECT
              i.id, i.vendor, i.catalog, i.description,
              i.order_purchase, i.order_quantity, i.total_op_oq, i.bin_locations, i.ai_keywords, i.pinned_keywords, i.barcodes, i.enriched_at, i.image_url, i.thumbnail_url, i.image_url_2, i.thumbnail_url_2, i.expanded_description, i.size, i.dimensions, i.created_at, i.updated_at,
              ${tsQuery.trim() ? sql`ts_rank_cd(
                ${inventoryFtsVector('i')},
                websearch_to_tsquery('english', ${tsQuery})
              )` : sql`0`} AS fts_rank,
              greatest(
                similarity(i.catalog, ${catalogTrgmTerms}),
                similarity(i.description, ${allTermsArr.slice(0,5).join(" ")})
              ) AS trgm_sim
            FROM inventory i
            WHERE (
              ${tsQuery.trim() ? sql`${inventoryFtsVector('i')} @@ websearch_to_tsquery('english', ${tsQuery})
              OR` : sql``}
              similarity(i.catalog, ${catalogTrgmTerms}) > 0.1
              OR similarity(i.description, ${allTermsArr.slice(0,5).join(" ")}) > 0.1
              ${kwLike ? sql`OR i.catalog ILIKE ${kwLike}` : sql``}
              ${vendorFilter ? sql`OR upper(i.vendor) = ${vendorFilter}` : sql``}
            )
            ${chipClauses}
            ${catClause}
            ${lengthSqlClause}
            ${widthSqlClause}
            ${heightSqlClause}
            ${diameterSqlClause}
          ) AS __ranked
          ORDER BY (fts_rank * 0.6 + trgm_sim * 0.4) DESC
          LIMIT 200
        `);
        // Drizzle returns { rows: unknown[] } for raw SQL. Validate every
        // response row before ranking or serialization; malformed primary rows
        // must not be filtered out or repaired with fabricated defaults.
        const rawRows = (pgQueryResult as { rows: Array<unknown> }).rows;
        pgResults = rawRows.map((value) => {
          if (!value || typeof value !== "object") {
            throw new InventoryResponseSchemaError({
              responseFamily: "search",
              rowRole: "primary",
              fields: ["row"],
            });
          }
          const row = value as RawRow;
          if (typeof row.fts_rank !== "number" || typeof row.trgm_sim !== "number") {
            throw new Error("Search ranking data has an unexpected shape");
          }
          return { row, item: rawSearchRowToInventoryItem(row) };
        });
      }
    } catch (pgErr) {
      if (pgErr instanceof InventoryResponseSchemaError) throw pgErr;
      reqLogger.warn(
        { event: "inventory_search_backend_failed", errorCategory: "search_backend_failed" },
        "PG search error, falling back to Fuse",
      );
    }

    // Map PG results into scored items
    type ScoredItem = {
      item: typeof inventoryTable.$inferSelect;
      confidence: number;
      reason: string;
    };

    const scoreMap = new Map<number, ScoredItem>();
    const updateScore = (item: typeof inventoryTable.$inferSelect, confidence: number, reason: string) => {
      const current = scoreMap.get(item.id);
      if (shouldUpdateScore(current?.confidence, confidence)) {
        scoreMap.set(item.id, { item, confidence, reason });
      }
    };

    // Process PG results
    for (const { row, item } of pgResults) {
      const ftsRank = row.fts_rank as number;
      const trgmSim = row.trgm_sim as number;
      const pgScore = blendPgScore(ftsRank, trgmSim);

      const { score, reason } = catalogScore(pgScore, item.catalog, catalogInput, rawKeywords, ftsRank);
      updateScore(item, score, reason);
    }

    // Exact catalog fallback if PG didn't catch it (checks both Catalog # field and raw keywords)
    if (pgResults.length === 0) {
      const lookups = [catalogInput, rawKeywords].filter(Boolean).map(v => v.toUpperCase());
      if (lookups.length > 0) {
        for (const lookupVal of lookups) {
          const exactRows = await db.select().from(inventoryTable)
            .where(sql`upper(${inventoryTable.catalog}) = ${lookupVal}`);
          for (const item of exactRows) updateScore(item, 1.0, "exact catalog fallback");
          // Also try ILIKE prefix fallback
          const prefixRows = await db.select().from(inventoryTable)
            .where(sql`upper(${inventoryTable.catalog}) LIKE ${lookupVal + "%"}`)
            .limit(20);
          for (const item of prefixRows) updateScore(item, 0.93, "catalog prefix fallback");
        }
      }
    }

    // Fuse retains its existing scoring, but only indexes an indexed, bounded
    // shortlist instead of materializing every inventory row.
    if (scoreMap.size < 5) {
      const fuseQuery = corrected.join(" ");
      const fallbackTerms = [fuseQuery, ...allTermsArr.slice(0, 8).filter(term => term.length >= 3)]
        .map(term => term.trim()).filter(Boolean);
      const inventory = fallbackTerms.length
        ? await db.select().from(inventoryTable)
          .where(or(...fallbackTerms.map(term => sql`(
            ${inventoryFtsVector()} @@ plainto_tsquery('english', ${term})
            OR lower(vendor || ' ' || catalog || ' ' || description || ' ' ||
              coalesce(expanded_description, '') || ' ' ||
              immutable_array_to_string(ai_keywords, ' ')) % lower(${term})
          )`)))
          .orderBy(sql`greatest(similarity(${inventoryTable.catalog}, ${fuseQuery}),
            similarity(${inventoryTable.description}, ${fuseQuery})) DESC`, inventoryTable.id)
          .limit(250)
        : [];
      const fuse = new Fuse(inventory, {
        keys: [
          { name: "catalog", weight: 0.35 },
          { name: "description", weight: 0.30 },
          { name: "vendor", weight: 0.10 },
          { name: "aiKeywords", weight: 0.25 },
        ],
        threshold: 0.45,
        ignoreLocation: true,
        minMatchCharLength: 2,
        findAllMatches: true,
        includeScore: true,
      });

      if (fuseQuery.trim()) {
        for (const r of fuse.search(fuseQuery)) {
          const conf = fuseConfidence(r.score, 0.70);
          if (conf > 0.2) updateScore(r.item, conf, "fuzzy fallback");
        }
      }
      for (const term of allTermsArr.slice(0, 8)) {
        if (term.length < 3) continue;
        for (const r of fuse.search(term).slice(0, 15)) {
          const conf = fuseConfidence(r.score, 0.60);
          if (conf > 0.2) updateScore(r.item, conf, "fuzzy expanded fallback");
        }
      }
    }

    // Apply vendor boost/penalty
    const results: Array<ScoredItem> = [];
    for (const entry of scoreMap.values()) {
      const conf = applyVendorBoost(entry.confidence, vendorFilter, entry.item.vendor);
      results.push({ ...entry, confidence: conf });
    }

    results.sort((a, b) => b.confidence - a.confidence);

    // ── Compute per-dimension counts (AND logic, using other active chip filters) ─
    const dimensionCounts: Record<string, Record<string, number>> = {};
    for (const dim of CHIP_DIMS_SERVER) {
      dimensionCounts[dim.key] = {};
      const otherFilters = activeChipFilters.filter(f => f.key !== dim.key);
      const baseResults = otherFilters.length > 0
        ? results.filter(r => matchesChipFilters(r.item, otherFilters))
        : results;
      for (const opt of dim.options) {
        dimensionCounts[dim.key]![opt] = baseResults.filter(r =>
          tokenMatch(itemFullText(r.item), opt)
        ).length;
      }
    }

    // ── Apply taxonomy category pre-filter ───────────────────────────────────
    const catPreFiltered = (() => {
      if (!categorySlug) return results;
      if (isCategoryUncategorized) {
        const allTaxKws = getAllTaxonomyKeywords(TAXONOMY);
        return results.filter(r => !allTaxKws.some(kw => itemFullText(r.item).includes(kw)));
      }
      if (categoryKeywords.length > 0) {
        return results.filter(r => categoryKeywords.some(kw => itemFullText(r.item).includes(kw)));
      }
      return results;
    })();

    // ── Apply structured chip AND-filters to narrow results ─────────────────
    const chipFiltered = activeChipFilters.length > 0
      ? catPreFiltered.filter(r => matchesChipFilters(r.item, activeChipFilters))
      : catPreFiltered;

    // ── Apply dimensions size-range filter ───────────────────────────────────
    // Items that HAVE the relevant dimension and fall in range pass.
    // Items that are missing the relevant dimension are collected as "size unknown"
    // (they were never measured, not out-of-range) and included as a trailing group.
    // Items that have data but fall outside the range are silently excluded.
    // If neither bound is provided the filter is a no-op.
    const hasLengthFilter = (minLength != null && !isNaN(Number(minLength))) ||
                            (maxLength != null && !isNaN(Number(maxLength)));
    const sizeUnknownSet = new Map<number, (typeof chipFiltered)[0]>();
    const lengthFiltered = hasLengthFilter
      ? chipFiltered.filter(r => {
          const dimLen = r.item.dimensions?.length ?? null;
          if (dimLen == null) {
            if (includeNullDimensions) sizeUnknownSet.set(r.item.id, r);
            return false;
          }
          if (lenMin !== null && dimLen < lenMin) return false;
          if (lenMax !== null && dimLen > lenMax) return false;
          return true;
        })
      : chipFiltered;

    // ── Apply diameter-range filter ───────────────────────────────────────────
    // Mirrors the length filter above; uses the (dimensions->>'diameter')::numeric
    // expression index added in migration 0010 at the DB level.
    // If neither bound is provided the filter is a no-op.
    const hasDiameterFilter = (minDiameter != null && !isNaN(Number(minDiameter))) ||
                              (maxDiameter != null && !isNaN(Number(maxDiameter)));
    const dimFiltered = hasDiameterFilter
      ? lengthFiltered.filter(r => {
          const dims = (r.item as unknown as { dimensions?: { diameter?: number | null } | null }).dimensions;
          if (!dims || dims.diameter == null) {
            if (includeNullDimensions && !sizeUnknownSet.has(r.item.id)) sizeUnknownSet.set(r.item.id, r);
            return false;
          }
          const dia = dims.diameter;
          if (minDiameter != null && !isNaN(Number(minDiameter)) && dia < Number(minDiameter)) return false;
          if (maxDiameter != null && !isNaN(Number(maxDiameter)) && dia > Number(maxDiameter)) return false;
          return true;
        })
      : lengthFiltered;

    const sizeUnknownItems = Array.from(sizeUnknownSet.values());

    // Group into series + find variants
    const seriesGroups = new Map<string, { label: string; items: Array<typeof inventoryTable.$inferSelect> }>();
    for (const r of dimFiltered) {
      const series = getSeriesBase(r.item.vendor, r.item.catalog, r.item.description);
      if (series) {
        const existing = seriesGroups.get(series.key) ?? { label: series.label, items: [] };
        existing.items.push(r.item);
        seriesGroups.set(series.key, existing);
      }
    }

    const variantMap = new Map<number, Array<typeof inventoryTable.$inferSelect>>();
    const resultIds = new Set(dimFiltered.map(r => r.item.id));

    if (seriesGroups.size > 0) {
      // Fetch only rows for the active vendor/series combinations. The
      // application helper remains authoritative for exact grouping.
      const seriesPredicates = Array.from(seriesGroups.entries()).map(([key, group]) => {
        const vendor = group.items[0]!.vendor.toUpperCase();
        const base = key.slice(vendor.length + 1);
        const prefix = /^(EMT|IMC|RMC|PVC|ENT)/.test(base) ? null : base;
        return sql`(upper(${inventoryTable.vendor}) = ${vendor} AND ${
          prefix
            ? sql`upper(${inventoryTable.catalog}) LIKE ${prefix.replace(/[!%_]/g, "!$&") + "%"} ESCAPE '!'`
            : sql`upper(${inventoryTable.catalog}) ~ ${"^[0-9]+([./][0-9]+)?" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"}`
        })`;
      });
      const candidates = await db.select().from(inventoryTable).where(or(...seriesPredicates));
      for (const item of candidates) {
        if (resultIds.has(item.id)) continue;
        const series = getSeriesBase(item.vendor, item.catalog, item.description);
        if (!series) continue;
        const group = seriesGroups.get(series.key);
        if (group) {
          const primaryItem = group.items[0];
          if (primaryItem) {
            const variants = variantMap.get(primaryItem.id) ?? [];
            variants.push(item);
            variantMap.set(primaryItem.id, variants);
          }
        }
      }
    }

    // confidenceThreshold is 0–100 from client; confidence scores are 0–1 internally
    const thresholdFraction = Math.max(0, Math.min(100, confidenceThreshold)) / 100;
    const aboveThreshold = dimFiltered.filter(r => r.confidence >= thresholdFraction);
    const belowCount = dimFiltered.length - aboveThreshold.length;

    aboveThreshold.sort((a, b) => {
      const diff = b.confidence - a.confidence;
      if (Math.abs(diff) > 0.05) return diff;
      // Untyped items (no detectable size) sort to the end via compareBySize.
      return compareBySize(a.item, b.item);
    });

    const finalResults = aboveThreshold.map(r => ({
      item: toValidatedClientInventoryItem(r.item, {
        responseFamily: "search",
        rowRole: "primary",
      }),
      confidence: r.confidence,
      matchReason: r.reason,
      seriesBase: getSeriesBase(r.item.vendor, r.item.catalog, r.item.description)?.key ?? null,
      seriesLabel: getSeriesBase(r.item.vendor, r.item.catalog, r.item.description)?.label ?? null,
      variants: (variantMap.get(r.item.id) ?? []).map(variant =>
        toValidatedClientInventoryItem(variant, {
          responseFamily: "search",
          rowRole: "variant",
        }),
      ),
    }));

    const sizeUnknownResults = sizeUnknownItems.map(r => ({
      item: toValidatedClientInventoryItem(r.item, {
        responseFamily: "search",
        rowRole: "size-unknown",
      }),
      confidence: r.confidence,
      matchReason: r.reason,
      seriesBase: getSeriesBase(r.item.vendor, r.item.catalog, r.item.description)?.key ?? null,
      seriesLabel: getSeriesBase(r.item.vendor, r.item.catalog, r.item.description)?.label ?? null,
      variants: [],
    }));

    res.json(SearchInventoryResponse.parse({
      results: finalResults,
      totalMatches: dimFiltered.length + sizeUnknownItems.length,
      belowThreshold: belowCount,
      dimensionCounts,
      sizeUnknownResults,
      sizeUnknownCount: sizeUnknownItems.length,
    }));
  } catch (err) {
    if (err instanceof InventoryResponseSchemaError) {
      logInventoryResponseSchemaFailure(reqLogger, err.diagnostic);
    } else {
      reqLogger.error(
        { event: "inventory_search_failed", errorCategory: "search_failed" },
        "[inventory/search] Search failed",
      );
    }
    res.status(500).json({ error: "Search failed" });
  }
});

// ── POST /inventory/add-part ──────────────────────────────────────────────────
// Quick single-part entry. Admin-protected. Returns 409 if the vendor+catalog
// combination already exists in the database.
router.post("/add-part", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const { vendor, catalog, description, binLocation, imageBase64 } = req.body as {
      vendor?: string;
      catalog?: string;
      description?: string;
      binLocation?: string;
      imageBase64?: string;
    };

    if (!vendor?.trim() || !catalog?.trim()) {
      return void res.status(400).json({ error: "vendor and catalog are required" });
    }

    const upperVendor = vendor.trim().toUpperCase();
    const trimmedCatalog = catalog.trim();
    const trimmedDescription = description?.trim() ?? "";
    const trimmedBinLocation = binLocation?.trim() ?? "";

    if (upperVendor.length > 50) {
      return void res.status(400).json({
        error: `vendor must be 50 characters or fewer (got ${upperVendor.length})`,
      });
    }
    if (trimmedCatalog.length > 100) {
      return void res.status(400).json({
        error: `catalog must be 100 characters or fewer (got ${trimmedCatalog.length})`,
      });
    }
    if (trimmedBinLocation.length > 200) {
      return void res.status(400).json({
        error: `binLocation must be 200 characters or fewer (got ${trimmedBinLocation.length})`,
      });
    }

    const MAX_DESCRIPTION_LENGTH = 500;
    if (trimmedDescription.length > MAX_DESCRIPTION_LENGTH) {
      return void res.status(400).json({
        error: `description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer (got ${trimmedDescription.length})`,
      });
    }
    const binLocations = trimmedBinLocation ? [trimmedBinLocation] : [];

    // Check for duplicate before inserting so we can return a clear 409.
    // Return the full existing item so callers can offer to update instead of
    // creating a duplicate (e.g. ShelfCatalogEntry duplicate-detection flow).
    const existing = await db
      .select()
      .from(inventoryTable)
      .where(and(eq(inventoryTable.vendor, upperVendor), eq(inventoryTable.catalog, trimmedCatalog)));

    const existingItem = existing[0];
    if (existingItem) {
      return void res.status(409).json(
        AddPartConflictResponse.parse({
          error: `Part already exists: ${upperVendor} / ${trimmedCatalog}`,
          existingItem: toClientInventoryItem(existingItem),
        }),
      );
    }

    const [created] = await db
      .insert(inventoryTable)
      .values({
        vendor: upperVendor,
        catalog: trimmedCatalog,
        description: trimmedDescription,
        binLocations,
        aiKeywords: [],
      })
      .returning();
    if (!created) {
      return void res.status(500).json({ error: "Failed to create part" });
    }

    // If the caller included an image, upload it now. If the upload fails we
    // delete the just-created row so the client can retry without hitting a
    // 409 conflict on the next attempt (no orphaned records).
    let finalItem = created;
    if (imageBase64?.trim() && created) {
      const ADD_PART_PHOTO_LIMIT = 10 * 1024 * 1024; // 10 MB
      const estimatedBytes = estimateImageBytes(imageBase64);
      if (estimatedBytes > ADD_PART_PHOTO_LIMIT) {
        let rolledBack = false;
        try {
          await db.delete(inventoryTable).where(eq(inventoryTable.id, created.id));
          rolledBack = true;
        } catch (rollbackErr) {
          reqLogger.error(boundedErrorDiagnostic(rollbackErr), "[inventory/add-part] Oversized photo row rollback failed");
        }
        const mb = (estimatedBytes / (1024 * 1024)).toFixed(1);
        return void res.status(413).json({
          error: rolledBack
            ? `Image too large (${mb} MB) — please reduce the photo size and try again (limit is 10 MB).`
            : `Image too large (${mb} MB). The part may have been created; check inventory before trying again.`,
        });
      }
      const uploadedPaths: Array<string> = [];
      try {
        const rawBuffer = Buffer.from(imageBase64, "base64");
        const { fullBuffer, thumbnailBuffer } = await resizeImages(rawBuffer);
        const [uploadedUrl, uploadedThumbUrl] =
          await uploadInventoryPhotoPair(fullBuffer, thumbnailBuffer, uploadedPaths);
        const [withPhoto] = await db
          .update(inventoryTable)
          .set({ imageUrl: uploadedUrl, thumbnailUrl: uploadedThumbUrl, updatedAt: new Date() })
          .where(eq(inventoryTable.id, created.id))
          .returning();
        if (!withPhoto) throw new Error("Photo update returned no item");
        finalItem = withPhoto;
      } catch (uploadErr) {
        // The upload may have succeeded before the DB update failed. The
        // helper is intentionally best-effort and idempotent.
        try {
          await cleanupUploadedPaths(uploadedPaths);
        } catch (cleanupErr) {
          reqLogger.error(boundedErrorDiagnostic(cleanupErr), "[inventory/add-part] Uploaded image cleanup failed");
        }
        let rolledBack = false;
        try {
          await db.delete(inventoryTable).where(eq(inventoryTable.id, created.id));
          rolledBack = true;
        } catch (rollbackErr) {
          reqLogger.error(boundedErrorDiagnostic(rollbackErr), "[inventory/add-part] Inserted row rollback failed");
        }
        reqLogger.error(
          boundedErrorDiagnostic(uploadErr),
          "[inventory/add-part] Photo upload failed — rolling back inserted row",
        );
        return void res.status(500).json({
          error: rolledBack
            ? "Failed to upload photo — part was not saved."
            : "Failed to upload photo. The part may have been created; check inventory before trying again.",
        });
      }
    }

    invalidateReferenceAnswerCache().catch(() => {});
    res.status(201).json(AddPartResponse.parse({ item: toClientInventoryItem(finalItem) }));
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[inventory/add-part] Failed to add part");
    res.status(500).json({ error: "Failed to add part" });
  }
});

// ── POST /inventory/upsert-batch/preview ──────────────────────────────────────
// Dry-run: accepts the same body as upsert-batch but only returns a diff
// summary (willReplaceBins, willAddBins, willPreserveBins, noChange) plus
// per-row details so the UI can warn admins before committing destructive bin
// replacements. Nothing is written to the database.
router.post("/upsert-batch/preview", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const contentLength = Number(req.headers["content-length"] ?? 0);
    if (contentLength > UPSERT_BATCH_MAX_BYTES) {
      return void res.status(413).json({
        error: `Request body too large (limit ${UPSERT_BATCH_MAX_BYTES} bytes)`,
      });
    }

    const body = req.body as { items?: unknown } | undefined;
    const candidate = body?.items;
    if (!Array.isArray(candidate) || candidate.length === 0) {
      return void res.status(400).json({ error: "No items provided" });
    }

    if (candidate.length > UPSERT_BATCH_MAX_ITEMS) {
      return void res.status(413).json({
        error: `Too many items in batch (max ${UPSERT_BATCH_MAX_ITEMS})`,
      });
    }

    const rowError = inventoryBatchRowError(candidate);
    if (rowError) {
      return void res.status(400).json({ error: rowError });
    }
    const items = candidate as Array<{
      vendor: string;
      catalog: string;
      description?: string;
      binLocations?: Array<string>;
    }>;

    // Build lookup keys for the incoming rows that have bin data — those are
    // the only ones that can trigger a replacement.
    const pairs = items.map(item => ({
      vendor: item.vendor.toUpperCase(),
      catalog: item.catalog,
    }));

    // Fetch all existing rows that match any incoming (vendor, catalog) pair.
    // OR over the pairs so we get everything in one round-trip.
    const existingRows = pairs.length > 0
      ? await db
          .select({
            vendor: inventoryTable.vendor,
            catalog: inventoryTable.catalog,
            binLocations: inventoryTable.binLocations,
          })
          .from(inventoryTable)
          .where(
            or(
              ...pairs.map(p =>
                and(eq(inventoryTable.vendor, p.vendor), eq(inventoryTable.catalog, p.catalog)),
              ),
            ),
          )
      : [];

    const existingMap = new Map<string, Array<string>>();
    for (const row of existingRows) {
      existingMap.set(`${row.vendor}\0${row.catalog}`, row.binLocations);
    }

    type RowStatus = "replace" | "add" | "preserve" | "none";

    interface BinDiffRow {
      vendor: string;
      catalog: string;
      status: RowStatus;
      existingBins: Array<string>;
      incomingBins: Array<string>;
    }

    const rows: Array<BinDiffRow> = [];
    let willReplaceBins = 0;
    let willAddBins = 0;
    let willPreserveBins = 0;
    let noChange = 0;

    for (const item of items) {
      const key = `${item.vendor.toUpperCase()}\0${item.catalog}`;
      const existingBins = existingMap.get(key) ?? [];
      const incomingBins = item.binLocations ?? [];
      const hasIncoming = incomingBins.length > 0;
      const hasExisting = existingBins.length > 0;

      // Two bin arrays are "identical" when they contain the same values
      // regardless of order (sorted string comparison). Identical incoming bins
      // don't constitute a destructive replacement — skip the warning.
      const binsIdentical =
        hasIncoming &&
        hasExisting &&
        incomingBins.length === existingBins.length &&
        [...incomingBins].sort().join("\0") === [...existingBins].sort().join("\0");

      let status: RowStatus;
      if (hasIncoming && hasExisting && !binsIdentical) {
        status = "replace";
        willReplaceBins++;
      } else if (hasIncoming && !hasExisting) {
        status = "add";
        willAddBins++;
      } else if (!hasIncoming && hasExisting) {
        status = "preserve";
        willPreserveBins++;
      } else {
        status = "none";
        noChange++;
      }

      rows.push({ vendor: item.vendor, catalog: item.catalog, status, existingBins, incomingBins });
    }

    res.json(UpsertBatchPreviewResponse.parse({ willReplaceBins, willAddBins, willPreserveBins, noChange, rows }));
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/upsert-batch/preview] Preview failed",
    );
    res.status(500).json({ error: "Preview failed" });
  }
});

// ── POST /inventory/upsert-batch ──────────────────────────────────────────────
// Cap the number of rows accepted in a single upsert-batch call. Higher than
// any legitimate UI flow (per-item bin edits send 1; bulk uploads use the
// /admin/upload route). Prevents a single oversized request from OOMing the
// server during DB processing.
const UPSERT_BATCH_MAX_ITEMS = 5000;
// Reject the request before doing any DB work if the body is unreasonably
// large. The global JSON parser is set to 25mb (for AI image payloads); these
// upsert routes have no business sending anything close to that.
const UPSERT_BATCH_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

router.post("/upsert-batch", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const contentLength = Number(req.headers["content-length"] ?? 0);
    if (contentLength > UPSERT_BATCH_MAX_BYTES) {
      return void res.status(413).json({
        error: `Request body too large (limit ${UPSERT_BATCH_MAX_BYTES} bytes)`,
      });
    }

    const body = req.body as { items?: unknown } | undefined;
    const candidate = body?.items;
    if (!Array.isArray(candidate) || candidate.length === 0) {
      return void res.status(400).json({ error: "No items provided" });
    }

    if (candidate.length > UPSERT_BATCH_MAX_ITEMS) {
      return void res.status(413).json({
        error: `Too many items in batch (max ${UPSERT_BATCH_MAX_ITEMS})`,
      });
    }

    // Validate the whole batch before entering a transaction or taking a
    // production snapshot, including rows beyond the first write chunk.
    const rowError = inventoryBatchRowError(candidate);
    if (rowError) {
      return void res.status(400).json({ error: rowError });
    }
    const items = candidate as Array<{
      vendor: string;
      catalog: string;
      description?: string;
      binLocations?: Array<string>;
      barcodes?: Array<string>;
      orderPurchase?: number;
      orderQuantity?: number;
    }>;

    let inserted = 0;
    let updated = 0;

    // Process items in chunks to avoid hitting PostgreSQL's parameter limit
    // ($1…$N bound parameters cap out around 65 535). 500 rows × ~9 columns
    // each stays well under that ceiling while still dramatically reducing the
    // number of round-trips vs. the previous one-insert-per-item approach.
    const CHUNK_SIZE = 500;

    const executeBatch = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
    if (process.env.DATABASE_ENV === "production") {
      await createInventorySnapshotLocked(tx, "pre-import");
    }
    for (let chunkStart = 0; chunkStart < items.length; chunkStart += CHUNK_SIZE) {
      const chunk = items.slice(chunkStart, chunkStart + CHUNK_SIZE);

      // Deduplicate within the chunk: PostgreSQL rejects
      // "ON CONFLICT DO UPDATE command cannot affect row a second time" when
      // the same unique key appears twice in a single VALUES list. Keep the
      // last occurrence so semantics match the previous serial-loop behaviour
      // (later row wins for the same upload key).
      const seen = new Map<string, typeof chunk[number]>();
      for (const item of chunk) {
        seen.set(`${item.vendor.toUpperCase()}::${item.catalog}`, item);
      }
      const dedupedChunk = Array.from(seen.values());

      // Atomic batch upsert via the (vendor, catalog) unique index. Mirrors the
      // seed-importer pattern so concurrent writers on the same key fall through
      // to the update branch rather than racing on the constraint.
      const result = await tx
        .insert(inventoryTable)
        .values(
          dedupedChunk.map((item) => ({
            vendor: item.vendor.toUpperCase(),
            catalog: item.catalog,
            description: item.description ?? "",
            binLocations: item.binLocations ?? [],
            barcodes: item.barcodes ?? [],
            // -1 is an internal omission sentinel; it is converted to the
            // column default for newly inserted rows below.
            orderPurchase: item.orderPurchase === undefined ? -1 : item.orderPurchase,
            orderQuantity: item.orderQuantity === undefined ? -1 : item.orderQuantity,
            aiKeywords: [],
          }))
        )
        .onConflictDoUpdate({
          target: [inventoryTable.vendor, inventoryTable.catalog],
          set: {
            // Preserve existing description when the incoming value is empty
            // (matches /admin/upload semantics — re-uploads lacking a
            // description column shouldn't blank out enriched descriptions).
            description: sql`CASE WHEN length(EXCLUDED.description) > 0 THEN EXCLUDED.description ELSE ${inventoryTable.description} END`,
            // Preserve existing bins when no bin data is supplied — guards
            // multi-bin assignments during bulk re-uploads.
            binLocations: sql`CASE WHEN coalesce(array_length(EXCLUDED.bin_locations, 1), 0) > 0 THEN EXCLUDED.bin_locations ELSE ${inventoryTable.binLocations} END`,
            // Preserve existing barcodes when no barcode data is supplied —
            // same semantics as binLocations so manual scan assignments survive
            // re-uploads that omit the barcodes column.
            barcodes: sql`CASE WHEN coalesce(array_length(EXCLUDED.barcodes, 1), 0) > 0 THEN EXCLUDED.barcodes ELSE ${inventoryTable.barcodes} END`,
            orderPurchase: sql`CASE WHEN EXCLUDED.order_purchase >= 0 THEN EXCLUDED.order_purchase ELSE ${inventoryTable.orderPurchase} END`,
            orderQuantity: sql`CASE WHEN EXCLUDED.order_quantity >= 0 THEN EXCLUDED.order_quantity ELSE ${inventoryTable.orderQuantity} END`,
            updatedAt: sql`now()`,
          },
        })
        // xmax is set per-tuple by PostgreSQL: 0 means the row was freshly
        // inserted; non-zero means an existing row was updated. This works
        // correctly in a batch RETURNING clause — each row carries its own xmax.
        .returning({ isNew: sql<boolean>`(xmax = 0)` });

      // Guard: RETURNING must yield one row per deduplicated input row. An
      // empty or short result means the DB silently dropped writes (e.g. a
      // schema mismatch caused the conflict branch to skip without throwing).
      if (result.length !== dedupedChunk.length) {
        throw new Error(
          `Upsert returned ${result.length} rows for chunk of ${dedupedChunk.length} — possible schema mismatch`
        );
      }

      for (const row of result) {
        if (row.isNew) inserted++;
        else updated++;
      }
      // Zero is a meaningful supplied value, while omitted fields preserve the
      // existing value. The non-null DB column cannot carry omission through
      // VALUES, so apply explicit zeroes after the batch statement.
      for (let resultIndex = 0; resultIndex < dedupedChunk.length; resultIndex++) {
        const item = dedupedChunk[resultIndex]!;
        const isNewItem = Boolean(result[resultIndex]?.isNew);
        if (item.orderPurchase === 0 || item.orderQuantity === 0 ||
            (isNewItem && (item.orderPurchase === undefined || item.orderQuantity === undefined))) {
          const zeroes: {
            orderPurchase?: number;
            orderQuantity?: number;
            updatedAt: ReturnType<typeof sql>;
          } = { updatedAt: sql`now()` };
          if (item.orderPurchase === 0 || (isNewItem && item.orderPurchase === undefined)) zeroes.orderPurchase = 0;
          if (item.orderQuantity === 0 || (isNewItem && item.orderQuantity === undefined)) zeroes.orderQuantity = 0;
          await tx.update(inventoryTable).set(zeroes).where(and(
            eq(inventoryTable.vendor, item.vendor.toUpperCase()),
            eq(inventoryTable.catalog, item.catalog),
          ));
        }
      }
    }
    };
    if (process.env.DATABASE_ENV === "production") {
      await withInventorySnapshotLock(executeBatch);
    } else {
      await db.transaction(executeBatch);
    }

    invalidateReferenceAnswerCache().catch(() => {});

    // Refresh planner statistics after a bulk upsert so inventory_fts_idx
    // remains the chosen scan plan even when reltuples was stale before import.
    // Fire-and-forget: ANALYZE can take a few seconds on large tables and must
    // not block the HTTP response.
    db.execute(sql`ANALYZE inventory`).catch((err) => {
      reqLogger.warn(
        boundedErrorDiagnostic(err),
        "ANALYZE inventory failed after upsert-batch",
      );
    });

    res.json({ inserted, updated, total: items.length });
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[inventory/upsert-batch] Upsert failed");
    res.status(500).json({ error: "Upsert failed" });
  }
});

// ── POST /inventory/enrich ────────────────────────────────────────────────────
router.post("/enrich", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const { ids } = req.body as { ids?: Array<number> };

    // Enrichment runs in batches of 50 items max per request to allow
    // progress + ETA reporting without long-running unbounded requests.
    const BATCH_SIZE = 50;
    let itemsToEnrich;
    if (ids?.length) {
      itemsToEnrich = await db
        .select()
        .from(inventoryTable)
        .where(sql`${inventoryTable.id} = ANY(${ids.slice(0, BATCH_SIZE)})`);
    } else {
      itemsToEnrich = await db
        .select()
        .from(inventoryTable)
        .where(sql`${inventoryTable.enrichedAt} IS NULL`)
        .limit(BATCH_SIZE);
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    if (!itemsToEnrich.length) {
      res.write(`data: ${JSON.stringify({ done: true, processed: 0, total: 0 })}\n\n`);
      res.end();
      return;
    }

    let processed = 0;
    const total = itemsToEnrich.length;
    const startTime = Date.now();

    await batchProcessWithSSE(
      itemsToEnrich,
      async (item) => {
        const aiKeywords = await generateKeywords(item);
        const keywords = mergeWithPinned(aiKeywords, item.pinnedKeywords ?? []);

        await db
          .update(inventoryTable)
          .set({
            aiKeywords: keywords,
            enrichedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(inventoryTable.id, item.id));

        processed++;
        return { id: item.id, keywords };
      },
      (event) => {
        if (event.type === "started") {
          res.write(`data: ${JSON.stringify({ progress: 0, total: event.total, batchSize: BATCH_SIZE })}\n\n`);
        } else if (event.type === "progress") {
          // Compute ETA based on elapsed time and items remaining
          const elapsed = Date.now() - startTime;
          const avgMs = processed > 0 ? elapsed / processed : 0;
          const remaining = total - processed;
          const etaSeconds = avgMs > 0 ? Math.round((avgMs * remaining) / 1000) : null;
          res.write(`data: ${JSON.stringify({
            progress: processed,
            total,
            batchSize: BATCH_SIZE,
            etaSeconds,
            item: event.result,
          })}\n\n`);
        }
      },
      { retries: 3 },
    );

    res.write(`data: ${JSON.stringify({ done: true, processed, total })}\n\n`);
    res.end();
    invalidateReferenceAnswerCache().catch(() => {});
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/enrich-sse] SSE enrichment failed",
    );
    res.write(`data: ${JSON.stringify({ error: safeEnrichmentErrorMessage(err) })}\n\n`);
    res.end();
  }
});

// ── Bulk-enrich job state ─────────────────────────────────────────────────────
type BulkEnrichJobStatus = "idle" | "running" | "stopping" | "completed" | "cancelled" | "failed";

interface BulkEnrichJob {
  status: BulkEnrichJobStatus;
  running: boolean;
  stopRequested: boolean;
  force: boolean;
  startedAt: Date | null;
  processed: number;
  errors: number;
  total: number | null;
  finishedAt: Date | null;
  lastError: string | null;
  model: string | null;
}

const bulkEnrichJob: BulkEnrichJob = {
  status: "idle",
  running: false,
  stopRequested: false,
  force: false,
  startedAt: null,
  processed: 0,
  errors: 0,
  total: null,
  finishedAt: null,
  lastError: null,
  model: null,
};

const BULK_ENRICH_BATCH      = 10;
const BULK_ENRICH_CONCUR     = 5;
const BULK_ENRICH_DELAY_MS   = 200;
const BULK_ENRICH_MAX_RETRY  = 3;
const BULK_ENRICH_TERMINAL_STATUSES = ["completed", "cancelled", "failed"] as const;

class BulkEnrichCancelledError extends Error {}

async function enrichItemWithRetry(item: {
  id: number;
  vendor: string;
  catalog: string;
  description: string | null;
}): Promise<Array<string>> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= BULK_ENRICH_MAX_RETRY; attempt++) {
    if (bulkEnrichJob.stopRequested) throw new BulkEnrichCancelledError();
    try {
      return await generateKeywords(item, getEnrichModel());
    } catch (err) {
      lastErr = err;
      if (attempt < BULK_ENRICH_MAX_RETRY) {
        const backoffMs = Math.min(1000 * 2 ** (attempt - 1), 8000);
        for (let waited = 0; waited < backoffMs; waited += 50) {
          if (bulkEnrichJob.stopRequested) throw new BulkEnrichCancelledError();
          await new Promise((r) => setTimeout(r, Math.min(50, backoffMs - waited)));
        }
      }
    }
  }
  throw lastErr;
}

/**
 * Retain the newest terminal outcome for restart recovery and remove older
 * terminal history. Active rows are deliberately excluded so a cleanup pass
 * can never remove a running or stopping job record.
 */
export async function cleanupBulkEnrichHistory(log: typeof logger = logger): Promise<void> {
  try {
    const [latestTerminal] = await db
      .select({ id: bulkEnrichJobTable.id })
      .from(bulkEnrichJobTable)
      .where(inArray(bulkEnrichJobTable.status, BULK_ENRICH_TERMINAL_STATUSES))
      .orderBy(desc(bulkEnrichJobTable.id))
      .limit(1);

    if (!latestTerminal) return;

    await db
      .delete(bulkEnrichJobTable)
      .where(
        and(
          inArray(bulkEnrichJobTable.status, BULK_ENRICH_TERMINAL_STATUSES),
          lt(bulkEnrichJobTable.id, latestTerminal.id),
        ),
      );
  } catch (dbErr) {
    log.warn(
      boundedErrorDiagnostic(dbErr),
      "[bulk-enrich] Failed to clean up obsolete job history",
    );
  }
}

// The worker holds a session advisory lock for its row until it has attempted
// the terminal write. A status read may safely fail abandoned rows, including
// those left behind when the terminal update itself failed.
export async function reconcileBulkEnrichJobs(): Promise<void> {
  await db.execute(sql`
    UPDATE bulk_enrich_job
    SET status = 'failed',
        finished_at = now(),
        error_message = 'Bulk enrichment was interrupted before its result could be saved'
    WHERE status IN ('running', 'stopping')
      AND pg_try_advisory_xact_lock(1988, id)
  `);
}

async function persistBulkEnrichTerminalState(id: number | null, log: typeof logger): Promise<boolean> {
  if (id === null) return false;

  try {
    await db
      .update(bulkEnrichJobTable)
      .set({
        status: bulkEnrichJob.status,
        finishedAt: bulkEnrichJob.finishedAt,
        processed: bulkEnrichJob.processed,
        errors: bulkEnrichJob.errors,
        total: bulkEnrichJob.total,
        errorMessage: bulkEnrichJob.lastError,
        model: bulkEnrichJob.model,
      })
      .where(and(
        eq(bulkEnrichJobTable.id, id),
        inArray(bulkEnrichJobTable.status, ["running", "stopping"]),
      ));
  } catch (dbErr) {
    log.warn(
      boundedErrorDiagnostic(dbErr),
      "[bulk-enrich] Failed to persist terminal job state",
    );
    return false;
  }

  await cleanupBulkEnrichHistory(log);
  return true;
}

async function runBulkEnrich(force = false, log: typeof logger = logger) {
  const modeLabel = force ? "all items (force re-enrich)" : "unenriched items";
  let dbJobId: number | null = null;
  let ownerClient: PoolClient | null = null;
  try {
    ownerClient = await pool.connect();
    await ownerClient.query("BEGIN");
    const inserted = await ownerClient.query<{ id: number }>(
      "INSERT INTO bulk_enrich_job (status, force, started_at) VALUES ('running', $1, $2) RETURNING id",
      [force, bulkEnrichJob.startedAt ?? new Date()],
    );
    dbJobId = inserted.rows[0]!.id;
    await ownerClient.query("SELECT pg_advisory_lock(1988, $1)", [dbJobId]);
    await ownerClient.query("COMMIT");
  } catch (dbErr) {
    if (ownerClient) {
      try { await ownerClient.query("ROLLBACK"); } catch { /* connection may be down */ }
      ownerClient.release();
    }
    throw dbErr;
  }

  try {
    await processBulkEnrichItems(force, modeLabel, log);
    bulkEnrichJob.status = bulkEnrichJob.stopRequested
      ? "cancelled"
      : bulkEnrichJob.errors > 0 ? "failed" : "completed";
  } catch (err) {
    bulkEnrichJob.status = "failed";
    bulkEnrichJob.lastError = boundedErrorStatus(err);
    log.error(boundedErrorDiagnostic(err), "[bulk-enrich] Fatal error");
  } finally {
    bulkEnrichJob.finishedAt = new Date();
    bulkEnrichJob.stopRequested = false;
    try {
      if (!await persistBulkEnrichTerminalState(dbJobId, log)) {
        bulkEnrichJob.status = "failed";
        bulkEnrichJob.lastError = "Bulk enrichment result could not be saved";
      }
    } finally {
      try { await ownerClient.query("SELECT pg_advisory_unlock(1988, $1)", [dbJobId]); }
      catch (err) { log.warn(boundedErrorDiagnostic(err), "[bulk-enrich] Failed to release job lock"); }
      ownerClient.release();
      bulkEnrichJob.running = false;
    }
  }
}

async function processBulkEnrichItems(force: boolean, modeLabel: string, log: typeof logger): Promise<void> {
  const [countRow] = force
    ? await db.select({ total: sql<number>`count(*)::int` }).from(inventoryTable)
    : await db.select({ total: sql<number>`count(*)::int` }).from(inventoryTable)
        .where(sql`${inventoryTable.enrichedAt} IS NULL`);

  bulkEnrichJob.total = countRow!.total;
  const activeModel = getEnrichModel();
  bulkEnrichJob.model = activeModel;
  log.info({ total: countRow!.total, mode: modeLabel, model: activeModel }, `[bulk-enrich] Starting`);

  let cursorId = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (bulkEnrichJob.stopRequested) {
      log.info("[bulk-enrich] Stop requested – halting after current batch");
      break;
    }

    let batch: Array<{ id: number; vendor: string; catalog: string; description: string | null; pinnedKeywords: Array<string> }>;

    if (force) {
      batch = await db
        .select({
          id: inventoryTable.id,
          vendor: inventoryTable.vendor,
          catalog: inventoryTable.catalog,
          description: inventoryTable.description,
          pinnedKeywords: inventoryTable.pinnedKeywords,
        })
        .from(inventoryTable)
        .where(sql`${inventoryTable.id} > ${cursorId}`)
        .orderBy(inventoryTable.id)
        .limit(BULK_ENRICH_BATCH);
    } else {
      batch = await db
        .select({
          id: inventoryTable.id,
          vendor: inventoryTable.vendor,
          catalog: inventoryTable.catalog,
          description: inventoryTable.description,
          pinnedKeywords: inventoryTable.pinnedKeywords,
        })
        .from(inventoryTable)
        .where(and(
          sql`${inventoryTable.enrichedAt} IS NULL`,
          sql`${inventoryTable.id} > ${cursorId}`,
        ))
        .orderBy(inventoryTable.id)
        .limit(BULK_ENRICH_BATCH);
    }

    if (batch.length === 0) break;

    for (let i = 0; i < batch.length; i += BULK_ENRICH_CONCUR) {
      const wave = batch.slice(i, i + BULK_ENRICH_CONCUR);
      const results = await Promise.allSettled(wave.map((item) => enrichItemWithRetry(item)));

      for (let j = 0; j < results.length; j++) {
        const r = results[j]!;
        const item = wave[j]!;
        if (r.status === "fulfilled") {
          const merged = mergeWithPinned(r.value, item.pinnedKeywords ?? []);
          await db
            .update(inventoryTable)
            .set({ aiKeywords: merged, enrichedAt: new Date(), updatedAt: new Date() })
            .where(eq(inventoryTable.id, item.id));
          bulkEnrichJob.processed++;
        } else if (!(r.reason instanceof BulkEnrichCancelledError)) {
          // Leave enrichedAt NULL so the item remains retryable on next run
          bulkEnrichJob.errors++;
          bulkEnrichJob.lastError = boundedErrorStatus(r.reason);
          log.error(
            { ...boundedErrorDiagnostic(r.reason), id: item.id },
            "[bulk-enrich] Error enriching item",
          );
        }
      }
    }

    // Each row gets at most BULK_ENRICH_MAX_RETRY attempts in this run.
    // Failed rows keep enrichedAt NULL so a later run can try them again.
    cursorId = batch[batch.length - 1]!.id;

    if (!bulkEnrichJob.stopRequested) {
      await new Promise((r) => setTimeout(r, BULK_ENRICH_DELAY_MS));
    }
  }

  log.info({ processed: bulkEnrichJob.processed, errors: bulkEnrichJob.errors }, "[bulk-enrich] Done");
  if (bulkEnrichJob.processed > 0) {
    invalidateReferenceAnswerCache().catch(() => {});
  }
}

// ── GET /inventory/enrich-summary ─────────────────────────────────────────────
router.get("/enrich-summary", requireAdminAuth, async (_req, res) => {
  try {
    const [totalRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(inventoryTable);
    const [enrichedRow] = await db
      .select({ enriched: sql<number>`count(*)::int` })
      .from(inventoryTable)
      .where(sql`${inventoryTable.enrichedAt} IS NOT NULL`);
    const total = totalRow!.total;
    const enriched = enrichedRow!.enriched;
    res.json({ total, enriched, unenriched: total - enriched });
  } catch (err) {
    getLogger(res).error(boundedErrorDiagnostic(err), "[inventory/enrich-summary] failed");
    res.status(500).json({ error: "Failed to fetch enrichment summary" });
  }
});

// ── Database description-expansion job ────────────────────────────────────────
type DescriptionExpansionJobState = {
  status: "idle" | "running" | "stopping" | "completed" | "cancelled" | "failed";
  running: boolean;
  stopRequested: boolean;
  cursor: number;
  model: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  total: number | null;
  processed: number;
  saved: number;
  discarded: number;
  errors: number;
  lastError: string | null;
};

const descriptionExpansionJob: DescriptionExpansionJobState = {
  status: "idle",
  running: false,
  stopRequested: false,
  cursor: 0,
  model: null,
  startedAt: null,
  finishedAt: null,
  total: null,
  processed: 0,
  saved: 0,
  discarded: 0,
  errors: 0,
  lastError: null,
};

let descriptionExpansionDbJobId: number | null = null;
let descriptionExpansionOwnerId: string | null = null;
// A session-level PostgreSQL lock survives transactions and is released when
// its dedicated connection closes, including after a process crash.
const DESCRIPTION_EXPANSION_LOCK_KEYS = [1812, 70] as const;

async function acquireDescriptionExpansionLease(): Promise<PoolClient | null> {
  const client = await pool.connect();
  try {
    const result = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock($1, $2) AS acquired",
      [...DESCRIPTION_EXPANSION_LOCK_KEYS],
    );
    if (result.rows[0]?.acquired) return client;
    client.release();
    return null;
  } catch (error) {
    client.release(true);
    throw error;
  }
}

async function releaseDescriptionExpansionLease(client: PoolClient): Promise<void> {
  try {
    await client.query("SELECT pg_advisory_unlock($1, $2)", [...DESCRIPTION_EXPANSION_LOCK_KEYS]);
    client.release();
  } catch (error) {
    // Discard the connection so the lock cannot be returned to the pool.
    client.release(true);
    throw error;
  }
}

const DESCRIPTION_EXPANSION_BATCH = 20;
const DESCRIPTION_EXPANSION_CONCURRENCY = 5;
const DESCRIPTION_EXPANSION_DELAY_MS = 100;
const DESCRIPTION_EXPANSION_MAX_RETRY = 3;
const DESCRIPTION_EXPANSION_OWNER_LEASE_MS = 30_000;
const DESCRIPTION_EXPANSION_HEARTBEAT_MS = 10_000;
const DESCRIPTION_EXPANSION_ACTIVE_STATUSES = ["running", "stopping"] as const;
const DESCRIPTION_EXPANSION_TERMINAL_STATUSES = ["completed", "cancelled", "failed"] as const;
const DESCRIPTION_EXPANSION_MIN_CONFIDENCE = 70;

class DescriptionExpansionOwnershipLostError extends Error {
  constructor() {
    super("Description expansion job ownership was lost");
    this.name = "DescriptionExpansionOwnershipLostError";
  }
}

function descriptionExpansionLeaseExpiry() {
  return sql`now() + (${DESCRIPTION_EXPANSION_OWNER_LEASE_MS} * interval '1 millisecond')`;
}

type DescriptionExpansionItem = {
  id: number;
  vendor: string;
  catalog: string;
  description: string | null;
};

function descriptionExpansionPrompt(item: DescriptionExpansionItem): string {
  return `Vendor: ${item.vendor}\nCatalog: ${item.catalog}\nOriginal description: ${item.description}\n\nExpand this description:`;
}

async function expandDescriptionWithRetry(item: DescriptionExpansionItem): Promise<{
  expandedDescription: string;
  confidence: number;
}> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= DESCRIPTION_EXPANSION_MAX_RETRY; attempt++) {
    try {
      const rawText = await callPoeBotWithChain(
        "enrich",
        enrichSystemPrompt,
        descriptionExpansionPrompt(item),
      );
      return parseEnrichmentResponse(rawText);
    } catch (err) {
      lastError = err;
      if (attempt < DESCRIPTION_EXPANSION_MAX_RETRY) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(500 * 2 ** (attempt - 1), 2_000)),
        );
      }
    }
  }
  throw lastError;
}

async function countMissingExpandedDescriptions(): Promise<number> {
  const [row] = await db
    .select({ remaining: sql<number>`count(*)::int` })
    .from(inventoryTable)
    .where(sql`${inventoryTable.expandedDescription} IS NULL`);
  return row?.remaining ?? 0;
}

function descriptionExpansionStateToResponse(
  state: DescriptionExpansionJobState,
  remaining: number | null,
) {
  return DescriptionExpansionJobStatusSchema.parse({
    status: state.status,
    running: state.running,
    stopRequested: state.stopRequested,
    cursor: state.cursor,
    model: state.model,
    startedAt: state.startedAt?.toISOString() ?? null,
    finishedAt: state.finishedAt?.toISOString() ?? null,
    total: state.total,
    processed: state.processed,
    saved: state.saved,
    discarded: state.discarded,
    errors: state.errors,
    remaining,
    lastError: state.lastError,
  });
}

function persistedDescriptionExpansionToResponse(
  row: typeof descriptionExpansionJobTable.$inferSelect,
  remaining: number | null,
) {
  return DescriptionExpansionJobStatusSchema.parse({
    status: row.status,
    running: row.status === "running" || row.status === "stopping",
    stopRequested: row.status === "stopping",
    cursor: row.cursor,
    model: row.model,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    total: row.total,
    processed: row.processed,
    saved: row.saved,
    discarded: row.discarded,
    errors: row.errors,
    remaining,
    lastError: boundedStoredErrorStatus(row.errorMessage),
  });
}

async function persistDescriptionExpansionState(
  jobId: number,
  ownerId: string,
  log: typeof logger,
  terminal = false,
): Promise<void> {
  try {
    const [persisted] = await db
      .update(descriptionExpansionJobTable)
      .set({
        status: terminal
          ? sql`CASE WHEN ${descriptionExpansionJobTable.status} = 'stopping' THEN 'cancelled' ELSE ${descriptionExpansionJob.status} END`
          : sql`CASE WHEN ${descriptionExpansionJobTable.status} = 'stopping' THEN 'stopping' ELSE 'running' END`,
        cursor: descriptionExpansionJob.cursor,
        model: descriptionExpansionJob.model,
        finishedAt: terminal ? sql`now()` : descriptionExpansionJob.finishedAt,
        total: descriptionExpansionJob.total,
        processed: descriptionExpansionJob.processed,
        saved: descriptionExpansionJob.saved,
        discarded: descriptionExpansionJob.discarded,
        errors: descriptionExpansionJob.errors,
        errorMessage: descriptionExpansionJob.lastError,
        ownerId: terminal ? null : ownerId,
        leaseExpiresAt: terminal ? null : descriptionExpansionLeaseExpiry(),
      })
      .where(and(
        eq(descriptionExpansionJobTable.id, jobId),
        eq(descriptionExpansionJobTable.ownerId, ownerId),
        inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES),
        sql`${descriptionExpansionJobTable.leaseExpiresAt} > now()`,
      ))
      .returning({ status: descriptionExpansionJobTable.status });
    if (!persisted) throw new DescriptionExpansionOwnershipLostError();
    if (terminal) {
      descriptionExpansionJob.status = persisted.status as DescriptionExpansionJobState["status"];
    }
  } catch (err) {
    log.warn(
      boundedErrorDiagnostic(err),
      "[description-expansion] Failed to persist job state",
    );
    throw err;
  }
}

async function renewDescriptionExpansionLease(jobId: number, ownerId: string): Promise<boolean> {
  const [renewed] = await db
    .update(descriptionExpansionJobTable)
    .set({ leaseExpiresAt: descriptionExpansionLeaseExpiry() })
    .where(and(
      eq(descriptionExpansionJobTable.id, jobId),
      eq(descriptionExpansionJobTable.ownerId, ownerId),
      inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES),
      sql`${descriptionExpansionJobTable.leaseExpiresAt} > now()`,
    ))
    .returning({ id: descriptionExpansionJobTable.id });
  return renewed !== undefined;
}

async function requireDescriptionExpansionOwnership(jobId: number, ownerId: string): Promise<void> {
  if (!(await renewDescriptionExpansionLease(jobId, ownerId))) {
    throw new DescriptionExpansionOwnershipLostError();
  }
}

async function saveExpandedDescriptionIfOwned(
  jobId: number,
  ownerId: string,
  itemId: number,
  expandedDescription: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [ownedJob] = await tx
      .select({ id: descriptionExpansionJobTable.id })
      .from(descriptionExpansionJobTable)
      .where(and(
        eq(descriptionExpansionJobTable.id, jobId),
        eq(descriptionExpansionJobTable.ownerId, ownerId),
        inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES),
        sql`${descriptionExpansionJobTable.leaseExpiresAt} > now()`,
      ))
      .for("update");
    if (!ownedJob) throw new DescriptionExpansionOwnershipLostError();

    const updated = await tx
      .update(inventoryTable)
      .set({
        expandedDescription,
        updatedAt: new Date(),
      })
      .where(and(
        eq(inventoryTable.id, itemId),
        sql`${inventoryTable.expandedDescription} IS NULL`,
      ))
      .returning({ id: inventoryTable.id });
    return updated.length > 0;
  });
}

async function cleanupDescriptionExpansionHistory(log: typeof logger): Promise<void> {
  try {
    const [latest] = await db
      .select({ id: descriptionExpansionJobTable.id })
      .from(descriptionExpansionJobTable)
      .where(inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_TERMINAL_STATUSES))
      .orderBy(desc(descriptionExpansionJobTable.id))
      .limit(1);
    if (!latest) return;

    await db
      .delete(descriptionExpansionJobTable)
      .where(
        and(
          inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_TERMINAL_STATUSES),
          lt(descriptionExpansionJobTable.id, latest.id),
        ),
      );
  } catch (err) {
    log.warn(
      boundedErrorDiagnostic(err),
      "[description-expansion] Failed to clean up old job history",
    );
  }
}

/**
 * Call only while holding the database lease. Without that lease a row may
 * belong to a worker on another API instance.
 */
async function recoverInterruptedDescriptionExpansion(log: typeof logger) {
  const recovered = await db
    .update(descriptionExpansionJobTable)
    .set({
      status: "failed",
      finishedAt: sql`now()`,
      errorMessage: "Job interrupted by an API server restart",
      ownerId: null,
      leaseExpiresAt: null,
    })
    .where(and(
      inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES),
      sql`(
        ${descriptionExpansionJobTable.ownerId} IS NULL
        OR ${descriptionExpansionJobTable.leaseExpiresAt} IS NULL
        OR ${descriptionExpansionJobTable.leaseExpiresAt} <= now()
      )`,
    ))
    .returning({ id: descriptionExpansionJobTable.id });

  if (recovered.length > 0) await cleanupDescriptionExpansionHistory(log);
  const [stillOwned] = await db
    .select()
    .from(descriptionExpansionJobTable)
    .where(inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES))
    .orderBy(desc(descriptionExpansionJobTable.id))
    .limit(1);
  return stillOwned ?? null;
}

async function runDescriptionExpansion(
  lease: PoolClient,
  jobId: number,
  ownerId: string,
  log: typeof logger = logger,
): Promise<void> {
  let ownershipLost = false;
  let heartbeatInFlight = false;
  const heartbeat = setInterval(() => {
    if (heartbeatInFlight || ownershipLost) return;
    heartbeatInFlight = true;
    void renewDescriptionExpansionLease(jobId, ownerId)
      .then((renewed) => {
        if (!renewed) ownershipLost = true;
      })
      .catch((error: unknown) => {
        log.warn(
          boundedErrorDiagnostic(error),
          "[description-expansion] Failed to renew job owner lease",
        );
      })
      .finally(() => {
        heartbeatInFlight = false;
      });
  }, DESCRIPTION_EXPANSION_HEARTBEAT_MS);
  try {
    descriptionExpansionJob.total = await countMissingExpandedDescriptions();
    descriptionExpansionJob.model = getEnrichModel();
    await persistDescriptionExpansionState(jobId, ownerId, log);
    log.info(
      { total: descriptionExpansionJob.total, model: descriptionExpansionJob.model },
      "[description-expansion] Starting",
    );

    let wroteAny = false;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (ownershipLost) throw new DescriptionExpansionOwnershipLostError();
      if (descriptionExpansionJob.stopRequested) break;
      await requireDescriptionExpansionOwnership(jobId, ownerId);
      const [current] = await db
        .select({ status: descriptionExpansionJobTable.status })
        .from(descriptionExpansionJobTable)
        .where(and(
          eq(descriptionExpansionJobTable.id, jobId),
          eq(descriptionExpansionJobTable.ownerId, ownerId),
          sql`${descriptionExpansionJobTable.leaseExpiresAt} > now()`,
        ));
      if (current?.status === "stopping") {
        descriptionExpansionJob.stopRequested = true;
        break;
      }
      if (!current || (current.status !== "running" && current.status !== "stopping")) {
        throw new DescriptionExpansionOwnershipLostError();
      }

      const batch = await db
        .select({
          id: inventoryTable.id,
          vendor: inventoryTable.vendor,
          catalog: inventoryTable.catalog,
          description: inventoryTable.description,
        })
        .from(inventoryTable)
        .where(sql`${inventoryTable.id} > ${descriptionExpansionJob.cursor}
          AND ${inventoryTable.expandedDescription} IS NULL`)
        .orderBy(inventoryTable.id)
        .limit(DESCRIPTION_EXPANSION_BATCH);

      if (batch.length === 0) break;

      for (let offset = 0; offset < batch.length; offset += DESCRIPTION_EXPANSION_CONCURRENCY) {
        const wave = batch.slice(offset, offset + DESCRIPTION_EXPANSION_CONCURRENCY);
        const results = await Promise.allSettled(wave.map(expandDescriptionWithRetry));

        for (let index = 0; index < results.length; index++) {
          if (ownershipLost) throw new DescriptionExpansionOwnershipLostError();
          await requireDescriptionExpansionOwnership(jobId, ownerId);
          const result = results[index]!;
          const item = wave[index]!;
          descriptionExpansionJob.processed++;

          if (result.status === "rejected") {
            descriptionExpansionJob.errors++;
            descriptionExpansionJob.lastError = boundedErrorStatus(result.reason);
            log.error(
              { ...boundedErrorDiagnostic(result.reason), id: item.id },
              "[description-expansion] Failed to expand item",
            );
            continue;
          }

          if (result.value.confidence < DESCRIPTION_EXPANSION_MIN_CONFIDENCE) {
            descriptionExpansionJob.discarded++;
            continue;
          }

          try {
            const updated = await saveExpandedDescriptionIfOwned(
              jobId,
              ownerId,
              item.id,
              result.value.expandedDescription,
            );

            if (updated) {
              descriptionExpansionJob.saved++;
              wroteAny = true;
            } else {
              // A manual save won the race. Do not overwrite it and count the
              // generated text as discarded by this background action.
              descriptionExpansionJob.discarded++;
            }
          } catch (err) {
            if (err instanceof DescriptionExpansionOwnershipLostError) throw err;
            descriptionExpansionJob.errors++;
            descriptionExpansionJob.lastError = boundedErrorStatus(err);
            log.error(
              { ...boundedErrorDiagnostic(err), id: item.id },
              "[description-expansion] Failed to save item",
            );
          }
        }
      }

      descriptionExpansionJob.cursor = batch[batch.length - 1]!.id;
      await persistDescriptionExpansionState(jobId, ownerId, log);
      await new Promise((resolve) => setTimeout(resolve, DESCRIPTION_EXPANSION_DELAY_MS));
    }

    descriptionExpansionJob.running = false;
    descriptionExpansionJob.status = descriptionExpansionJob.stopRequested ? "cancelled" : "completed";
    descriptionExpansionJob.finishedAt = new Date();
    descriptionExpansionJob.stopRequested = false;
    await persistDescriptionExpansionState(jobId, ownerId, log, true);
    await cleanupDescriptionExpansionHistory(log);
    if (wroteAny) invalidateReferenceAnswerCache().catch(() => {});
    log.info(
      {
        processed: descriptionExpansionJob.processed,
        saved: descriptionExpansionJob.saved,
        discarded: descriptionExpansionJob.discarded,
        errors: descriptionExpansionJob.errors,
      },
      "[description-expansion] Done",
    );
  } catch (err) {
    descriptionExpansionJob.running = false;
    descriptionExpansionJob.status = "failed";
    descriptionExpansionJob.finishedAt = new Date();
    descriptionExpansionJob.lastError = boundedErrorStatus(err);
    descriptionExpansionJob.stopRequested = false;
    if (!(err instanceof DescriptionExpansionOwnershipLostError) && !ownershipLost) {
      try {
        await persistDescriptionExpansionState(jobId, ownerId, log, true);
        await cleanupDescriptionExpansionHistory(log);
      } catch (persistError) {
        log.error(
          boundedErrorDiagnostic(persistError),
          "[description-expansion] Failed to persist terminal job state",
        );
      }
    }
    log.error(boundedErrorDiagnostic(err), "[description-expansion] Fatal error");
  } finally {
    clearInterval(heartbeat);
    try {
      await releaseDescriptionExpansionLease(lease);
    } catch (error) {
      log.error(boundedErrorDiagnostic(error), "[description-expansion] Failed to release job lease");
    }
    if (descriptionExpansionDbJobId === jobId && descriptionExpansionOwnerId === ownerId) {
      descriptionExpansionDbJobId = null;
      descriptionExpansionOwnerId = null;
    }
  }
}

async function getDescriptionExpansionStatusResponse(log: typeof logger = logger) {
  if (descriptionExpansionJob.running) {
    return descriptionExpansionStateToResponse(
      descriptionExpansionJob,
      await countMissingExpandedDescriptions(),
    );
  }

  const lease = await acquireDescriptionExpansionLease();
  if (lease) {
    let active;
    try {
      active = await recoverInterruptedDescriptionExpansion(log);
    } finally {
      await releaseDescriptionExpansionLease(lease);
    }
    if (active) {
      return persistedDescriptionExpansionToResponse(
        active,
        await countMissingExpandedDescriptions(),
      );
    }
  } else {
    const [active] = await db.select().from(descriptionExpansionJobTable)
      .where(inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES))
      .orderBy(desc(descriptionExpansionJobTable.id)).limit(1);
    if (active) return persistedDescriptionExpansionToResponse(active, await countMissingExpandedDescriptions());
  }
  const [latest] = await db
    .select()
    .from(descriptionExpansionJobTable)
    .where(inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_TERMINAL_STATUSES))
    .orderBy(desc(descriptionExpansionJobTable.id))
    .limit(1);
  if (!latest) {
    return descriptionExpansionStateToResponse(
      descriptionExpansionJob,
      await countMissingExpandedDescriptions(),
    );
  }
  return persistedDescriptionExpansionToResponse(
    latest,
    await countMissingExpandedDescriptions(),
  );
}

router.post("/description-expansion", requireAdminAuth, async (_req, res, next) => {
  let lease: PoolClient | null = null;
  try {
    if (descriptionExpansionJob.running) {
      const remaining = await countMissingExpandedDescriptions();
      return void res.status(409).json({
        error: "Database description expansion already running",
        job: descriptionExpansionStateToResponse(descriptionExpansionJob, remaining),
      });
    }

    lease = await acquireDescriptionExpansionLease();
    if (!lease) {
      return void res.status(409).json({
        error: "Database description expansion already running",
        job: await getDescriptionExpansionStatusResponse(),
      });
    }
    const active = await recoverInterruptedDescriptionExpansion(logger);
    if (active) {
      return void res.status(409).json({
        error: "Database description expansion already running",
        job: persistedDescriptionExpansionToResponse(
          active,
          await countMissingExpandedDescriptions(),
        ),
      });
    }
    const total = await countMissingExpandedDescriptions();
    const model = getEnrichModel();
    const ownerId = randomUUID();
    const [claimed] = await db.insert(descriptionExpansionJobTable)
      .values({
        status: "running",
        startedAt: sql`now()`,
        total,
        model,
        ownerId,
        leaseExpiresAt: descriptionExpansionLeaseExpiry(),
      })
      .returning({
        id: descriptionExpansionJobTable.id,
        startedAt: descriptionExpansionJobTable.startedAt,
      });
    if (!claimed) throw new Error("Could not claim description expansion job");
    descriptionExpansionDbJobId = claimed.id;
    descriptionExpansionOwnerId = ownerId;
    descriptionExpansionJob.status = "running";
    descriptionExpansionJob.running = true;
    descriptionExpansionJob.stopRequested = false;
    descriptionExpansionJob.cursor = 0;
    descriptionExpansionJob.model = model;
    descriptionExpansionJob.startedAt = claimed.startedAt;
    descriptionExpansionJob.finishedAt = null;
    descriptionExpansionJob.total = total;
    descriptionExpansionJob.processed = 0;
    descriptionExpansionJob.saved = 0;
    descriptionExpansionJob.discarded = 0;
    descriptionExpansionJob.errors = 0;
    descriptionExpansionJob.lastError = null;
    const reqLogger = getLogger(res);
    const workerLease = lease;
    lease = null;
    void runDescriptionExpansion(workerLease, claimed.id, ownerId, reqLogger);
    return void res.status(202).json({
      job: descriptionExpansionStateToResponse(
        descriptionExpansionJob,
        total,
      ),
    });
  } catch (err) {
    next(err);
  } finally {
    if (lease) await releaseDescriptionExpansionLease(lease);
  }
});

router.get("/description-expansion/status", requireAdminAuth, async (_req, res, next) => {
  try {
    return void res.json(await getDescriptionExpansionStatusResponse(logger));
  } catch (err) {
    next(err);
  }
});

router.delete("/description-expansion", requireAdminAuth, async (_req, res, next) => {
  try {
    if (!descriptionExpansionJob.running) {
      const [active] = await db.select().from(descriptionExpansionJobTable)
        .where(inArray(descriptionExpansionJobTable.status, DESCRIPTION_EXPANSION_ACTIVE_STATUSES))
        .orderBy(desc(descriptionExpansionJobTable.id)).limit(1);
      if (!active) return void res.status(409).json({ error: "No database description expansion is currently running" });
      await db.update(descriptionExpansionJobTable).set({ status: "stopping" })
        .where(and(eq(descriptionExpansionJobTable.id, active.id), eq(descriptionExpansionJobTable.status, "running")));
      const [updated] = await db.select().from(descriptionExpansionJobTable)
        .where(eq(descriptionExpansionJobTable.id, active.id));
      return void res.json({ job: persistedDescriptionExpansionToResponse(updated!, await countMissingExpandedDescriptions()) });
    }

    descriptionExpansionJob.stopRequested = true;
    descriptionExpansionJob.status = "stopping";
    if (descriptionExpansionDbJobId === null || descriptionExpansionOwnerId === null) {
      return void res.status(409).json({ error: "Description expansion job ownership was lost" });
    }
    await persistDescriptionExpansionState(
      descriptionExpansionDbJobId,
      descriptionExpansionOwnerId,
      logger,
    );
    return void res.json({
      job: descriptionExpansionStateToResponse(
        descriptionExpansionJob,
        await countMissingExpandedDescriptions(),
      ),
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /inventory/expand-descriptions ──────────────────────────────────────
// SSE stream: calls OpenAI once per part and streams results.
// Does NOT write to the DB — the client saves each result individually via
// PATCH /:id/expanded-description once the admin approves the expansion.
router.post("/expand-descriptions", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  const requestController = new AbortController();
  const cancelOnDisconnect = () => requestController.abort();
  res.once("close", cancelOnDisconnect);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const send = (obj: Record<string, unknown>) => {
    if (requestController.signal.aborted || res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };

  try {
    const BATCH_SIZE = 50;

    const itemsToExpand = await db
      .select({
        id: inventoryTable.id,
        vendor: inventoryTable.vendor,
        catalog: inventoryTable.catalog,
        description: inventoryTable.description,
      })
      .from(inventoryTable)
      .where(sql`${inventoryTable.expandedDescription} IS NULL`)
      .limit(BATCH_SIZE);

    if (!itemsToExpand.length) {
      send({ model: getEnrichModel(), done: true, processed: 0, total: 0, remaining: 0 });
      res.end();
      return;
    }

    const total = itemsToExpand.length;
    let processed = 0;

    send({ model: getEnrichModel(), total });

    const useOpenAiFallback = req.headers["x-use-openai-fallback"] === "true";

    for (const item of itemsToExpand) {
      if (requestController.signal.aborted) return;
      try {
        const rawText = (
          useOpenAiFallback
            ? (await callOpenAIFallbackWithBoundary("enrich", (client, model, signal) =>
                client.chat.completions.create({
                  model,
                  max_completion_tokens: 512,
                  messages: [
                    { role: "system", content: enrichSystemPrompt },
                    { role: "user", content: `Vendor: ${item.vendor}\nCatalog: ${item.catalog}\nOriginal description: ${item.description}\n\nExpand this description:` },
                  ],
                }, { signal }),
                { signal: requestController.signal },
              )).choices[0]?.message?.content?.trim() ?? ""
            : await callPoeBotWithChain(
                "enrich",
                enrichSystemPrompt,
                `Vendor: ${item.vendor}\nCatalog: ${item.catalog}\nOriginal description: ${item.description}\n\nExpand this description:`,
                { signal: requestController.signal },
              )
        );

        const { expandedDescription, confidence } = parseEnrichmentResponse(rawText);
        if (requestController.signal.aborted) return;

        let autoSaved = false;
        if (confidence != null && confidence > 70) {
          try {
            // Guard: only write if expandedDescription is still NULL in the DB.
            // This prevents a second batch run from silently overwriting a
            // description that an admin has already hand-edited and saved.
            const result = await db
              .update(inventoryTable)
              .set({ expandedDescription, updatedAt: new Date() })
              .where(
                and(
                  eq(inventoryTable.id, item.id),
                  sql`${inventoryTable.expandedDescription} IS NULL`,
                ),
              )
              .returning({ id: inventoryTable.id });
            if (result.length > 0) {
              invalidateReferenceAnswerCache().catch(() => {});
              autoSaved = true;
            }
            // If result is empty the row already had a description — autoSaved
            // stays false so the SSE event signals the admin to review manually.
          } catch (dbErr) {
            reqLogger.warn(
              { ...boundedErrorDiagnostic(dbErr), id: item.id },
              "[expand-descriptions] auto-save failed",
            );
          }
        }

        processed++;
        send({
          id: item.id,
          partNumber: item.catalog,
          originalDescription: item.description,
          expandedDescription,
          confidence,
          autoSaved,
          progress: processed,
          total,
        });
      } catch (aiErr) {
        if (aiErr instanceof PoeBotChainExhaustedError) {
          send({ status: "poe_chain_exhausted" });
          res.end();
          return;
        }
        if (requestController.signal.aborted) return;
        reqLogger.warn(boundedErrorDiagnostic(aiErr), "[expand-descriptions] item failed");
        processed++;
        send({
          id: item.id,
          partNumber: item.catalog,
          originalDescription: item.description,
          expandedDescription: null,
          error: safeEnrichmentErrorMessage(aiErr),
          progress: processed,
          total,
        });
      }
    }

    const [remainingRow] = await db
      .select({ remaining: sql<number>`count(*)::int` })
      .from(inventoryTable)
      .where(sql`${inventoryTable.expandedDescription} IS NULL`);
    const remaining = remainingRow!.remaining;

    send({ done: true, processed, total, remaining });
    res.end();
  } catch (err) {
    if (requestController.signal.aborted) return;
    reqLogger.error(boundedErrorDiagnostic(err), "[expand-descriptions] failed");
    send({ error: "Description expansion failed" });
    res.end();
  } finally {
    res.removeListener("close", cancelOnDisconnect);
  }
});

// ── POST /inventory/:id/expand-description ────────────────────────────────────
// Single-item expand: calls AI for one part and returns JSON (not SSE).
// Used by the client to retry an item that failed during the batch SSE stream.
router.post("/:id/expand-description", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) {
      return void res.status(400).json({ error: "Invalid item id" });
    }

    const [item] = await db
      .select({
        id: inventoryTable.id,
        vendor: inventoryTable.vendor,
        catalog: inventoryTable.catalog,
        description: inventoryTable.description,
      })
      .from(inventoryTable)
      .where(eq(inventoryTable.id, id));

    if (!item) {
      return void res.status(404).json({ error: "Item not found" });
    }

    const useOpenAiFallback = req.headers["x-use-openai-fallback"] === "true";
    const userPrompt = `Vendor: ${item.vendor}\nCatalog: ${item.catalog}\nOriginal description: ${item.description}\n\nExpand this description:`;

    const requestController = new AbortController();
    const cancelOnDisconnect = () => requestController.abort();
    res.once("close", cancelOnDisconnect);
    let rawText: string;
    try {
      rawText = (
        useOpenAiFallback
          ? (await callOpenAIFallbackWithBoundary("enrich", (client, model, signal) =>
              client.chat.completions.create({
                model,
                max_completion_tokens: 512,
                messages: [
                  { role: "system", content: enrichSystemPrompt },
                  { role: "user", content: userPrompt },
                ],
              }, { signal }),
              { signal: requestController.signal },
            )).choices[0]?.message?.content?.trim() ?? ""
          : await callPoeBotWithChain("enrich", enrichSystemPrompt, userPrompt, {
              signal: requestController.signal,
            })
      );
    } finally {
      res.removeListener("close", cancelOnDisconnect);
    }

    const { expandedDescription, confidence } = parseEnrichmentResponse(rawText);

    res.json({
      id: item.id,
      partNumber: item.catalog,
      originalDescription: item.description,
      expandedDescription,
      confidence,
      model: getEnrichModel(),
    });
  } catch (err) {
    if (err instanceof PoeBotChainExhaustedError) {
      return void res.status(503).json({ error: "poe_chain_exhausted" });
    }
    reqLogger.error(boundedErrorDiagnostic(err), "[expand-description single] failed");
    res.status(500).json({ error: "Description expansion failed" });
  }
});

// ── PATCH /inventory/:id/expanded-description ─────────────────────────────────
router.patch("/:id/expanded-description", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) {
      return void res.status(400).json({ error: "Invalid item id" });
    }

    const parsed = PatchExpandedDescriptionBody.safeParse(req.body);
    if (!parsed.success) {
      return void res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request body" });
    }
    const { expandedDescription } = parsed.data;

    const [updated] = await db
      .update(inventoryTable)
      .set({ expandedDescription: expandedDescription ?? null, updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning({ id: inventoryTable.id });

    if (!updated) {
      return void res.status(404).json({ error: "Item not found" });
    }

    invalidateReferenceAnswerCache().catch(() => {});
    res.json({ success: true });
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[expanded-description PATCH] failed",
    );
    res.status(500).json({ error: "Failed to update expanded description" });
  }
});

// ── POST /inventory/bulk-enrich ───────────────────────────────────────────────
router.post("/bulk-enrich", requireAdminAuth, (req, res, next) => {
  try {
    if (bulkEnrichJob.running) {
      return void res.status(409).json({ error: "Bulk enrichment already running", job: bulkEnrichJob });
    }

    const force = req.body?.force === true;

    bulkEnrichJob.running = true;
    bulkEnrichJob.status = "running";
    bulkEnrichJob.stopRequested = false;
    bulkEnrichJob.force = force;
    bulkEnrichJob.startedAt = new Date();
    bulkEnrichJob.processed = 0;
    bulkEnrichJob.errors = 0;
    bulkEnrichJob.total = null;
    bulkEnrichJob.finishedAt = null;
    bulkEnrichJob.lastError = null;
    bulkEnrichJob.model = null;
    const reqLogger = getLogger(res);
    runBulkEnrich(force, reqLogger).catch((err) => {
      bulkEnrichJob.running = false;
      bulkEnrichJob.status = "failed";
      bulkEnrichJob.finishedAt = new Date();
      bulkEnrichJob.lastError = boundedErrorStatus(err);
      bulkEnrichJob.stopRequested = false;
      reqLogger.error(boundedErrorDiagnostic(err), "[bulk-enrich] Fatal error");
    });

    const message = force ? "Force re-enrichment started (all items)" : "Bulk enrichment started";
    res.status(202).json({ message, job: bulkEnrichJob });
  } catch (err) {
    next(err);
  }
});

// ── GET /inventory/bulk-enrich/status ─────────────────────────────────────────
router.get("/bulk-enrich/status", requireAdminAuth, async (_req, res) => {
  if (bulkEnrichJob.startedAt !== null) {
    return void res.json(bulkEnrichJob);
  }

  try {
    await reconcileBulkEnrichJobs();
    const [lastRow] = await db
      .select()
      .from(bulkEnrichJobTable)
      .where(inArray(bulkEnrichJobTable.status, ["completed", "cancelled", "failed"]))
      .orderBy(desc(bulkEnrichJobTable.id))
      .limit(1);

    if (!lastRow) {
      return void res.json(bulkEnrichJob);
    }

    return void res.json({
      status: lastRow.status,
      running: false,
      stopRequested: false,
      force: lastRow.force,
      startedAt: lastRow.startedAt,
      processed: lastRow.processed,
      errors: lastRow.errors,
      total: lastRow.total,
      finishedAt: lastRow.finishedAt,
      lastError: boundedStoredErrorStatus(lastRow.errorMessage),
      model: lastRow.model,
    });
  } catch (err) {
    logger.warn(
      boundedErrorDiagnostic(err),
      "[bulk-enrich] Failed to read DB status; returning in-memory state",
    );
    return void res.json(bulkEnrichJob);
  }
});

// ── DELETE /inventory/bulk-enrich ─────────────────────────────────────────────
router.delete("/bulk-enrich", requireAdminAuth, (_req, res) => {
  if (!bulkEnrichJob.running) {
    return void res.status(409).json({ error: "No bulk enrichment job is currently running" });
  }
  bulkEnrichJob.stopRequested = true;
  bulkEnrichJob.status = "stopping";
  res.json({ message: "Stop requested – job will halt after the current batch completes", job: bulkEnrichJob });
});

// ── Measurement-enrich job state ──────────────────────────────────────────────
interface MeasureEnrichJob {
  running: boolean;
  startedAt: Date | null;
  processed: number;
  updated: number;
  total: number | null;
  finishedAt: Date | null;
  lastError: string | null;
  dbJobId: number | null;
}

const measureEnrichJob: MeasureEnrichJob = {
  running: false,
  startedAt: null,
  processed: 0,
  updated: 0,
  total: null,
  finishedAt: null,
  lastError: null,
  dbJobId: null,
};

const MEASURE_ENRICH_BATCH = 200;
const MEASURE_ENRICH_DELAY_MS = 50;

/**
 * Idempotent batch job: iterate every inventory item, run expandMeasurements
 * against catalog + description, and APPEND any new converted terms to the
 * item's aiKeywords array.  Items that already contain all the generated terms
 * are skipped so the job can be re-run safely without overwriting data.
 */
async function runMeasureEnrich(log: typeof logger = logger): Promise<void> {
  // Persist job start to DB so failure state survives a server restart.
  try {
    const [dbRow] = await db
      .insert(measureEnrichJobTable)
      .values({ status: "running", startedAt: new Date() })
      .returning({ id: measureEnrichJobTable.id });
    measureEnrichJob.dbJobId = dbRow?.id ?? null;
  } catch (dbErr) {
    log.warn(
      boundedErrorDiagnostic(dbErr),
      "[measure-enrich] Failed to create DB job row; state will be in-memory only",
    );
  }

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(inventoryTable);

  measureEnrichJob.total = countRow?.total ?? 0;
  log.info({ total: measureEnrichJob.total }, "[measure-enrich] Starting");

  let lastId = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const batch = await db
      .select({
        id:          inventoryTable.id,
        catalog:     inventoryTable.catalog,
        description: inventoryTable.description,
        aiKeywords:  inventoryTable.aiKeywords,
      })
      .from(inventoryTable)
      .where(sql`${inventoryTable.id} > ${lastId}`)
      .orderBy(inventoryTable.id)
      .limit(MEASURE_ENRICH_BATCH);

    if (batch.length === 0) break;

    for (const item of batch) {
      const text = `${item.catalog} ${item.description}`;
      const generated = expandMeasurements(text);

      if (generated.length > 0) {
        const existing = new Set(item.aiKeywords ?? []);
        const toAdd = generated.filter(t => !existing.has(t));

        if (toAdd.length > 0) {
          const merged = [...(item.aiKeywords ?? []), ...toAdd];
          try {
            await db
              .update(inventoryTable)
              .set({ aiKeywords: merged, updatedAt: new Date() })
              .where(eq(inventoryTable.id, item.id));
            measureEnrichJob.updated++;
          } catch (err) {
            measureEnrichJob.lastError = boundedErrorStatus(err);
            log.error(
              { ...boundedErrorDiagnostic(err), id: item.id },
              "[measure-enrich] Error updating item",
            );
          }
        }
      }

      measureEnrichJob.processed++;
    }

    lastId = batch[batch.length - 1]!.id;
    await new Promise(r => setTimeout(r, MEASURE_ENRICH_DELAY_MS));
  }

  measureEnrichJob.running = false;
  measureEnrichJob.finishedAt = new Date();
  log.info({ processed: measureEnrichJob.processed, updated: measureEnrichJob.updated }, "[measure-enrich] Done");
  if (measureEnrichJob.dbJobId !== null) {
    db.update(measureEnrichJobTable)
      .set({ status: "done", finishedAt: new Date(), processed: measureEnrichJob.processed, updated: measureEnrichJob.updated })
      .where(eq(measureEnrichJobTable.id, measureEnrichJob.dbJobId))
      .catch(err =>
        log.warn(
          boundedErrorDiagnostic(err),
          "[measure-enrich] Failed to update DB job row on success",
        ),
      );
  }
  if (measureEnrichJob.updated > 0) {
    invalidateReferenceAnswerCache().catch(() => {});
  }
}

// ── POST /inventory/enrich-measurements ───────────────────────────────────────
router.post("/enrich-measurements", requireAdminAuth, (_req, res, next) => {
  try {
    if (measureEnrichJob.running) {
      return void res.status(409).json({
        error: "Measurement enrichment already running",
        job: measureEnrichJob,
      });
    }

    measureEnrichJob.running    = true;
    measureEnrichJob.startedAt  = new Date();
    measureEnrichJob.processed  = 0;
    measureEnrichJob.updated    = 0;
    measureEnrichJob.total      = null;
    measureEnrichJob.finishedAt = null;
    measureEnrichJob.lastError  = null;
    measureEnrichJob.dbJobId    = null;

    const reqLogger = getLogger(res);
    runMeasureEnrich(reqLogger).catch(err => {
      measureEnrichJob.running    = false;
      measureEnrichJob.finishedAt = new Date();
      const errorStatus = boundedErrorStatus(err);
      measureEnrichJob.lastError  = errorStatus;
      reqLogger.error(
        {
          ...boundedErrorDiagnostic(err),
          processed: measureEnrichJob.processed,
          updated: measureEnrichJob.updated,
        },
        "[measure-enrich] Fatal error",
      );
      if (measureEnrichJob.dbJobId !== null) {
        db.update(measureEnrichJobTable)
          .set({
            status: "failed",
            finishedAt: new Date(),
            errorMessage: errorStatus,
            processed: measureEnrichJob.processed,
            updated: measureEnrichJob.updated,
          })
          .where(eq(measureEnrichJobTable.id, measureEnrichJob.dbJobId))
          .catch(dbErr =>
            reqLogger.warn(
              boundedErrorDiagnostic(dbErr),
              "[measure-enrich] Failed to persist failure to DB",
            ),
          );
      }
    });

    res.status(202).json({ message: "Measurement enrichment started", job: measureEnrichJob });
  } catch (err) {
    next(err);
  }
});

// ── GET /inventory/enrich-measurements/status ─────────────────────────────────
// If the server has restarted since the last job ran, in-memory state is blank
// (startedAt === null).  In that case fall back to the most-recently persisted
// DB row so admins still see the correct outcome (including fatal errors).
router.get("/enrich-measurements/status", requireAdminAuth, async (_req, res) => {
  try {
    if (measureEnrichJob.startedAt !== null) {
      return void res.json(measureEnrichJob);
    }

    const [lastRow] = await db
      .select()
      .from(measureEnrichJobTable)
      .orderBy(desc(measureEnrichJobTable.id))
      .limit(1);

    if (!lastRow) {
      return void res.json(measureEnrichJob);
    }

    return void res.json({
      running: false,
      startedAt: lastRow.startedAt,
      processed: lastRow.processed,
      updated: lastRow.updated,
      total: null,
      finishedAt: lastRow.finishedAt ?? null,
      lastError: boundedStoredErrorStatus(lastRow.errorMessage),
      dbJobId: lastRow.id,
    });
  } catch (err) {
    logger.warn(
      boundedErrorDiagnostic(err),
      "[measure-enrich] Failed to read DB status; returning in-memory state",
    );
    return void res.json(measureEnrichJob);
  }
});

// ── GET /inventory/barcode/{code} ────────────────────────────────────────────
// OpenAPI spec declares this as /inventory/barcode/{code}. A regex route is
// used instead of a path-to-regexp string pattern so that barcodes containing
// forward slashes (encoded as %2F by the client) are captured in a single
// group without triggering path-to-regexp v8's named-parameter restrictions.
// The handler reads the raw path because Express decodes regex captures.
// Returns the first item whose barcodes array contains the code (case-sensitive).
// Express decodes regex captures before invoking the handler, so malformed
// escapes must be rejected in a path-independent middleware first.
router.use((req, res, next) => {
  if (req.method !== "GET" || !req.path.startsWith("/barcode/")) return next();
  try {
    decodeURIComponent(req.path.slice("/barcode/".length));
  } catch (err) {
    if (err instanceof URIError) {
      return void res.status(400).json({ error: "Invalid barcode encoding; check percent-encoded characters" });
    }
    return next(err);
  }
  next();
});
router.get(/^\/barcode\/(.+)$/, async (req, res) => {
  const reqLogger = getLogger(res);
  const code = decodeURIComponent(req.path.slice("/barcode/".length)).trim();
  if (!code) return void res.status(400).json({ error: "code is required" });
  try {
    const [item] = await db
      .select()
      .from(inventoryTable)
      .where(sql`${inventoryTable.barcodes} @> ARRAY[${code}]::text[]`)
      .limit(1);

    if (!item) return void res.status(404).json({ error: "No item found for that barcode" });
    res.json(toValidatedClientInventoryItem(item, {
      responseFamily: "barcode",
      rowRole: "primary",
    }));
  } catch (err) {
    if (err instanceof InventoryResponseSchemaError) {
      logInventoryResponseSchemaFailure(reqLogger, err.diagnostic);
    } else {
      reqLogger.error(
        { event: "inventory_barcode_lookup_failed", errorCategory: "barcode_lookup_failed" },
        "[inventory/barcode-lookup] Barcode lookup failed",
      );
    }
    res.status(500).json({ error: "Barcode lookup failed" });
  }
});

// ── PATCH /inventory/:id/barcodes ─────────────────────────────────────────────
// Admin-only: replace the barcodes array on a single part.
router.patch("/:id/barcodes", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });
    const { barcodes } = req.body as { barcodes: unknown };

    if (!Array.isArray(barcodes) || !barcodes.every((b) => typeof b === "string")) {
      return void res.status(400).json({ error: "barcodes must be an array of strings" });
    }

    const seen = new Set<string>();
    const normalised: Array<string> = [];
    for (const raw of barcodes as Array<string>) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (seen.has(trimmed)) continue;
      seen.add(trimmed);
      normalised.push(trimmed);
    }

    const [updated] = await db
      .update(inventoryTable)
      .set({ barcodes: normalised, updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    res.json(UpdateItemBarcodesResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/barcodes] Failed to update barcodes",
    );
    res.status(500).json({ error: "Failed to update barcodes" });
  }
});

// ── PATCH /inventory/:id/bins ─────────────────────────────────────────────────
// Admin-only: replace the bin-locations array on a single part. Lets warehouse
// staff fix bins in place without re-uploading the whole spreadsheet (Task #454).
router.patch("/:id/bins", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });
    const { binLocations } = req.body as { binLocations: unknown };

    if (!Array.isArray(binLocations) || !binLocations.every((b) => typeof b === "string")) {
      return void res.status(400).json({ error: "binLocations must be an array of strings" });
    }

    const BINS_MAX_COUNT = 50;
    const BINS_MAX_STRING_LENGTH = 200;
    if (binLocations.length > BINS_MAX_COUNT) {
      return void res.status(400).json({
        error: `binLocations must have at most ${BINS_MAX_COUNT} entries (got ${binLocations.length})`,
      });
    }
    for (const bin of binLocations as Array<string>) {
      if (bin.trim().length > BINS_MAX_STRING_LENGTH) {
        return void res.status(400).json({
          error: `each bin location must be ${BINS_MAX_STRING_LENGTH} characters or fewer`,
        });
      }
    }

    // Normalise: trim, drop empties, de-duplicate (case-insensitive). Preserves
    // the user-typed casing of the first occurrence so display stays predictable.
    const seen = new Set<string>();
    const normalised: Array<string> = [];
    for (const raw of binLocations as Array<string>) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      normalised.push(trimmed);
    }

    const [updated] = await db
      .update(inventoryTable)
      .set({ binLocations: normalised, updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    res.json(UpdateItemBinsResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[inventory/bins] Failed to update bins");
    res.status(500).json({ error: "Failed to update bins" });
  }
});

// ── PATCH /inventory/:id/order ────────────────────────────────────────────────
// Admin-only replacement of the two purchasing fields. Both values are
// required, deliberately strict integers, and may not be negative.
router.patch("/:id/order", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) {
      return void res.status(400).json({ error: "Invalid item id" });
    }
    const parsed = UpdateItemOrderBody.safeParse(req.body);
    if (!parsed.success) {
      return void res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid order values" });
    }
    if (
      !Number.isSafeInteger(parsed.data.orderPurchase) ||
      !Number.isSafeInteger(parsed.data.orderQuantity)
    ) {
      return void res.status(400).json({ error: "Order values must be non-negative integers" });
    }
    const [updated] = await db.update(inventoryTable)
      .set({ orderPurchase: parsed.data.orderPurchase, orderQuantity: parsed.data.orderQuantity, updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();
    if (!updated) return void res.status(404).json({ error: "Item not found" });
    res.json(UpdateItemOrderResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/order] Failed to update order fields",
    );
    res.status(500).json({ error: "Failed to update order fields" });
  }
});

// ── PATCH /inventory/:id/size ──────────────────────────────────────────────────
// Admin-only: set or clear the human-readable size label on a single part
// (e.g. '1/2"', '3/4"', '4" x 2"'). Max 100 chars. Pass null to clear.
router.patch("/:id/size", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });
    const { size } = req.body as { size?: unknown };

    if (size !== null && typeof size !== "string") {
      return void res.status(400).json({ error: "size must be a string or null" });
    }
    if (typeof size === "string" && size.length > 100) {
      return void res.status(400).json({ error: "size must be 100 characters or fewer" });
    }

    const [updated] = await db
      .update(inventoryTable)
      .set({ size: size === null ? null : size.trim() || null, updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    res.json(UpdateItemSizeResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[inventory/size] Failed to update size");
    res.status(500).json({ error: "Failed to update size" });
  }
});

// ── PATCH /inventory/:id/description ─────────────────────────────────────────
// Admin-only: update the free-text description on a single part. Lets admins
// enrich a part's description after quick-add without re-uploading the sheet.
router.patch("/:id/description", requireApprovedAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });
    const { description } = req.body as { description?: unknown };

    if (typeof description !== "string") {
      return void res.status(400).json({ error: "description must be a string" });
    }
    if (description.trim().length > 500) {
      return void res.status(400).json({ error: "description must be 500 characters or fewer" });
    }

    const [updated] = await db
      .update(inventoryTable)
      .set({ description: description.trim(), updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    invalidateReferenceAnswerCache().catch(() => {});
    res.json(UpdateItemDescriptionResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/description] Failed to update description",
    );
    res.status(500).json({ error: "Failed to update description" });
  }
});

// ── PATCH /inventory/:id/enrich ───────────────────────────────────────────────
// Admin-only: force re-enrich a single part with fresh AI keywords.
// Overwrites ai_keywords and enriched_at regardless of existing values so
// admins can refresh one item after editing its description without running a
// full catalog pass.
router.patch("/:id/enrich", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });

    const [item] = await db
      .select()
      .from(inventoryTable)
      .where(eq(inventoryTable.id, id))
      .limit(1);

    if (!item) return void res.status(404).json({ error: "Item not found" });

    const aiKeywords = await generateKeywords({
      vendor: item.vendor ?? "",
      catalog: item.catalog ?? "",
      description: item.description ?? null,
    });
    const keywords = mergeWithPinned(aiKeywords, item.pinnedKeywords ?? []);

    const [updated] = await db
      .update(inventoryTable)
      .set({ aiKeywords: keywords, enrichedAt: new Date(), updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    invalidateReferenceAnswerCache().catch(() => {});
    res.json(ReenrichItemResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[inventory/enrich] Failed to enrich item");
    res.status(500).json({ error: "Failed to enrich item" });
  }
});

// ── PATCH /inventory/:id/keywords ─────────────────────────────────────────────
router.patch("/:id/keywords", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });
    const { keywords } = req.body as { keywords: Array<string> };

    if (!Array.isArray(keywords)) {
      return void res.status(400).json({ error: "keywords must be an array" });
    }

    const KEYWORDS_MAX_COUNT = 200;
    const KEYWORDS_MAX_STRING_LENGTH = 100;
    if (keywords.length > KEYWORDS_MAX_COUNT) {
      return void res.status(400).json({
        error: `keywords must have at most ${KEYWORDS_MAX_COUNT} elements (got ${keywords.length})`,
      });
    }
    const normalizedKeywords: Array<string> = [];
    for (const kw of keywords) {
      if (typeof kw !== "string") {
        return void res.status(400).json({ error: "each keyword must be a string" });
      }
      const trimmed = kw.trim();
      if (trimmed.length > KEYWORDS_MAX_STRING_LENGTH) {
        return void res.status(400).json({
          error: `each keyword must be ${KEYWORDS_MAX_STRING_LENGTH} characters or fewer`,
        });
      }
      if (trimmed) normalizedKeywords.push(trimmed);
    }

    const [updated] = await db
      .update(inventoryTable)
      .set({ aiKeywords: normalizedKeywords, pinnedKeywords: normalizedKeywords, updatedAt: new Date() })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    invalidateReferenceAnswerCache().catch(() => {});
    res.json(UpdateItemKeywordsResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/keywords] Failed to update keywords",
    );
    res.status(500).json({ error: "Failed to update keywords" });
  }
});

// ── GET /inventory/:id/photo ──────────────────────────────────────────────────
// Private image delivery. The database stores an object reference, while the
// client receives this route instead of a durable /objects URL. Authentication
// is explicit here as defense in depth for tests and alternate router mounts.
router.get("/:id/photo", requireAppAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  const id = Number(req.params["id"]);
  const slot = parsePhotoSlot(req.query["slot"], false, true);
  const variant =
    req.query["variant"] === "thumbnail"
      ? "thumbnail"
      : req.query["variant"] === "full"
        ? "full"
        : null;

  if (!Number.isSafeInteger(id) || id <= 0 || slot === null || variant === null) {
    res.status(400).json({ error: "Invalid photo reference" });
    return;
  }

  try {
    const [item] = await db
      .select({
        id: inventoryTable.id,
        imageUrl: inventoryTable.imageUrl,
        thumbnailUrl: inventoryTable.thumbnailUrl,
        imageUrl2: inventoryTable.imageUrl2,
        thumbnailUrl2: inventoryTable.thumbnailUrl2,
        imageUrl3: inventoryTable.imageUrl3,
        thumbnailUrl3: inventoryTable.thumbnailUrl3,
        imageUrl4: inventoryTable.imageUrl4,
        thumbnailUrl4: inventoryTable.thumbnailUrl4,
        imageUrl5: inventoryTable.imageUrl5,
        thumbnailUrl5: inventoryTable.thumbnailUrl5,
      })
      .from(inventoryTable)
      .where(eq(inventoryTable.id, id))
      .limit(1);

    if (!item) {
      res.status(404).json({ error: "Photo not found" });
      return;
    }

    const fields = PHOTO_SLOT_FIELDS[slot];
    const objectPath = item[variant === "thumbnail" ? fields.thumbnail : fields.image];
    if (!objectPath || !isPrivateObjectPath(objectPath)) {
      // Do not disclose whether a legacy/public reference exists.
      res.status(404).json({ error: "Photo not found" });
      return;
    }

    const content = await readPrivateObject(objectPath);
    res.set({
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": objectPath.toLowerCase().endsWith(".jpg")
        ? "image/jpeg"
        : "image/png",
    });
    res.status(200).send(content);
  } catch (err) {
    reqLogger.error(
      { ...boundedErrorDiagnostic(err), id, slot, variant },
      "[inventory/photo] Private image read failed",
    );
    res.status(404).json({ error: "Photo not found" });
  }
});

// ── PATCH /inventory/:id/photo ────────────────────────────────────────────────
// Accept a base64-encoded image from the mobile client, upload it to GCS via
// the existing object storage helper, and persist the resulting URL on the item.
// Used by the ShelfCatalogEntry rapid-entry flow.
router.patch("/:id/photo", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  const uploadedPaths: Array<string> = [];
  let photoCommitted = false;
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });

    const { imageBase64, mimeType: _mimeType, remove } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      remove?: boolean;
      slot?: unknown;
    };
    const slot = parsePhotoSlot((req.body as { slot?: unknown }).slot, true);
    if (slot === null) {
      return void res.status(400).json({ error: "Photo slot must be an integer from 1 to 5" });
    }
    const fields = PHOTO_SLOT_FIELDS[slot];

    if (remove === true) {
      const [before] = await db
        .select()
        .from(inventoryTable)
        .where(eq(inventoryTable.id, id))
        .limit(1);
      const patch = {
        [fields.image]: null,
        [fields.thumbnail]: null,
        updatedAt: new Date(),
      };
      const [updated] = await db
        .update(inventoryTable)
        .set(patch)
        .where(eq(inventoryTable.id, id))
        .returning();
      if (!updated) return void res.status(404).json({ error: "Item not found" });
      if (before) {
        await cleanupInventoryPhotoSlot(before, slot, reqLogger);
      }
      invalidateReferenceAnswerCache().catch(() => {});
      const parsedRemove = UploadItemPhotoResponse.parse(updated);
      return void res.json(UploadItemPhotoResponse.parse(toClientPhotoUrls(id, parsedRemove)));
    }

    if (!imageBase64?.trim()) {
      return void res.status(400).json({ error: "imageBase64 is required" });
    }

    const PHOTO_SIZE_LIMIT = 10 * 1024 * 1024; // 10 MB decoded
    const estimatedBytes = estimateImageBytes(imageBase64);
    if (estimatedBytes > PHOTO_SIZE_LIMIT) {
      const mb = (estimatedBytes / (1024 * 1024)).toFixed(1);
      return void res.status(413).json({
        error: `Image too large (${mb} MB) — please reduce the photo size and try again (limit is 10 MB).`,
      });
    }

    const rawBuffer = Buffer.from(imageBase64, "base64");
    const { fullBuffer, thumbnailBuffer } = await resizeImages(rawBuffer);

    const [uploadedUrl, uploadedThumbUrl] =
      await uploadInventoryPhotoPair(fullBuffer, thumbnailBuffer, uploadedPaths);

    const [before] = await db
      .select()
      .from(inventoryTable)
      .where(eq(inventoryTable.id, id))
      .limit(1);
    // The update below is the authoritative existence check.

    const patch = {
      [fields.image]: uploadedUrl,
      [fields.thumbnail]: uploadedThumbUrl,
      updatedAt: new Date(),
    };

    const [updated] = await db
      .update(inventoryTable)
      .set(patch)
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) {
      await cleanupUploadedPaths(uploadedPaths);
      return void res.status(404).json({ error: "Item not found" });
    }
    photoCommitted = true;
    if (before) {
      await cleanupInventoryPhotoSlot(before, slot, reqLogger);
    }
    invalidateReferenceAnswerCache().catch(() => {});
    const parsed = UploadItemPhotoResponse.parse(updated);
    res.json(UploadItemPhotoResponse.parse(toClientPhotoUrls(id, parsed)));
  } catch (err) {
    if (!photoCommitted && uploadedPaths.length) {
      try {
        await cleanupUploadedPaths(uploadedPaths);
      } catch (cleanupErr) {
        reqLogger.error(boundedErrorDiagnostic(cleanupErr), "[inventory/photo] Uploaded image cleanup failed");
      }
    }
    const id = req.params["id"] ?? "unknown";
    reqLogger.error(
      { ...boundedErrorDiagnostic(err), id },
      "[inventory/photo] Photo upload failed",
    );
    res.status(500).json({ error: "Failed to upload photo — please try again later." });
  }
});

// ── PATCH /inventory/:id/dimensions ──────────────────────────────────────────
// Admin-only: save physical dimensions (length, width, height, diameter) in mm.
// Only fields present in the body are updated (partial merge); omitted fields
// are preserved from the existing value.  Pass null to clear a specific field.
router.patch("/:id/dimensions", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });

    const { length, width, height, diameter } = req.body as {
      length?: number | null;
      width?: number | null;
      height?: number | null;
      diameter?: number | null;
    };

    const isValidMm = (v: unknown) =>
      v == null || (typeof v === "number" && isFinite(v) && v >= 0 && v <= 100_000);

    if (!isValidMm(length) || !isValidMm(width) || !isValidMm(height) || !isValidMm(diameter)) {
      return void res.status(400).json({ error: "All dimension values must be non-negative numbers in mm (or null)" });
    }

    // Build only the fields that were explicitly provided so we can merge
    // them into the existing jsonb without dropping unrelated fields.
    const patch: Record<string, number | null> = {};
    if (length !== undefined) patch.length = length;
    if (width !== undefined) patch.width = width;
    if (height !== undefined) patch.height = height;
    if (diameter !== undefined) patch.diameter = diameter;

    // Use PostgreSQL jsonb || merge operator: existing fields not in patch are preserved.
    const [updated] = await db
      .update(inventoryTable)
      .set({
        dimensions: sql`COALESCE(${inventoryTable.dimensions}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
        updatedAt: new Date(),
      })
      .where(eq(inventoryTable.id, id))
      .returning();

    if (!updated) return void res.status(404).json({ error: "Item not found" });
    res.json(UpdateItemDimensionsResponse.parse(toClientInventoryItem(updated)));
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/dimensions] Failed to update dimensions",
    );
    res.status(500).json({ error: "Failed to update dimensions" });
  }
});

// ── Rate limiter for the open estimate-dimensions/search endpoint ──────────────
// Dual-bucket strategy:
//
//   • Per-device bucket  (key = "device:<X-Device-ID>"):
//       Applied when the client supplies a valid X-Device-ID header.
//       Gives each install its own independent ESTIMATE_SEARCH_RATE_LIMIT
//       quota so that multiple devices behind the same NAT / corporate Wi-Fi
//       do not share a single pool.
//
//   • Per-IP bucket (key = "ip:<remoteIP>"):
//       Always applied.  Acts as an anti-abuse ceiling so that a bad actor
//       who rotates fake X-Device-ID values on every request cannot bypass
//       the limiter — their IP bucket fills up regardless.
//       When X-Device-ID is supplied, a higher ceiling
//       (ESTIMATE_SEARCH_IP_CEILING) is used so that a handful of legitimate
//       devices behind NAT can coexist comfortably.
//       When the header is absent the standard limit applies (original behaviour).
//
// Both buckets must pass for the request to proceed; either one over its
// limit yields a 429 with the same response shape as before.
//
// All three values are configurable via environment variables so operators can
// tune them without a code change or redeploy:
//   ESTIMATE_SEARCH_RATE_LIMIT  — max requests per window per device (default 10)
//   ESTIMATE_SEARCH_IP_CEILING  — max requests per window per IP when device IDs
//                                  are in use (default 50)
//   ESTIMATE_SEARCH_WINDOW_MS   — sliding window length in ms (default 60000)
function parsePositiveInt(raw: string | undefined, defaultValue: number, name: string): number {
  if (raw == null) return defaultValue;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    logger.warn(
      { envVar: name, rawValue: raw, default: defaultValue },
      `Invalid value for ${name} — must be a positive integer; using default`,
    );
    return defaultValue;
  }
  return parsed;
}

const ESTIMATE_SEARCH_RATE_LIMIT: number = parsePositiveInt(
  process.env["ESTIMATE_SEARCH_RATE_LIMIT"],
  10,
  "ESTIMATE_SEARCH_RATE_LIMIT",
);
const ESTIMATE_SEARCH_IP_CEILING: number = parsePositiveInt(
  process.env["ESTIMATE_SEARCH_IP_CEILING"],
  50,
  "ESTIMATE_SEARCH_IP_CEILING",
);
const ESTIMATE_SEARCH_WINDOW_MS: number = parsePositiveInt(
  process.env["ESTIMATE_SEARCH_WINDOW_MS"],
  60_000,
  "ESTIMATE_SEARCH_WINDOW_MS",
);

logger.info(
  {
    ESTIMATE_SEARCH_RATE_LIMIT,
    ESTIMATE_SEARCH_IP_CEILING,
    ESTIMATE_SEARCH_WINDOW_MS,
  },
  "estimate-dimensions/search rate limit config",
);

const estimateSearchHits = new Map<string, Array<number>>();

// Evict map entries whose most-recent hit is older than the window, preventing
// unbounded growth when callers are not seen again (runs every 5 minutes).
setInterval(() => {
  const cutoff = Date.now() - ESTIMATE_SEARCH_WINDOW_MS;
  for (const [key, hits] of estimateSearchHits) {
    if (hits.length === 0 || hits[hits.length - 1]! < cutoff) {
      estimateSearchHits.delete(key);
    }
  }
}, 5 * 60_000).unref();

function estimateSearchRateLimiter(
  req: import("express").Request,
  res: import("express").Response,
  next: import("express").NextFunction,
): void {
  // req.ip is resolved by Express using the trust-proxy setting configured in
  // app.ts (trust proxy = 1).  This correctly peels exactly one proxy hop from
  // X-Forwarded-For, so clients cannot spoof an arbitrary IP by injecting their
  // own X-Forwarded-For header.
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const ipKey = `ip:${ip}`;

  // Defensively parse the header — Express may expose it as string[] when the
  // same header is sent multiple times.  Ignore the value in that case.
  const rawDeviceId = req.headers["x-device-id"];
  const deviceId =
    typeof rawDeviceId === "string" ? rawDeviceId.trim() || undefined : undefined;

  const now = Date.now();
  const windowStart = now - ESTIMATE_SEARCH_WINDOW_MS;

  // ── Per-device check (only when header is present) ──────────────────────────
  if (deviceId !== undefined) {
    const deviceKey  = `device:${deviceId}`;
    const deviceHits = (estimateSearchHits.get(deviceKey) ?? []).filter(
      (t) => t > windowStart,
    );
    if (deviceHits.length >= ESTIMATE_SEARCH_RATE_LIMIT) {
      res.status(429).json({
        error: `Rate limit exceeded — maximum ${ESTIMATE_SEARCH_RATE_LIMIT} requests per minute for dimension estimation.`,
      });
      return;
    }
    // Commit the device hit now; IP hit is committed below only if IP passes.
    deviceHits.push(now);
    estimateSearchHits.set(deviceKey, deviceHits);
  }

  // ── Per-IP check (always enforced) ──────────────────────────────────────────
  // Use the higher ceiling when device IDs are in play so legitimate devices
  // on a shared IP aren't collectively squeezed by the standard per-device limit.
  const ipLimit = deviceId !== undefined
    ? ESTIMATE_SEARCH_IP_CEILING
    : ESTIMATE_SEARCH_RATE_LIMIT;

  const ipHits = (estimateSearchHits.get(ipKey) ?? []).filter(
    (t) => t > windowStart,
  );
  if (ipHits.length >= ipLimit) {
    res.status(429).json({
      error: `Rate limit exceeded — maximum ${ESTIMATE_SEARCH_RATE_LIMIT} requests per minute for dimension estimation.`,
    });
    return;
  }

  ipHits.push(now);
  estimateSearchHits.set(ipKey, ipHits);
  next();
}

// ── Shared dimension-estimation prompt and response parser ────────────────────
// Used by both the admin endpoint and the public search endpoint.  Single source
// of truth: update the prompt or extraction logic here and both paths benefit.

const DIMENSION_PROMPT_TEXT = `Look at this image of an electrical or mechanical part.
Estimate the part's physical dimensions in millimetres.
If you can see a common scale reference object in the frame, use its known dimensions to anchor your estimate. Reference sizes: US quarter ≈ 24.26 mm diameter; US dollar bill 156 × 66 mm; credit card 85.6 × 54 mm; standard 12-inch ruler 305 mm long.
Reply with ONLY a JSON object — no prose — in exactly this shape:
{"length":null,"width":null,"height":null,"diameter":null}
Use null for any value you cannot estimate with reasonable confidence.
"length" is the longest dimension; "width" and "height" are the other two;
"diameter" applies only to round/cylindrical parts.
All values must be positive numbers (mm) or null.`;

function buildDimMessages(imageBase64: string, mimeType: string) {
  return [
    {
      role: "user" as const,
      content: [
        {
          type: "image_url" as const,
          image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: "low" as const },
        },
        { type: "text" as const, text: DIMENSION_PROMPT_TEXT },
      ],
    },
  ];
}

async function callDimensionAi(imageBase64: string, mimeType: string, useOpenAiFallback: boolean) {
  const messages = buildDimMessages(imageBase64, mimeType);
  return useOpenAiFallback
    ? callOpenAIFallbackWithBoundary("dimensions", (client, model, signal) =>
        client.chat.completions.create({
          model,
          max_completion_tokens: 256,
          messages,
        }, { signal }),
      )
    : tryPoeBotChain("dimensions", (client, model) =>
        client.chat.completions.create({
          model,
          max_completion_tokens: 256,
          messages,
        }),
      );
}

function parseDimensionResponse(raw: string): { length: number | null; width: number | null; height: number | null; diameter: number | null } {
  const parsed = parseAiResponseOr(
    raw,
    AiDimensionsResponseSchema,
    "dimensions",
    AiDimensionsResponseSchema.parse({
      length: null,
      width: null,
      height: null,
      diameter: null,
    }),
  );

  const round = (value: number | null): number | null =>
    value === null ? null : Math.round(value * 10) / 10;

  return {
    length: round(parsed.length),
    width: round(parsed.width),
    height: round(parsed.height),
    diameter: round(parsed.diameter),
  };
}

// ── POST /inventory/estimate-dimensions/search ────────────────────────────────
// Open to all users (no admin token required): accepts a photo and uses OpenAI
// Vision to estimate dimensions for search-mode use only (Measure-to-Search).
// Results are NOT persisted — the estimates are returned so the client can run
// a dimension-filter search.  Identical AI prompt to the admin endpoint.
router.post("/estimate-dimensions/search", estimateSearchRateLimiter, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const { imageBase64, mimeType = "image/jpeg" } = req.body as {
      imageBase64: string;
      mimeType?: string;
    };

    if (!imageBase64 || typeof imageBase64 !== "string") {
      return void res.status(400).json({ error: "imageBase64 is required" });
    }

    // Enforce per-model image size limit before calling the AI.
    // The search endpoint always uses the Poe/Claude path; the x-use-openai-fallback
    // header is intentionally ignored here so callers cannot force a more expensive
    // provider or a higher per-image size limit.
    const useOpenAiFallback = false;
    {
      const perModelLimit = MAX_IMAGE_BYTES_CLAUDE_SONNET;
      const imgBytes = estimateImageBytes(imageBase64);
      if (imgBytes > perModelLimit) {
        const mb = (imgBytes / (1024 * 1024)).toFixed(1);
        const limitMb = (perModelLimit / (1024 * 1024)).toFixed(0);
        return void res.status(413).json({
          error: `Image too large (${mb} MB) — limit is ${limitMb} MB. Please reduce photo quality or size.`,
        });
      }
    }

    const response = await callDimensionAi(imageBase64, mimeType, useOpenAiFallback);
    const raw = response.choices[0]?.message?.content?.trim() ?? "{}";
    res.json(parseDimensionResponse(raw));
  } catch (err) {
    if (err instanceof PoeBotChainExhaustedError) {
      return void res.status(503).json({ status: "poe_chain_exhausted" });
    }
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[estimate-dimensions/search] Dimension estimation failed",
    );
    res.status(500).json({ error: "Dimension estimation failed" });
  }
});

// ── POST /inventory/estimate-dimensions ───────────────────────────────────────
// Admin-only: accepts a base64-encoded JPEG/PNG photo of a part and uses
// OpenAI Vision to estimate its physical dimensions (length, width, height,
// diameter) in millimetres.  The admin confirms / adjusts values before saving.
router.post("/estimate-dimensions", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const { imageBase64, mimeType = "image/jpeg" } = req.body as {
      imageBase64: string;
      mimeType?: string;
    };

    if (!imageBase64 || typeof imageBase64 !== "string") {
      return void res.status(400).json({ error: "imageBase64 is required" });
    }

    // Enforce per-model image size limit before calling the AI.
    // Poe path uses Claude Sonnet (10 MB per image); OpenAI fallback uses
    // gpt-5.1 (20 MB per image).
    const useOpenAiFallback = req.headers["x-use-openai-fallback"] === "true";
    {
      const perModelLimit = useOpenAiFallback
        ? MAX_IMAGE_BYTES_GPT5_1
        : MAX_IMAGE_BYTES_CLAUDE_SONNET;
      const imgBytes = estimateImageBytes(imageBase64);
      if (imgBytes > perModelLimit) {
        const mb = (imgBytes / (1024 * 1024)).toFixed(1);
        const limitMb = (perModelLimit / (1024 * 1024)).toFixed(0);
        return void res.status(413).json({
          error: `Image too large (${mb} MB) — limit is ${limitMb} MB. Please reduce photo quality or size.`,
        });
      }
    }

    const response = await callDimensionAi(imageBase64, mimeType, useOpenAiFallback);
    const raw = response.choices[0]?.message?.content?.trim() ?? "{}";
    res.json(EstimateDimensionsResponse.parse(parseDimensionResponse(raw)));
  } catch (err) {
    if (err instanceof PoeBotChainExhaustedError) {
      return void res.status(503).json({ status: "poe_chain_exhausted" });
    }
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[estimate-dimensions] Dimension estimation failed",
    );
    res.status(500).json({ error: "Dimension estimation failed" });
  }
});

// ── DELETE /inventory/:id ─────────────────────────────────────────────────────
// Hard-deletes a single inventory item by id. Admin-protected.
// Used by the client as an atomic rollback when a multi-step add (create then
// PATCH dimensions) fails partway through, preventing dimension-less orphans.
router.delete("/:id", requireAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const id = parseInventoryId(req.params["id"]);
    if (id === null) return void res.status(400).json({ error: "Invalid item id" });

    const [before] = await db
      .select()
      .from(inventoryTable)
      .where(eq(inventoryTable.id, id))
      .limit(1);
    if (!before) return void res.status(404).json({ error: "Item not found" });

    const [deleted] = await db
      .delete(inventoryTable)
      .where(eq(inventoryTable.id, id))
      .returning({ id: inventoryTable.id });

    if (!deleted) return void res.status(404).json({ error: "Item not found" });

    await cleanupInventoryImages(before, reqLogger);
    invalidateReferenceAnswerCache().catch(() => {});
    res.status(200).json({ deleted: true });
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      "[inventory/delete] Failed to delete item",
    );
    res.status(500).json({ error: "Failed to delete item" });
  }
});

export default router;
