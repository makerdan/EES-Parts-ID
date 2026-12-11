import type { InventoryItem } from "@workspace/api-client-react";

/**
 * Add a newly created item to a client inventory snapshot, replacing a stale
 * copy with the same ID and keeping the just-created item inside a bounded
 * native cache.
 */
export function mergeInventoryItemIntoList(
  items: Array<InventoryItem>,
  item: InventoryItem,
  maxItems = Number.POSITIVE_INFINITY,
): Array<InventoryItem> {
  const existingIndex = items.findIndex(candidate => candidate.id === item.id);
  if (existingIndex >= 0) {
    const updated = [...items];
    updated[existingIndex] = item;
    return updated;
  }

  const merged = [...items, item];
  return merged.length <= maxItems ? merged : merged.slice(-maxItems);
}

/**
 * Re-apply additions queued during a catalog sync without replacing newer
 * server records that the sync already returned.
 */
export function appendMissingInventoryItems(
  items: Array<InventoryItem>,
  pendingItems: Iterable<InventoryItem>,
  maxItems = Number.POSITIVE_INFINITY,
): Array<InventoryItem> {
  const merged = [...items];
  const existingIds = new Set(merged.map(item => item.id));
  for (const item of pendingItems) {
    if (existingIds.has(item.id)) continue;
    existingIds.add(item.id);
    merged.push(item);
  }
  return merged.length <= maxItems ? merged : merged.slice(-maxItems);
}
