/**
 * POST /api/admin/upload
 *
 * Accept a CSV payload and upsert the parsed rows into the inventory table.
 * This is the server-side counterpart to the client-side XLSX/CSV parsing in
 * the mobile app upload screen.
 *
 * Request body (JSON):
 *   { csv: string }   — raw CSV text; first row is treated as the header
 *
 * Required columns (case-insensitive):
 *   Vendor, Catalog     — required
 *   Description         — optional
 *   BinLocation         — optional
 *   Barcodes            — optional (comma/semicolon/pipe-separated values within the cell)
 *
 * Response:
 *   200 { inserted: number, updated: number, total: number }
 *   400 { error: string }  — malformed CSV or missing required columns
 *   401                    — missing or invalid admin token
 *
 * POST /api/admin/upload/preview
 *
 * Dry-run: parses the same CSV body but only returns a bin-conflict diff
 * summary without writing anything to the database. Clients should call this
 * first and warn the user when willReplaceBins > 0.
 *
 * Response:
 *   200 { willReplaceBins, willAddBins, willPreserveBins, noChange, rows[] }
 *   400 { error: string }
 *   401
 */

import { db, inventoryTable } from "@workspace/db";
import { and,eq, or, sql } from "drizzle-orm";
import { Request, Response, Router } from "express";

import { invalidateReferenceAnswerCache } from "../lib/answerCache";
import { createInventorySnapshotLocked, withInventorySnapshotLock } from "../lib/inventorySnapshot";
import { boundedErrorDiagnostic, getLogger } from "../lib/logger";
import { requireApprovedAdminAuth } from "../middlewares/requireAdminAuth";

const router = Router();

// Reject uploads larger than this before doing any parsing or DB work. The
// global JSON parser is set to 25mb (for AI image payloads); CSV uploads
// shouldn't approach that.
const UPLOAD_MAX_BYTES = 15 * 1024 * 1024; // 15 MB
// Defense-in-depth cap on the parsed CSV string length itself.
const UPLOAD_MAX_CSV_CHARS = 15 * 1024 * 1024; // ~15M chars

// ── CSV parser ────────────────────────────────────────────────────────────────

class CsvValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvValidationError";
  }
}

/**
 * Parse CSV records without splitting physical lines first. Quoted fields may
 * contain commas and newlines; malformed quote placement rejects the entire
 * input instead of returning the valid-looking records parsed before it.
 */
function parseCsvRecords(csvText: string): Array<Array<string>> {
  const text = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;
  const records: Array<Array<string>> = [];
  let fields: Array<string> = [];
  let current = "";
  let inQuotes = false;
  let afterQuote = false;
  let recordHasInput = false;
  let lineNumber = 1;
  let quoteStartLine = 1;

  const pushField = () => {
    fields.push(current.trim());
    current = "";
    afterQuote = false;
  };
  const pushRecord = () => {
    pushField();
    if (recordHasInput || fields.length > 1) records.push(fields);
    fields = [];
    recordHasInput = false;
  };
  const advanceLineBreak = (index: number, appendToField: boolean): number => {
    const isCrLf = text[index] === "\r" && text[index + 1] === "\n";
    if (appendToField) current += isCrLf ? "\r\n" : text[index]!;
    lineNumber++;
    return isCrLf ? index + 1 : index;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else if (ch === "\r" || ch === "\n") {
        i = advanceLineBreak(i, true);
      } else {
        current += ch;
      }
      continue;
    }

    if (afterQuote) {
      if (ch === ",") {
        pushField();
        recordHasInput = true;
      } else if (ch === "\r" || ch === "\n") {
        pushRecord();
        i = advanceLineBreak(i, false);
      } else if (ch !== " " && ch !== "\t") {
        throw new CsvValidationError(
          `Malformed CSV on line ${lineNumber}: unexpected text after a closing quote. Put a comma or line break after the closing quote.`,
        );
      }
      continue;
    }

    if (ch === ",") {
      pushField();
      recordHasInput = true;
    } else if (ch === "\r" || ch === "\n") {
      pushRecord();
      i = advanceLineBreak(i, false);
    } else if (ch === '"') {
      if (current.trim().length > 0) {
        throw new CsvValidationError(
          `Malformed CSV on line ${lineNumber}: unexpected quote inside an unquoted field. Wrap the whole field in double quotes and write embedded quotes as "".`,
        );
      }
      current = "";
      inQuotes = true;
      recordHasInput = true;
      quoteStartLine = lineNumber;
    } else {
      current += ch;
      if (!/\s/.test(ch)) recordHasInput = true;
    }
  }

  if (inQuotes) {
    throw new CsvValidationError(
      `Malformed CSV: quoted field opened on line ${quoteStartLine} is not closed. Add a closing double quote.`,
    );
  }
  if (recordHasInput || fields.length > 0 || current.length > 0) pushRecord();
  return records;
}

export interface ParsedRow {
  vendor: string;
  catalog: string;
  description: string;
  binLocations: Array<string>;
  barcodes: Array<string>;
  descriptionPresent: boolean;
  binLocationsPresent: boolean;
  barcodesPresent: boolean;
  orderPurchase: number;
  orderQuantity: number;
  orderPurchasePresent: boolean;
  orderQuantityPresent: boolean;
  orderPurchaseValuePresent: boolean;
  orderQuantityValuePresent: boolean;
}

type SelectiveUpdateField = "opoq" | "binLocations" | "description" | "barcodes";
const SELECTIVE_UPDATE_FIELDS = new Set<SelectiveUpdateField>([
  "opoq", "binLocations", "description", "barcodes",
]);
const DESCRIPTION_HEADERS = ["description", "desc", "name", "product", "productname", "title", "item description"];
const BIN_HEADERS = ["bin", "binlocation", "location", "loc", "shelf", "aisle", "bin#", "binno", "binnumber"];
const PRIMARY_BIN_HEADERS = ["primarybin", "primarybinlocation", "primarylocation", "binlocation1", "bin1"];
const SECONDARY_BIN_HEADERS = ["secondarybin", "secondarybinlocation", "secondarylocation", "binlocation2", "bin2"];
const BARCODE_HEADERS = ["barcode", "barcodes", "barcode#", "upc", "ean", "gtin"];

function normalizeCsvHeader(value: string): string {
  return value.trim().toLowerCase().replace(/['"]/g, "").replace(/\s+/g, "");
}

function headerIndex(headers: Array<string>, aliases: Array<string>): number {
  return headers.findIndex(header => aliases.includes(header));
}

function parseSelectiveUpdateFields(value: unknown): Set<SelectiveUpdateField> | null {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length === 0) {
    throw new CsvValidationError("Select at least one supported update field.");
  }
  const fields = new Set<SelectiveUpdateField>();
  for (const field of value) {
    if (typeof field !== "string" || !SELECTIVE_UPDATE_FIELDS.has(field as SelectiveUpdateField)) {
      throw new CsvValidationError("Unsupported selective update field.");
    }
    fields.add(field as SelectiveUpdateField);
  }
  if (fields.size !== value.length) throw new CsvValidationError("Duplicate selective update fields are not allowed.");
  return fields;
}

function validateSelectiveHeaders(headers: Array<string>, fields: Set<SelectiveUpdateField>): void {
  const normalized = headers.map(normalizeCsvHeader);
  const hasAny = (aliases: Array<string>) => headerIndex(normalized, aliases) >= 0;
  if (fields.has("opoq") && !hasAny(["op", "orderpurchase", "orderpurchaseqty", "orderqty", "orderquantity"])) {
    throw new CsvValidationError("The selected OP/OQ field requires an OP or OQ column.");
  }
  if (fields.has("description") && !hasAny(DESCRIPTION_HEADERS)) {
    throw new CsvValidationError("The selected Description field requires a Description column.");
  }
  if (
    fields.has("binLocations") &&
    !hasAny(BIN_HEADERS) &&
    !hasAny(PRIMARY_BIN_HEADERS) &&
    !hasAny(SECONDARY_BIN_HEADERS)
  ) {
    throw new CsvValidationError("The selected Bin Locations field requires a bin location column.");
  }
  if (fields.has("barcodes") && !hasAny(BARCODE_HEADERS)) {
    throw new CsvValidationError("The selected Barcodes field requires a Barcodes, UPC, EAN, or GTIN column.");
  }
}

class SelectiveBarcodeConflictError extends Error {
  constructor() {
    super("One or more barcodes are already assigned to a different inventory item.");
    this.name = "SelectiveBarcodeConflictError";
  }
}

/**
 * Parse a raw CSV string into structured inventory rows.
 * Malformed quoting and invalid OP/OQ values throw CsvValidationError;
 * missing headers and header-only files return null.
 */
export function parseCsv(csvText: string): Array<ParsedRow> | null {
  return parseCsvRecordsToInventory(parseCsvRecords(csvText));
}

function parseCsvRecordsToInventory(records: Array<Array<string>>): Array<ParsedRow> | null {
  if (records.length < 2) return null; // header-only or empty

  const header = records[0]!.map(normalizeCsvHeader);
  const vendorIdx = headerIndex(header, ["vendor"]);
  const catalogIdx = headerIndex(header, ["catalog", "catalog#", "catalognumber"]);
  if (vendorIdx < 0 || catalogIdx < 0) return null;

  const descIdx = headerIndex(header, DESCRIPTION_HEADERS);
  const binIdx = headerIndex(header, BIN_HEADERS);
  const primaryBinIdx = headerIndex(header, PRIMARY_BIN_HEADERS);
  const secondaryBinIdx = headerIndex(header, SECONDARY_BIN_HEADERS);
  const barcodeIdx = headerIndex(header, BARCODE_HEADERS);
  const opIdx = headerIndex(header, ["op", "orderpurchase", "orderpurchaseqty"]);
  const oqIdx = headerIndex(header, ["oq", "orderquantity", "orderqty"]);

  const rows: Array<ParsedRow> = [];
  for (let i = 1; i < records.length; i++) {
    const fields = records[i]!;
    const vendor = fields[vendorIdx]?.trim() ?? "";
    const catalog = fields[catalogIdx]?.trim() ?? "";
    if (!vendor || !catalog) continue; // skip blank/invalid rows
    const splitBins = (value: string) => value.split(/[;|]/).map(bin => bin.trim()).filter(Boolean);
    const combinedBinCell = (binIdx >= 0 ? fields[binIdx]?.trim() : "") ?? "";
    const primaryBinCell = (primaryBinIdx >= 0 ? fields[primaryBinIdx]?.trim() : "") ?? "";
    const secondaryBinCell = (secondaryBinIdx >= 0 ? fields[secondaryBinIdx]?.trim() : "") ?? "";
    const binLocations = [...splitBins(combinedBinCell), ...splitBins(primaryBinCell), ...splitBins(secondaryBinCell)]
      .filter((bin, index, all) => all.indexOf(bin) === index);
    const barcodeCell = (barcodeIdx >= 0 ? fields[barcodeIdx]?.trim() : "") ?? "";
    // CSV may pack multiple barcodes separated by , ; or | — split, trim, drop blanks
    const barcodes = barcodeCell
      ? barcodeCell.split(/[,;|]/).map(b => b.trim()).filter(b => b.length > 0)
      : [];
    const parseOrder = (idx: number, name: string): number => {
      const value = (idx >= 0 ? fields[idx]?.trim() : "") ?? "";
      if (!value) return 0;
      if (!/^\d+$/.test(value)) {
        throw new CsvValidationError(`${name} must be a non-negative integer (CSV record ${i + 1}).`);
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed)) {
        throw new CsvValidationError(`${name} must be a non-negative integer (CSV record ${i + 1}).`);
      }
      return parsed;
    };
    const orderPurchase = parseOrder(opIdx, "OP");
    const orderQuantity = parseOrder(oqIdx, "OQ");
    rows.push({
      vendor,
      catalog,
      description: (descIdx >= 0 ? fields[descIdx]?.trim() : "") ?? "",
      binLocations,
      barcodes,
      descriptionPresent: descIdx >= 0,
      binLocationsPresent: binIdx >= 0 || primaryBinIdx >= 0 || secondaryBinIdx >= 0,
      barcodesPresent: barcodeIdx >= 0,
      orderPurchase,
      orderQuantity,
      orderPurchasePresent: opIdx >= 0,
      orderQuantityPresent: oqIdx >= 0,
      orderPurchaseValuePresent: opIdx >= 0 && Boolean(fields[opIdx]?.trim()),
      orderQuantityValuePresent: oqIdx >= 0 && Boolean(fields[oqIdx]?.trim()),
    });
  }
  return rows;
}

// ── POST /admin/upload/preview ────────────────────────────────────────────────
// Dry-run: parse the CSV and return a bin-conflict diff summary identical to
// the one produced by /inventory/upsert-batch/preview. Nothing is written to
// the database. Clients should call this before /admin/upload and warn the
// user when willReplaceBins > 0.
router.post("/upload/preview", requireApprovedAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const contentLength = Number(req.headers["content-length"] ?? 0);
    if (contentLength > UPLOAD_MAX_BYTES) {
      return void res.status(413).json({
        error: `Request body too large (limit ${UPLOAD_MAX_BYTES} bytes)`,
      });
    }

    const { csv, updateFields } = req.body as { csv?: string; updateFields?: unknown };

    if (!csv || typeof csv !== "string" || !csv.trim()) {
      return void res.status(400).json({ error: "Missing or empty csv field" });
    }

    if (csv.length > UPLOAD_MAX_CSV_CHARS) {
      return void res.status(413).json({
        error: `CSV payload too large (limit ${UPLOAD_MAX_CSV_CHARS} characters)`,
      });
    }

    let rows: Array<ParsedRow> | null;
    let selectiveFields: Set<SelectiveUpdateField> | null;
    try {
      const records = parseCsvRecords(csv);
      rows = parseCsvRecordsToInventory(records);
      selectiveFields = parseSelectiveUpdateFields(updateFields);
      if (selectiveFields) validateSelectiveHeaders(records[0] ?? [], selectiveFields);
    } catch (error) {
      if (error instanceof CsvValidationError) {
        return void res.status(400).json({ error: error.message });
      }
      throw error;
    }
    if (!rows) {
      return void res.status(400).json({
        error: "Malformed CSV: must have a header row with at least Vendor and Catalog columns",
      });
    }
    if (rows.length === 0) {
      return void res.status(400).json({ error: "CSV contains no valid data rows" });
    }

    const pairs = rows.map(r => ({
      vendor: r.vendor.toUpperCase(),
      catalog: r.catalog,
    }));

    const existingRows = await db
      .select({
        vendor: inventoryTable.vendor,
        catalog: inventoryTable.catalog,
        binLocations: inventoryTable.binLocations,
        barcodes: inventoryTable.barcodes,
      })
      .from(inventoryTable)
      .where(
        or(
          ...pairs.map(p =>
            and(eq(inventoryTable.vendor, p.vendor), eq(inventoryTable.catalog, p.catalog)),
          ),
        ),
      );

    const existingMap = new Map<string, Array<string>>();
    const existingBarcodesMap = new Map<string, Array<string>>();
    const knownItems = new Set<string>();
    for (const row of existingRows) {
      const key = `${row.vendor}\0${row.catalog}`;
      existingMap.set(key, row.binLocations ?? []);
      existingBarcodesMap.set(key, row.barcodes ?? []);
      knownItems.add(key);
    }

    type RowStatus = "replace" | "add" | "preserve" | "none";
    type BarcodeStatus = RowStatus | "conflict";

    interface BinDiffRow {
      vendor: string;
      catalog: string;
      known: boolean;
      status: RowStatus;
      existingBins: Array<string>;
      incomingBins: Array<string>;
      barcodeStatus: BarcodeStatus;
      existingBarcodes: Array<string>;
      conflictingItem?: { vendor: string; catalog: string };
    }

    const diffRows: Array<BinDiffRow> = [];
    let willReplaceBins = 0;
    let willAddBins = 0;
    let willPreserveBins = 0;
    let noChange = 0;
    let willReplaceBarcodes = 0;
    let willAddBarcodes = 0;
    let willPreserveBarcodes = 0;
    let willBarcodeConflicts = 0;

    // ── Cross-item barcode conflict detection ─────────────────────────────────
    // Collect every non-empty barcode that appears in the incoming CSV.
    const allIncomingBarcodes = selectiveFields && !selectiveFields.has("barcodes")
      ? []
      : [...new Set(rows.flatMap(r => r.barcodes).filter(b => b.length > 0))];

    // Query the full inventory for any item whose barcodes array overlaps the
    // incoming set. We use "b = ANY(barcodes)" per barcode value so the query
    // is fully parameterized without raw string interpolation.
    //
    // We track ALL owners per barcode (not just the first) so that even if a
    // barcode is already duplicated across multiple DB items we can still find
    // a conflicting owner that differs from the current CSV row.
    const barcodeToItemMap = new Map<string, Array<{ vendor: string; catalog: string }>>();
    if (allIncomingBarcodes.length > 0) {
      const conflictRows = await db
        .select({
          vendor: inventoryTable.vendor,
          catalog: inventoryTable.catalog,
          barcodes: inventoryTable.barcodes,
        })
        .from(inventoryTable)
        .where(or(...allIncomingBarcodes.map(b => sql`${b} = ANY(${inventoryTable.barcodes})`)));

      for (const item of conflictRows) {
        for (const bc of item.barcodes ?? []) {
          const owners = barcodeToItemMap.get(bc);
          if (owners) {
            owners.push({ vendor: item.vendor, catalog: item.catalog });
          } else {
            barcodeToItemMap.set(bc, [{ vendor: item.vendor, catalog: item.catalog }]);
          }
        }
      }
    }

    for (const row of rows) {
      const key = `${row.vendor.toUpperCase()}\0${row.catalog}`;
      const existingBins = existingMap.get(key) ?? [];
      const incomingBins = selectiveFields && !selectiveFields.has("binLocations") ? [] : row.binLocations;
      const hasIncoming = incomingBins.length > 0;
      const hasExisting = existingBins.length > 0;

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

      // ── Barcode diff ────────────────────────────────────────────────────────
      const existingBarcodes = existingBarcodesMap.get(key) ?? [];
      const incomingBarcodes = selectiveFields && !selectiveFields.has("barcodes") ? [] : row.barcodes;
      const hasIncomingBarcodes = incomingBarcodes.length > 0;
      const hasExistingBarcodes = existingBarcodes.length > 0;

      const barcodesIdentical =
        hasIncomingBarcodes &&
        hasExistingBarcodes &&
        incomingBarcodes.length === existingBarcodes.length &&
        [...incomingBarcodes].sort().join("\0") === [...existingBarcodes].sort().join("\0");

      let barcodeStatus: BarcodeStatus;
      let conflictingItem: { vendor: string; catalog: string } | undefined;

      // Check for cross-item conflict first — takes priority over replace/add.
      // We scan all owners per barcode (not just the first) so the check is
      // correct even when a barcode is already duplicated across DB items.
      if (hasIncomingBarcodes) {
        outer: for (const bc of incomingBarcodes) {
          const owners = barcodeToItemMap.get(bc);
          if (owners) {
            for (const owner of owners) {
              const ownerKey = `${owner.vendor.toUpperCase()}\0${owner.catalog}`;
              if (ownerKey !== key) {
                // A different item already owns this barcode.
                barcodeStatus = "conflict";
                conflictingItem = owner;
                willBarcodeConflicts++;
                break outer;
              }
            }
          }
        }
      }

      if (!conflictingItem) {
        if (hasIncomingBarcodes && hasExistingBarcodes && !barcodesIdentical) {
          barcodeStatus = "replace";
          willReplaceBarcodes++;
        } else if (hasIncomingBarcodes && !hasExistingBarcodes) {
          barcodeStatus = "add";
          willAddBarcodes++;
        } else if (!hasIncomingBarcodes && hasExistingBarcodes) {
          barcodeStatus = "preserve";
          willPreserveBarcodes++;
        } else {
          barcodeStatus = "none";
        }
      }

      diffRows.push({
        vendor: row.vendor,
        catalog: row.catalog,
        known: knownItems.has(key),
        status,
        existingBins,
        incomingBins,
        barcodeStatus: barcodeStatus!,
        existingBarcodes,
        ...(conflictingItem !== undefined ? { conflictingItem } : {}),
      });
    }

    res.json({ willReplaceBins, willAddBins, willPreserveBins, noChange, rows: diffRows, willReplaceBarcodes, willAddBarcodes, willPreserveBarcodes, willBarcodeConflicts });
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[admin/upload/preview] Preview failed");
    res.status(500).json({ error: "Preview failed" });
  }
});

// ── POST /admin/upload ────────────────────────────────────────────────────────
router.post("/upload", requireApprovedAdminAuth, async (req, res) => {
  const reqLogger = getLogger(res);
  try {
    const contentLength = Number(req.headers["content-length"] ?? 0);
    if (contentLength > UPLOAD_MAX_BYTES) {
      return void res.status(413).json({
        error: `Request body too large (limit ${UPLOAD_MAX_BYTES} bytes)`,
      });
    }

    const { csv, updateFields, addUnknown } = req.body as {
      csv?: string;
      updateFields?: unknown;
      addUnknown?: unknown;
    };

    if (!csv || typeof csv !== "string" || !csv.trim()) {
      return void res.status(400).json({ error: "Missing or empty csv field" });
    }

    if (csv.length > UPLOAD_MAX_CSV_CHARS) {
      return void res.status(413).json({
        error: `CSV payload too large (limit ${UPLOAD_MAX_CSV_CHARS} characters)`,
      });
    }

    let rows: Array<ParsedRow> | null;
    let selectiveFields: Set<SelectiveUpdateField> | null;
    let records: Array<Array<string>>;
    try {
      records = parseCsvRecords(csv);
      rows = parseCsvRecordsToInventory(records);
      selectiveFields = parseSelectiveUpdateFields(updateFields);
      if (selectiveFields) validateSelectiveHeaders(records[0] ?? [], selectiveFields);
    } catch (error) {
      if (error instanceof CsvValidationError) {
        return void res.status(400).json({ error: error.message });
      }
      throw error;
    }
    if (!rows) {
      return void res.status(400).json({
        error: "Malformed CSV: must have a header row with at least Vendor and Catalog columns",
      });
    }
    if (rows.length === 0) {
      return void res.status(400).json({ error: "CSV contains no valid data rows" });
    }

    if (selectiveFields) {
      if (addUnknown !== undefined && !Array.isArray(addUnknown)) {
        return void res.status(400).json({ error: "addUnknown must be an array of vendor/catalog keys." });
      }
      const addUnknownKeys = new Set<string>();
      for (const candidate of (addUnknown ?? []) as Array<unknown>) {
        if (
          !candidate || typeof candidate !== "object" ||
          typeof (candidate as { vendor?: unknown }).vendor !== "string" ||
          typeof (candidate as { catalog?: unknown }).catalog !== "string"
        ) {
          return void res.status(400).json({ error: "Each addUnknown entry must include vendor and catalog." });
        }
        const vendor = (candidate as { vendor: string }).vendor.trim().toUpperCase();
        const catalog = (candidate as { catalog: string }).catalog.trim();
        if (!vendor || !catalog) return void res.status(400).json({ error: "addUnknown keys cannot be blank." });
        addUnknownKeys.add(`${vendor}\0${catalog}`);
      }

      const rowsByKey = new Map<string, ParsedRow>();
      for (const row of rows) {
        const key = `${row.vendor.toUpperCase()}\0${row.catalog}`;
        rowsByKey.set(key, row);
      }
      for (const key of addUnknownKeys) {
        const row = rowsByKey.get(key);
        if (!row) return void res.status(400).json({ error: "An addUnknown key is not present in the CSV." });
        if (row.binLocations.length === 0) {
          return void res.status(400).json({ error: "Only unknown rows with bin locations can be explicitly added." });
        }
      }

      let inserted = 0;
      let updated = 0;
      let unknownSkipped = 0;
      const insertedKeys = new Set<string>();
      const mutate = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
        if (process.env.DATABASE_ENV === "production") {
          await createInventorySnapshotLocked(tx, "pre-import");
        }

        const keys = rows.map(row => ({ vendor: row.vendor.toUpperCase(), catalog: row.catalog }));
        const existingRows = await tx.select({
          id: inventoryTable.id,
          vendor: inventoryTable.vendor,
          catalog: inventoryTable.catalog,
        }).from(inventoryTable).where(or(...keys.map(key =>
          and(eq(inventoryTable.vendor, key.vendor), eq(inventoryTable.catalog, key.catalog)),
        )));
        const existing = new Map(existingRows.map(row => [`${row.vendor}\0${row.catalog}`, row]));

        const selectedBarcodeRows = rows.filter(row =>
          (selectiveFields.has("barcodes") && row.barcodes.length > 0) ||
          (!existing.has(`${row.vendor.toUpperCase()}\0${row.catalog}`) &&
            addUnknownKeys.has(`${row.vendor.toUpperCase()}\0${row.catalog}`) &&
            row.barcodes.length > 0),
        );
        const incomingBarcodes = [...new Set(selectedBarcodeRows.flatMap(row => row.barcodes))];
        if (incomingBarcodes.length > 0) {
          const owners = await tx.select({
            vendor: inventoryTable.vendor,
            catalog: inventoryTable.catalog,
            barcodes: inventoryTable.barcodes,
          }).from(inventoryTable).where(or(...incomingBarcodes.map(barcode =>
            sql`${barcode} = ANY(${inventoryTable.barcodes})`,
          )));
          for (const row of selectedBarcodeRows) {
            const key = `${row.vendor.toUpperCase()}\0${row.catalog}`;
            for (const barcode of row.barcodes) {
              const conflict = owners.find(owner =>
                (owner.barcodes ?? []).includes(barcode) &&
                `${owner.vendor.toUpperCase()}\0${owner.catalog}` !== key,
              );
              if (conflict) throw new SelectiveBarcodeConflictError();
            }
          }
        }

        for (const row of rows) {
          const key = `${row.vendor.toUpperCase()}\0${row.catalog}`;
          const match = existing.get(key);
          if (match) {
            const values: {
              description?: string;
              binLocations?: Array<string>;
              barcodes?: Array<string>;
              orderPurchase?: number;
              orderQuantity?: number;
              updatedAt?: Date;
            } = {};
            if (selectiveFields.has("description") && row.description.trim()) values.description = row.description;
            if (selectiveFields.has("binLocations") && row.binLocations.length > 0) values.binLocations = row.binLocations;
            if (selectiveFields.has("barcodes") && row.barcodes.length > 0) values.barcodes = row.barcodes;
            if (selectiveFields.has("opoq")) {
              if (row.orderPurchaseValuePresent) values.orderPurchase = row.orderPurchase;
              if (row.orderQuantityValuePresent) values.orderQuantity = row.orderQuantity;
            }
            if (Object.keys(values).length > 0) {
              values.updatedAt = new Date();
              await tx.update(inventoryTable).set(values).where(eq(inventoryTable.id, match.id));
              updated++;
            }
            continue;
          }

          if (!addUnknownKeys.has(key)) continue;
          const created = await tx.insert(inventoryTable).values({
            vendor: row.vendor.toUpperCase(),
            catalog: row.catalog,
            description: row.description,
            binLocations: row.binLocations,
            barcodes: row.barcodes,
            orderPurchase: row.orderPurchase,
            orderQuantity: row.orderQuantity,
            aiKeywords: [],
          }).onConflictDoNothing({
            target: [inventoryTable.vendor, inventoryTable.catalog],
          }).returning({ id: inventoryTable.id });
          if (created.length > 0) {
            inserted++;
            insertedKeys.add(key);
          }
        }
        unknownSkipped = rows.filter(row => {
          const key = `${row.vendor.toUpperCase()}\0${row.catalog}`;
          return !existing.has(key) && !insertedKeys.has(key);
        }).length;
      };
      try {
        if (process.env.DATABASE_ENV === "production") {
          await withInventorySnapshotLock(mutate);
        } else {
          await db.transaction(mutate);
        }
      } catch (error) {
        if (error instanceof SelectiveBarcodeConflictError) {
          return void res.status(409).json({ error: error.message });
        }
        throw error;
      }

      invalidateReferenceAnswerCache().catch(() => {});
      db.execute(sql`ANALYZE inventory`).catch(err => {
        reqLogger.warn(boundedErrorDiagnostic(err), "[adminUpload] ANALYZE inventory failed");
      });
      return void res.json({ inserted, updated, unknownSkipped, total: rows.length });
    }

    let inserted = 0;
    let updated = 0;

    // Wrap the entire upsert loop in a transaction so a mid-loop failure rolls
    // back all previously committed rows — enforcing all-or-nothing semantics.
    const mutate = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
      // Production bulk imports are protected by a verified immutable snapshot
      // on this same transaction-scoped advisory lock connection.
      if (process.env.DATABASE_ENV === "production") {
        await createInventorySnapshotLocked(tx, "pre-import");
      }
      for (const row of rows) {
        // Atomic upsert via the (vendor, catalog) unique index. Mirrors the seed
        // importer pattern so concurrent uploads of the same key can't race on
        // the unique constraint.
        const result = await tx
          .insert(inventoryTable)
          .values({
            vendor: row.vendor.toUpperCase(),
            catalog: row.catalog,
            description: row.description,
            binLocations: row.binLocations,
            barcodes: row.barcodes,
            orderPurchase: row.orderPurchase,
            orderQuantity: row.orderQuantity,
            aiKeywords: [],
          })
          .onConflictDoUpdate({
            target: [inventoryTable.vendor, inventoryTable.catalog],
            set: {
              description: sql`CASE WHEN length(EXCLUDED.description) > 0 THEN EXCLUDED.description ELSE ${inventoryTable.description} END`,
              // Preserve existing bins when no bin data is supplied — guards
              // multi-bin assignments during partial re-uploads (Task #455).
              binLocations: sql`CASE WHEN coalesce(array_length(EXCLUDED.bin_locations, 1), 0) > 0 THEN EXCLUDED.bin_locations ELSE ${inventoryTable.binLocations} END`,
              // Preserve existing barcodes when no barcode data is supplied — same
              // semantics as binLocations so manual scan assignments survive re-uploads.
              barcodes: sql`CASE WHEN coalesce(array_length(EXCLUDED.barcodes, 1), 0) > 0 THEN EXCLUDED.barcodes ELSE ${inventoryTable.barcodes} END`,
              orderPurchase: row.orderPurchasePresent ? sql`EXCLUDED.order_purchase` : inventoryTable.orderPurchase,
              orderQuantity: row.orderQuantityPresent ? sql`EXCLUDED.order_quantity` : inventoryTable.orderQuantity,
              updatedAt: sql`now()`,
            },
          })
          .returning({ isNew: sql<boolean>`(xmax = 0)` });

        if (result[0]?.isNew) inserted++;
        else updated++;
      }
    };
    if (process.env.DATABASE_ENV === "production") {
      await withInventorySnapshotLock(mutate);
    } else {
      await db.transaction(mutate);
    }

    invalidateReferenceAnswerCache().catch(() => {});

    // Refresh planner statistics after a bulk import so inventory_fts_idx
    // remains the chosen scan plan even when reltuples was stale before import.
    // Fire-and-forget: ANALYZE can take a few seconds on large tables and must
    // not block the HTTP response.
    db.execute(sql`ANALYZE inventory`).catch((err) => {
      reqLogger.warn(
        boundedErrorDiagnostic(err),
        "[adminUpload] ANALYZE inventory failed",
      );
    });

    res.json({ inserted, updated, total: rows.length });
  } catch (err) {
    reqLogger.error(boundedErrorDiagnostic(err), "[admin/upload] Upload failed");
    res.status(500).json({ error: "Upload failed" });
  }
});

// OP/OQ-only spreadsheet mode. Unlike the normal importer this never creates
// inventory rows and ignores every non-key/non-order column.
async function orderUpload(req: Request, res: Response, update: boolean) {
  const reqLogger = getLogger(res);
  try {
    const csv = req.body?.csv;
    if (typeof csv !== "string" || !csv.trim()) return void res.status(400).json({ error: "Missing or empty csv field" });
    let records: Array<Array<string>>;
    let rows: Array<ParsedRow> | null;
    try {
      records = parseCsvRecords(csv);
      rows = parseCsvRecordsToInventory(records);
    } catch (error) {
      if (error instanceof CsvValidationError) {
        return void res.status(400).json({ error: error.message });
      }
      throw error;
    }
    const header = (records[0] ?? []).map(h => h.toLowerCase().replace(/\s+/g, ""));
    if (!header.some(h => h === "op" || h === "orderpurchase") && !header.some(h => h === "oq" || h === "orderquantity")) {
      return void res.status(400).json({ error: "OP or OQ header is required" });
    }
    if (!rows) return void res.status(400).json({ error: "Malformed CSV or invalid OP/OQ value" });
    const keys = rows.map(r => ({ vendor: r.vendor.toUpperCase(), catalog: r.catalog }));
    const existing = keys.length ? await db.select({ id: inventoryTable.id, vendor: inventoryTable.vendor, catalog: inventoryTable.catalog })
      .from(inventoryTable).where(or(...keys.map(k => and(eq(inventoryTable.vendor, k.vendor), eq(inventoryTable.catalog, k.catalog))))) : [];
    const found = new Map(existing.map(r => [`${r.vendor}\0${r.catalog}`, r]));
    const details = rows.map(r => {
      const match = found.get(`${r.vendor.toUpperCase()}\0${r.catalog}`);
      return { vendor: r.vendor, catalog: r.catalog, known: Boolean(match), hasBins: r.binLocations.length > 0,
        orderPurchase: r.orderPurchase, orderQuantity: r.orderQuantity };
    });
    const known = details.filter(r => r.known);
    if (update) {
      await db.transaction(async tx => {
        for (const row of rows) {
          const match = found.get(`${row.vendor.toUpperCase()}\0${row.catalog}`);
          if (!match) continue;
          const values: {
            orderPurchase?: number;
            orderQuantity?: number;
            updatedAt: Date;
          } = { updatedAt: new Date() };
          if (row.orderPurchasePresent) values.orderPurchase = row.orderPurchase;
          if (row.orderQuantityPresent) values.orderQuantity = row.orderQuantity;
          await tx.update(inventoryTable).set(values).where(eq(inventoryTable.id, match.id));
        }
      });
    }
    res.json({ known: known.length, unknownWithBins: details.filter(r => !r.known && r.hasBins).length,
      unknownWithoutBins: details.filter(r => !r.known && !r.hasBins).length, updated: update ? known.length : 0, rows: details });
  } catch (err) {
    reqLogger.error(
      boundedErrorDiagnostic(err),
      update ? "[admin/upload/orders] Upload failed" : "[admin/upload/orders/preview] Preview failed",
    );
    res.status(500).json({ error: update ? "Order upload failed" : "Order upload preview failed" });
  }
}

router.post("/upload/orders/preview", requireApprovedAdminAuth, (req, res) => orderUpload(req, res, false));
router.post("/upload/orders", requireApprovedAdminAuth, (req, res) => orderUpload(req, res, true));

export default router;
