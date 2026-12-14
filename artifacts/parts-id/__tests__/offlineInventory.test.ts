import type { InventoryItem } from "@workspace/api-client-react";

import {
  deleteOfflineItem,
  lookupOfflineBarcode,
  offlineSnapshotInfo,
  readOfflineMapInventory,
  searchOfflineInventory,
  syncOfflineInventory,
  upsertOfflineItem,
} from "../utils/offlineInventory";
import { subscribeOfflineInventory } from "../utils/offlineInventoryEvents";

const sqlite = require("expo-sqlite") as { __reset: () => void };
const item = (id: number): InventoryItem => ({
  id, catalog: `PART-${id}`, description: `breaker ${id}`, vendor: "Vendor",
  aiKeywords: [], barcodes: [`CODE-${id}`],
} as unknown as InventoryItem);

beforeEach(() => sqlite.__reset());

it("publishes all 6,001 parts, including the last page, with bounded page sizes", async () => {
  const seen: number[] = [];
  await syncOfflineInventory(async (page, size) => {
    seen.push(size);
    return { total: 6001, items: Array.from({ length: Math.min(size, 6001 - (page - 1) * size) },
      (_, offset) => item((page - 1) * size + offset + 1)) };
  }, new AbortController().signal);
  expect(seen.every(size => size === 200)).toBe(true);
  expect((await offlineSnapshotInfo())?.count).toBe(6001);
  const db = await require("expo-sqlite").openDatabaseAsync();
  const pageRead = jest.spyOn(db, "getAllAsync");
  const mapItems = await readOfflineMapInventory();
  expect(mapItems).toHaveLength(6001);
  expect(mapItems.at(-1)?.id).toBe(6001);
  expect(pageRead).toHaveBeenCalledTimes(32);
  expect(pageRead.mock.calls.every(args => args[3] === 200)).toBe(true);
  pageRead.mockRestore();
  expect((await lookupOfflineBarcode("CODE-6001"))?.id).toBe(6001);
  expect((await searchOfflineInventory("PART-6001")).map(i => i.id)).toContain(6001);
  expect((await searchOfflineInventory("braker 6001")).map(i => i.id)).toContain(6001);
});

it("does not publish a partial generation after an interrupted sync, and drops deleted parts on the next complete sync", async () => {
  await syncOfflineInventory(async (page, size) => ({
    total: 6001,
    items: Array.from({ length: Math.min(size, 6001 - (page - 1) * size) },
      (_, offset) => item((page - 1) * size + offset + 1)),
  }), new AbortController().signal);
  const previous = await offlineSnapshotInfo();
  const abort = new AbortController();
  await expect(syncOfflineInventory(async page => {
    if (page === 2) { abort.abort(); throw new Error("offline"); }
    return { items: [item(7000)], total: 2 };
  }, abort.signal)).rejects.toThrow();
  expect(await offlineSnapshotInfo()).toEqual(previous);
  expect(await readOfflineMapInventory()).toHaveLength(6001);
  expect((await lookupOfflineBarcode("CODE-1"))?.id).toBe(1);
  expect(await lookupOfflineBarcode("CODE-7000")).toBeNull();
  await syncOfflineInventory(async () => ({ items: [item(2)], total: 1 }), new AbortController().signal);
  expect(await lookupOfflineBarcode("CODE-1")).toBeNull();
  expect((await lookupOfflineBarcode("CODE-2"))?.id).toBe(2);
  await deleteOfflineItem(2);
  expect(await lookupOfflineBarcode("CODE-2")).toBeNull();
  expect(await readOfflineMapInventory()).toEqual([]);
});

it("notifies Map only after committed syncs, edits and deletes, and supports unsubscribe", async () => {
  const onChange = jest.fn();
  const unsubscribe = subscribeOfflineInventory(onChange);
  try {
    expect(await readOfflineMapInventory()).toEqual([]);
    await syncOfflineInventory(async () => ({ items: [item(1)], total: 1 }), new AbortController().signal);
    expect(onChange).toHaveBeenCalledTimes(1);
    await upsertOfflineItem({ ...item(1), binLocations: ["17-06-204"] });
    expect((await readOfflineMapInventory())[0]?.binLocations).toEqual(["17-06-204"]);
    expect(onChange).toHaveBeenCalledTimes(2);
    const abort = new AbortController();
    abort.abort();
    await expect(syncOfflineInventory(async () => ({ items: [], total: 0 }), abort.signal)).rejects.toThrow();
    expect(onChange).toHaveBeenCalledTimes(2);
    await deleteOfflineItem(1);
    expect(onChange).toHaveBeenCalledTimes(3);
    unsubscribe();
    await upsertOfflineItem(item(2));
    expect(onChange).toHaveBeenCalledTimes(3);
  } finally {
    unsubscribe();
  }
});