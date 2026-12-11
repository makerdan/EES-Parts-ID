/**
 * End-to-end-style regression coverage for native map calibration.
 *
 * Unlike adminMapCalibration.test.tsx, this suite keeps the real
 * useMapAnchors hook mounted so the screen, authenticated request contract,
 * retry flow, and refreshed in-memory API state are tested together.
 * Live-map snapshots are published separately through the zones-hook fixture;
 * neither fixture establishes database persistence.
 */

// Required for act() in the node test environment.
// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import type { RenderResult } from "@testing-library/react-native";
import { setBaseUrl } from "@workspace/api-client-react";
import { makeAppMock, flushPromises } from "./helpers/appMocks";
import type { MapAnchor } from "../hooks/useMapAnchors";

// ─── Stable native/router fixtures ────────────────────────────────────────────

const mockRouterBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockRouterBack }),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn<Promise<string | null>, [string]>().mockResolvedValue(null),
  setItem: jest.fn<Promise<void>, [string, string]>().mockResolvedValue(undefined),
  removeItem: jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined),
}));

jest.mock("@expo/vector-icons", () => require("./helpers/mapMocks").createVectorIconsMock());
jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());
jest.mock("react-native-reanimated", () => require("./helpers/mapMocks").createReanimatedMock());
jest.mock("react-native-svg", () => require("./helpers/mapMocks").createSvgMock());
jest.mock("expo-asset", () => require("./helpers/mapMocks").createExpoAssetMock());
jest.mock("@/utils/mapViewport", () => require("./helpers/mapMocks").createMapViewportMock());
jest.mock("@/utils/nearestZoneCorner", () => ({
  findNearestZoneCorner: jest.fn().mockReturnValue(null),
  DEFAULT_SNAP_DISTANCE: 200,
}));

// Keep the floor plan available so the real screen registers its tap gesture.
const mockPrefetchSvgAsset = jest.fn<Promise<void>, []>()
  .mockImplementation(() => new Promise<void>(() => {}));
jest.mock("@/components/WarehouseMapView", () => ({
  prefetchSvgAsset: mockPrefetchSvgAsset,
}));

jest.mock("@/utils/floorPlanCache", () => require("./helpers/mapMocks").createFloorPlanCacheMock());

// The real hook is intentionally not mocked in this suite.
jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://api.test/api" }));

const { useWarehouseZones: mockUseWarehouseZones } = require("@/hooks/useWarehouseZones") as {
  useWarehouseZones: jest.Mock;
};
const mockRefetchZones = jest.fn<void, []>();
jest.mock("@/hooks/useWarehouseZones", () => ({
  useWarehouseZones: jest.fn(() => ({
    zones: [],
    alignment: { translateX: 0, translateY: 0, scale: 1 },
    alignmentStale: false,
    anchors: [],
    loading: false,
    error: false,
    refetch: mockRefetchZones,
  })),
  ZONES_CACHE_KEY: "parts_id_warehouse_zones_v1",
}));

const { useApp } = require("@/contexts/AppContext") as { useApp: jest.Mock };

import AdminMapCalibrationScreen from "../app/admin-map-calibration";

// ─── Stateful API fixture ─────────────────────────────────────────────────────

const SAVED_ANCHORS: MapAnchor[] = [
  { id: 1, name: "A1", svgX: 100, svgY: 200, worldX: 10, worldY: 20, updatedAt: "2026-09-02T00:00:00.000Z" },
  { id: 2, name: "A2", svgX: 300, svgY: 100, worldX: 30, worldY: 10, updatedAt: "2026-09-02T00:00:00.000Z" },
  { id: 3, name: "A3", svgX: 200, svgY: 400, worldX: 20, worldY: 40, updatedAt: "2026-09-02T00:00:00.000Z" },
];

const DEGENERATE_ANCHORS: MapAnchor[] = [
  { id: 1, name: "C1", svgX: 10, svgY: 10, worldX: 0, worldY: 0, updatedAt: "2026-09-02T00:00:00.000Z" },
  { id: 2, name: "C2", svgX: 20, svgY: 20, worldX: 10, worldY: 10, updatedAt: "2026-09-02T00:00:00.000Z" },
  { id: 3, name: "C3", svgX: 30, svgY: 30, worldX: 20, worldY: 20, updatedAt: "2026-09-02T00:00:00.000Z" },
];

type RequestRecord = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
  status: number;
};

let persistedAnchors: MapAnchor[] = [];
let requestLog: RequestRecord[] = [];
let failAnchorSetOnce = false;
let rejectAnchorSetOnce: string | null = null;
let singleAnchorFailureOnce: {
  method: "PUT" | "DELETE";
  status: number;
  message: string;
} | null = null;
let mockFetch: jest.Mock;

function cloneAnchors(anchors: MapAnchor[]): MapAnchor[] {
  return anchors.map((anchor) => ({ ...anchor }));
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status >= 200 && status < 300 ? "OK" : "Service Unavailable",
    headers: new Headers({ "Content-Type": "application/json" }),
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function slotFromUrl(url: string): number {
  const match = url.match(/\/admin\/map-anchors\/([123])$/);
  if (!match) throw new Error(`Unexpected map-anchor URL: ${url}`);
  return Number(match[1]);
}

function makeFetchFixture(): jest.Mock {
  return jest.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const normalizedHeaders = new Headers(init?.headers);
    const headers = {
      Authorization: normalizedHeaders.get("authorization") ?? "",
      "Content-Type": normalizedHeaders.get("content-type") ?? "",
    };
    const record: RequestRecord = { method, url, headers, status: 200 };

    if (method === "GET") {
      requestLog.push(record);
      if (url.endsWith("/warehouse-zones/anchors")) {
        return jsonResponse(200, {
          anchors: persistedAnchors.map(({ name, svgX, svgY, worldX, worldY }) => ({
            name,
            svgX,
            svgY,
            worldX,
            worldY,
          })),
        });
      }
      return jsonResponse(200, { anchors: cloneAnchors(persistedAnchors) });
    }

    if (method === "PUT") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      record.body = body;
      if (url.endsWith("/admin/map-anchors")) {
        if (rejectAnchorSetOnce !== null) {
          const message = rejectAnchorSetOnce;
          rejectAnchorSetOnce = null;
          record.status = 400;
          requestLog.push(record);
          return jsonResponse(400, { error: message });
        }
        if (failAnchorSetOnce) {
          failAnchorSetOnce = false;
          record.status = 503;
          requestLog.push(record);
          return jsonResponse(503, { error: "temporary anchor-set failure" });
        }
        const anchors = body.anchors as Array<Record<string, unknown>>;
        persistedAnchors = anchors.map((anchor) => ({
          id: Number(anchor.id),
          name: String(anchor.name),
          svgX: Number(anchor.svgX),
          svgY: Number(anchor.svgY),
          worldX: Number(anchor.worldX),
          worldY: Number(anchor.worldY),
          updatedAt: "2026-09-02T00:00:00.000Z",
        }));
        requestLog.push(record);
        return jsonResponse(200, { anchors: cloneAnchors(persistedAnchors) });
      }

      const slot = slotFromUrl(url);
      if (singleAnchorFailureOnce?.method === "PUT") {
        const failure = singleAnchorFailureOnce;
        singleAnchorFailureOnce = null;
        record.status = failure.status;
        requestLog.push(record);
        return jsonResponse(failure.status, { error: failure.message });
      }
      const savedAnchor: MapAnchor = {
        id: slot,
        name: String(body.name),
        svgX: Number(body.svgX),
        svgY: Number(body.svgY),
        worldX: Number(body.worldX),
        worldY: Number(body.worldY),
        updatedAt: "2026-09-02T00:00:00.000Z",
      };
      persistedAnchors = [
        ...persistedAnchors.filter((anchor) => anchor.id !== slot),
        savedAnchor,
      ].sort((a, b) => a.id - b.id);
      requestLog.push(record);
      return jsonResponse(200, { anchor: { ...savedAnchor } });
    }

    if (method === "DELETE") {
      const slot = slotFromUrl(url);
      if (singleAnchorFailureOnce?.method === "DELETE") {
        const failure = singleAnchorFailureOnce;
        singleAnchorFailureOnce = null;
        record.status = failure.status;
        requestLog.push(record);
        return jsonResponse(failure.status, { error: failure.message });
      }
      persistedAnchors = persistedAnchors.filter((anchor) => anchor.id !== slot);
      requestLog.push(record);
      return jsonResponse(200, { deleted: true });
    }

    throw new Error(`Unexpected request method: ${method}`);
  });
}

// ─── Screen helpers ──────────────────────────────────────────────────────────

let activeTree: RenderResult | null = null;

async function settle(): Promise<void> {
  await act(async () => {
    await flushPromises();
  });
}

async function publishLiveMapSnapshot(tree: RenderResult, anchors: MapAnchor[]): Promise<void> {
  setLiveMapSnapshot(anchors);
  await tree.rerender(<AdminMapCalibrationScreen />);
  await settle();
}

function setLiveMapSnapshot(anchors: MapAnchor[]): void {
  mockUseWarehouseZones.mockReturnValue({
    zones: [],
    alignment: { translateX: 0, translateY: 0, scale: 1 },
    alignmentStale: false,
    anchors: cloneAnchors(anchors),
    loading: false,
    error: false,
    refetch: mockRefetchZones,
  });
}
async function renderScreen(initialAnchors: MapAnchor[]): Promise<RenderResult> {
  persistedAnchors = cloneAnchors(initialAnchors);
  requestLog = [];
  failAnchorSetOnce = false;
  rejectAnchorSetOnce = null;
  singleAnchorFailureOnce = null;
  mockFetch = makeFetchFixture();
  global.fetch = mockFetch as unknown as typeof fetch;
  setBaseUrl("http://api.test");

  useApp.mockReturnValue(
    makeAppMock({ isAdmin: true, adminToken: "admin-tok", isLoading: false }),
  );
  // The live snapshot refresh completes separately from editable-anchor saves.
  setLiveMapSnapshot([]);

  const tree = await render(<AdminMapCalibrationScreen />);
  await settle();
  return tree;
}

async function fireMapLayout(tree: RenderResult): Promise<void> {
  const layoutNodes = tree.root!.queryAll(
    (node) => typeof node.props.onLayout === "function",
    { includeSelf: true },
  );
  if (layoutNodes.length === 0) throw new Error("Calibration map did not expose an onLayout handler");

  await act(async () => {
    layoutNodes[0]!.props.onLayout({
      nativeEvent: { layout: { width: 500, height: 300, x: 0, y: 0 } },
    });
    await flushPromises();
  });
}

async function pressText(tree: RenderResult, text: string | RegExp): Promise<void> {
  const button = tree.getByText(text);
  await fireEvent.press(button);
  await settle();
}

function inputWithValue(tree: RenderResult, value: string): any {
  const input = tree.root!.queryAll(
    (node) => node.props.value === value,
    { includeSelf: true },
  )[0];
  if (!input) throw new Error(`Text input with value "${value}" not found`);
  return input;
}

function renderedText(value: unknown): string {
  if (Array.isArray(value)) return value.map(renderedText).join("");
  if (value && typeof value === "object" && "props" in value) {
    return renderedText((value as { props?: { children?: unknown } }).props?.children);
  }
  return value == null ? "" : String(value);
}

async function replaceAnchor(
  tree: RenderResult,
  index: number,
  point: { x: number; y: number },
): Promise<void> {
  const replaceButtons = tree.getAllByText("Re-place");
  await act(async () => {
    fireEvent.press(replaceButtons[index]!);
    await flushPromises();
  });
  await act(async () => {
    require("react-native-gesture-handler").__simulateTap(point);
    await flushPromises();
  });
}

function findDeleteButton(tree: RenderResult, slot: number): { props: { onPress: () => void } } {
  const title = tree.root!.queryAll(
    (node) =>
      node.type === "Text" &&
      renderedText(node.props.children).trim().startsWith(`Anchor ${slot}`),
    { includeSelf: true },
  )[0];
  if (!title) throw new Error(`Anchor ${slot} title not found`);
  const card = title.parent?.parent as any;
  if (!card) throw new Error(`Anchor ${slot} card not found`);

  const pressables = card.queryAll(
    (node: any) => typeof node.props.onPress === "function",
    { includeSelf: true },
  );
  const deleteButton = pressables[0];
  if (!deleteButton) throw new Error(`Clear button for anchor ${slot} not found`);
  return deleteButton as unknown as { props: { onPress: () => void } };
}

function requestMethods(): string[] {
  return requestLog.map((request) => request.method);
}

beforeEach(() => {
  const floorPlanCache = require("@/utils/floorPlanCache") as {
    getCachedData: jest.Mock;
    hasCachedData: jest.Mock;
  };
  floorPlanCache.getCachedData.mockReturnValue({
    xml: "<svg/>",
    contentViewBox: null,
    hash: "calibration-workflow",
  });
  floorPlanCache.hasCachedData.mockReturnValue(true);
  mockPrefetchSvgAsset.mockImplementation(() => new Promise<void>(() => {}));
  require("react-native-gesture-handler").__resetTap();
  failAnchorSetOnce = false;
  rejectAnchorSetOnce = null;
  singleAnchorFailureOnce = null;
});

afterEach(async () => {
  if (activeTree) {
    await activeTree.unmount();
    activeTree = null;
  }
  jest.clearAllMocks();

  const floorPlanCache = require("@/utils/floorPlanCache") as {
    getCachedData: jest.Mock;
    hasCachedData: jest.Mock;
  };
  floorPlanCache.getCachedData.mockReturnValue(null);
  floorPlanCache.hasCachedData.mockReturnValue(false);
  mockPrefetchSvgAsset.mockImplementation(() => new Promise<void>(() => {}));
  require("react-native-gesture-handler").__resetTap();
  (Alert.alert as jest.Mock).mockReset();
  setBaseUrl(null);
});

describe("native map calibration workflow", () => {
  it("loads anchors, drafts/reviews, retries a failed save, confirms, then clears one slot", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    expect(inputWithValue(activeTree, "A1")).not.toBeNull();
    expect(inputWithValue(activeTree, "A2")).not.toBeNull();
    expect(inputWithValue(activeTree, "A3")).not.toBeNull();
    expect(requestMethods()).toEqual(["GET"]);

    await fireMapLayout(activeTree);

    const renamedAnchors = ["North entrance", "South loading", "West aisle"];
    for (let index = 0; index < renamedAnchors.length; index++) {
      const oldName = `A${index + 1}`;
      const input = inputWithValue(activeTree, oldName);
      await act(async () => {
        fireEvent.changeText(input, renamedAnchors[index]!);
        await flushPromises();
      });
    }

    await replaceAnchor(activeTree, 0, { x: 50, y: 50 });
    await replaceAnchor(activeTree, 1, { x: 250, y: 100 });
    await replaceAnchor(activeTree, 2, { x: 400, y: 250 });

    expect(activeTree.getByText("Review Alignment →")).not.toBeNull();
    await pressText(activeTree, "Review Alignment →");
    expect(activeTree.getByText("Review Alignment")).not.toBeNull();
    expect(activeTree.getByText("Confirm & Apply")).not.toBeNull();
    expect(requestMethods()).toEqual(["GET"]);

    failAnchorSetOnce = true;
    await pressText(activeTree, /Confirm & Apply/i);

    expect(activeTree.getByText(/Could not save all anchors/i)).not.toBeNull();
    expect(requestMethods()).toEqual(["GET", "PUT"]);
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
    const publicResponse = await global.fetch("http://api.test/api/warehouse-zones/anchors", {
      headers: { Authorization: "Bearer admin-tok" },
    });
    const publicBody = await publicResponse.json() as {
      anchors: Array<Omit<MapAnchor, "id" | "updatedAt">>;
    };
    expect(publicBody.anchors).toEqual(SAVED_ANCHORS.map(
      ({ name, svgX, svgY, worldX, worldY }) => ({ name, svgX, svgY, worldX, worldY }),
    ));
    const asyncStorage = require("@react-native-async-storage/async-storage") as {
      removeItem: jest.Mock;
    };
    expect(asyncStorage.removeItem).not.toHaveBeenCalled();
    expect(mockRefetchZones).not.toHaveBeenCalled();
    expect(mockUseWarehouseZones().anchors).toEqual([]);

    await pressText(activeTree, /Confirm & Apply/i);
    expect(mockRefetchZones).toHaveBeenCalledTimes(1);
    // A completed save requests a live-map refresh; it does not turn the
    // still-empty map snapshot into an active placement by itself.
    expect(activeTree.queryByText("Anchors active")).toBeNull();
    expect(activeTree.getByText(/Three anchors are saved, but they are not active/)).not.toBeNull();
    await publishLiveMapSnapshot(activeTree, persistedAnchors);
    expect(activeTree.getByText("Anchors active")).not.toBeNull();
    expect(mockRefetchZones).toHaveBeenCalledTimes(1);
    expect(mockUseWarehouseZones().anchors).toEqual(persistedAnchors);

    const confirmRequests = requestLog.filter(
      (request) => request.method === "PUT" && request.url.endsWith("/admin/map-anchors"),
    );
    expect(confirmRequests).toHaveLength(2);
    expect(confirmRequests.map((request) => request.status)).toEqual([503, 200]);
    const firstReviewedSet = confirmRequests[0]!.body?.anchors as Array<Record<string, unknown>>;
    const retryReviewedSet = confirmRequests[1]!.body?.anchors as Array<Record<string, unknown>>;
    expect(firstReviewedSet.map((anchor) => anchor.id)).toEqual([1, 2, 3]);
    expect(firstReviewedSet.map((anchor) => anchor.name)).toEqual(renamedAnchors);
    expect(retryReviewedSet).toEqual(firstReviewedSet);
    expect(persistedAnchors.map((anchor) => anchor.id)).toEqual([1, 2, 3]);
    expect(persistedAnchors.map((anchor) => anchor.name)).toEqual(renamedAnchors);
    expect(asyncStorage.removeItem).toHaveBeenCalledWith("parts_id_warehouse_zones_v1");
    expect(mockRefetchZones).toHaveBeenCalledTimes(1);
    const updatedPublicResponse = await global.fetch("http://api.test/api/warehouse-zones/anchors", {
      headers: { Authorization: "Bearer admin-tok" },
    });
    const updatedPublicBody = await updatedPublicResponse.json() as {
      anchors: Array<Omit<MapAnchor, "id" | "updatedAt">>;
    };
    expect(updatedPublicBody.anchors).toEqual(persistedAnchors.map(
      ({ name, svgX, svgY, worldX, worldY }) => ({ name, svgX, svgY, worldX, worldY }),
    ));

    const clearButton = findDeleteButton(activeTree, 1);
    (Alert.alert as jest.Mock).mockImplementation(
      (
        _title: string,
        _message: string,
        buttons?: Array<{ style?: string; onPress?: () => void }>,
      ) => {
        buttons?.find((button) => button.style === "destructive")?.onPress?.();
      },
    );
    await act(async () => {
      clearButton.props.onPress();
      await flushPromises();
    });

    expect(requestMethods()).toEqual(["GET", "PUT", "GET", "PUT", "GET", "GET", "DELETE", "GET"]);
    expect(requestLog.every((request) =>
      request.headers.Authorization === "Bearer admin-tok",
    )).toBe(true);
    expect(requestLog.filter((request) => request.method === "PUT").every((request) =>
      request.headers["Content-Type"] === "application/json",
    )).toBe(true);

    expect(persistedAnchors.map((anchor) => anchor.id)).toEqual([2, 3]);
    expect(activeTree.queryAllByText("Not placed")).toHaveLength(1);
    expect(inputWithValue(activeTree, "South loading")).not.toBeNull();
    expect(inputWithValue(activeTree, "West aisle")).not.toBeNull();
    expect(activeTree.root!.queryAll(
      (node) => node.props.value === "North entrance",
      { includeSelf: true },
    )).toHaveLength(0);
  });

  it("shows anchors active only for a valid published live-map snapshot", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    expect(activeTree.queryByText("Anchors active")).toBeNull();
    expect(activeTree.getByText(/Three anchors are saved, but they are not active/)).not.toBeNull();

    await publishLiveMapSnapshot(activeTree, SAVED_ANCHORS);
    expect(activeTree.getByText("Anchors active")).not.toBeNull();

    await publishLiveMapSnapshot(activeTree, DEGENERATE_ANCHORS);
    expect(activeTree.queryByText("Anchors active")).toBeNull();
    expect(activeTree.getByText(/Three anchors are saved, but they are not active/)).not.toBeNull();

    await publishLiveMapSnapshot(activeTree, []);
    expect(activeTree.queryByText("Anchors active")).toBeNull();
    expect(requestMethods()).toEqual(["GET"]);
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
  });

  it("shows the server validation reason when saving one anchor is rejected", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    const message = "Anchor world X is outside the valid range";
    singleAnchorFailureOnce = { method: "PUT", status: 400, message };

    await fireEvent.changeText(activeTree.getByTestId("anchor-1-world-x"), "11");
    await fireEvent.press(activeTree.getByLabelText("Save anchor 1"));
    await flushPromises();

    expect(activeTree.getByText(message)).not.toBeNull();
    expect(activeTree.queryByText(/check your connection/i)).toBeNull();
    expect(requestLog.filter((request) => request.method === "PUT").at(-1)?.status).toBe(400);
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
  });

  it("keeps the connection message when saving one anchor gets a server error", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    singleAnchorFailureOnce = {
      method: "PUT",
      status: 503,
      message: "temporary anchor failure",
    };

    await fireEvent.changeText(activeTree.getByTestId("anchor-1-world-x"), "11");
    await fireEvent.press(activeTree.getByLabelText("Save anchor 1"));
    await flushPromises();

    expect(activeTree.getByText("Could not save — check your connection.")).not.toBeNull();
    expect(activeTree.queryByText("temporary anchor failure")).toBeNull();
    expect(requestLog.filter((request) => request.method === "PUT").at(-1)?.status).toBe(503);
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
  });

  it("shows the server validation reason when clearing one anchor is rejected", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    const clearButton = findDeleteButton(activeTree!, 1);
    const message = "Anchor slot cannot be cleared while zones use it";
    singleAnchorFailureOnce = { method: "DELETE", status: 400, message };
    let clearAction: (() => Promise<void>) | undefined;
    (Alert.alert as jest.Mock).mockImplementation(
      (
        _title: string,
        _message: string,
        buttons?: Array<{ style?: string; onPress?: () => void }>,
      ) => {
        clearAction = buttons?.find((button) => button.style === "destructive")?.onPress as
          (() => Promise<void>) | undefined;
      },
    );

    await act(async () => {
      clearButton.props.onPress();
      await clearAction?.();
      await flushPromises();
    });

    expect(Alert.alert).toHaveBeenLastCalledWith("Could not clear anchor", message);
    expect(Alert.alert).not.toHaveBeenLastCalledWith(
      "Could not clear anchor",
      expect.stringMatching(/connection/i),
    );
    expect(requestLog.filter((request) => request.method === "DELETE").at(-1)?.status).toBe(400);
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
  });

  it("keeps the connection message when clearing one anchor gets a server error", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    const clearButton = findDeleteButton(activeTree!, 1);
    singleAnchorFailureOnce = {
      method: "DELETE",
      status: 503,
      message: "temporary clear failure",
    };
    let clearAction: (() => Promise<void>) | undefined;
    (Alert.alert as jest.Mock).mockImplementation(
      (
        _title: string,
        _message: string,
        buttons?: Array<{ style?: string; onPress?: () => void }>,
      ) => {
        clearAction = buttons?.find((button) => button.style === "destructive")?.onPress as
          (() => Promise<void>) | undefined;
      },
    );

    await act(async () => {
      clearButton.props.onPress();
      await clearAction?.();
      await flushPromises();
    });

    expect(Alert.alert).toHaveBeenLastCalledWith(
      "Could not clear anchor",
      "Check your connection and try again.",
    );
    expect(requestLog.filter((request) => request.method === "DELETE").at(-1)?.status).toBe(503);
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
  });

  it("does not send mutations for incomplete or degenerate calibration input", async () => {
    activeTree = await renderScreen([]);
    expect(activeTree.queryByText("Review Alignment →")).toBeNull();
    expect(requestMethods()).toEqual(["GET"]);
    expect(requestLog.some((request) => request.method !== "GET")).toBe(false);

    await activeTree.unmount();
    activeTree = null;

    activeTree = await renderScreen(DEGENERATE_ANCHORS);
    expect(activeTree.getByText(/collinear or overlap/i)).not.toBeNull();
    expect(activeTree.queryByText("Review Alignment →")).toBeNull();
    expect(requestMethods()).toEqual(["GET"]);
    expect(requestLog.some((request) => request.method !== "GET")).toBe(false);
  });

  it("does not send an anchor write for malformed coordinate text", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);

    await fireEvent.changeText(activeTree.getByTestId("anchor-2-world-x"), "12abc");

    expect(activeTree.getByTestId("anchor-2-world-x-error")).not.toBeNull();
    expect(activeTree.queryByText("Review Alignment →")).toBeNull();
    expect(requestMethods()).toEqual(["GET"]);
    expect(requestLog.some((request) => request.method !== "GET")).toBe(false);
  });

  it("saves a valid signed decimal through the real anchor hook", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);

    await fireEvent.changeText(activeTree.getByTestId("anchor-1-world-x"), "-12.75");
    const saveButton = activeTree.getByLabelText("Save anchor 1");
    expect(saveButton.props.disabled).toBe(false);
    await fireEvent.press(saveButton);
    await flushPromises();

    const putRequest = requestLog.find((request) => request.method === "PUT");
    expect(putRequest?.body).toEqual(expect.objectContaining({
      worldX: -12.75,
      worldY: 20,
    }));
    expect(persistedAnchors.find((anchor) => anchor.id === 1)?.worldX).toBe(-12.75);
  });

  it("confirms a reviewed set with landmark names longer than 80 characters", async () => {
    const savedLongName = `Saved ${"s".repeat(100)}`;
    activeTree = await renderScreen([
      { ...SAVED_ANCHORS[0]!, name: savedLongName },
      SAVED_ANCHORS[1]!,
      SAVED_ANCHORS[2]!,
    ]);

    // An over-long saved name is shown at the length that will be saved.
    const slot1Input = inputWithValue(activeTree, savedLongName.slice(0, 80));
    expect(slot1Input.props.maxLength).toBe(80);

    const typedLongName = `Typed ${"t".repeat(120)}`;
    const slot2Input = inputWithValue(activeTree, "A2");
    expect(slot2Input.props.maxLength).toBe(80);
    await act(async () => {
      fireEvent.changeText(slot2Input, typedLongName);
      await flushPromises();
    });
    expect(inputWithValue(activeTree, typedLongName.slice(0, 80))).not.toBeNull();

    await pressText(activeTree, "Review Alignment →");
    await pressText(activeTree, /Confirm & Apply/i);

    const confirmRequests = requestLog.filter(
      (request) => request.method === "PUT" && request.url.endsWith("/admin/map-anchors"),
    );
    expect(confirmRequests).toHaveLength(1);
    expect(confirmRequests[0]!.status).toBe(200);
    const sentNames = (confirmRequests[0]!.body?.anchors as Array<Record<string, unknown>>)
      .map((anchor) => anchor.name);
    expect(sentNames).toEqual([savedLongName.slice(0, 80), typedLongName.slice(0, 80), "A3"]);
    expect(persistedAnchors.map((anchor) => anchor.name)).toEqual(sentNames);
    expect(activeTree.queryByText(/Could not save all anchors/i)).toBeNull();
    expect(activeTree.queryByText("Review Alignment")).toBeNull();
    expect(mockRefetchZones).toHaveBeenCalledTimes(1);
  });

  it("shows a server validation rejection instead of a connection error and blocks an identical retry", async () => {
    activeTree = await renderScreen(SAVED_ANCHORS);
    await pressText(activeTree, "Review Alignment →");

    rejectAnchorSetOnce = "Invalid request body: anchor 2 is not valid";
    await pressText(activeTree, /Confirm & Apply/i);

    expect(activeTree.getByText(/Invalid request body: anchor 2 is not valid/)).not.toBeNull();
    expect(activeTree.queryByText(/Check your connection/i)).toBeNull();
    expect(activeTree.queryByText(/Could not save all anchors/i)).toBeNull();
    expect(persistedAnchors).toEqual(SAVED_ANCHORS);
    const asyncStorage = require("@react-native-async-storage/async-storage") as {
      removeItem: jest.Mock;
    };
    expect(asyncStorage.removeItem).not.toHaveBeenCalled();
    expect(mockRefetchZones).not.toHaveBeenCalled();

    // Retry is not offered: the button is disabled and its handler is guarded.
    const confirmButton = activeTree.getByLabelText("Confirm and apply anchors");
    expect(confirmButton.props.disabled).toBe(true);
    await act(async () => {
      await confirmButton.props.onPress?.();
      await flushPromises();
    });
    const setRequests = () => requestLog.filter(
      (request) => request.method === "PUT" && request.url.endsWith("/admin/map-anchors"),
    );
    expect(setRequests()).toHaveLength(1);
    expect(setRequests()[0]!.status).toBe(400);

    // Adjusting and reviewing again starts a fresh confirmation.
    await pressText(activeTree, "Adjust anchors");
    await pressText(activeTree, "Review Alignment →");
    expect(activeTree.queryByText(/anchor 2 is not valid/)).toBeNull();
    await pressText(activeTree, /Confirm & Apply/i);
    expect(setRequests().map((request) => request.status)).toEqual([400, 200]);
    expect(mockRefetchZones).toHaveBeenCalledTimes(1);
  });
});
