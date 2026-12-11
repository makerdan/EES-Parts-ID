/**
 * Pure utility functions for the bin-replacement skip toggle feature.
 * Extracted from upload.tsx so they can be unit-tested without rendering
 * the full screen component.
 */

export type ParsedRow = {
  vendor: string;
  catalog: string;
  description: string;
  binLocations: Array<string>;
  barcodes: Array<string>;
  descriptionProvided?: boolean;
  binLocationsProvided?: boolean;
  primaryBinProvided?: boolean;
  secondaryBinProvided?: boolean;
  barcodesProvided?: boolean;
  op?: number;
  oq?: number;
  opProvided?: boolean;
  oqProvided?: boolean;
  opValueProvided?: boolean;
  oqValueProvided?: boolean;
};

export type SelectiveUpdateField = "opoq" | "binLocations" | "description" | "barcodes";

export type BinDiffRow = {
  vendor: string;
  catalog: string;
  known?: boolean;
  status: "replace" | "add" | "preserve" | "none";
  existingBins: Array<string>;
  incomingBins: Array<string>;
  barcodeStatus?: "replace" | "add" | "preserve" | "none" | "conflict";
  existingBarcodes?: Array<string>;
  /** Set when barcodeStatus === "conflict": the item that already owns one of the incoming barcodes. */
  conflictingItem?: { vendor: string; catalog: string };
};

/**
 * Toggle a single row index in/out of the skip set.
 * Returns a new Set — never mutates the original.
 */
export function toggleSkipRow(prev: Set<number>, idx: number): Set<number> {
  const next = new Set(prev);
  if (next.has(idx)) {
    next.delete(idx);
  } else {
    next.add(idx);
  }
  return next;
}

/**
 * Collect every index in rows whose status is "replace".
 */
export function getReplaceIndices(rows: Array<BinDiffRow>): Array<number> {
  return rows.map((r, i) => (r.status === "replace" ? i : -1)).filter(i => i >= 0);
}

/**
 * Skip-all / restore-all toggle:
 * - If every replace index is already skipped → restore-all (return empty Set).
 * - Otherwise → skip-all (return Set of all replace indices).
 * Mirrors the Pressable onPress handler in upload.tsx.
 */
export function toggleSkipAll(rows: Array<BinDiffRow>, current: Set<number>): Set<number> {
  const replaceIndices = getReplaceIndices(rows);
  const allSkipped = replaceIndices.length > 0 && replaceIndices.every(i => current.has(i));
  return allSkipped ? new Set() : new Set(replaceIndices);
}

/**
 * Number of replacements that will actually be applied (not skipped).
 * Shown in the "will replace bins" summary chip.
 */
export function activeReplacementCount(
  willReplaceBins: number,
  skipBinRows: Set<number>,
  rows: Array<BinDiffRow>,
): number {
  return willReplaceBins - [...skipBinRows].filter(idx => rows[idx]?.status === "replace").length;
}

/**
 * Number of bins that will be preserved.
 * Shown in the "bins preserved" summary chip.
 * Equals the base preserved count PLUS any replace rows the user chose to skip.
 */
export function preservedBinCount(
  willPreserveBins: number,
  skipBinRows: Set<number>,
  rows: Array<BinDiffRow>,
): number {
  return willPreserveBins + [...skipBinRows].filter(idx => rows[idx]?.status === "replace").length;
}

/**
 * Serialize parsed rows back to CSV, blanking the bin cell for any row
 * whose index is in skipBinRows (so the server keeps the existing assignment).
 */
export function serializeToCsv(
  rows: Array<ParsedRow>,
  skipBinRows: Set<number>,
  options: { preserveSourceColumns?: boolean } = {},
): string {
  const preserveSourceColumns = options.preserveSourceColumns === true;
  const includeDescription = !preserveSourceColumns || rows.some(row => row.descriptionProvided);
  const includeBins = !preserveSourceColumns || rows.some(row => row.binLocationsProvided);
  const includeBarcodes = !preserveSourceColumns || rows.some(row => row.barcodesProvided);
  const includeOp = rows.some((row) => row.opProvided);
  const includeOq = rows.some((row) => row.oqProvided);
  const header = [
    "Vendor", "Catalog",
    ...(includeDescription ? ["Description"] : []),
    ...(includeBins ? ["BinLocation"] : []),
    ...(includeBarcodes ? ["Barcodes"] : []),
    ...(includeOp ? ["OP"] : []),
    ...(includeOq ? ["OQ"] : []),
  ].join(",");
  const escapeField = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = rows.map((row, i) => {
    const bin = skipBinRows.has(i) || (preserveSourceColumns && !row.binLocationsProvided)
      ? ""
      : row.binLocations.join(";");
    const barcodes = preserveSourceColumns && !row.barcodesProvided ? "" : row.barcodes.join(";");
    return [
      row.vendor, row.catalog,
      ...(includeDescription ? [preserveSourceColumns && !row.descriptionProvided ? "" : row.description] : []),
      ...(includeBins ? [bin] : []),
      ...(includeBarcodes ? [barcodes] : []),
      ...(includeOp ? [preserveSourceColumns && !row.opValueProvided ? "" : String(row.op ?? 0)] : []),
      ...(includeOq ? [preserveSourceColumns && !row.oqValueProvided ? "" : String(row.oq ?? 0)] : []),
    ]
      .map(escapeField)
      .join(",");
  });
  return "\uFEFF" + [header, ...lines].join("\n");
}
