/**
 * useMapAnchors — fetches and mutates map anchor-point calibration data.
 *
 * Anchors are only fetched when the user is an admin (adminToken required).
 * The hook exposes:
 *   anchors       — the current 0–3 saved anchor rows
 *   upsertAnchor  — save or update a slot (1, 2, or 3)
 *   deleteAnchor  — clear a slot (1, 2, or 3)
 *   refetch       — manual refresh
 *   loading       — true while the first fetch is in-flight
 *   error         — true if the last fetch failed
 */
import type { AdminMapAnchorSetBody } from "@workspace/api-client-react";
import { replaceAdminMapAnchors } from "@workspace/api-client-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { API_BASE } from "@/utils/apiBase";
import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithAuth } from "@/utils/appAuth";

export interface MapAnchor {
  id: number;
  name: string;
  svgX: number;
  svgY: number;
  worldX: number;
  worldY: number;
  updatedAt: string;
}

export interface UpsertAnchorPayload {
  name: string;
  svgX: number;
  svgY: number;
  worldX: number;
  worldY: number;
}

export type ReplaceAnchorSetPayload = AdminMapAnchorSetBody;

export type AnchorMutationResult =
  | { ok: true }
  | { ok: false; kind: "retryable" }
  | { ok: false; kind: "rejected"; message: string };

/**
 * Save-all outcome. A "rejected" failure is a server validation response that
 * resending the same request cannot fix; "retryable" covers network errors,
 * timeouts, server errors and authentication problems.
 */
export type AnchorSetMutationResult =
  | { ok: true }
  | { ok: false; kind: "retryable" }
  | { ok: false; kind: "rejected"; message: string };

const RETRYABLE_CLIENT_STATUSES = new Set([401, 403, 408, 429]);

function errorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("status" in error)) return null;
  return typeof error.status === "number" ? error.status : null;
}

function serverErrorMessage(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("data" in error)) return null;
  const data = error.data;
  if (typeof data === "string") return data.trim() || null;
  if (typeof data !== "object" || data === null || !("error" in data)) return null;
  return typeof data.error === "string" && data.error.trim() ? data.error.trim() : null;
}

function isValidationRejection(status: number | null): status is number {
  return status !== null && status >= 400 && status < 500 && !RETRYABLE_CLIENT_STATUSES.has(status);
}

async function mutationFailureResult(res: Response): Promise<AnchorMutationResult> {
  if (!isValidationRejection(res.status)) return { ok: false, kind: "retryable" };

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    // Keep the status fallback for non-JSON validation responses.
  }
  return {
    ok: false,
    kind: "rejected",
    message: serverErrorMessage({ data }) ?? `The server rejected the anchors (HTTP ${res.status}).`,
  };
}

export function useMapAnchors(adminToken: string | null) {
  const [anchors, setAnchors] = useState<Array<MapAnchor>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const controllersRef = useRef(new Set<AbortController>());
  const accessRef = useRef(Boolean(adminToken));
  const expiredTokenRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    accessRef.current = Boolean(adminToken) && adminToken !== expiredTokenRef.current;
  }, [adminToken]);
  const request = useCallback(async (url: string, init: RequestInit = {}) => {
    const controller = new AbortController();
    controllersRef.current.add(controller);
    try {
      return await fetchWithAuth(url, { ...init, signal: controller.signal }, DEFAULT_FETCH_TIMEOUT_MS);
    } finally {
      controllersRef.current.delete(controller);
    }
  }, []);

  const refetch = useCallback(async () => {
    if (!adminToken || !API_BASE || !accessRef.current) return;
    const generation = ++generationRef.current;
    setLoading(true);
    setError(false);
    try {
      const res = await request(`${API_BASE}/admin/map-anchors`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        expiredTokenRef.current = adminToken;
        accessRef.current = false;
        controllersRef.current.forEach(controller => controller.abort());
        if (mountedRef.current) { setAnchors([]); setLoading(false); }
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { anchors: Array<MapAnchor> };
      if (mountedRef.current && generation === generationRef.current && accessRef.current) {
        setAnchors(data.anchors);
        setError(false);
      }
    } catch {
      if (mountedRef.current && generation === generationRef.current && accessRef.current) setError(true);
    } finally {
      if (mountedRef.current && generation === generationRef.current) setLoading(false);
    }
  }, [adminToken, request]);

  useEffect(() => {
    const controllers = controllersRef.current;
    mountedRef.current = true;
    if (adminToken && accessRef.current) refetch();
    else { setAnchors([]); setLoading(false); setError(false); }
    return () => {
      mountedRef.current = false;
      // The generation belongs to this committed hook lifetime.
      generationRef.current += 1;
      controllers.forEach(controller => controller.abort());
    };
  }, [adminToken, refetch]);

  const upsertAnchor = useCallback(
    async (slot: 1 | 2 | 3, payload: UpsertAnchorPayload): Promise<AnchorMutationResult> => {
      if (!adminToken || !API_BASE || !accessRef.current) return { ok: false, kind: "retryable" };
      try {
        const res = await request(`${API_BASE}/admin/map-anchors/${slot}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(payload),
        });
        if (res.status === 401) {
          expiredTokenRef.current = adminToken;
          accessRef.current = false;
          controllersRef.current.forEach(controller => controller.abort());
          if (mountedRef.current) { setAnchors([]); setLoading(false); }
          return { ok: false, kind: "retryable" };
        }
        if (!res.ok) {
          return mutationFailureResult(res);
        }
        if (!mountedRef.current || !accessRef.current) return { ok: false, kind: "retryable" };
        await refetch();
        return mountedRef.current && accessRef.current
          ? { ok: true }
          : { ok: false, kind: "retryable" };
      } catch {
        return { ok: false, kind: "retryable" };
      }
    },
    [adminToken, refetch, request],
  );

  const replaceAnchorSet = useCallback(
    async (payload: ReplaceAnchorSetPayload): Promise<AnchorSetMutationResult> => {
      if (!adminToken || !API_BASE || !accessRef.current) return { ok: false, kind: "retryable" };
      const controller = new AbortController();
      controllersRef.current.add(controller);
      const requestOptions = {
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: controller.signal,
        timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
      };
      try {
        await replaceAdminMapAnchors(payload, requestOptions);
        if (!mountedRef.current || !accessRef.current) return { ok: false, kind: "retryable" };
        await refetch();
        return mountedRef.current && accessRef.current ? { ok: true } : { ok: false, kind: "retryable" };
      } catch (error) {
        const status = errorStatus(error);
        if (isValidationRejection(status)) {
          return {
            ok: false,
            kind: "rejected",
            message: serverErrorMessage(error) ?? `The server rejected the anchors (HTTP ${status}).`,
          };
        }
        if (status === 401) {
          expiredTokenRef.current = adminToken;
          accessRef.current = false;
          controllersRef.current.forEach((activeController) => activeController.abort());
          if (mountedRef.current) {
            setAnchors([]);
            setLoading(false);
          }
        }
        return { ok: false, kind: "retryable" };
      } finally {
        controllersRef.current.delete(controller);
      }
    },
    [adminToken, refetch],
  );

  const deleteAnchor = useCallback(
    async (slot: 1 | 2 | 3): Promise<AnchorMutationResult> => {
      if (!adminToken || !API_BASE || !accessRef.current) return { ok: false, kind: "retryable" };
      try {
        const res = await request(`${API_BASE}/admin/map-anchors/${slot}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        if (res.status === 401) {
          expiredTokenRef.current = adminToken;
          accessRef.current = false;
          controllersRef.current.forEach(controller => controller.abort());
          if (mountedRef.current) { setAnchors([]); setLoading(false); }
          return { ok: false, kind: "retryable" };
        }
        if (!res.ok) {
          return mutationFailureResult(res);
        }
        if (!mountedRef.current || !accessRef.current) return { ok: false, kind: "retryable" };
        await refetch();
        return mountedRef.current && accessRef.current
          ? { ok: true }
          : { ok: false, kind: "retryable" };
      } catch {
        return { ok: false, kind: "retryable" };
      }
    },
    [adminToken, refetch, request],
  );

  return { anchors, loading, error, refetch, upsertAnchor, replaceAnchorSet, deleteAnchor };
}
