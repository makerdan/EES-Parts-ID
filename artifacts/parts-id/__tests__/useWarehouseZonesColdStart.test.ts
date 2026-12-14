/**
 * @jest-environment jsdom
 *
 * Unit tests for useWarehouseZones — cold-start / auth-suppression paths
 * and cleanup / unmount behaviour.
 *
 * Covered:
 *  - cold start, no token, fetch returns 401 → error stays false throughout
 *  - cold start, no token, 401 → token becomes available → retry succeeds
 *    → error stays false and zones populate
 *  - network error (non-401) with no cached data → error becomes true
 *  - network error (non-401) with cached data present → error stays false
 *  - fetch in flight when component unmounts → no setState fires after unmount
 *  - unmount removes the AppState subscription (calls sub.remove())
 *  - unmount calls unsubscribeFromTokenAvailable with the correct handler
 */

// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import { renderHook, act } from "@testing-library/react";
import { AppState } from "react-native";
import { useWarehouseZones } from "../hooks/useWarehouseZones";
import {
  mockFetchWithAuth, mockGetAuthToken,
  mockSubscribeToTokenAvailable, mockUnsubscribeFromTokenAvailable,
  mockGetItem, mockSetItem, mockRetryAsync,
  SAMPLE_ZONES, flushPromises, setupBeforeEach,
} from "./helpers/zonesMockSetup";

// ── Mock factories ────────────────────────────────────────────────────────────
jest.mock("@/utils/retryAsync", () => ({
  retryAsync: (...args: [fn: (attempt: number) => Promise<unknown>]) =>
    require("./helpers/zonesMockSetup").mockRetryAsync(...args),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: (...args: [string]) => require("./helpers/zonesMockSetup").mockGetItem(...args),
  setItem: (...args: [string, string]) => require("./helpers/zonesMockSetup").mockSetItem(...args),
}));

jest.mock("@/utils/appAuth", () => ({
  fetchWithAuth: (...args: Parameters<typeof fetch>) =>
    require("./helpers/zonesMockSetup").mockFetchWithAuth(...args),
  getAuthToken: () => require("./helpers/zonesMockSetup").mockGetAuthToken(),
  subscribeToTokenAvailable: (fn: () => void) =>
    require("./helpers/zonesMockSetup").mockSubscribeToTokenAvailable(fn),
  unsubscribeFromTokenAvailable: (...args: [() => void]) =>
    require("./helpers/zonesMockSetup").mockUnsubscribeFromTokenAvailable(...args),
}));

// ── apiBase mock ─────────────────────────────────────────────────────────────
jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://localhost:3001" }));

// ── Setup / teardown ──────────────────────────────────────────────────────────
beforeEach(() => { setupBeforeEach(); });

function publicZone(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    aisleId: "JEST-W",
    sectionNum: null,
    isInventory: true,
    svgX: 0,
    svgY: 0,
    svgWidth: 10,
    svgHeight: 10,
    sortOrder: 0,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function setZoneResponse(zones: Array<Record<string, unknown>>): void {
  mockFetchWithAuth.mockImplementation(async (url) => {
    if (String(url).endsWith("/warehouse-zones")) {
      return { ok: true, json: async () => ({ zones }) } as Response;
    }
    return { ok: false, status: 503 } as Response;
  });
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("useWarehouseZones — cold-start auth suppression", () => {
  it("keeps public collision identities unique and stable across refresh, reorder, and cache reload", async () => {
    const duplicateA = publicZone();
    const duplicateB = publicZone({ createdAt: "2024-02-01T00:00:00.000Z" });
    const duplicateSignature = JSON.stringify(Object.fromEntries(
      Object.keys(duplicateA).sort().map((key) => [key, duplicateA[key]]),
    ));
    const oldDerivedKey = "JEST-W:none:0:0:10:10:0";
    const collidingGeneratedId = `zone-local:${JSON.stringify([
      oldDerivedKey, duplicateSignature, 2, 0,
    ])}`;
    const reservedIdZone = publicZone({ id: collidingGeneratedId, aisleId: "ID-COLLISION" });
    const numericId = publicZone({ id: 7, createdAt: "2024-03-01T00:00:00.000Z" });
    const stringId = publicZone({ id: "7", createdAt: "2024-04-01T00:00:00.000Z" });
    const keptId = publicZone({ id: "stable-zone", aisleId: "OTHER" });
    let responseZones = [
      duplicateA, duplicateB, { ...duplicateA }, numericId, stringId, keptId, reservedIdZone,
    ];
    setZoneResponse(responseZones);

    const firstHook = renderHook(() => useWarehouseZones());
    await flushPromises();
    const firstZones = firstHook.result.current.zones;
    const stringKeys = firstZones.map((zone) => String(zone.id));
    expect(firstZones).toHaveLength(responseZones.length);
    expect(new Set(stringKeys).size).toBe(firstZones.length);
    expect(stringKeys.filter((id) => id === oldDerivedKey)).toHaveLength(1);
    expect(firstZones.find((zone) => zone.aisleId === "OTHER")?.id).toBe("stable-zone");
    expect(firstZones.find((zone) => zone.aisleId === "ID-COLLISION")?.id)
      .toBe(collidingGeneratedId);
    expect(firstZones.some((zone) => zone.aisleId === "JEST-W" && zone.id === collidingGeneratedId))
      .toBe(false);
    expect(firstZones.filter((zone) => String(zone.id) === "7")).toHaveLength(1);

    const publicIdentity = (zone: (typeof firstZones)[number]) =>
      `${zone.aisleId}:${zone.createdAt ?? ""}`;
    const firstIdentityByPublicFields = new Map(
      firstZones.filter((zone) => zone.aisleId === "JEST-W")
        .map((zone) => [publicIdentity(zone), String(zone.id)]),
    );
    const duplicateAIds = firstZones
      .filter((zone) => zone.aisleId === "JEST-W" && zone.createdAt === duplicateA.createdAt)
      .map((zone) => String(zone.id))
      .sort();
    expect(duplicateAIds).toHaveLength(2);

    const unrelated = publicZone({ aisleId: "UNRELATED", svgX: 100 });
    responseZones = [
      unrelated, stringId, duplicateB, { ...duplicateA }, keptId, numericId, duplicateA, reservedIdZone,
    ];
    setZoneResponse(responseZones);
    await act(async () => { await firstHook.result.current.refetch(); });
    const refreshedZones = firstHook.result.current.zones;
    expect(refreshedZones).toHaveLength(responseZones.length);
    expect(new Set(refreshedZones.map((zone) => String(zone.id))).size).toBe(refreshedZones.length);
    expect(refreshedZones.filter((zone) => zone.aisleId === "JEST-W")
      .map((zone) => [publicIdentity(zone), String(zone.id)]))
      .toEqual(expect.arrayContaining([...firstIdentityByPublicFields.entries()]));
    expect(refreshedZones.filter((zone) => zone.createdAt === duplicateA.createdAt)
      .filter((zone) => zone.aisleId === "JEST-W")
      .map((zone) => String(zone.id)).sort()).toEqual(duplicateAIds);

    const cached = JSON.parse(mockSetItem.mock.calls.at(-1)![1]) as { zones: typeof refreshedZones };
    expect(cached.zones).toEqual(refreshedZones);
    expect(new Set(cached.zones.map((zone) => String(zone.id))).size).toBe(cached.zones.length);
    act(() => { firstHook.unmount(); });

    mockGetItem.mockResolvedValue(JSON.stringify(cached));
    mockFetchWithAuth.mockRejectedValue(new Error("offline"));
    const cachedHook = renderHook(() => useWarehouseZones());
    await flushPromises();
    expect(cachedHook.result.current.zones).toEqual(refreshedZones);
    act(() => { cachedHook.unmount(); });
  });

  it("repairs legacy cached duplicate IDs without dropping rows and keeps the repaired cache idempotent", async () => {
    const legacyZones = [
      publicZone({ id: 31, createdAt: "2024-01-01T00:00:00.000Z" }),
      publicZone({ id: "31", createdAt: "2024-02-01T00:00:00.000Z" }),
      publicZone({ id: 31, createdAt: "2024-01-01T00:00:00.000Z" }),
      publicZone({ id: "legacy-stable", aisleId: "LEGACY" }),
    ];
    mockGetItem.mockResolvedValue(JSON.stringify({ zones: legacyZones }));
    mockFetchWithAuth.mockRejectedValue(new Error("offline"));

    const firstHook = renderHook(() => useWarehouseZones());
    await flushPromises();
    const repairedZones = firstHook.result.current.zones;
    expect(repairedZones).toHaveLength(legacyZones.length);
    expect(new Set(repairedZones.map((zone) => String(zone.id))).size).toBe(legacyZones.length);
    expect(repairedZones.filter((zone) => String(zone.id) === "31")).toHaveLength(1);
    expect(repairedZones.find((zone) => zone.aisleId === "LEGACY")?.id).toBe("legacy-stable");
    act(() => { firstHook.unmount(); });

    mockGetItem.mockResolvedValue(JSON.stringify({ zones: repairedZones }));
    const cachedHook = renderHook(() => useWarehouseZones());
    await flushPromises();
    expect(cachedHook.result.current.zones).toEqual(repairedZones);
    act(() => { cachedHook.unmount(); });
  });

  it("keeps cached valid calibration when one refresh request fails, and replaces it on recovery", async () => {
    const savedAnchors = [
      { id: 1, name: "A", svgX: 10, svgY: 20, worldX: 5, worldY: 10 },
      { id: 2, name: "B", svgX: 30, svgY: 20, worldX: 15, worldY: 10 },
      { id: 3, name: "C", svgX: 10, svgY: 40, worldX: 5, worldY: 20 },
    ];
    const savedAlignment = { translateX: 8, translateY: -3, scale: 1.1 };
    mockGetItem.mockResolvedValue(JSON.stringify({
      zones: SAMPLE_ZONES, anchors: savedAnchors,
      alignment: savedAlignment, alignmentStale: true,
    }));
    mockGetAuthToken.mockReturnValue("auth-token-abc");
    mockFetchWithAuth.mockImplementation(async (url) => {
      if (String(url).endsWith("/warehouse-zones")) {
        return { ok: true, json: async () => ({ zones: SAMPLE_ZONES }) } as Response;
      }
      if (String(url).endsWith("/alignment")) {
        return { ok: true, headers: { get: () => null }, json: async () => savedAlignment } as unknown as Response;
      }
      throw new Error("Temporary anchor outage");
    });
    const { result } = renderHook(() => useWarehouseZones());
    await flushPromises();
    expect(result.current.anchors).toEqual(savedAnchors);
    expect(result.current.alignment).toEqual(savedAlignment);
    expect(result.current.calibrationFetchWarning).toBe(true);
    expect(result.current.alignmentStale).toBe(false);
    const cached = JSON.parse(mockSetItem.mock.calls.at(-1)![1]);
    expect(cached.anchors).toEqual(savedAnchors);
    mockFetchWithAuth.mockImplementation(async (url) => {
      if (String(url).endsWith("/warehouse-zones")) {
        return { ok: true, json: async () => ({ zones: SAMPLE_ZONES }) } as Response;
      }
      if (String(url).endsWith("/alignment")) {
        return { ok: true, headers: { get: () => null }, json: async () => savedAlignment } as unknown as Response;
      }
      return { ok: true, json: async () => ({ anchors: [] }) } as Response;
    });
    await act(async () => { await result.current.refetch(); });
    expect(result.current.anchors).toEqual([]);
    expect(result.current.calibrationFetchWarning).toBe(false);
  });

  // ── 1. No token + 401 → error stays false ────────────────────────────────

  describe("no token present and fetch returns 401", () => {
    it("keeps error=false and loading=false after the 401 (no false-alarm badge)", async () => {
      mockGetAuthToken.mockReturnValue(null);
      mockFetchWithAuth.mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({}),
      } as Response);

      const { result } = renderHook(() => useWarehouseZones());
      await flushPromises();

      expect(result.current.error).toBe(false);
      expect(result.current.loading).toBe(false);
      expect(result.current.zones).toEqual([]);
    });
  });

  // ── 2. No token + 401 → token arrives → retry succeeds ───────────────────

  describe("no token → token becomes available → retry succeeds", () => {
    it("keeps error=false and populates zones once auth settles", async () => {
      // Phase 1: cold start — no token, server returns 401.
      mockGetAuthToken.mockReturnValue(null);
      mockFetchWithAuth.mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({}),
      } as Response);

      const { result } = renderHook(() => useWarehouseZones());
      await flushPromises();

      expect(result.current.error).toBe(false);
      // The hook must have registered exactly one token-available subscriber.
      expect(mockSubscribeToTokenAvailable).toHaveBeenCalledTimes(1);

      // Phase 2: token arrives, retry fetch succeeds.
      mockGetAuthToken.mockReturnValue("auth-token-abc");
      mockFetchWithAuth.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ zones: SAMPLE_ZONES }),
      } as Response);

      const tokenAvailableHandler =
        mockSubscribeToTokenAvailable.mock.calls[0]![0];

      await act(async () => {
        tokenAvailableHandler();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.error).toBe(false);
      expect(result.current.zones).toEqual(SAMPLE_ZONES);
      expect(result.current.loading).toBe(false);
    });
  });

  // ── 3. Non-auth network error, no cache → error becomes true ─────────────

  describe("non-auth network error with no cached data", () => {
    it("surfaces error=true so a real failure is not silently swallowed", async () => {
      // A token is present, so this is not an auth-related failure.
      mockGetAuthToken.mockReturnValue("auth-token-abc");
      mockFetchWithAuth.mockRejectedValue(new Error("Network failure"));

      const { result } = renderHook(() => useWarehouseZones());
      await flushPromises();

      expect(result.current.error).toBe(true);
      expect(result.current.zones).toEqual([]);
      expect(result.current.loading).toBe(false);
    });

    it("surfaces error=true for a non-401 HTTP error (e.g. 500) when no cache is present", async () => {
      mockGetAuthToken.mockReturnValue("auth-token-abc");
      mockFetchWithAuth.mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      } as Response);

      const { result } = renderHook(() => useWarehouseZones());
      await flushPromises();

      expect(result.current.error).toBe(true);
      expect(result.current.zones).toEqual([]);
      expect(result.current.loading).toBe(false);
    });
  });

  // ── 4. Network error when cached data is already loaded → error stays false

  describe("network error when cached zones are present", () => {
    it("keeps error=false so the offline map stays usable after a background-refresh failure", async () => {
      // Cache already has zones from a prior successful fetch.
      mockGetItem.mockResolvedValue(JSON.stringify({ zones: SAMPLE_ZONES }));

      // Background refresh fails with a network error.
      mockGetAuthToken.mockReturnValue("auth-token-abc");
      mockFetchWithAuth.mockRejectedValue(new Error("Network failure"));

      const { result } = renderHook(() => useWarehouseZones());
      await flushPromises();

      expect(result.current.error).toBe(false);
      // Cached zones are still served.
      expect(result.current.zones).toEqual(SAMPLE_ZONES);
      expect(result.current.loading).toBe(false);
    });
  });
});

// ── Cleanup / unmount ─────────────────────────────────────────────────────────

describe("useWarehouseZones — cleanup on unmount", () => {
  beforeEach(() => {
    mockGetItem.mockReset();
    mockGetItem.mockResolvedValue(null);
    mockSetItem.mockReset();
    mockSetItem.mockResolvedValue(undefined);
    mockFetchWithAuth.mockReset();
    mockGetAuthToken.mockReset();
    mockGetAuthToken.mockReturnValue("auth-token-abc");
    mockSubscribeToTokenAvailable.mockReset();
    mockUnsubscribeFromTokenAvailable.mockReset();
    mockRetryAsync.mockReset();
    mockRetryAsync.mockImplementation(
      (fn: (attempt: number) => Promise<unknown>) => fn(0),
    );
    // Clear the AppState.addEventListener call history between tests.
    (AppState.addEventListener as jest.Mock).mockClear();
  });

  // ── 5. In-flight fetch → no setState after unmount ───────────────────────

  describe("fetch in flight when component unmounts", () => {
    it("does not update state after unmount when the in-flight fetch resolves late", async () => {
      // Set up a deferred fetch that we resolve manually after unmount.
      let resolveRequest!: () => void;
      const deferredFetch = new Promise<Response>((res) => {
        resolveRequest = () =>
          res({
            ok: true,
            status: 200,
            json: async () => ({ zones: SAMPLE_ZONES }),
          } as Response);
      });
      mockFetchWithAuth.mockReturnValue(deferredFetch);

      const { unmount, result } = renderHook(() => useWarehouseZones());

      // Unmount while the fetch is still in flight.
      act(() => {
        unmount();
      });

      // Now resolve the fetch — mountedRef.current is already false.
      await act(async () => {
        resolveRequest();
        await new Promise<void>((r) => setTimeout(r, 0));
      });

      // The cache write is outside the mountedRef guard, so it proves the
      // fetch actually completed and the guard was exercised.
      expect(mockSetItem).toHaveBeenCalledTimes(1);

      // No state update fired: zones remain at their initial empty value.
      expect(result.current.zones).toEqual([]);
    });
  });

  // ── 6. AppState subscription is cleaned up on unmount ────────────────────

  describe("AppState subscription cleanup", () => {
    it("calls sub.remove() when the component unmounts", async () => {
      const mockRemove = jest.fn();
      (AppState.addEventListener as jest.Mock).mockReturnValueOnce({
        remove: mockRemove,
      });

      mockFetchWithAuth.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ zones: SAMPLE_ZONES }),
      } as Response);

      const { unmount } = renderHook(() => useWarehouseZones());
      await flushPromises();

      act(() => {
        unmount();
      });

      expect(mockRemove).toHaveBeenCalledTimes(1);
    });
  });

  // ── 7. unsubscribeFromTokenAvailable called with the correct handler ──────

  describe("tokenAvailable subscription cleanup", () => {
    it("calls unsubscribeFromTokenAvailable with the same handler that was subscribed", async () => {
      mockFetchWithAuth.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ zones: SAMPLE_ZONES }),
      } as Response);

      const { unmount } = renderHook(() => useWarehouseZones());
      await flushPromises();

      // Capture the handler reference that was passed to subscribe.
      expect(mockSubscribeToTokenAvailable).toHaveBeenCalledTimes(1);
      const subscribedHandler = mockSubscribeToTokenAvailable.mock.calls[0]![0];

      act(() => {
        unmount();
      });

      expect(mockUnsubscribeFromTokenAvailable).toHaveBeenCalledTimes(1);
      expect(mockUnsubscribeFromTokenAvailable).toHaveBeenCalledWith(
        subscribedHandler,
      );
    });
  });
});
