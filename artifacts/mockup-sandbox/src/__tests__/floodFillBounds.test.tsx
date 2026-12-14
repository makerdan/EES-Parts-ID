import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import { floodFillBounds, resetZoneEditorHistoryForTests, ZoneEditor } from "../pages/ZoneEditor";

// ── Helpers ────────────────────────────────────────────────────────────────────

type RGBA = [r: number, g: number, b: number, a: number];

const WHITE: RGBA = [255, 255, 255, 255]; // lum 255 — light
const BLACK: RGBA = [0, 0, 0, 255];       // lum 0   — dark
const TRANSPARENT: RGBA = [0, 0, 0, 0];   // alpha < 128 — treated as wall (dark)

/**
 * Build a synthetic ImageData-shaped object. jsdom does not expose the
 * ImageData constructor, but floodFillBounds only reads .data/.width/.height,
 * so a plain object with those fields is sufficient.
 */
function makeImageData(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => RGBA,
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, width, height, colorSpace: "srgb" } as unknown as ImageData;
}

/** All pixels are the given colour. */
function solidImage(width: number, height: number, colour: RGBA): ImageData {
  return makeImageData(width, height, () => colour);
}

/** Dark border, white interior. */
function borderedImage(width: number, height: number): ImageData {
  return makeImageData(width, height, (x, y) => {
    const onBorder = x === 0 || x === width - 1 || y === 0 || y === height - 1;
    return onBorder ? BLACK : WHITE;
  });
}

// ── Pure unit tests for floodFillBounds ──────────────────────────────────────

describe("floodFillBounds — pure BFS logic", () => {
  describe("seed on a light pixel", () => {
    it("returns a non-null result for an all-white image", () => {
      const img = solidImage(5, 5, WHITE);
      expect(floodFillBounds(img, 2, 2)).not.toBeNull();
    });

    it("covers the entire all-white image (single connected region)", () => {
      const img = solidImage(5, 5, WHITE);
      const result = floodFillBounds(img, 2, 2);
      expect(result).toEqual({ x: 0, y: 0, w: 5, h: 5 });
    });

    it("returns a single-pixel bounding box when only the seed pixel is light", () => {
      // 3×3 image: only the centre pixel is white, rest are black.
      const img = makeImageData(3, 3, (x, y) =>
        x === 1 && y === 1 ? WHITE : BLACK,
      );
      const result = floodFillBounds(img, 1, 1);
      expect(result).toEqual({ x: 1, y: 1, w: 1, h: 1 });
    });
  });

  describe("seed on a dark pixel", () => {
    it("returns null for an all-black image", () => {
      const img = solidImage(5, 5, BLACK);
      expect(floodFillBounds(img, 2, 2)).toBeNull();
    });

    it("returns null when the seed lands exactly on a dark pixel at (0,0)", () => {
      const img = solidImage(4, 4, BLACK);
      expect(floodFillBounds(img, 0, 0)).toBeNull();
    });

    it("returns null when clicking a dark wall pixel even if neighbours are light", () => {
      // Centre is black, all others white.
      const img = makeImageData(3, 3, (x, y) =>
        x === 1 && y === 1 ? BLACK : WHITE,
      );
      expect(floodFillBounds(img, 1, 1)).toBeNull();
    });
  });

  describe("transparent pixels", () => {
    it("treats a fully transparent pixel as a wall (returns null)", () => {
      const img = solidImage(3, 3, TRANSPARENT);
      expect(floodFillBounds(img, 1, 1)).toBeNull();
    });

    it("returns null when the seed is transparent even if surrounded by white", () => {
      // Centre pixel transparent, all others white.
      const img = makeImageData(3, 3, (x, y) =>
        x === 1 && y === 1 ? TRANSPARENT : WHITE,
      );
      expect(floodFillBounds(img, 1, 1)).toBeNull();
    });

    it("transparent pixels act as walls — white region does not bleed through them", () => {
      // Left half white, right half transparent; seed on left side.
      const img = makeImageData(6, 2, (x) => (x < 3 ? WHITE : TRANSPARENT));
      const result = floodFillBounds(img, 0, 0);
      // Only the white (left) half is reachable — transparent pixels block the fill.
      expect(result).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    });
  });

  describe("small enclosed region", () => {
    it("returns the interior bounds for a dark-bordered white rectangle", () => {
      // 7×7 image: one-pixel black border, 5×5 white interior.
      const img = borderedImage(7, 7);
      const result = floodFillBounds(img, 3, 3);
      // Interior spans x: 1..5, y: 1..5 → w=5, h=5.
      expect(result).toEqual({ x: 1, y: 1, w: 5, h: 5 });
    });

    it("does not bleed past dark walls into adjacent regions", () => {
      // Two separate white chambers separated by a black vertical wall at x=5.
      const img = makeImageData(11, 5, (x, y) => {
        if (x === 5) return BLACK;
        if (y === 0 || y === 4 || x === 0 || x === 10) return BLACK;
        return WHITE;
      });
      const leftResult = floodFillBounds(img, 2, 2);
      const rightResult = floodFillBounds(img, 8, 2);

      // Left chamber: x 1..4, right: x 6..9
      expect(leftResult).not.toBeNull();
      expect(rightResult).not.toBeNull();
      // The two regions must not overlap
      const leftMaxX = leftResult!.x + leftResult!.w - 1;
      const rightMinX = rightResult!.x;
      expect(leftMaxX).toBeLessThan(rightMinX);
    });

    it("respects a custom darkThreshold — pixel below threshold is treated as dark", () => {
      // Grey pixel: lum ≈ 128; default threshold 200 → dark.
      // With threshold 100 → light.
      const grey: RGBA = [128, 128, 128, 255];
      const img = solidImage(3, 3, grey);

      expect(floodFillBounds(img, 1, 1, 200)).toBeNull();  // grey is dark
      expect(floodFillBounds(img, 1, 1, 100)).not.toBeNull(); // grey is light
    });
  });

  describe("bounding box correctness", () => {
    it("returns x=0,y=0 when the light region starts at the image origin", () => {
      const img = solidImage(8, 6, WHITE);
      const result = floodFillBounds(img, 0, 0);
      expect(result?.x).toBe(0);
      expect(result?.y).toBe(0);
    });

    it("reports width and height of exactly 1 for a single isolated light pixel", () => {
      const img = makeImageData(5, 5, (x, y) =>
        x === 4 && y === 4 ? WHITE : BLACK,
      );
      const result = floodFillBounds(img, 4, 4);
      expect(result).toEqual({ x: 4, y: 4, w: 1, h: 1 });
    });

    it("returns width equal to image width for a full-width white stripe", () => {
      // Only row y=2 is white; rows 0,1,3,4 are black.
      const img = makeImageData(10, 5, (x, y) => (y === 2 ? WHITE : BLACK));
      const result = floodFillBounds(img, 5, 2);
      expect(result).toEqual({ x: 0, y: 2, w: 10, h: 1 });
    });
  });
});

// ── Integration test: fill mode sets pendingRect ──────────────────────────────

describe("ZoneEditor fill mode — integration", () => {
  const RASTER_W = 200;
  const RASTER_H = 100;
  const floorPlanSvg = '<svg viewBox="0 0 200 100"><rect id="fill-test-room" x="20" y="10" width="60" height="40" fill="white"/></svg>';
  const originalSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  const realSetImmediate = globalThis.setImmediate;
  let storage: [string, string][];
  let drawImage: ReturnType<typeof vi.fn>;
  let getImageData: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storage = Object.entries(localStorage);
    localStorage.clear();
    resetZoneEditorHistoryForTests();
    // React's async act uses timers.setImmediate. Faking it freezes the first
    // awaited act before the test can reach its own timer advancement.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") throw new Error(`Unexpected write: ${url}`);
      const path = new URL(url).pathname;
      switch (path) {
        case "/api/floor-plan/svg":
          return { ok: true, text: async () => floorPlanSvg };
        case "/api/warehouse-zones/anchors":
          return { ok: true, json: async () => ({ anchors: [] }) };
        case "/api/warehouse-zones/alignment":
          return { ok: true, json: async () => ({ translateX: 0, translateY: 0, scale: 1 }) };
        case "/api/warehouse-zones/coverage":
          return { ok: true, json: async () => ({ unsortedCount: 0, uncoveredAisles: [] }) };
        case "/api/warehouse-zones":
          return { ok: true, json: async () => ({ zones: [] }) };
        default:
          throw new Error(`Unexpected request: ${url}`);
      }
    }));

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake-svg");
    vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);

    // Spy on the setter, retaining its getter and exact original descriptor.
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement) {
        Promise.resolve().then(() => {
          this.onload?.(new Event("load"));
        });
    });

    const raster = makeImageData(RASTER_W, RASTER_H, (x, y) =>
      x >= 20 && x < 80 && y >= 10 && y < 50 ? WHITE : BLACK,
    );
    drawImage = vi.fn();
    getImageData = vi.fn().mockReturnValue(raster);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillStyle: "",
      fillRect: vi.fn(),
      drawImage,
      getImageData,
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    try {
      // Unmount first: abort pending fill work while its clock/mocks still exist.
      cleanup();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      resetZoneEditorHistoryForTests();
      localStorage.clear();
      for (const [key, value] of storage) localStorage.setItem(key, value);
    }
    expect(vi.isFakeTimers()).toBe(false);
    expect(Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")).toEqual(originalSrc);
    expect(document.querySelector("[data-floor-plan-viewbox]")).toBeNull();
  });

  it("click in fill mode sets pendingRect to a non-null rect", async () => {
    expect(globalThis.setImmediate).toBe(realSetImmediate);
    let editor!: ReturnType<typeof render>;
    await act(async () => {
      editor = render(<ZoneEditor />);
    });
    const { container } = editor;
    expect(container.querySelector("[data-floor-plan-viewbox]")?.getAttribute("data-floor-plan-viewbox"))
      .toBe("0 0 200 100");
    expect(container.querySelector("#fill-test-room")).not.toBeNull();
    expect(editor.queryByText("New Zone", { exact: true })).toBeNull();
    expect(editor.queryByRole("button", { name: "Save Zone" })).toBeNull();

    await act(async () => {
      fireEvent.click(editor.getByRole("button", { name: /Fill$/ }));
    });

    // Select the actual floor-plan canvas, not an unrelated icon's SVG.
    const svgEl = container.querySelector("[data-floor-plan-viewbox]")!.closest("svg")!;
    vi.spyOn(svgEl, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, right: 800, bottom: 600,
      width: 800, height: 600, x: 0, y: 0,
      toJSON: () => ({}),
    });

    // INITIAL_SCALE is 0.18: client (9, 5.4) lands on light pixel (50, 30).
    await act(async () => {
      fireEvent.mouseDown(svgEl, { clientX: 9, clientY: 5.4, button: 0 });
    });
    await act(async () => {
      fireEvent.mouseUp(document, { clientX: 9, clientY: 5.4, button: 0 });
    });

    // These checkpoints distinguish event/image/raster failures from feedback
    // scheduling. No direct call or mock of the fill handler/BFS is involved.
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLImageElement), 0, 0);
    expect(getImageData).toHaveBeenCalledWith(0, 0, RASTER_W, RASTER_H);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake-svg");
    expect(editor.queryByRole("button", { name: "Save Zone" })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(editor.queryByRole("button", { name: "Save Zone" })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });

    expect(editor.getByText("New Zone", { exact: true })).toBeTruthy();
    expect(editor.getByRole("button", { name: "Save Zone" })).toBeTruthy();
    expect(editor.getByPlaceholderText("e.g. 09 or 22")).toBeTruthy();
    expect(editor.getByText("20,10 · 60×40", { exact: true })).toBeTruthy();
    const pending = svgEl.querySelector('rect[fill="rgba(0,112,255,0.15)"]');
    expect(pending).not.toBeNull();
    expect(["x", "y", "width", "height"].map((name) => pending!.getAttribute(name)))
      .toEqual(["20", "10", "60", "40"]);
  });
});
