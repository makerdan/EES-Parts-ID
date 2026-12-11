/**
 * Regression guard: Apply buttons in FilterPanel.
 *
 * Verifies:
 * 1. Both the top Apply button (above the scroll area) and the bottom Apply
 *    button (at the end of the scroll area) call onApply when pressed.
 * 2. No Apply button appears when onApply is not provided.
 * 3. No Apply button appears when the panel is collapsed.
 */

// Required for act() to work correctly in the node test environment.
// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

// ─── react-native ─────────────────────────────────────────────────────────────

jest.mock("react-native", () => {
  function makeAnimValue() {
    return {
      setValue: jest.fn(),
      interpolate: () => "interpolated",
    };
  }

  const helpers = require("./helpers/mapMocks");
  const rn = helpers.createReactNativeMock();
  const animated = rn.Animated as Record<string, unknown>;
  const layoutAnimation = rn.LayoutAnimation as Record<string, unknown>;
  const uiManager = rn.UIManager as Record<string, unknown>;

  return helpers.createReactNativeMock({
    Animated: {
      ...animated,
      Value: makeAnimValue,
      timing: () => ({ start: jest.fn() }),
    },
    LayoutAnimation: {
      ...layoutAnimation,
      configureNext: jest.fn(),
    },
    UIManager: {
      ...uiManager,
      setLayoutAnimationEnabledExperimental: jest.fn(),
    },
    PanResponder: {
      ...(rn.PanResponder as Record<string, unknown>),
      create: () => ({ panHandlers: {} }),
    },
  });
});

// ─── @expo/vector-icons ────────────────────────────────────────────────────────

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ─── @/hooks/useColors ────────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ─── @/hooks/useWebHorizontalScroll ───────────────────────────────────────────

jest.mock("@/hooks/useWebHorizontalScroll", () => ({
  useWebHorizontalScroll: jest.fn(),
}));

// ─── @/components/KeyboardAwareScrollViewCompat ───────────────────────────────

jest.mock("@/components/KeyboardAwareScrollViewCompat", () => ({
  KeyboardAwareScrollViewCompat: function KASVC({ children }: { children?: React.ReactNode }) {
    const React = require("react");
    return React.createElement("rn-keyboard-scroll", {}, children);
  },
}));

// ─── @/components/KeyboardDoneInput ───────────────────────────────────────────

jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: (props: Record<string, unknown>) =>
    require("react").createElement(require("react-native").TextInput, props),
}));

// ─── @/hooks/usePersistedCollapse (controllable) ──────────────────────────────
//
// Mocked so tests can control the dimCollapsed value without touching
// AsyncStorage. The mock returns [collapsed, toggle, setCollapsed, loaded].

const mockUsePersistedCollapse = jest.fn();

jest.mock("@/hooks/usePersistedCollapse", () => ({
  usePersistedCollapse: (...args: unknown[]) => mockUsePersistedCollapse(...args),
}));

// ─── Subject under test ───────────────────────────────────────────────────────

import React from "react";
import { render, act } from "@testing-library/react-native";
import type { RenderResult } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import { FilterPanel } from "@/components/FilterPanel";
import type { FilterValues } from "@/components/FilterPanel";

// ─── Helpers ──────────────────────────────────────────────────────────────────

type Inst = TestInstance;

/** Walk the tree and return all pressable elements whose text children include `text`. */
function findPressablesByText(root: Inst, text: string): Inst[] {
  const pressables: Inst[] = [];

  function hasText(node: Inst): boolean {
    if (!node) return false;
    if ((node.type as string) === "Text") {
      const c = (node.props as { children?: unknown }).children;
      if (typeof c === "string" && c.includes(text)) return true;
      if (Array.isArray(c)) return c.some((x) => typeof x === "string" && x.includes(text));
    }
    return node.children.some((ch: TestInstance | string) => typeof ch !== "string" && ch != null && hasText(ch as Inst));
  }

  function walk(node: Inst) {
    if (!node) return;
    if ((node.type as string) === "rn-pressable" && hasText(node)) {
      pressables.push(node);
    }
    node.children.forEach((ch: TestInstance | string) => { if (typeof ch !== "string") walk(ch as Inst); });
  }

  walk(root);
  return pressables;
}

const DEFAULT_VALUES: FilterValues = {
  keywords: "",
  catalog: "",
  vendor: "",
  color: "",
  size: "",
  material: "",
  textNumbers: "",
  confidenceThreshold: 0,
  minLength: "",
  maxLength: "",
  minWidth: "",
  maxWidth: "",
  minHeight: "",
  maxHeight: "",
  minDiameter: "",
  maxDiameter: "",
  includeNullDimensions: true,
  minWeight: "",
  maxWeight: "",
  category: "",
  amperage: "",
  colorChip: "",
  manufacturer: "",
  sizeChip: "",
  rating: "",
  wireType: "",
  wireGauge: "",
  conduitType: "",
  conduitSize: "",
  boxType: "",
  boxGangCount: "",
  mountingType: "",
  environment: "",
  voltage: "",
  poleCount: "",
};

function StatefulFilterPanel({
  initialValues,
  defaultConfidenceThreshold,
  collapsed = false,
  forceExpanded = false,
  onApply,
  savedFilters,
  onSaveSavedFilter,
  onApplySavedFilter,
  onDeleteSavedFilter,
  onValuesChange,
}: {
  initialValues: FilterValues;
  defaultConfidenceThreshold?: number;
  collapsed?: boolean;
  forceExpanded?: boolean;
  onApply?: () => void;
  savedFilters?: Array<{ id: string; name: string; filters: FilterValues; createdAt: number }>;
  onSaveSavedFilter?: (name: string) => Promise<void>;
  onApplySavedFilter?: (preset: { id: string; name: string; filters: FilterValues; createdAt: number }) => void;
  onDeleteSavedFilter?: (id: string) => Promise<void>;
  onValuesChange?: (values: FilterValues) => void;
}) {
  const [values, setValues] = React.useState(initialValues);
  React.useEffect(() => {
    onValuesChange?.(values);
  }, [onValuesChange, values]);
  const onChange = React.useCallback((key: keyof FilterValues, value: string | number | boolean) => {
    setValues(current => ({ ...current, [key]: value }));
  }, []);
  return (
    <>
      <FilterPanel
        values={values}
        onChange={onChange}
        {...(defaultConfidenceThreshold !== undefined ? { defaultConfidenceThreshold } : {})}
        forceExpanded={forceExpanded}
        onApply={onApply}
        {...(savedFilters !== undefined
          ? { savedFilters, savedFiltersReady: true, savedFiltersAvailable: true }
          : {})}
        {...(onSaveSavedFilter ? { onSaveSavedFilter } : {})}
        {...(onApplySavedFilter ? { onApplySavedFilter } : {})}
        {...(onDeleteSavedFilter ? { onDeleteSavedFilter } : {})}
      />
    </>
  );
}

async function renderStatefulFilterPanel(props: Parameters<typeof StatefulFilterPanel>[0]) {
  mockUsePersistedCollapse.mockReturnValue([props.collapsed ?? false, jest.fn(), jest.fn(), true]);
  return await render(<StatefulFilterPanel {...props} />);
}

function findByLabel(root: Inst, label: string): Inst | undefined {
  return root.queryAll(
    node => node.props.accessibilityLabel === label,
    { includeSelf: true },
  )[0];
}

/** Render FilterPanel with the panel expanded (dimCollapsed = false). */
async function renderExpanded(onApply?: () => void) {
  mockUsePersistedCollapse.mockReturnValue([false, jest.fn(), jest.fn(), true]);
  return await render(
    <FilterPanel
      values={DEFAULT_VALUES}
      onChange={jest.fn()}
      onApply={onApply}
    />,
  );
}

/** Render FilterPanel with the panel collapsed (dimCollapsed = true, the default). */
async function renderCollapsed(onApply?: () => void) {
  mockUsePersistedCollapse.mockReturnValue([true, jest.fn(), jest.fn(), true]);
  return await render(
    <FilterPanel
      values={DEFAULT_VALUES}
      onChange={jest.fn()}
      onApply={onApply}
    />,
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("FilterPanel — Apply buttons", () => {

  // ── 1. Both buttons call onApply ───────────────────────────────────────────

  it("top Apply button calls onApply when pressed (panel expanded)", async () => {
    const onApply = jest.fn();
    const result = await renderExpanded(onApply);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    // Expect at least 2 (top + bottom)
    expect(applyButtons.length).toBeGreaterThanOrEqual(2);

    // Press the first one (top position)
    await act(async () => {
      (applyButtons[0]!.props as { onPress?: () => void }).onPress?.();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("bottom Apply button calls onApply when pressed (panel expanded)", async () => {
    const onApply = jest.fn();
    const result = await renderExpanded(onApply);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    expect(applyButtons.length).toBeGreaterThanOrEqual(2);

    // Press the last one (bottom position)
    await act(async () => {
      (applyButtons[applyButtons.length - 1]!.props as { onPress?: () => void }).onPress?.();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("both Apply buttons are distinct pressable elements", async () => {
    const onApply = jest.fn();
    const result = await renderExpanded(onApply);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    expect(applyButtons.length).toBeGreaterThanOrEqual(2);
    expect(applyButtons[0]).not.toBe(applyButtons[applyButtons.length - 1]);
  });

  it("pressing top Apply button does not call onApply more than once", async () => {
    const onApply = jest.fn();
    const result = await renderExpanded(onApply);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    await act(async () => {
      (applyButtons[0]!.props as { onPress?: () => void }).onPress?.();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("pressing bottom Apply button does not call onApply more than once", async () => {
    const onApply = jest.fn();
    const result = await renderExpanded(onApply);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    await act(async () => {
      (applyButtons[applyButtons.length - 1]!.props as { onPress?: () => void }).onPress?.();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  // ── 2. Buttons absent when onApply is not provided ─────────────────────────

  it("no Apply button appears when onApply is not provided (panel expanded)", async () => {
    const result = await renderExpanded(undefined);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    expect(applyButtons).toHaveLength(0);
  });

  // ── 3. Buttons absent when the panel is collapsed ──────────────────────────

  it("no Apply button appears when the panel is collapsed (onApply provided)", async () => {
    const onApply = jest.fn();
    const result = await renderCollapsed(onApply);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    expect(applyButtons).toHaveLength(0);
  });

  it("no Apply button appears when panel is collapsed and onApply is absent", async () => {
    const result = await renderCollapsed(undefined);

    const applyButtons = findPressablesByText(result.root!, "Apply");
    expect(applyButtons).toHaveLength(0);
  });
});

describe("FilterPanel — accessibility semantics", () => {
  it("announces the Advanced Filters disclosure state and keeps its toggle callback", async () => {
    const setCollapsed = jest.fn();
    mockUsePersistedCollapse.mockReturnValue([true, jest.fn(), setCollapsed, true]);
    const result = await render(
      <FilterPanel values={DEFAULT_VALUES} onChange={jest.fn()} />,
    );

    const disclosure = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Advanced Filters",
      { includeSelf: true },
    )[0];
    expect(disclosure).toBeDefined();
    expect(disclosure!.props.accessibilityRole).toBe("button");
    expect(disclosure!.props.accessibilityState).toEqual({ expanded: false });
    await act(async () => { disclosure!.props.onPress(); });
    expect(setCollapsed).toHaveBeenCalledWith(false);
  });

  it.each([
    ["expanded panel", false],
    ["force-expanded panel", true],
  ] as const)("clears all advanced filters without changing keywords or searching in the %s", async (_label, forceExpanded) => {
    mockUsePersistedCollapse.mockReturnValue([false, jest.fn(), jest.fn(), true]);
    const onApply = jest.fn();
    const capturedValues = { current: DEFAULT_VALUES };
    const initialValues: FilterValues = {
      ...DEFAULT_VALUES,
      keywords: "BREAKER",
      catalog: "BR120",
      vendor: "Eaton",
      color: "Red",
      size: "20A",
      material: "Copper",
      textNumbers: "42",
      confidenceThreshold: 80,
      minLength: "1",
      maxLength: "2",
      minWidth: "3",
      maxWidth: "4",
      minHeight: "5",
      maxHeight: "6",
      minDiameter: "7",
      maxDiameter: "8",
      includeNullDimensions: false,
      minWeight: "9",
      maxWeight: "10",
      category: "Breaker",
      amperage: "20A",
      colorChip: "Red",
      manufacturer: "Eaton",
      sizeChip: '1/2"',
      rating: "NEMA 1",
      wireType: "THHN",
      wireGauge: "#12",
      conduitType: "EMT",
      conduitSize: '3/4"',
      boxType: "Junction",
      boxGangCount: "1-Gang",
      mountingType: "Surface",
      environment: "Indoor",
      voltage: "120V",
      poleCount: "1 Pole",
    };
    const result = await render(
      <StatefulFilterPanel
        initialValues={initialValues}
        forceExpanded={forceExpanded}
        onApply={onApply}
        onValuesChange={values => { capturedValues.current = values; }}
      />,
    );

    const clearAll = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Clear all advanced filters",
      { includeSelf: true },
    )[0];
    expect(clearAll).toBeDefined();
    expect(clearAll!.props.accessibilityRole).toBe("button");

    await act(async () => { clearAll!.props.onPress(); });
    expect(onApply).not.toHaveBeenCalled();
    expect(capturedValues.current).toEqual({
      ...DEFAULT_VALUES,
      keywords: "BREAKER",
      confidenceThreshold: 50,
    });

    const apply = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Apply filters",
      { includeSelf: true },
    )[0];
    await act(async () => { apply!.props.onPress(); });
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith();
  });

  it("announces selected confidence presets and calls the existing change handler", async () => {
    mockUsePersistedCollapse.mockReturnValue([false, jest.fn(), jest.fn(), true]);
    const onChange = jest.fn();
    const values = { ...DEFAULT_VALUES, confidenceThreshold: 20 };
    const result = await render(
      <FilterPanel values={values} onChange={onChange} />,
    );

    const selectedPreset = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Minimum confidence 20%",
      { includeSelf: true },
    )[0];
    expect(selectedPreset!.props.accessibilityRole).toBe("button");
    expect(selectedPreset!.props.accessibilityState).toEqual({ selected: true });

    const nextPreset = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Minimum confidence 40%",
      { includeSelf: true },
    )[0];
    expect(nextPreset!.props.accessibilityState).toEqual({ selected: false });
    await act(async () => { nextPreset!.props.onPress(); });
    expect(onChange).toHaveBeenCalledWith("confidenceThreshold", 40);
  });

  it("gives the filter clear actions names and keeps their reset behavior", async () => {
    mockUsePersistedCollapse.mockReturnValue([false, jest.fn(), jest.fn(), true]);
    const onChange = jest.fn();
    const values = {
      ...DEFAULT_VALUES,
      catalog: "BR120",
      minLength: "10",
      manufacturer: "Eaton",
    };
    const result = await render(
      <FilterPanel
        values={values}
        onChange={onChange}
        dimensionCounts={{ category: { Receptacle: 0 } }}
      />,
    );

    const clearLength = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Clear length filters",
      { includeSelf: true },
    )[0];
    expect(clearLength!.props.accessibilityRole).toBe("button");
    await act(async () => { clearLength!.props.onPress(); });
    expect(onChange).toHaveBeenCalledWith("minLength", "");
    expect(onChange).toHaveBeenCalledWith("maxLength", "");

    const clearText = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Clear text filters",
      { includeSelf: true },
    )[0];
    expect(clearText!.props.accessibilityRole).toBe("button");
    expect(result.root!.queryAll(
      node => node.props.accessibilityLabel === "Catalog #",
      { includeSelf: true },
    )).toHaveLength(1);

    const selectedChip = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Manufacturer: Eaton",
      { includeSelf: true },
    )[0];
    expect(selectedChip!.props.accessibilityState).toEqual({ selected: true, disabled: false });
    await act(async () => { selectedChip!.props.onPress(); });
    expect(onChange).toHaveBeenCalledWith("manufacturer", "");

    const unavailableChip = result.root!.queryAll(
      node => node.props.accessibilityLabel === "Category: Receptacle",
      { includeSelf: true },
    )[0];
    expect(unavailableChip!.props.disabled).toBe(true);
    expect(unavailableChip!.props.accessibilityState).toEqual({ selected: false, disabled: true });
  });
});

describe("FilterPanel — clear all advanced filters", () => {
  const keyword = "  Relay / 東京  ";
  const populatedValues: FilterValues = {
    ...DEFAULT_VALUES,
    keywords: keyword,
    catalog: "BR120",
    vendor: "Eaton",
    color: "black",
    size: "2-inch",
    material: "PVC",
    textNumbers: "NEMA-4X",
    confidenceThreshold: 15,
    minLength: "1",
    maxLength: "2",
    minWidth: "3",
    maxWidth: "4",
    minHeight: "5",
    maxHeight: "6",
    minDiameter: "7",
    maxDiameter: "8",
    minWeight: "9",
    maxWeight: "10",
    includeNullDimensions: false,
    category: "Breaker",
    amperage: "20A",
    colorChip: "Black",
    manufacturer: "Eaton",
    sizeChip: '1/2"',
    rating: "NEMA 4X",
    wireType: "THHN",
    wireGauge: "#12",
    conduitType: "EMT",
    conduitSize: '3/4"',
    boxType: "Junction",
    boxGangCount: "2-Gang",
    mountingType: "DIN Rail",
    environment: "Outdoor",
    voltage: "240V",
    poleCount: "2 Pole",
  };

  it("resets every advanced value, retaining the exact keyword and saved preset", async () => {
    const onApply = jest.fn();
    const onSaveSavedFilter = jest.fn(async () => {});
    const onApplySavedFilter = jest.fn();
    const onDeleteSavedFilter = jest.fn(async () => {});
    const preset = {
      id: "preset-1",
      name: "Saved breaker filters",
      filters: { ...populatedValues },
      createdAt: 1,
    };
    const presets = [preset];
    const capturedValues = { current: populatedValues };
    const result = await renderStatefulFilterPanel({
      initialValues: populatedValues,
      defaultConfidenceThreshold: 35,
      onApply,
      savedFilters: presets,
      onSaveSavedFilter,
      onApplySavedFilter,
      onDeleteSavedFilter,
      onValuesChange: values => { capturedValues.current = values; },
    });

    const clearAll = findByLabel(result.root!, "Clear all advanced filters");
    expect(clearAll).toBeDefined();
    expect(clearAll!.props.accessibilityRole).toBe("button");
    expect(findByLabel(result.root!, "Apply saved filter Saved breaker filters")).toBeDefined();
    await act(async () => {
      clearAll!.props.onPress();
      clearAll!.props.onPress();
    });

    expect(capturedValues.current).toEqual({
      ...DEFAULT_VALUES,
      keywords: keyword,
      confidenceThreshold: 35,
    });
    expect(onApply).not.toHaveBeenCalled();
    expect(onSaveSavedFilter).not.toHaveBeenCalled();
    expect(onApplySavedFilter).not.toHaveBeenCalled();
    expect(onDeleteSavedFilter).not.toHaveBeenCalled();
    expect(presets).toEqual([preset]);
    expect(findByLabel(result.root!, "Apply saved filter Saved breaker filters")).toBeDefined();
    expect(findByLabel(result.root!, "Clear all advanced filters")).toBeUndefined();
  });

  async function assertIsolatedChangeResets(
    patch: Partial<FilterValues>,
    defaultConfidenceThreshold = 35,
  ) {
    const initialValues = { ...DEFAULT_VALUES, confidenceThreshold: defaultConfidenceThreshold, ...patch };
    const onApply = jest.fn();
    const capturedValues = { current: initialValues };
    const result = await renderStatefulFilterPanel({
      initialValues,
      defaultConfidenceThreshold,
      onApply,
      onValuesChange: values => { capturedValues.current = values; },
    });
    const clearAll = findByLabel(result.root!, "Clear all advanced filters");
    expect(clearAll).toBeDefined();
    await act(async () => { clearAll!.props.onPress(); });
    expect(capturedValues.current).toEqual({
      ...DEFAULT_VALUES,
      confidenceThreshold: defaultConfidenceThreshold,
    });
    expect(onApply).not.toHaveBeenCalled();
    expect(findByLabel(result.root!, "Clear all advanced filters")).toBeUndefined();
  }

  it("shows and resets for a confidence-only change", async () => {
    await assertIsolatedChangeResets({ confidenceThreshold: 20 });
  });

  it("shows and resets for a weight-only change", async () => {
    await assertIsolatedChangeResets({ minWeight: "2.5" });
  });

  it("shows and resets when unmeasured items are excluded", async () => {
    await assertIsolatedChangeResets({ includeNullDimensions: false });
  });

  it("uses confidence 50 when no saved default is supplied", async () => {
    const initialValues = { ...DEFAULT_VALUES, confidenceThreshold: 25 };
    const capturedValues = { current: initialValues };
    const result = await renderStatefulFilterPanel({
      initialValues,
      onValuesChange: values => { capturedValues.current = values; },
    });
    const clearAll = findByLabel(result.root!, "Clear all advanced filters");
    expect(clearAll).toBeDefined();
    await act(async () => { clearAll!.props.onPress(); });
    expect(capturedValues.current.confidenceThreshold).toBe(50);
  });

  it("keeps ordinary controls collapsed while leaving reset discoverable", async () => {
    const result = await renderStatefulFilterPanel({
      initialValues: { ...DEFAULT_VALUES, confidenceThreshold: 20 },
      defaultConfidenceThreshold: 35,
      collapsed: true,
    });
    expect(findByLabel(result.root!, "Clear all advanced filters")).toBeDefined();
    expect(findByLabel(result.root!, "Catalog #")).toBeUndefined();
    const disclosure = findByLabel(result.root!, "Advanced Filters");
    expect(disclosure!.props.accessibilityState).toEqual({ expanded: false });
  });

  it("force-expands controls when persisted state is collapsed", async () => {
    const result = await renderStatefulFilterPanel({
      initialValues: { ...DEFAULT_VALUES, confidenceThreshold: 20 },
      defaultConfidenceThreshold: 35,
      collapsed: true,
      forceExpanded: true,
    });
    expect(findByLabel(result.root!, "Clear all advanced filters")).toBeDefined();
    expect(findByLabel(result.root!, "Catalog #")).toBeDefined();
    expect(findByLabel(result.root!, "Advanced Filters")).toBeUndefined();
  });

  it("hides the reset action when every advanced value is at its default", async () => {
    const result = await renderStatefulFilterPanel({
      initialValues: { ...DEFAULT_VALUES, confidenceThreshold: 50 },
      defaultConfidenceThreshold: 50,
    });
    expect(findByLabel(result.root!, "Clear all advanced filters")).toBeUndefined();
  });
});
