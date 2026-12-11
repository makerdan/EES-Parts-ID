/**
 * @jest-environment jsdom
 *
 * Unit tests for useMapAnchors request and failure handling.
 *
 * Covered:
 *   - upsertAnchor: 200 OK → { ok: true }
 *   - upsertAnchor: 403/5xx server error → { ok: false }
 *   - deleteAnchor: 403/5xx server error → { ok: false }
 *   - refetch (GET): 403/5xx server error → error: true
 */

// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import { renderHook, act } from "@testing-library/react";
import {
  useMapAnchors,
  type ReplaceAnchorSetPayload,
  type UpsertAnchorPayload,
} from "../hooks/useMapAnchors";
import { setOnUnauthorized } from "../utils/appAuth";
import { TimeoutError } from "@workspace/api-client-react";

// ── apiBase mock ──────────────────────────────────────────────────────────────
jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://localhost:3001" }));

// ── Constants ─────────────────────────────────────────────────────────────────
const ADMIN_TOKEN = "test-admin-token";
const BASE = "http://localhost:3001";

const VALID_PAYLOAD: UpsertAnchorPayload = {
  name: "Entrance",
  svgX: 100,
  svgY: 200,
  worldX: 10,
  worldY: 20,
};

const VALID_ANCHOR_SET_PAYLOAD = { anchors: [] } as ReplaceAnchorSetPayload;

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeJsonResponse(status: number, body: unknown) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(typeof body === "string" ? body : JSON.stringify(body)),
  } as unknown as Response);
}

const flushPromises = () =>
  act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });

// ── Per-test setup ────────────────────────────────────────────────────────────

let mockFetch: jest.Mock;

beforeEach(() => {
  // Default: GET /admin/map-anchors returns empty list
  mockFetch = jest.fn().mockImplementation((_url: string, init?: RequestInit) => {
    if (init?.method === "PUT" || init?.method === "DELETE") {
      // Tests override this per-case — default: 200 OK
      return makeJsonResponse(200, {});
    }
    return makeJsonResponse(200, { anchors: [] });
  });
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterEach(() => {
  setOnUnauthorized(null);
  jest.clearAllMocks();
});

// =============================================================================
// upsertAnchor
// =============================================================================

describe("upsertAnchor — return values", () => {
  it("ends a timed-out map read, permits retry, and does not expire access", async () => {
    const expired = jest.fn();
    setOnUnauthorized(expired);
    mockFetch.mockRejectedValueOnce(new TimeoutError(30_000))
      .mockResolvedValueOnce(makeJsonResponse(200, { anchors: [] }));
    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe(true);
    await act(async () => { await result.current.refetch(); });
    expect(result.current.error).toBe(false);
    expect(expired).not.toHaveBeenCalled();
  });
  it("expires on a 401 map read and does not retry with the expired token", async () => {
    const expired = jest.fn();
    setOnUnauthorized(expired);
    mockFetch.mockResolvedValue(makeJsonResponse(401, {}));
    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();
    expect(expired).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(false);
    await act(async () => { await result.current.refetch(); });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it.each([403, 503])("keeps HTTP %i as a non-expiry map write error", async status => {
    const expired = jest.fn();
    setOnUnauthorized(expired);
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      makeJsonResponse(init?.method === "PUT" ? status : 200, init?.method === "PUT" ? {} : { anchors: [] }));
    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();
    await act(async () => {
      expect(await result.current.upsertAnchor(1, VALID_PAYLOAD)).toEqual({ ok: false, kind: "retryable" });
    });
    expect(expired).not.toHaveBeenCalled();
    // Unlike an expired token, this token can still retry the mutation.
    await act(async () => {
      expect(await result.current.upsertAnchor(1, VALID_PAYLOAD)).toEqual({ ok: false, kind: "retryable" });
    });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });
  it.each(["PUT", "DELETE"])("expires on %s 401 and stops refreshing", async method => {
    const expired = jest.fn();
    setOnUnauthorized(expired);
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      makeJsonResponse(init?.method === method ? 401 : 200, init?.method === method ? {} : { anchors: [] }));
    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();
    let outcome: Awaited<ReturnType<typeof result.current.upsertAnchor>> | undefined;
    await act(async () => {
      outcome = method === "PUT"
        ? await result.current.upsertAnchor(1, VALID_PAYLOAD)
        : await result.current.deleteAnchor(1);
    });
    expect(outcome).toEqual({ ok: false, kind: "retryable" });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(false);
  });
  it("returns { ok: true } when the server responds with 200", async () => {
    // Override PUT to return 200
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return makeJsonResponse(200, {});
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises(); // let initial GET settle

    let putResult!: Awaited<ReturnType<typeof result.current.upsertAnchor>>;
    await act(async () => {
      putResult = await result.current.upsertAnchor(1, VALID_PAYLOAD);
    });

    expect(putResult).toEqual({ ok: true });

    // Verify the PUT was sent to the correct URL
    const putCall = mockFetch.mock.calls.find(
      ([url, init]: [string, RequestInit]) =>
        (init?.method === "PUT") && String(url).includes(`${BASE}/admin/map-anchors/1`),
    );
    expect(putCall).toBeTruthy();
  });

  it("returns { ok: false } when PUT returns 403", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT")
        return makeJsonResponse(403, { error: "Admin access required" });
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    let putResult!: Awaited<ReturnType<typeof result.current.upsertAnchor>>;
    await act(async () => {
      putResult = await result.current.upsertAnchor(1, VALID_PAYLOAD);
    });

    expect(putResult).toEqual({ ok: false, kind: "retryable" });
  });

  it("returns { ok: false } when PUT returns a 5xx error", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT")
        return makeJsonResponse(500, { error: "Internal server error" });
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    let putResult!: Awaited<ReturnType<typeof result.current.upsertAnchor>>;
    await act(async () => {
      putResult = await result.current.upsertAnchor(1, VALID_PAYLOAD);
    });

    expect(putResult).toEqual({ ok: false, kind: "retryable" });
  });

  it("returns { ok: false } when PUT returns a different 403 body", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT")
        return makeJsonResponse(403, { code: "FORBIDDEN" });
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    let putResult!: Awaited<ReturnType<typeof result.current.upsertAnchor>>;
    await act(async () => {
      putResult = await result.current.upsertAnchor(1, VALID_PAYLOAD);
    });

    expect(putResult).toEqual({ ok: false, kind: "retryable" });
  });
});

// =============================================================================
// deleteAnchor
// =============================================================================

describe("deleteAnchor — return values", () => {
  it("returns { ok: false } when DELETE returns 403", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE")
        return makeJsonResponse(403, { error: "Admin access required" });
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    let delResult!: Awaited<ReturnType<typeof result.current.deleteAnchor>>;
    await act(async () => {
      delResult = await result.current.deleteAnchor(1);
    });

    expect(delResult).toEqual({ ok: false, kind: "retryable" });
  });

  it("returns { ok: true } when DELETE returns 200", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return makeJsonResponse(200, {});
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    let delResult!: Awaited<ReturnType<typeof result.current.deleteAnchor>>;
    await act(async () => {
      delResult = await result.current.deleteAnchor(1);
    });

    expect(delResult).toEqual({ ok: true });
  });

  it("returns { ok: false } when DELETE returns a 5xx error", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE")
        return makeJsonResponse(500, { error: "Server error" });
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    let delResult!: Awaited<ReturnType<typeof result.current.deleteAnchor>>;
    await act(async () => {
      delResult = await result.current.deleteAnchor(1);
    });

    expect(delResult).toEqual({ ok: false, kind: "retryable" });
  });
});

// =============================================================================
// replaceAnchorSet — retry and rejection classification
// =============================================================================

describe("replaceAnchorSet — failure classification", () => {
  it.each([401, 403, 408, 429, 500, 503])(
    "returns a retryable result for HTTP %i",
    async (status) => {
      mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
        init?.method === "PUT"
          ? makeJsonResponse(status, { error: `HTTP ${status} failure` })
          : makeJsonResponse(200, { anchors: [] }),
      );

      const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
      await flushPromises();

      await act(async () => {
        await expect(result.current.replaceAnchorSet(VALID_ANCHOR_SET_PAYLOAD)).resolves.toEqual({
          ok: false,
          kind: "retryable",
        });
      });
    },
  );

  it.each([
    ["network error", new TypeError("Network request failed")],
    ["request timeout", new TimeoutError(30_000)],
  ])("returns a retryable result for a thrown %s", async (_label, error) => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? Promise.reject(error)
        : makeJsonResponse(200, { anchors: [] }),
    );

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    await act(async () => {
      await expect(result.current.replaceAnchorSet(VALID_ANCHOR_SET_PAYLOAD)).resolves.toEqual({
        ok: false,
        kind: "retryable",
      });
    });
  });

  it.each([
    [400, "Anchor coordinates are invalid."],
    [422, "The anchor set is incomplete."],
  ])("returns the server's rejection text for HTTP %i", async (status, message) => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? makeJsonResponse(status, { error: message })
        : makeJsonResponse(200, { anchors: [] }),
    );

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    await act(async () => {
      await expect(result.current.replaceAnchorSet(VALID_ANCHOR_SET_PAYLOAD)).resolves.toEqual({
        ok: false,
        kind: "rejected",
        message,
      });
    });
  });

  it("uses fallback rejection text when the server has no error message", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? makeJsonResponse(400, {})
        : makeJsonResponse(200, { anchors: [] }),
    );

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    await act(async () => {
      await expect(result.current.replaceAnchorSet(VALID_ANCHOR_SET_PAYLOAD)).resolves.toEqual({
        ok: false,
        kind: "rejected",
        message: "The server rejected the anchors (HTTP 400).",
      });
    });
  });

  it("clears session-scoped anchors after a save-all 401", async () => {
    const savedAnchor = {
      id: 1,
      name: "Entrance",
      svgX: 100,
      svgY: 200,
      worldX: 10,
      worldY: 20,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? makeJsonResponse(401, { error: "Sign in again." })
        : makeJsonResponse(200, { anchors: [savedAnchor] }),
    );

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();
    expect(result.current.anchors).toEqual([savedAnchor]);

    await act(async () => {
      await expect(result.current.replaceAnchorSet(VALID_ANCHOR_SET_PAYLOAD)).resolves.toEqual({
        ok: false,
        kind: "retryable",
      });
    });

    expect(result.current.anchors).toEqual([]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

// =============================================================================
// refetch / GET failures
// =============================================================================

describe("refetch (GET) — failures", () => {
  it("sets error=true when GET /admin/map-anchors returns 403", async () => {
    mockFetch.mockImplementation(() =>
      makeJsonResponse(403, { error: "Admin access required" }),
    );

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    expect(result.current.error).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("sets error=true when GET returns a 5xx error", async () => {
    mockFetch.mockImplementation(() =>
      makeJsonResponse(500, { error: "Internal error" }),
    );

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();

    expect(result.current.error).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("clears the generic error after a successful refetch", async () => {
    let callCount = 0;
    mockFetch.mockImplementation(() => {
      callCount++;
      if (callCount === 1)
        return makeJsonResponse(403, { error: "Admin access required" });
      return makeJsonResponse(200, { anchors: [] });
    });

    const { result } = renderHook(() => useMapAnchors(ADMIN_TOKEN));
    await flushPromises();
    expect(result.current.error).toBe(true);

    // Manual refetch succeeds
    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBe(false);
  });
});
