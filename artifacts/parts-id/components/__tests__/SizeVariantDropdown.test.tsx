(global as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { act, render } from "@testing-library/react-native";

jest.mock("react-native", () => {
  const React = require("react");
  const actual = jest.requireActual("react-native");
  let viewport = { width: 320, height: 360, scale: 1, fontScale: 1 };
  let trigger = { width: 44, height: 32, pageX: 284, pageY: 310 };
  const windowListeners = new Set<() => void>();
  const dimensionListeners = new Set<() => void>();
  const subscribeWindow = (listener: () => void) => {
    windowListeners.add(listener);
    return () => windowListeners.delete(listener);
  };
  const getWindow = () => viewport;
  const EdgeAwareView = React.forwardRef(
    (props: Record<string, unknown> & { children?: React.ReactNode }, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({
        measure: (callback: (...values: number[]) => void) =>
          callback(0, 0, trigger.width, trigger.height, trigger.pageX, trigger.pageY),
      }));
      return React.createElement("rn-view", props, props.children);
    },
  );
  EdgeAwareView.displayName = "EdgeAwareView";
  return {
    ...actual,
    View: EdgeAwareView,
    useWindowDimensions: () =>
      React.useSyncExternalStore(subscribeWindow, getWindow, getWindow),
    Dimensions: {
      ...actual.Dimensions,
      addEventListener: (_event: string, listener: () => void) => {
        dimensionListeners.add(listener);
        return { remove: () => dimensionListeners.delete(listener) };
      },
    },
    __resizeWindow: (size: { width: number; height: number }, nextTrigger: typeof trigger) => {
      viewport = { ...viewport, ...size };
      trigger = nextTrigger;
      for (const listener of [...windowListeners, ...dimensionListeners]) listener();
    },
    __dimensionListenerCount: () => dimensionListeners.size,
  };
});

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 20, right: 12, bottom: 20, left: 12 }),
}));

import type { InventoryItem } from "@workspace/api-client-react";
import { SizeVariantDropdown } from "@/components/SizeVariantDropdown";

const colors = {
  background: "#fff",
  card: "#fff",
  foreground: "#000",
  primary: "#007aff",
  primaryForeground: "#fff",
  muted: "#f3f4f6",
  mutedForeground: "#6b7280",
  border: "#e5e7eb",
  accent: "#fef3c7",
  accentForeground: "#92400e",
  destructive: "#ef4444",
  success: "#10b981",
  warning: "#f59e0b",
} as React.ComponentProps<typeof SizeVariantDropdown>["colors"];

function makeVariant(): InventoryItem {
  return {
    id: 901,
    catalog: "BOLT-EDGE-01",
    vendor: "Acme",
    description: "Short bolt",
    orderPurchase: 0,
    orderQuantity: 0,
    totalOpOq: 0,
    expandedDescription: null,
    binLocations: ["A1"],
    barcodes: [],
    aiKeywords: [],
    imageUrl: null,
    imageUrl2: null,
    thumbnailUrl: null,
    thumbnailUrl2: null,
    dimensions: null,
    enrichedAt: null,
  } as unknown as InventoryItem;
}

describe("SizeVariantDropdown viewport positioning", () => {
  const native = require("react-native") as {
    __resizeWindow: (
      size: { width: number; height: number },
      trigger: { width: number; height: number; pageX: number; pageY: number },
    ) => void;
    __dimensionListenerCount: () => number;
  };

  beforeEach(() => {
    native.__resizeWindow(
      { width: 320, height: 360 },
      { width: 44, height: 32, pageX: 284, pageY: 310 },
    );
  });

  it("keeps edge-triggered choices inside the viewport and selectable", async () => {
    const variant = makeVariant();
    const onSelect = jest.fn();
    const result = await render(
      <SizeVariantDropdown variants={[variant]} onSelect={onSelect} colors={colors} />,
    );

    await act(async () => {
      result.getByLabelText("Other sizes, 1 available").props.onPress();
    });

    const panel = result.getByTestId("size-picker-panel");
    const panelStyle = (panel.props.style as Array<Record<string, number | string>>)[1]!;
    expect(panelStyle.top).toBe(86);
    expect(panelStyle.left).toBe(80);
    expect(panelStyle.width).toBe(220);
    expect(panelStyle.maxHeight).toBe(220);
    expect(Number(panelStyle.left) + Number(panelStyle.width)).toBeLessThanOrEqual(320 - 12);
    expect(Number(panelStyle.top) + Number(panelStyle.maxHeight)).toBeLessThanOrEqual(360 - 20 - 8);

    const row = result.getByLabelText("Select BOLT-EDGE-01, size Short bolt, bins A1");
    expect(row).toBeTruthy();
    await act(async () => {
      row.props.onPress({ stopPropagation: jest.fn() });
    });
    expect(onSelect).toHaveBeenCalledWith(variant);
  });

  it("remeasures an open picker after rotation and keeps its choices selectable", async () => {
    native.__resizeWindow(
      { width: 800, height: 600 },
      { width: 90, height: 28, pageX: 24, pageY: 100 },
    );
    const variant = makeVariant();
    const onSelect = jest.fn();
    const result = await render(
      <SizeVariantDropdown variants={[variant]} onSelect={onSelect} colors={colors} />,
    );
    expect(native.__dimensionListenerCount()).toBe(0);

    await act(async () => {
      result.getByLabelText("Other sizes, 1 available").props.onPress();
    });
    expect(native.__dimensionListenerCount()).toBe(1);
    expect(result.getByTestId("size-picker-panel").props.style[1]).toMatchObject({
      top: 132, left: 24, width: 220,
    });

    await act(async () => {
      native.__resizeWindow(
        { width: 360, height: 420 },
        { width: 110, height: 30, pageX: 280, pageY: 350 },
      );
    });
    expect(result.getByTestId("size-picker-panel").props.style[1]).toMatchObject({
      top: 126, left: 120, width: 220, maxHeight: 220,
    });
    expect(native.__dimensionListenerCount()).toBe(1);

    const row = result.getByLabelText("Select BOLT-EDGE-01, size Short bolt, bins A1");
    expect(row.props.accessibilityRole).toBe("button");
    await act(async () => {
      row.props.onPress({ stopPropagation: jest.fn() });
    });
    expect(onSelect).toHaveBeenCalledWith(variant);
    expect(native.__dimensionListenerCount()).toBe(0);

    await act(async () => {
      result.getByLabelText("Other sizes, 1 available").props.onPress();
    });
    expect(native.__dimensionListenerCount()).toBe(1);
    await result.unmount();
    expect(native.__dimensionListenerCount()).toBe(0);
  });
});
