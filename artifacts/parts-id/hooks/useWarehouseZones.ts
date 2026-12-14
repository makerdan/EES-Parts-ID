/**
 * useWarehouseZones — fetches warehouse zone definitions from the API.
 *
 * Behaviour:
 * - Returns cached data immediately if available.
 * - Starts a background fetch to keep data fresh; skips if a fetch completed
 *   within the last FOREGROUND_REFETCH_TTL_MS (2 minutes) to avoid hammering
 *   the server on every foreground resume.
 * - Skips duplicate in-flight fetches (fetchingRef guard).
 * - Re-fetches on app foreground only when data is stale per TTL.
 * - Token-available re-fetch is skipped when a fetch is already in-flight.
 * - Caller can trigger an explicit refresh via `refetch()` (e.g. on tab focus).
 * - Error badge is suppressed when cached zones are already loaded — the map
 *   works offline as long as a prior successful fetch has been cached.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { API_BASE } from "@/utils/apiBase";
import { fetchWithAuth, getAuthToken, subscribeToTokenAvailable, unsubscribeFromTokenAvailable } from "@/utils/appAuth";
import { retryAsync } from "@/utils/retryAsync";

export const ZONES_CACHE_KEY = "parts_id_warehouse_zones_v1";

/** Minimum time between foreground-triggered re-fetches (2 minutes). */
const FOREGROUND_REFETCH_TTL_MS = 2 * 60 * 1000;

function isTransientZoneStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export type ZoneId = number | string;

export type ApiWarehouseZone = {
  /** Database ids are not part of the public API; this is client-local when derived. */
  id: ZoneId;
  aisleId: string;
  sectionNum: number | null;
  isInventory: boolean;
  svgX: number;
  svgY: number;
  svgWidth: number;
  svgHeight: number;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
};

/** A saved anchor point mapping an SVG coordinate to a world (zone-space) coordinate. */
export type MapAnchorRow = {
  /** Database ids are not part of the public API; this is client-local when derived. */
  id: ZoneId;
  name: string;
  svgX: number;
  svgY: number;
  worldX: number;
  worldY: number;
  updatedAt?: string;
};

/** Global zone-layer calibration offset applied uniformly to every zone. */
export type ZoneAlignment = {
  translateX: number;
  translateY: number;
  scale: number;
};

/** Identity offset — no shift, no scale — used until a value is loaded. */
export const IDENTITY_ALIGNMENT: ZoneAlignment = { translateX: 0, translateY: 0, scale: 1 };

/** Coerces an unknown API/cache value into a safe ZoneAlignment (falls back to identity). */
function normalizeAlignment(v: unknown): ZoneAlignment {
  const o = (v ?? {}) as Partial<ZoneAlignment>;
  const tx = typeof o.translateX === "number" && Number.isFinite(o.translateX) ? o.translateX : 0;
  const ty = typeof o.translateY === "number" && Number.isFinite(o.translateY) ? o.translateY : 0;
  const s = typeof o.scale === "number" && Number.isFinite(o.scale) && o.scale > 0 ? o.scale : 1;
  return { translateX: tx, translateY: ty, scale: s };
}

type ZoneCache = {
  zones: Array<ApiWarehouseZone>;
  alignment?: ZoneAlignment;
  alignmentStale?: boolean;
  anchors?: Array<MapAnchorRow>;
};

function publicZoneId(zone: Omit<ApiWarehouseZone, "id">): string {
  return [
    zone.aisleId,
    zone.sectionNum ?? "none",
    zone.svgX,
    zone.svgY,
    zone.svgWidth,
    zone.svgHeight,
    zone.sortOrder,
  ].join(":");
}

type ZoneIdentityCandidate = {
  zone: Record<string, unknown>;
  originalId: ZoneId;
  hasOriginalId: boolean;
  baseKey: string;
  signature: string;
  index: number;
};

function stableIdentityValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableIdentityValue);
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record).sort().map((key) => [key, stableIdentityValue(record[key])]),
    );
  }
  return value;
}

function zoneIdentitySignature(zone: Record<string, unknown>): string {
  const fields = Object.fromEntries(
    Object.keys(zone)
      .filter((key) => key !== "id")
      .sort()
      .map((key) => [key, stableIdentityValue(zone[key])]),
  );
  return JSON.stringify(fields);
}

function compareZoneCandidates(a: ZoneIdentityCandidate, b: ZoneIdentityCandidate): number {
  if (a.hasOriginalId !== b.hasOriginalId) return a.hasOriginalId ? -1 : 1;
  if (a.signature !== b.signature) return a.signature < b.signature ? -1 : 1;
  const aType = typeof a.originalId;
  const bType = typeof b.originalId;
  if (aType !== bType) return aType < bType ? -1 : 1;
  return 0;
}

function collisionZoneId(baseKey: string, signature: string, occurrence: number, attempt: number): string {
  return `zone-local:${JSON.stringify([baseKey, signature, occurrence, attempt])}`;
}

export function normalizeZones(rawZones: unknown): Array<ApiWarehouseZone> {
  if (!Array.isArray(rawZones)) return [];
  const zones = rawZones.filter((zone): zone is Omit<ApiWarehouseZone, "id"> & Partial<Pick<ApiWarehouseZone, "id">> => {
    return Boolean(zone && typeof zone === "object");
  });
  const candidates: Array<ZoneIdentityCandidate> = zones.map((zone, index) => {
    const hasOriginalId = typeof zone.id === "number" || typeof zone.id === "string";
    const originalId = hasOriginalId ? zone.id as ZoneId : publicZoneId(zone);
    return {
      zone: zone as Record<string, unknown>,
      originalId,
      hasOriginalId,
      baseKey: String(originalId),
      signature: zoneIdentitySignature(zone as Record<string, unknown>),
      index,
    };
  });

  // React compares keys as strings. Reserve every supplied/base key before
  // deriving suffixes so a generated identity cannot shadow another input ID.
  const reservedKeys = new Set(candidates.map((candidate) => candidate.baseKey));
  const groups = new Map<string, Array<ZoneIdentityCandidate>>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.baseKey) ?? [];
    group.push(candidate);
    groups.set(candidate.baseKey, group);
  }

  const normalizedIds = new Array<ZoneId>(candidates.length);
  const usedKeys = new Set<string>();
  for (const [baseKey, group] of groups) {
    if (group.length === 1) {
      const candidate = group[0]!;
      normalizedIds[candidate.index] = candidate.originalId;
      usedKeys.add(baseKey);
      continue;
    }

    const ordered = [...group].sort(compareZoneCandidates);
    const primary = ordered.find((candidate) => candidate.hasOriginalId) ?? ordered[0]!;
    const occurrenceBySignature = new Map<string, number>();
    for (const candidate of ordered) {
      const occurrence = (occurrenceBySignature.get(candidate.signature) ?? 0) + 1;
      occurrenceBySignature.set(candidate.signature, occurrence);
      if (candidate === primary) {
        normalizedIds[candidate.index] = candidate.originalId;
        usedKeys.add(baseKey);
        continue;
      }

      let attempt = 0;
      let id = collisionZoneId(baseKey, candidate.signature, occurrence, attempt);
      while (reservedKeys.has(id) || usedKeys.has(id)) {
        attempt += 1;
        id = collisionZoneId(baseKey, candidate.signature, occurrence, attempt);
      }
      normalizedIds[candidate.index] = id;
      usedKeys.add(id);
    }
  }

  return candidates.map((candidate) => ({
    ...candidate.zone,
    id: normalizedIds[candidate.index]!,
  })) as Array<ApiWarehouseZone>;
}

function normalizeAnchors(rawAnchors: unknown): Array<MapAnchorRow> {
  if (!Array.isArray(rawAnchors)) return [];
  return rawAnchors.filter((anchor): anchor is Omit<MapAnchorRow, "id"> & Partial<Pick<MapAnchorRow, "id">> => {
    return Boolean(anchor && typeof anchor === "object");
  }).map((anchor) => ({
    ...anchor,
    id: typeof anchor.id === "number" || typeof anchor.id === "string"
      ? anchor.id
      : `anchor:${anchor.name}`,
  }));
}

export function useWarehouseZones() {
  const [zones, setZones] = useState<Array<ApiWarehouseZone>>([]);
  const [alignment, setAlignment] = useState<ZoneAlignment>(IDENTITY_ALIGNMENT);
  const [alignmentStale, setAlignmentStale] = useState(false);
  const [anchors, setAnchors] = useState<Array<MapAnchorRow>>([]);
  const [calibrationFetchWarning, setCalibrationFetchWarning] = useState(false);
  const calibrationRef = useRef({
    alignment: IDENTITY_ALIGNMENT, stale: false, anchors: [] as Array<MapAnchorRow>,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const mountedRef = useRef(true);
  const fetchingRef = useRef(false);
  // Timestamp (Date.now()) of the last successful background fetch.
  // Used by the foreground AppState listener to skip re-fetches that are
  // younger than FOREGROUND_REFETCH_TTL_MS.
  const lastFetchedAtRef = useRef<number | null>(null);
  // True once we have zones from either cache or a successful fetch.
  // When true, background-refresh failures are silent (map works offline).
  const hasDataRef = useRef(false);
  // True when a 401 was received while hasDataRef is already true (mid-session
  // token expiry). The tokenAvailable subscriber uses this to trigger a reload
  // even though we already have cached data, so fresh data arrives once the
  // user re-authenticates instead of waiting for the next foreground event.
  const tokenExpiredMidSessionRef = useRef(false);

  const refetch = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    // Capture token presence before the fetch begins.  This lets us tell the
    // difference between two superficially similar failure modes that both
    // end with getAuthToken() === null by the time the catch block runs:
    //
    //   • Cold-start race: no token was ever present → suppress the error badge
    //     and wait for the tokenAvailable subscriber to re-fire once the token
    //     arrives.  Showing a badge here would be a false alarm.
    //
    //   • Mid-session expiry with no cache: a token WAS present when we fired
    //     but the server returned 401 and onUnauthorized cleared it.  The user
    //     has no cached data to fall back on, so the map is genuinely broken
    //     and the error badge should appear.
    const hadToken = getAuthToken() !== null;
    try {
      // Zones are critical; a transient calibration read must not replace
      // previously loaded anchors with an empty set during a refresh.
      const [data, freshAlignment, freshAnchors] = await Promise.all([
        retryAsync(async () => {
          const res = await fetchWithAuth(`${API_BASE}/warehouse-zones`);
          if (!res.ok) {
            const error = new Error(`HTTP ${res.status}`);
            if (isTransientZoneStatus(res.status)) throw error;
            return { ok: false as const, error };
          }
          const json = (await res.json()) as { zones?: unknown };
          return { ok: true as const, zones: normalizeZones(json.zones) };
        }).then((result) => {
          if (!result.ok) throw result.error;
          return { zones: result.zones };
        }),
        (async (): Promise<{ alignment: ZoneAlignment; stale: boolean } | null> => {
          try {
            const res = await fetchWithAuth(`${API_BASE}/warehouse-zones/alignment`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const stale = res.headers.get("X-Alignment-Warning") === "stored-out-of-range";
            return { alignment: normalizeAlignment(await res.json()), stale };
          } catch {
            return null;
          }
        })(),
        (async (): Promise<Array<MapAnchorRow> | null> => {
          try {
            const res = await fetchWithAuth(`${API_BASE}/warehouse-zones/anchors`);
            if (!res.ok) return null;
            const json = (await res.json()) as { anchors?: unknown };
            return normalizeAnchors(json.anchors);
          } catch {
            return null;
          }
        })(),
      ]);
      const alignmentData = freshAlignment ?? calibrationRef.current;
      const anchorsData = freshAnchors ?? calibrationRef.current.anchors;
      if (mountedRef.current) {
        calibrationRef.current = {
          alignment: alignmentData.alignment, stale: alignmentData.stale, anchors: anchorsData,
        };
        setZones(data.zones);
        setAlignment(alignmentData.alignment);
        setAlignmentStale(alignmentData.stale);
        setAnchors(anchorsData);
        setCalibrationFetchWarning(freshAlignment === null || freshAnchors === null);
        setError(false);
        setLoading(false);
        hasDataRef.current = true;
        tokenExpiredMidSessionRef.current = false;
        lastFetchedAtRef.current = Date.now();
      }
      const entry: ZoneCache = {
        zones: data.zones, alignment: alignmentData.alignment,
        alignmentStale: alignmentData.stale, anchors: anchorsData,
      };
      await AsyncStorage.setItem(ZONES_CACHE_KEY, JSON.stringify(entry)).catch(() => {});
    } catch (err) {
      if (mountedRef.current) {
        const is401 = err instanceof Error && err.message === "HTTP 401";
        // True cold-start race: no token was present before the fetch, so the
        // tokenAvailable subscriber will re-fire when auth settles.
        const isColdStartRace = !hadToken;
        // Suppress the error badge when:
        //   • we already have cached data (the map is still usable), OR
        //   • it is a genuine cold-start race (token not yet issued).
        // In all other cases surface the error so the user is not left staring
        // at an empty, badge-free map with no way to know something is wrong.
        const suppressError = hasDataRef.current || isColdStartRace;
        if (!suppressError) {
          setError(true);
        }
        // Mid-session expiry: we already have data but the token just expired.
        // Mark it so the tokenAvailable subscriber will reload once a new token
        // arrives (e.g. after the user re-authenticates).
        if (hasDataRef.current && (is401 || isColdStartRace)) {
          tokenExpiredMidSessionRef.current = true;
        }
        setLoading(false);
      }
    } finally {
      fetchingRef.current = false;
    }
  }, []);

  // Initial load: serve cache immediately, then background-refresh.
  useEffect(() => {
    mountedRef.current = true;

    (async () => {
      try {
        const raw = await AsyncStorage.getItem(ZONES_CACHE_KEY);
        if (raw) {
          const cached: ZoneCache = JSON.parse(raw);
          if (mountedRef.current) {
            setZones(normalizeZones(cached.zones));
            setAlignment(normalizeAlignment(cached.alignment));
            setAlignmentStale(cached.alignmentStale === true);
            const cachedAnchors = normalizeAnchors(cached.anchors);
            setAnchors(cachedAnchors);
            calibrationRef.current = {
              alignment: normalizeAlignment(cached.alignment),
              stale: cached.alignmentStale === true, anchors: cachedAnchors,
            };
            setLoading(false);
            hasDataRef.current = true;
          }
        }
      } catch { /* ignore corrupt cache */ }

      refetch();
    })();

    return () => { mountedRef.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch when app returns to foreground, but only if data is older than
  // FOREGROUND_REFETCH_TTL_MS. This prevents hammering the server on every
  // short app-switch (e.g. copy-paste from another app).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state: AppStateStatus) => {
      if (state !== "active") return;
      const lastFetchedAt = lastFetchedAtRef.current;
      if (lastFetchedAt !== null && Date.now() - lastFetchedAt < FOREGROUND_REFETCH_TTL_MS) {
        return;
      }
      refetch();
    });
    return () => sub.remove();
  }, [refetch]);

  // Re-fetch once auth settles in two cases:
  //   1. Cold-start race: initial fetch fired before a token was available.
  //   2. Mid-session expiry: a 401 was received while zones were already loaded,
  //      meaning the token expired and was cleared by onUnauthorized. We reload
  //      once the user re-authenticates so fresh data arrives promptly.
  // Routine background token refreshes (token still present) do NOT trigger
  // a reload — the guard ensures this only fires after a null→non-null transition.
  // Additionally, if a fetch is already in-flight (e.g. the mount effect started
  // one before the token settled), we skip the redundant call entirely rather
  // than relying solely on the fetchingRef guard inside refetch.
  useEffect(() => {
    const handleTokenAvailable = () => {
      if (fetchingRef.current) return;
      if (!hasDataRef.current || tokenExpiredMidSessionRef.current) {
        refetch();
      }
    };
    subscribeToTokenAvailable(handleTokenAvailable);
    return () => unsubscribeFromTokenAvailable(handleTokenAvailable);
  }, [refetch]);

  return { zones, alignment, alignmentStale, anchors, calibrationFetchWarning, loading, error, refetch };
}
