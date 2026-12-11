/**
 * Integration tests for AdminMapCalibrationScreen — draft/review/confirm flow.
 *
 * Scenarios:
 *   (a) No server writes fire before Confirm
 *   (b) Confirm sends the reviewed three-anchor set in one request
 *   (c) Degenerate anchor input blocks Confirm and shows a warning
 *   (d) Failed set confirmation shows a retry message without invalidating cache
 *   (e) Cache (AsyncStorage) is invalidated after a successful confirm
 *   (f) Preview/live parity — computeAnchorTransform + matrixToSvgString produce
 *       the same SVG transform string regardless of which code path calls them
 *   (g) Double-tap guard — rapid Confirm taps issue only one set request
 */

// Required for act() in the node test environment.
// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import type { RenderResult } from "@testing-library/react-native";
import { makeAppMock, flushPromises as rawFlush } from "./helpers/appMocks";
import type { ReplaceAnchorSetPayload } from "../hooks/useMapAnchors";

// ─── expo-router ──────────────────────────────────────────────────────────────

const mockRouterBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockRouterBack }),
}));

// ─── @react-native-async-storage/async-storage ───────────────────────────────

const mockRemoveItem = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
const mockGetItem    = jest.fn<Promise<string | null>, [string]>().mockResolvedValue(null);
const mockSetItem    = jest.fn<Promise<void>, [string, string]>().mockResolvedValue(undefined);

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem:    mockGetItem,
  setItem:    mockSetItem,
  removeItem: mockRemoveItem,
}));

// ─── @expo/vector-icons ──────────────────────────────────────────────────────

jest.mock("@expo/vector-icons", () => require("./helpers/mapMocks").createVectorIconsMock());

// ─── @/hooks/useColors ───────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ─── react-native-reanimated ─────────────────────────────────────────────────

jest.mock("react-native-reanimated", () => require("./helpers/mapMocks").createReanimatedMock());

// ─── react-native-gesture-handler ────────────────────────────────────────────
// jest.config.js moduleNameMapper routes this to __mocks__/react-native-gesture-handler.js
// automatically.  __simulateTap() / __resetTap() are available via require().

// ─── react-native-svg ────────────────────────────────────────────────────────

jest.mock("react-native-svg", () => require("./helpers/mapMocks").createSvgMock());

// ─── expo-asset ──────────────────────────────────────────────────────────────

jest.mock("expo-asset", () => require("./helpers/mapMocks").createExpoAssetMock());

// ─── @/utils/floorPlanCache ──────────────────────────────────────────────────

jest.mock("@/utils/floorPlanCache", () => require("./helpers/mapMocks").createFloorPlanCacheMock());

// ─── @/utils/mapViewport ─────────────────────────────────────────────────────

jest.mock("@/utils/mapViewport", () => require("./helpers/mapMocks").createMapViewportMock());

// ─── @/components/WarehouseMapView ───────────────────────────────────────────
// Use a never-resolving promise so the `.finally(() => setSvgLoading(false))`
// callback inside the component never fires asynchronously.  This prevents
// "overlapping act() calls" warnings from React 19 caused by the microtask
// escaping the act() context started by render().

const mockPrefetchSvgAsset = jest.fn<Promise<void>, []>()
  .mockImplementation(() => new Promise<void>(() => { /* never resolves */ }));

jest.mock("@/components/WarehouseMapView", () => ({
  prefetchSvgAsset: mockPrefetchSvgAsset,
}));

// ─── @/utils/nearestZoneCorner ───────────────────────────────────────────────

jest.mock("@/utils/nearestZoneCorner", () => ({
  findNearestZoneCorner: jest.fn().mockReturnValue(null),
  DEFAULT_SNAP_DISTANCE: 200,
}));

// ─── @/hooks/useMapAnchors ───────────────────────────────────────────────────

// Stable function refs so useEffect deps never cycle.
type AnchorMutResult = { ok: boolean };
const mockUpsertAnchor   = jest.fn<Promise<AnchorMutResult>, [number, unknown]>().mockResolvedValue({ ok: true });
const mockReplaceAnchorSet = jest.fn<Promise<AnchorMutResult>, [ReplaceAnchorSetPayload]>().mockResolvedValue({ ok: true });
const mockDeleteAnchor   = jest.fn<Promise<AnchorMutResult>, [number]>().mockResolvedValue({ ok: true });
const mockAnchorsRefetch = jest.fn<Promise<void>, []>().mockResolvedValue(undefined);

let _mockAnchors: unknown[] = [];

jest.mock("@/hooks/useMapAnchors", () => ({
  useMapAnchors: jest.fn(() => ({
    anchors:      _mockAnchors,
    loading:      false,
    error:        false,
    refetch:      mockAnchorsRefetch,
    upsertAnchor: mockUpsertAnchor,
    replaceAnchorSet: mockReplaceAnchorSet,
    deleteAnchor: mockDeleteAnchor,
  })),
}));

// ─── @/hooks/useWarehouseZones ───────────────────────────────────────────────

// Stable refetch ref so hook deps don't cycle.
const mockRefetchZones = jest.fn<void, []>();

jest.mock("@/hooks/useWarehouseZones", () => ({
  useWarehouseZones: jest.fn(() => ({
    zones:          [],
    alignment:      { translateX: 0, translateY: 0, scale: 1 },
    alignmentStale: false,
    anchors:        [],
    loading:        false,
    error:          false,
    refetch:        mockRefetchZones,
  })),
  ZONES_CACHE_KEY: "parts_id_warehouse_zones_v1",
}));

// ─── AppContext ───────────────────────────────────────────────────────────────

// jest.config.js maps @/contexts/AppContext → __mocks__/contexts/AppContext.js
const { useApp } = require("@/contexts/AppContext") as { useApp: jest.Mock };

// ─── Subject under test ───────────────────────────────────────────────────────

import AdminMapCalibrationScreen from "../app/admin-map-calibration";

// ─── Parity test imports (used in pure unit tests) ────────────────────────────

import {
  computeAnchorTransform,
  matrixToSvgString,
  type AnchorPoint,
} from "@/utils/mapAnchorTransform";
import { resolveZonePlacement } from "@workspace/zone-validation";

// ─── Test fixtures ─────────────────────────────────────────────────────────────

/** Three non-collinear anchors — produce a valid affine transform. */
const VALID_ANCHORS = [
  { id: 1, name: "A1", svgX: 100, svgY: 200, worldX: 10, worldY: 20, updatedAt: "" },
  { id: 2, name: "A2", svgX: 300, svgY: 100, worldX: 30, worldY: 10, updatedAt: "" },
  { id: 3, name: "A3", svgX: 200, svgY: 400, worldX: 20, worldY: 40, updatedAt: "" },
] as const;

const REVIEWED_ANCHOR_SET: ReplaceAnchorSetPayload = {
  anchors: VALID_ANCHORS.map(({ id, name, svgX, svgY, worldX, worldY }) => ({
    id,
    name,
    svgX,
    svgY,
    worldX,
    worldY,
  })),
};

/** Three collinear anchors — world points on a straight line → degenerate. */
const COLLINEAR_ANCHORS = [
  { id: 1, name: "C1", svgX: 10, svgY: 10, worldX: 0,  worldY: 0,  updatedAt: "" },
  { id: 2, name: "C2", svgX: 20, svgY: 20, worldX: 10, worldY: 10, updatedAt: "" },
  { id: 3, name: "C3", svgX: 30, svgY: 30, worldX: 20, worldY: 20, updatedAt: "" },
] as const;

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Per RTLRN migration patterns: render() is async — always await it.
// It handles act() internally, so no additional act() wrapper is needed around it.
// For user-interaction events, always use await act(async () => { fireEvent... }).
async function renderScreen(anchors: unknown[] = [...VALID_ANCHORS]): Promise<RenderResult> {
  _mockAnchors = anchors;
  useApp.mockReturnValue(
    makeAppMock({ isAdmin: true, adminToken: "admin-tok", isLoading: false }),
  );
  // await render() — flushes all effects (including the anchor sync effect) before
  // returning, so the component is fully settled and queryByText() works immediately.
  return await render(<AdminMapCalibrationScreen />);
}

/** Navigate from edit step to review step by pressing the "Review Alignment →" button. */
async function goToReview(tree: RenderResult): Promise<void> {
  // Use the exact button text ("Review Alignment →") to avoid matching the
  // hint text ("…tap "Review Alignment" to preview…") or the review-step header.
  const btn = tree.queryByText("Review Alignment →");
  if (!btn) throw new Error("Review Alignment button not found — all 3 anchors may not be ready or degenerate");
  await act(async () => { fireEvent.press(btn); await rawFlush(); });
}

/** Press the "Confirm & Apply" button in the review step. */
async function pressConfirm(tree: RenderResult): Promise<void> {
  const btn = tree.queryByText(/Confirm & Apply/i);
  if (!btn) throw new Error("Confirm & Apply button not found — not in review step?");
  await act(async () => { fireEvent.press(btn); await rawFlush(); });
}

// ─── Per-test teardown ────────────────────────────────────────────────────────

let activeTree: RenderResult | null = null;

afterEach(async () => {
  if (activeTree) {
    await activeTree.unmount();
    activeTree = null;
  }
  jest.clearAllMocks();
  _mockAnchors = [];
  // Restore defaults (clearAllMocks only clears call history + once-queues,
  // not default implementations/return values — these are explicit restores.)
  mockUpsertAnchor.mockResolvedValue({ ok: true });
  mockReplaceAnchorSet.mockResolvedValue({ ok: true });
  mockDeleteAnchor.mockResolvedValue({ ok: true });
  mockAnchorsRefetch.mockResolvedValue(undefined);
  // Restore never-resolving promise so the .finally() in prefetchSvgAsset
  // useEffect never fires async state updates between tests.
  mockPrefetchSvgAsset.mockImplementation(() => new Promise<void>(() => {}));
  mockRemoveItem.mockResolvedValue(undefined);
  mockGetItem.mockResolvedValue(null);
  mockSetItem.mockResolvedValue(undefined);
});

// =============================================================================
// (f) Preview / live parity — pure unit test; no component needed
// =============================================================================

describe("Preview/live parity", () => {
  it("computeAnchorTransform + matrixToSvgString are identical for both code paths", () => {
    // Both the calibration review preview and WarehouseMapView call the same
    // exported functions from @/utils/mapAnchorTransform.  Feeding the same
    // anchor input to both paths must yield the same SVG transform string.
    const pts: AnchorPoint[] = VALID_ANCHORS.map((a) => ({
      id: a.id, name: a.name,
      svgX: a.svgX, svgY: a.svgY,
      worldX: a.worldX, worldY: a.worldY,
    }));

    // Simulate calibration-review path
    const reviewMatrix = computeAnchorTransform(pts);
    expect(reviewMatrix).not.toBeNull();
    const reviewStr = matrixToSvgString(reviewMatrix!);

    // Simulate live-map path (same functions, same input)
    const mapMatrix = computeAnchorTransform(pts);
    const mapStr = matrixToSvgString(mapMatrix!);

    expect(reviewStr).toBe(mapStr);
  });

  it("degenerate (collinear) world anchors yield null from computeAnchorTransform", () => {
    const pts: AnchorPoint[] = COLLINEAR_ANCHORS.map((a) => ({
      id: a.id, name: a.name,
      svgX: a.svgX, svgY: a.svgY,
      worldX: a.worldX, worldY: a.worldY,
    }));
    expect(computeAnchorTransform(pts)).toBeNull();
  });

  it("duplicate world-coordinate anchors yield null from computeAnchorTransform", () => {
    const pts: AnchorPoint[] = [
      { id: 1, name: "D1", svgX: 10, svgY: 10, worldX: 5, worldY: 5 },
      { id: 2, name: "D2", svgX: 20, svgY: 30, worldX: 5, worldY: 5 },  // duplicate world
      { id: 3, name: "D3", svgX: 40, svgY: 50, worldX: 15, worldY: 25 },
    ];
    expect(computeAnchorTransform(pts)).toBeNull();
  });
});

// =============================================================================
// (a) No server writes fire before Confirm
// =============================================================================

describe("No server writes before Confirm", () => {
  it("upsertAnchor is NOT called on mount even when 3 anchors are pre-loaded", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    // render() already flushes all effects — no extra flush needed.
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
    expect(mockReplaceAnchorSet).not.toHaveBeenCalled();
  });

  it("Review Alignment button appears when all 3 anchors are ready", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    expect(activeTree.queryByText("Review Alignment →")).not.toBeNull();
  });

  it("navigating to review step does not call upsertAnchor", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
    expect(mockReplaceAnchorSet).not.toHaveBeenCalled();
  });
});

describe("Coordinate text validation", () => {
  it("shows malformed coordinates and blocks slot saves and review while any field is malformed", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);

    await fireEvent.changeText(activeTree.getByTestId("anchor-1-world-x"), "-12.75");
    await fireEvent.changeText(activeTree.getByTestId("anchor-2-world-x"), "12abc");

    expect(activeTree.getByTestId("anchor-2-world-x-error")).not.toBeNull();
    expect(activeTree.queryByText("Review Alignment →")).toBeNull();
    expect(activeTree.queryByTestId("anchor-2-world-y-error")).toBeNull();

    const saveAnchor1 = activeTree.getByLabelText("Save anchor 1");
    expect(saveAnchor1.props.disabled).toBe(true);
    expect(activeTree.queryByLabelText("Save anchor 2")).toBeNull();

    // Exercise the handler guard as well as the disabled UI state.
    await act(async () => {
      await saveAnchor1.props.onPress();
    });
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
  });

  it("saves a complete signed decimal coordinate", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);

    await fireEvent.changeText(activeTree.getByTestId("anchor-1-world-x"), "-12.75");
    const saveAnchor1 = activeTree.getByLabelText("Save anchor 1");
    expect(saveAnchor1.props.disabled).toBe(false);

    await fireEvent.press(saveAnchor1);

    expect(mockUpsertAnchor).toHaveBeenCalledTimes(1);
    expect(mockUpsertAnchor).toHaveBeenCalledWith(1, expect.objectContaining({
      worldX: -12.75,
      worldY: 20,
    }));
  });
});

// =============================================================================
// (b) Confirm commits the complete reviewed set in one request
// =============================================================================

describe("Atomic reviewed-set confirmation", () => {
  it("sends one complete set request and keeps per-slot writes separate", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);

    expect(mockReplaceAnchorSet).toHaveBeenCalledTimes(1);
    expect(mockReplaceAnchorSet).toHaveBeenCalledWith(REVIEWED_ANCHOR_SET);
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
  });
});

// =============================================================================
// (c) Degenerate input blocks Confirm
// =============================================================================

describe("Degenerate input", () => {
  it("shows a degenerate warning when all 3 world anchors are collinear", async () => {
    activeTree = await renderScreen([...COLLINEAR_ANCHORS]);
    expect(activeTree.queryByText(/collinear or overlap/i)).not.toBeNull();
  });

  it("does NOT show the Review Alignment button for collinear anchors", async () => {
    activeTree = await renderScreen([...COLLINEAR_ANCHORS]);
    expect(activeTree.queryByText("Review Alignment →")).toBeNull();
  });

  it("Confirm button is disabled (not pressable) when transform is degenerate", async () => {
    // To reach the review step with degenerate anchors we have to force it via
    // tree introspection because the Review Alignment button is hidden.  We
    // instead verify that the Confirm pressable is disabled.
    activeTree = await renderScreen([...COLLINEAR_ANCHORS]);
    // Confirm & Apply button is never rendered in this path (no review step access)
    expect(activeTree.queryByText(/Confirm & Apply/i)).toBeNull();
    // upsertAnchor was never called
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
  });
});

// =============================================================================
// (d) Set-confirm failure — retryable error, no cache invalidation
// =============================================================================

describe("Set-confirm network failure", () => {
  it("shows a retryable error without invalidating cache or changing per-slot writes", async () => {
    mockReplaceAnchorSet.mockResolvedValueOnce({ ok: false });

    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);

    // Error message shown
    expect(activeTree.queryByText(/Could not save all anchors/i)).not.toBeNull();
    // Cache NOT invalidated
    expect(mockRemoveItem).not.toHaveBeenCalled();
    expect(mockRefetchZones).not.toHaveBeenCalled();
    expect(mockReplaceAnchorSet).toHaveBeenCalledTimes(1);
    expect(mockReplaceAnchorSet).toHaveBeenCalledWith(REVIEWED_ANCHOR_SET);
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
  });

  it("Confirm button is re-enabled after failure (retry is possible)", async () => {
    mockReplaceAnchorSet.mockResolvedValueOnce({ ok: false });

    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);

    // Button is back — not stuck in loading state
    expect(activeTree.queryByText(/Confirm & Apply/i)).not.toBeNull();
  });

  it("retrying sends the same complete reviewed set and invalidates cache only on success", async () => {
    mockReplaceAnchorSet
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true });

    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);
    expect(mockRemoveItem).not.toHaveBeenCalled();
    await pressConfirm(activeTree);

    expect(mockReplaceAnchorSet).toHaveBeenCalledTimes(2);
    expect(mockReplaceAnchorSet.mock.calls[0]?.[0]).toEqual(REVIEWED_ANCHOR_SET);
    expect(mockReplaceAnchorSet.mock.calls[1]?.[0]).toEqual(REVIEWED_ANCHOR_SET);
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
    expect(mockRemoveItem).toHaveBeenCalledWith("parts_id_warehouse_zones_v1");
  });
});

// =============================================================================
// Snapshot preservation — regression guard for refetch-driven state corruption
// =============================================================================
// A successful set update inside useMapAnchors triggers one refetch. The reviewed
// snapshot must survive a failed request and a later refresh so retry sends the
// original reviewed values rather than stale server values.

describe("Snapshot preservation during mid-confirm refetch", () => {
  it("retry sends original reviewed values even when refetch rewrites forms before retry", async () => {
    // Stale server state that would be returned by refetch after slot 1 saves:
    // slot 1 has the new value, but slots 2 and 3 still have stale old values.
    const STALE_SERVER_STATE = [
      { id: 1, name: "A1", svgX: 100, svgY: 200, worldX: 10, worldY: 20, updatedAt: "" },
      { id: 2, name: "A2-OLD", svgX: 999, svgY: 999, worldX: 99, worldY: 99, updatedAt: "" },
      { id: 3, name: "A3-OLD", svgX: 888, svgY: 888, worldX: 88, worldY: 88, updatedAt: "" },
    ];

    mockReplaceAnchorSet
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true });

    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);

    // Simulate the refetch side-effect: slots 2 and 3 are rehydrated with
    // stale server values (different svgX/worldX from the reviewed draft).
    // Without confirmedSnapshotRef, this would corrupt draftAnchors before retry.
    _mockAnchors = STALE_SERVER_STATE;
    await act(async () => {
      await activeTree!.rerender(<AdminMapCalibrationScreen />);
      await rawFlush();
    });

    // Retry the confirm — snapshot must be reused.
    await pressConfirm(activeTree);

    expect(mockReplaceAnchorSet).toHaveBeenCalledTimes(2);
    expect(mockReplaceAnchorSet.mock.calls[0]?.[0]).toEqual(REVIEWED_ANCHOR_SET);
    expect(mockReplaceAnchorSet.mock.calls[1]?.[0]).toEqual(REVIEWED_ANCHOR_SET);
    expect(mockUpsertAnchor).not.toHaveBeenCalled();

    // Cache was invalidated on successful retry
    expect(mockRemoveItem).toHaveBeenCalledWith("parts_id_warehouse_zones_v1");
  });
});

// =============================================================================
// (e) Cache invalidated after successful confirm
// =============================================================================

describe("Cache invalidation after confirm", () => {
  it("calls AsyncStorage.removeItem with the zones cache key on success", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);

    expect(mockRemoveItem).toHaveBeenCalledTimes(1);
    expect(mockRemoveItem).toHaveBeenCalledWith("parts_id_warehouse_zones_v1");
  });

  it("calls refetchZones after cache is cleared", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    await pressConfirm(activeTree);

    expect(mockRefetchZones).toHaveBeenCalled();
  });

  it("does NOT invalidate the cache when navigating back without confirming", async () => {
    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);
    // Go back without confirming
    const backBtn = activeTree.queryByText(/Adjust anchors/i);
    if (backBtn) {
      await act(async () => { fireEvent.press(backBtn); await rawFlush(); });
    }
    expect(mockRemoveItem).not.toHaveBeenCalled();
  });
});

// =============================================================================
// (g) Double-tap guard
// =============================================================================

describe("Double-tap guard", () => {
  it("issues only one set request when Confirm is tapped rapidly twice", async () => {
    // Keep the set request pending long enough to block a second tap. Resolve it
    // with failure in the same act() so all async work drains before teardown.
    // This avoids "overlapping act() calls"
    // warnings from leaking pending state updates into the next test.
    let resolveSet!: (v: AnchorMutResult) => void;
    const pendingSet = new Promise<AnchorMutResult>((resolve) => { resolveSet = resolve; });

    mockReplaceAnchorSet.mockReturnValueOnce(pendingSet);

    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);

    const confirmBtnText = activeTree.queryByText(/Confirm & Apply/i);
    if (!confirmBtnText) throw new Error("Confirm button not found");

    // ── Why we call onPress directly instead of fireEvent.press ──────────────
    // In RTLRN 14, fireEvent.press is *async* and wraps the call in its own
    // inner act().  Each such inner act pushes React's actScopeDepth counter.
    // When two fireEvent.press calls are made without await inside an outer
    // await act(), React 19 ends up with three concurrently-open act scopes
    // (outer + A1 + A2) whose depths are 1, 2, 3.  When A1 pops, the current
    // depth is still 3 (A2 is open), so React's depth-equality guard fires:
    //   prevActScopeDepth(1) !== actScopeDepth(3) - 1
    // producing one "overlapping act() calls" warning per mismatched pop — three
    // total for two inner acts plus the outer cleanup.
    //
    // Calling element.props.onPress() directly never creates an inner act scope,
    // so the entire double-tap sequence lives inside the single outer act() with
    // no depth mismatch.  The double-tap semantics are preserved because
    // confirmingRef.current is set synchronously by the first call before the
    // second call evaluates the guard.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pressable: any = confirmBtnText.parent;
    while (pressable && !pressable.props?.onPress) {
      pressable = pressable.parent;
    }
    if (!pressable?.props?.onPress) throw new Error("Confirm Pressable not found in tree");
    const onPress = pressable.props.onPress as () => void;

    await act(async () => {
      onPress();   // First tap: sets confirmingRef.current = true
      onPress();   // Second tap: blocked by confirmingRef guard
      // Resolve the set request with failure to drain all async work.
      resolveSet({ ok: false });
      await rawFlush();
    });

    expect(mockReplaceAnchorSet).toHaveBeenCalledTimes(1);
    expect(mockReplaceAnchorSet).toHaveBeenCalledWith(REVIEWED_ANCHOR_SET);
    expect(mockUpsertAnchor).not.toHaveBeenCalled();
  });
});

// =============================================================================
// Source-level regression guards — pick overlay pointerEvents and tapGesture
// =============================================================================
// These tests read the raw source of the calibration screen and assert that
// two critical props can't be silently removed by a future refactor.
//
//  1. tapGesture must call .runOnJS(true) — ensures the onEnd callback runs on
//     the JS thread under Reanimated 4; without it state updates inside onEnd
//     can be silently dropped on native.
//
//  2. The pickOverlay View must carry pointerEvents="box-none" — without it the
//     absolutely-positioned overlay intercepts tap events on web, preventing
//     placed coordinates from being registered (Save button stays disabled).

describe("Source-level regression guards — pick overlay and tapGesture", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fsModule  = require("fs")   as typeof import("fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pathModule = require("path") as typeof import("path");
  const calibSrc: string = fsModule.readFileSync(
    pathModule.resolve(__dirname, "../app/admin-map-calibration.tsx"),
    "utf-8",
  );

  /** Walk forward from startIdx until the closing `>` of a JSX opening tag. */
  function extractOpeningTag(src: string, startIdx: number): string {
    let i = startIdx;
    let depth = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) return src.slice(startIdx, i + 1);
      i++;
    }
    return src.slice(startIdx, i);
  }

  it("tapGesture chain includes .runOnJS(true) before .onEnd(", () => {
    // Locate the Gesture.Tap() call that builds the tap gesture.
    const tapGestureIdx = calibSrc.indexOf("Gesture.Tap()");
    expect(tapGestureIdx).toBeGreaterThan(-1);

    // The .onEnd( must come after .runOnJS(true) in the same gesture chain.
    const onEndIdx = calibSrc.indexOf(".onEnd(", tapGestureIdx);
    expect(onEndIdx).toBeGreaterThan(-1);

    const between = calibSrc.slice(tapGestureIdx, onEndIdx);
    expect(between).toMatch(/\.runOnJS\s*\(\s*true\s*\)/);
  });

  it("pickOverlay View carries pointerEvents=\"box-none\"", () => {
    // Scan for every <View that references styles.pickOverlay.
    const tagStartRe = /<View\b/g;
    let match: RegExpExecArray | null;
    let found = false;

    while ((match = tagStartRe.exec(calibSrc)) !== null) {
      const tag = extractOpeningTag(calibSrc, match.index);
      if (!tag.includes("pickOverlay")) continue;
      found = true;

      const hasBoxNone = /pointerEvents\s*=\s*["']box-none["']/.test(tag);
      if (!hasBoxNone) {
        throw new Error(
          `The pickOverlay <View> is missing pointerEvents="box-none".\n` +
          `Without it the overlay intercepts tap events on web, preventing\n` +
          `placed coordinates from being registered and the Save button remaining disabled.\n` +
          `Add  pointerEvents="box-none"  to the <View style={[styles.pickOverlay, …]}> tag\n` +
          `in app/admin-map-calibration.tsx.`,
        );
      }
      expect(hasBoxNone).toBe(true);
    }

    if (!found) {
      throw new Error(
        `Could not find a <View> that references styles.pickOverlay ` +
        `in app/admin-map-calibration.tsx. ` +
        `The overlay may have been renamed — update this test to match.`,
      );
    }
  });
});

// =============================================================================
// Multi-slot save isolation
// =============================================================================
// Saving slot A triggers upsertAnchor → which calls refetch() internally →
// which causes the anchor-sync useEffect to fire.  Without the prevAnchorIdsRef
// guard, any slot NOT present in the new server response would have its locally-
// placed svgCoord wiped back to null, re-disabling that slot's Save button even
// though the user had already placed a point there.

describe("Multi-slot save isolation — refetch must not wipe unsaved local coords", () => {
  beforeEach(() => {
    // Provide cached SVG data so the component mounts the GestureDetector
    // (it only renders when svgXml is truthy).
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock;
      hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue({
      xml: "<svg/>",
      contentViewBox: null,
      hash: "test",
    });
    floorPlanCache.hasCachedData.mockReturnValue(true);
    // The unified file mock captures the latest Gesture.Tap().onEnd() callback
    // automatically — no spy needed.  __resetTap() clears it between tests.
    require("react-native-gesture-handler").__resetTap();
  });

  afterEach(() => {
    // Restore the floorPlanCache to its default (null) so subsequent tests
    // that expect svgXml="" are unaffected.
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock;
      hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue(null);
    floorPlanCache.hasCachedData.mockReturnValue(false);
    require("react-native-gesture-handler").__resetTap();
  });

  it("locally-placed coord on slot 2 survives a refetch that only returns slot 1", async () => {
    // Start with no server anchors — all 3 slots show "Not placed".
    activeTree = await renderScreen([]);
    expect(activeTree.queryAllByText("Not placed")).toHaveLength(3);

    // Enter pick mode for slot 2 (index 1) by pressing its "Place" button.
    // All 3 slots start as "Place" buttons; the second one belongs to slot 2.
    const placeButtons = activeTree.getAllByText("Place");
    expect(placeButtons).toHaveLength(3);
    await act(async () => {
      fireEvent.press(placeButtons[1]!);
      await rawFlush();
    });
    // After the press, the component re-renders with pickingSlot = 1 and the
    // tapGesture re-registers its onEnd callback — the file mock captures the
    // latest callback automatically in _lastOnEnd.

    // Simulate a tap on the map.  mapW/mapH are 0 in tests (no layout event),
    // so screenToSvgCoords returns {x:0, y:0} regardless of the input.
    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    // Slot 2 now has a coord ({x:0, y:0}); slots 1 and 3 remain "Not placed".
    expect(activeTree.queryAllByText("Not placed")).toHaveLength(2);

    // Simulate the refetch that fires when slot 1 is saved: the server now
    // returns only slot 1.  The sync useEffect must NOT wipe slot 2's local draft.
    _mockAnchors = [VALID_ANCHORS[0]];
    await act(async () => {
      await activeTree!.rerender(<AdminMapCalibrationScreen />);
      await rawFlush();
    });

    // After the refetch:
    //   Slot 1 — synced from server (svgX:100)
    //   Slot 2 — local draft PRESERVED (never saved, never in prevAnchorIdsRef)
    //   Slot 3 — still "Not placed" (untouched)
    //
    // BUG (before fix): the effect wiped every slot not in the server response
    //   → slot 2 would become "Not placed" → 2 "Not placed" texts.
    // FIX: only previously-saved-and-now-deleted slots are cleared
    //   → slot 2 is left intact → 1 "Not placed" text.
    expect(activeTree.queryAllByText("Not placed")).toHaveLength(1);

    // Slot 1 must show the server-synced SVG coordinate (svgX = 100).
    expect(activeTree.queryByText(/x:\s*100\.0/)).not.toBeNull();
  });
});

// =============================================================================
// Zone corner snap — non-empty zones pre-fill Zone X/Y on tap
// =============================================================================

describe("Zone corner snap — tap near a corner fills Zone X/Y", () => {
  const { findNearestZoneCorner: mockFindNearest } = require("@/utils/nearestZoneCorner") as {
    findNearestZoneCorner: jest.Mock;
  };
  const { useWarehouseZones: mockUseWarehouseZones } = require("@/hooks/useWarehouseZones") as {
    useWarehouseZones: jest.Mock;
  };

  const TEST_ZONE = {
    id: 1, aisleId: "A", sectionNum: 1, isInventory: true,
    svgX: 100, svgY: 100, svgWidth: 50, svgHeight: 50,
    sortOrder: 0, createdAt: "", updatedAt: "",
  };

  beforeEach(() => {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock; hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue({ xml: "<svg/>", contentViewBox: null, hash: "test" });
    floorPlanCache.hasCachedData.mockReturnValue(true);
    mockUseWarehouseZones.mockReturnValue({
      zones: [TEST_ZONE],
      alignment: { translateX: 0, translateY: 0, scale: 1 },
      alignmentStale: false, anchors: [], loading: false, error: false,
      refetch: mockRefetchZones,
    });
    require("react-native-gesture-handler").__resetTap();
  });

  afterEach(() => {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock; hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue(null);
    floorPlanCache.hasCachedData.mockReturnValue(false);
    mockUseWarehouseZones.mockReturnValue({
      zones: [],
      alignment: { translateX: 0, translateY: 0, scale: 1 },
      alignmentStale: false, anchors: [], loading: false, error: false,
      refetch: mockRefetchZones,
    });
    require("react-native-gesture-handler").__resetTap();
  });

  it("fills Zone X and Zone Y inputs when findNearestZoneCorner returns a match", async () => {
    // Override findNearestZoneCorner for this test only.
    // We get the mock via require() so we reference the same jest.fn() instance
    // that was registered in the top-level jest.mock() call.
    const { findNearestZoneCorner: findNearestMock } = require("@/utils/nearestZoneCorner") as {
      findNearestZoneCorner: jest.Mock;
    };
    findNearestMock.mockReturnValueOnce({ worldX: 150, worldY: 200, distance: 5, zone: TEST_ZONE });

    activeTree = await renderScreen([]);

    // Enter pick mode for slot 1
    const placeButtons = activeTree.getAllByText("Place");
    await act(async () => { fireEvent.press(placeButtons[0]!); await rawFlush(); });

    // Simulate a tap on the map
    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    // findNearestZoneCorner must have been called (confirms tap fired through handleMapTap)
    expect(findNearestMock).toHaveBeenCalled();

    // When snap succeeds both worldXStr and worldYStr are valid numbers,
    // so the slot transitions to "ready" and shows the "✓ ready" badge.
    // This is a reliable proxy for the form state being updated.
    expect(activeTree.queryByText(/✓ ready/)).not.toBeNull();
  });

  it("does NOT fill Zone X/Y when findNearestZoneCorner returns null", async () => {
    // mockFindNearest defaults to null — no extra setup needed

    activeTree = await renderScreen([]);

    const placeButtons = activeTree.getAllByText("Place");
    await act(async () => { fireEvent.press(placeButtons[0]!); await rawFlush(); });

    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    // Slot should NOT be ready (Zone X/Y fields still empty)
    expect(activeTree.queryByText(/✓ ready/)).toBeNull();
    // No snapped display values
    expect(activeTree.queryByDisplayValue("150")).toBeNull();
  });
});

// =============================================================================
// Inline hint — no nearby zone corner after pin placement
// =============================================================================

describe("Inline hint when Zone X/Y empty after pin placement", () => {
  beforeEach(() => {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock; hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue({ xml: "<svg/>", contentViewBox: null, hash: "test" });
    floorPlanCache.hasCachedData.mockReturnValue(true);
    require("react-native-gesture-handler").__resetTap();
  });

  afterEach(() => {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock; hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue(null);
    floorPlanCache.hasCachedData.mockReturnValue(false);
    require("react-native-gesture-handler").__resetTap();
  });

  it("shows hint after pin placement when no zone corner is nearby (findNearestZoneCorner returns null)", async () => {
    activeTree = await renderScreen([]);

    const placeButtons = activeTree.getAllByText("Place");
    await act(async () => { fireEvent.press(placeButtons[0]!); await rawFlush(); });

    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    expect(activeTree.queryByText(/No nearby zone corner found/i)).not.toBeNull();
  });

  it("hint disappears once snap fills both Zone X and Zone Y", async () => {
    activeTree = await renderScreen([]);

    // First tap: findNearestZoneCorner returns null (default) → hint appears
    const placeButtons = activeTree.getAllByText("Place");
    await act(async () => { fireEvent.press(placeButtons[0]!); await rawFlush(); });
    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    expect(activeTree.queryByText(/No nearby zone corner found/i)).not.toBeNull();

    // Second tap: snap succeeds → both worldXStr and worldYStr are filled → hint gone.
    // Re-enter pick mode first (slot 1 now shows "Re-place").
    const rePlaceBtn = activeTree.queryByText("Re-place");
    expect(rePlaceBtn).not.toBeNull();

    const { findNearestZoneCorner: findNearestMock } = require("@/utils/nearestZoneCorner") as {
      findNearestZoneCorner: jest.Mock;
    };
    findNearestMock.mockReturnValueOnce({ worldX: 100, worldY: 200, distance: 3, zone: { id: 99 } });

    await act(async () => { fireEvent.press(rePlaceBtn!); await rawFlush(); });
    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    // Hint must be gone — both fields are now non-empty (snap filled them)
    expect(activeTree.queryByText(/No nearby zone corner found/i)).toBeNull();
  });

  it("hint not shown before any pin is placed", async () => {
    activeTree = await renderScreen([]);
    // No tap — coord is null for all slots
    expect(activeTree.queryByText(/No nearby zone corner found/i)).toBeNull();
  });
});

// =============================================================================
// Edit-mode faint zone overlay — regression guard
// =============================================================================
// renderMapCard(null) is called in the edit step, so overlayTransformStr is
// null.  The faint overlay (<Rect> per zone, mocked as "svg-rect") must render
// when zones is non-empty and must NOT render when zones is empty.
// Without this guard a refactor of renderMapCard could silently remove the
// overlay and no existing test would catch it.

describe("Edit-mode faint zone overlay", () => {
  const { useWarehouseZones: mockUseWarehouseZones } = require("@/hooks/useWarehouseZones") as {
    useWarehouseZones: jest.Mock;
  };

  const EDIT_OVERLAY_ZONE = {
    id: 42, aisleId: "B", sectionNum: 2, isInventory: true,
    svgX: 50, svgY: 80, svgWidth: 100, svgHeight: 60,
    sortOrder: 0, createdAt: "", updatedAt: "",
  };

  beforeEach(() => {
    // Provide cached SVG so svgXml is truthy and the SVG tree (including zone
    // overlay Rect elements) actually renders.  Without this, the component
    // shows the "Loading floor plan…" placeholder and no SVG children exist.
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock; hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue({ xml: "<svg/>", contentViewBox: null, hash: "test-overlay" });
    floorPlanCache.hasCachedData.mockReturnValue(true);
  });

  afterEach(() => {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock; hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue(null);
    floorPlanCache.hasCachedData.mockReturnValue(false);
    // Restore the default empty-zones return value so subsequent tests that
    // rely on the top-level mock behaviour are unaffected.
    mockUseWarehouseZones.mockReturnValue({
      zones: [],
      alignment: { translateX: 0, translateY: 0, scale: 1 },
      alignmentStale: false, anchors: [], loading: false, error: false,
      refetch: mockRefetchZones,
    });
  });

  it("renders an svg-rect for each zone in the faint overlay when zones is non-empty", async () => {
    mockUseWarehouseZones.mockReturnValue({
      zones: [EDIT_OVERLAY_ZONE],
      alignment: { translateX: 0, translateY: 0, scale: 1 },
      alignmentStale: false, anchors: [], loading: false, error: false,
      refetch: mockRefetchZones,
    });

    activeTree = await renderScreen([]);

    // The faint edit-mode overlay stamps testID="edit-zone-overlay-rect" on each
    // <Rect> so we can find them without UNSAFE_queryAllByType (not in RTLRN 14).
    const rects = activeTree.queryAllByTestId("edit-zone-overlay-rect");
    expect(rects.length).toBeGreaterThanOrEqual(1);
  });

  it("renders no zone overlay rects when zones is empty", async () => {
    // Top-level mock already returns zones:[] by default; no extra setup needed.
    activeTree = await renderScreen([]);

    const rects = activeTree.queryAllByTestId("edit-zone-overlay-rect");
    expect(rects).toHaveLength(0);
  });
});

// =============================================================================
// Edit-mode placement parity with the live Map
// =============================================================================

describe("Edit-mode placement parity with the live Map", () => {
  const { useWarehouseZones: mockUseWarehouseZones } = require("@/hooks/useWarehouseZones") as {
    useWarehouseZones: jest.Mock;
  };
  const { findNearestZoneCorner: mockFindNearest } = require("@/utils/nearestZoneCorner") as {
    findNearestZoneCorner: jest.Mock;
  };

  // This is the served corrected-SVG signature consumed by the shared
  // resolver: legacy zone records can still be in the source drawing frame.
  const CORRECTED_SERVED_SVG =
    '<svg id="svg1" viewBox="0 0 3592.55 2457.41"><g transform="scale(0.49014270 0.49174953)"></g></svg>';
  const PLACEMENT_ZONES = [
    { id: 101, aisleId: "A", sectionNum: 1, isInventory: true, svgX: 4000, svgY: 3000, svgWidth: 300, svgHeight: 200, sortOrder: 0 },
    { id: 102, aisleId: "B", sectionNum: 2, isInventory: true, svgX: 5200, svgY: 3500, svgWidth: 300, svgHeight: 200, sortOrder: 1 },
    { id: 103, aisleId: "C", sectionNum: 3, isInventory: true, svgX: 6500, svgY: 4400, svgWidth: 300, svgHeight: 200, sortOrder: 2 },
  ];
  const PLACEMENT_ALIGNMENT = { translateX: 0, translateY: 0, scale: 1 };
  const PLACEMENT_ANCHORS: AnchorPoint[] = VALID_ANCHORS.map((anchor) => ({
    id: anchor.id,
    name: anchor.name,
    svgX: anchor.svgX,
    svgY: anchor.svgY,
    worldX: anchor.worldX,
    worldY: anchor.worldY,
  }));

  function setCachedSvg(xml: string): void {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock;
      hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue({ xml, contentViewBox: null, hash: "placement-fixture" });
    floorPlanCache.hasCachedData.mockReturnValue(true);
  }

  function setZones(zones: unknown[]): void {
    mockUseWarehouseZones.mockReturnValue({
      zones,
      alignment: PLACEMENT_ALIGNMENT,
      alignmentStale: false,
      anchors: PLACEMENT_ANCHORS,
      loading: false,
      error: false,
      refetch: mockRefetchZones,
    });
  }

  beforeEach(() => {
    setCachedSvg(CORRECTED_SERVED_SVG);
    setZones(PLACEMENT_ZONES);
    require("react-native-gesture-handler").__resetTap();
  });

  afterEach(() => {
    const floorPlanCache = require("@/utils/floorPlanCache") as {
      getCachedData: jest.Mock;
      hasCachedData: jest.Mock;
    };
    floorPlanCache.getCachedData.mockReturnValue(null);
    floorPlanCache.hasCachedData.mockReturnValue(false);
    mockUseWarehouseZones.mockReturnValue({
      zones: [],
      alignment: PLACEMENT_ALIGNMENT,
      alignmentStale: false,
      anchors: [],
      loading: false,
      error: false,
      refetch: mockRefetchZones,
    });
    require("react-native-gesture-handler").__resetTap();
  });

  it("uses the live resolver's corrected-SVG matrix and places saved zone centers inside the visible viewBox", async () => {
    const livePlacement = resolveZonePlacement({
      svg: CORRECTED_SERVED_SVG,
      zones: PLACEMENT_ZONES,
      anchors: PLACEMENT_ANCHORS,
      alignment: PLACEMENT_ALIGNMENT,
    });
    expect(livePlacement.unsafe).toBe(false);
    expect(livePlacement.warning).toMatch(/original drawing frame/i);

    activeTree = await renderScreen([...VALID_ANCHORS]);

    const overlay = activeTree.getByTestId("edit-zone-overlay-transform");
    expect(overlay.props.transform).toBe(matrixToSvgString(livePlacement.matrix));
    expect(activeTree.queryAllByTestId("edit-zone-overlay-rect")).toHaveLength(PLACEMENT_ZONES.length);
    for (const zone of PLACEMENT_ZONES) {
      const center = {
        x: zone.svgX + zone.svgWidth / 2,
        y: zone.svgY + zone.svgHeight / 2,
      };
      const projected = {
        x: livePlacement.matrix.a * center.x + livePlacement.matrix.c * center.y + livePlacement.matrix.e,
        y: livePlacement.matrix.b * center.x + livePlacement.matrix.d * center.y + livePlacement.matrix.f,
      };
      expect(projected.x).toBeGreaterThanOrEqual(0);
      expect(projected.x).toBeLessThanOrEqual(3592.55);
      expect(projected.y).toBeGreaterThanOrEqual(0);
      expect(projected.y).toBeLessThanOrEqual(2457.41);
    }
    expect(activeTree.queryByText(/Saved anchors do not match this floor plan/i)).not.toBeNull();
  });

  it("identifies unsafe placement and does not draw it as a verified edit overlay", async () => {
    const unsafeSvg = '<svg viewBox="0 0 3592.55 2457.41"><g /></svg>';
    setCachedSvg(unsafeSvg);
    const unsafePlacement = resolveZonePlacement({
      svg: unsafeSvg,
      zones: PLACEMENT_ZONES,
      anchors: PLACEMENT_ANCHORS,
      alignment: PLACEMENT_ALIGNMENT,
    });
    expect(unsafePlacement.unsafe).toBe(true);

    activeTree = await renderScreen([...VALID_ANCHORS]);

    expect(activeTree.queryByTestId("edit-zone-overlay-transform")).toBeNull();
    expect(activeTree.queryByText(/Zone placement cannot be verified/i)).not.toBeNull();
  });

  it("warns and omits zones when floor-plan input is empty", async () => {
    setCachedSvg("");
    activeTree = await renderScreen([...VALID_ANCHORS]);

    expect(activeTree.queryByTestId("edit-zone-overlay-transform")).toBeNull();
    expect(activeTree.queryByText(/floor plan is unavailable/i)).not.toBeNull();
  });

  it("keeps draft review separate from the live saved-zone placement", async () => {
    const draftMatrix = computeAnchorTransform(PLACEMENT_ANCHORS);
    expect(draftMatrix).not.toBeNull();
    activeTree = await renderScreen([...VALID_ANCHORS]);
    await goToReview(activeTree);

    expect(activeTree.getByTestId("draft-zone-overlay-transform").props.transform)
      .toBe(matrixToSvgString(draftMatrix!));
    expect(activeTree.queryByTestId("edit-zone-overlay-transform")).toBeNull();
  });

  it("passes the displayed placement to corner snapping without converting saved world values", async () => {
    const livePlacement = resolveZonePlacement({
      svg: CORRECTED_SERVED_SVG,
      zones: PLACEMENT_ZONES,
      anchors: PLACEMENT_ANCHORS,
      alignment: PLACEMENT_ALIGNMENT,
    });
    mockFindNearest.mockReturnValueOnce({
      worldX: PLACEMENT_ZONES[0]!.svgX,
      worldY: PLACEMENT_ZONES[0]!.svgY,
      distance: 0,
      zone: PLACEMENT_ZONES[0],
    });
    activeTree = await renderScreen([...VALID_ANCHORS]);

    await act(async () => {
      fireEvent.press(activeTree!.getAllByText("Re-place")[0]!);
      await rawFlush();
    });
    await act(async () => {
      require("react-native-gesture-handler").__simulateTap({ x: 50, y: 50 });
      await rawFlush();
    });

    expect(mockFindNearest).toHaveBeenCalledWith(
      { x: 0, y: 0 },
      PLACEMENT_ZONES,
      PLACEMENT_ALIGNMENT,
      undefined,
      livePlacement.matrix,
    );
    expect(activeTree.getByTestId("anchor-1-world-x").props.value).toBe(String(PLACEMENT_ZONES[0]!.svgX));
    expect(activeTree.getByTestId("anchor-1-world-y").props.value).toBe(String(PLACEMENT_ZONES[0]!.svgY));
  });
});
