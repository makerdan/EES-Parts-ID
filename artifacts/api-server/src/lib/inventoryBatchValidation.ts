/**
 * Validate every row before preview reads or import transactions/snapshots.
 * Keep the write route's field order and messages shared with its dry run.
 */
export function inventoryBatchRowError(items: ReadonlyArray<unknown>): string | null {
  for (const [index, row] of items.entries()) {
    if (row === null || typeof row !== "object" || Array.isArray(row)) {
      return `items[${index}] must be an object`;
    }
    const item = row as Record<string, unknown>;
    for (const field of ["vendor", "catalog"] as const) {
      if (typeof item[field] !== "string") {
        return `items[${index}].${field} must be a string`;
      }
    }
    if (item.description !== undefined && typeof item.description !== "string") {
      return `items[${index}].description must be a string`;
    }
    for (const field of ["binLocations", "barcodes"] as const) {
      const value = item[field];
      if (value !== undefined &&
          (!Array.isArray(value) || !value.every((entry: unknown) => typeof entry === "string"))) {
        return `items[${index}].${field} must be an array of strings`;
      }
    }
    for (const field of ["orderPurchase", "orderQuantity"] as const) {
      const value = item[field];
      if (value !== undefined &&
          (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)) {
        return `items[${index}].${field} must be a non-negative integer`;
      }
    }
  }
  return null;
}
