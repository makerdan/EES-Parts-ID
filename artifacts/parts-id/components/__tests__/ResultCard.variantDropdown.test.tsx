import type { InventoryItem, SearchResult } from "@workspace/api-client-react";
import React from "react";
import { render, act } from "@testing-library/react-native";
import type { RenderResult } from "@testing-library/react-native";
import type { TestInstance as TRTestInstance } from "test-renderer";

import { ResultCard } from "@/components/ResultCard";

jest.mock("@expo/vector-icons", () => ({
  Feather: "Feather",
}));

jest.mock("expo-font", () => ({
  isLoaded: jest.fn(() => true),
  loadAsync: jest.fn(() => Promise.resolve()),
}));

const mockPartCard = jest.fn((_props: Record<string, unknown>) => null);

jest.mock("@/components/PartCard", () => ({
  PartCard: (props: Record<string, unknown>) => {
    mockPartCard(props);
    return null;
  },
}));

jest.mock("@/components/PhotoLightbox", () => ({
  PhotoLightbox: () => null,
}));

jest.mock("@/components/PinIcon", () => ({
  PinIcon: () => null,
}));

jest.mock("@/components/RetryImage", () => ({
  RetryImage: () => null,
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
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
  }),
}));

jest.mock("@/components/SizeVariantDropdown", () => ({
  getSizeLabel: (size: string | null | undefined, description: string | null | undefined): string => {
    if (size && String(size).trim()) return String(size).trim();
    const desc = (description ?? "").trim();
    if (!desc) return "—";
    return desc.length > 20 ? desc.slice(0, 20).trim() + "…" : desc;
  },
  SizeVariantDropdown: ({
    onSelect,
    variants,
  }: {
    onSelect: (item: InventoryItem) => void;
    variants: InventoryItem[];
  }) => {
    const { View, Text, Pressable } = require("react-native") as typeof import("react-native");
    return (
      <View testID="size-variant-dropdown">
        <Text testID="variant-count">{variants.length}</Text>
        {variants.map((v: InventoryItem) => (
          <Pressable key={v.id} testID={`select-variant-${v.id}`} onPress={() => onSelect(v)}>
            <Text>{v.catalog}</Text>
          </Pressable>
        ))}
      </View>
    );
  },
}));

let _nextId = 100;
function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: _nextId++,
    catalog: "BOLT-001",
    vendor: "Acme",
    description: "Standard bolt",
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
    ...overrides,
  } as InventoryItem;
}

function makeVariant(catalog: string): InventoryItem {
  return makeItem({ catalog, description: `Variant ${catalog}` });
}

function makeResult(item: InventoryItem, variants: InventoryItem[] = []): SearchResult {
  return {
    item,
    confidence: 0.95,
    seriesLabel: null,
    variants,
  } as SearchResult;
}

type TestInstance = TRTestInstance;

function findAllWithTestID(root: NonNullable<RenderResult["root"]>, testID: string): TestInstance[] {
  return root.queryAll((n) => n.props.testID === testID, { includeSelf: true });
}

function findMainBinText(root: NonNullable<RenderResult["root"]>): TestInstance | undefined {
  return root.queryAll(
    (node) =>
      String(node.type) === "Text" &&
      Array.isArray(node.props.children) &&
      (node.props.children as Array<unknown>)[0] === "Bins: ",
    { includeSelf: true },
  )[0];
}

function findPressableAncestor(node: TestInstance): TestInstance | undefined {
  let current = node.parent;
  while (current && String(current.type) !== "rn-pressable") {
    current = current.parent;
  }
  return current ?? undefined;
}

beforeEach(() => {
  _nextId = 100;
});

describe("ResultCard — size variant dropdown", () => {
  it("announces the card disclosure and map/measure actions while preserving callbacks", async () => {
    const item = makeItem({ catalog: "BOLT-010", binLocations: ["A1"] });
    const result = makeResult(item);
    const onShowOnMap = jest.fn();
    const onMeasure = jest.fn();
    const rendered = await render(
      <ResultCard
        result={result}
        rank={0}
        sizeUnknown
        onShowOnMap={onShowOnMap}
        onMeasure={onMeasure}
      />,
    );

    const cardButton = rendered.root!.queryAll(
      node => node.props.accessibilityLabel === "BOLT-010, expand part details",
      { includeSelf: true },
    )[0];
    expect(cardButton!.props.accessibilityRole).toBe("button");
    expect(cardButton!.props.accessibilityState).toEqual({ expanded: false });

    const mapButton = rendered.root!.queryAll(
      node => node.props.accessibilityLabel === "Show BOLT-010 on map",
      { includeSelf: true },
    )[0];
    const measureButton = rendered.root!.queryAll(
      node => node.props.accessibilityLabel === "Measure BOLT-010 dimensions",
      { includeSelf: true },
    )[0];
    expect(mapButton!.props.accessibilityRole).toBe("button");
    expect(measureButton!.props.accessibilityRole).toBe("button");
    await act(async () => {
      mapButton!.props.onPress({ stopPropagation: jest.fn() });
      measureButton!.props.onPress({ stopPropagation: jest.fn() });
    });
    expect(onShowOnMap).toHaveBeenCalledWith(item);
    expect(onMeasure).toHaveBeenCalledWith(item);

    await act(async () => { cardButton!.props.onPress(); });
    const expandedCard = rendered.root!.queryAll(
      node => node.props.accessibilityLabel === "BOLT-010, collapse part details",
      { includeSelf: true },
    )[0];
    expect(expandedCard!.props.accessibilityState).toEqual({ expanded: true });
  });

  it("does not render dropdown when result has no variants", async () => {
    const result = makeResult(makeItem());
    const rendered = await render(<ResultCard result={result} rank={0} />);
    const dropdown = findAllWithTestID(rendered.root!, "size-variant-dropdown");
    expect(dropdown).toHaveLength(0);
  });

  it("shows every variant bin in non-50-first order without changing selection data", async () => {
    const { SizeVariantDropdown: ActualDropdown } = jest.requireActual(
      "@/components/SizeVariantDropdown",
    ) as typeof import("@/components/SizeVariantDropdown");
    const variantBins = ["50-V-2", "V-01", "50-V-3", "V-02"];
    const variant = makeVariant("BOLT-002");
    variant.binLocations = variantBins;
    const onSelect = jest.fn();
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
    } as React.ComponentProps<typeof ActualDropdown>["colors"];
    const rendered = await render(
      <ActualDropdown variants={[variant]} onSelect={onSelect} colors={colors} />,
    );

    const trigger = rendered.root!.queryAll(
      (node) => node.props.accessibilityLabel === "Other sizes, 1 available",
      { includeSelf: true },
    )[0];
    expect(trigger).toBeDefined();
    await act(async () => {
      trigger!.props.onPress();
    });

    const orderedBins = "V-01, V-02, 50-V-2, 50-V-3";
    expect(
      rendered.root!.queryAll(
        (node) => String(node.type) === "Text" && node.props.children === orderedBins,
        { includeSelf: true },
      ),
    ).toHaveLength(1);
    const variantRow = rendered.root!.queryAll(
      (node) =>
        node.props.accessibilityLabel ===
        `Select ${variant.catalog}, size ${variant.description}, bins ${orderedBins}`,
      { includeSelf: true },
    )[0];
    expect(variantRow).toBeDefined();
    await act(async () => {
      variantRow!.props.onPress();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(variant);
    expect(variant.binLocations).toBe(variantBins);
    expect(variantBins).toEqual(["50-V-2", "V-01", "50-V-3", "V-02"]);
  });

  it("renders dropdown on collapsed card when variants are present", async () => {
    const variants = [makeVariant("BOLT-002"), makeVariant("BOLT-003")];
    const result = makeResult(makeItem(), variants);
    const rendered = await render(<ResultCard result={result} rank={0} />);
    const dropdown = findAllWithTestID(rendered.root!, "size-variant-dropdown");
    expect(dropdown.length).toBeGreaterThan(0);
    const countEls = findAllWithTestID(rendered.root!, "variant-count");
    expect(countEls.length).toBeGreaterThan(0);
  });

  it("switches activeItem when a variant is selected", async () => {
    const original = makeItem({ catalog: "BOLT-001", vendor: "Acme" });
    const variant = makeVariant("BOLT-002");
    const result = makeResult(original, [variant]);
    const rendered = await render(<ResultCard result={result} rank={0} />);

    const selectBtns = findAllWithTestID(
      rendered.root!,
      `select-variant-${variant.id}`,
    );
    expect(selectBtns.length).toBeGreaterThan(0);
    await act(async () => {
      selectBtns[0]!.props.onPress();
    });

    const catalogTexts = rendered.root!.queryAll(
      (n) =>
        String(n.props.children) === "BOLT-002",
      { includeSelf: true },
    );
    expect(catalogTexts.length).toBeGreaterThan(0);
  });

  it("notifies the map pin handler with the base item and selected variant", async () => {
    const original = makeItem({ catalog: "BOLT-001" });
    const variant = makeVariant("BOLT-002");
    const onVariantSelect = jest.fn();
    const rendered = await render(
      <ResultCard
        result={makeResult(original, [variant])}
        rank={0}
        onVariantSelect={onVariantSelect}
      />,
    );

    await act(async () => {
      findAllWithTestID(rendered.root!, `select-variant-${variant.id}`)[0]!.props.onPress();
    });

    expect(onVariantSelect).toHaveBeenCalledWith(original, variant);
  });

  it("shows the selected variant's OP/OQ summary and passes its values to PartCard", async () => {
    mockPartCard.mockClear();
    const original = makeItem({ catalog: "BOLT-001", orderPurchase: 2, orderQuantity: 8 });
    const variant = makeVariant("BOLT-002");
    Object.assign(variant, { orderPurchase: 0, orderQuantity: 16, totalOpOq: 16 });
    const result = makeResult(original, [variant]);
    const rendered = await render(<ResultCard result={result} rank={0} />);

    await act(async () => {
      findAllWithTestID(rendered.root!, `select-variant-${variant.id}`)[0]!.props.onPress();
    });

    const summaryTexts = rendered.root!.queryAll(
      (n) => n.props.accessibilityLabel === "OP 0 · OQ 16 · Total 16",
      { includeSelf: true },
    );
    expect(summaryTexts.length).toBeGreaterThan(0);
    expect(mockPartCard).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderPurchase: 0, orderQuantity: 16 }),
    );
  });

  it("prioritizes non-50 bins on the card and variant chips without mutating input", async () => {
    const mainBins = ["50-WC-1", "A-12", "50-WC-2", "B-04"];
    const variantBins = ["50-V-2", "V-01", "50-V-3", "V-02"];
    const original = makeItem({ catalog: "BOLT-001", binLocations: mainBins });
    const variant = makeVariant("BOLT-002");
    variant.binLocations = variantBins;
    const rendered = await render(
      <ResultCard result={makeResult(original, [variant])} rank={0} />,
    );

    const mainBinText = findMainBinText(rendered.root!);
    expect(mainBinText?.props.children).toEqual([
      "Bins: ",
      "A-12, B-04, 50-WC-1, 50-WC-2",
    ]);
    expect(mainBins).toEqual(["50-WC-1", "A-12", "50-WC-2", "B-04"]);

    const card = findAllWithTestID(rendered.root!, `result-card-${original.id}`)[0];
    const cardPressable = card && findPressableAncestor(card);
    expect(cardPressable).toBeDefined();
    await act(async () => {
      cardPressable!.props.onPress();
    });

    expect(findMainBinText(rendered.root!)?.props.children).toEqual([
      "Bins: ",
      "A-12, B-04, 50-WC-1, 50-WC-2",
    ]);
    expect(
      rendered.root!.queryAll(
        (node) =>
          String(node.type) === "Text" &&
          node.props.children === "V-01, V-02, 50-V-2, 50-V-3",
        { includeSelf: true },
      ),
    ).toHaveLength(1);
    await act(async () => {
      findAllWithTestID(rendered.root!, `select-variant-${variant.id}`)[0]!.props.onPress();
    });
    expect(findMainBinText(rendered.root!)?.props.children).toEqual([
      "Bins: ",
      "V-01, V-02, 50-V-2, 50-V-3",
    ]);
    expect(mainBins).toEqual(["50-WC-1", "A-12", "50-WC-2", "B-04"]);
    expect(variantBins).toEqual(["50-V-2", "V-01", "50-V-3", "V-02"]);
  });

  it("shows reconciled variant values without changing the base item's OP/OQ", async () => {
    const original = makeItem({
      catalog: "BOLT-001",
      orderPurchase: 3,
      orderQuantity: 5,
      totalOpOq: 8,
    });
    const variant = makeVariant("BOLT-002");
    Object.assign(variant, { orderPurchase: 4, orderQuantity: 6, totalOpOq: 10 });
    const rendered = await render(
      <ResultCard result={makeResult(original, [variant])} rank={0} />,
    );

    await act(async () => {
      findAllWithTestID(rendered.root!, `select-variant-${variant.id}`)[0]!.props.onPress();
    });
    const updatedVariant = {
      ...variant,
      orderPurchase: 9,
      orderQuantity: 7,
      totalOpOq: 16,
    };
    await rendered.rerender(
      <ResultCard result={makeResult(original, [updatedVariant])} rank={0} />,
    );
    expect(
      findAllWithTestID(rendered.root!, "size-variant-dropdown").length,
    ).toBeGreaterThan(0);
    expect(
      rendered.root!.queryAll(
        (node) => node.props.accessibilityLabel === "OP 9 · OQ 7 · Total 16",
        { includeSelf: true },
      ),
    ).toHaveLength(1);

    const backButton = rendered.root!.queryAll(
      (node) => String(node.props.accessibilityLabel ?? "").startsWith("Back to"),
      { includeSelf: true },
    )[0];
    expect(backButton).toBeDefined();
    await act(async () => {
      backButton!.props.onPress();
    });
    expect(
      rendered.root!.queryAll(
        (node) => node.props.accessibilityLabel === "OP 3 · OQ 5 · Total 8",
        { includeSelf: true },
      ),
    ).toHaveLength(1);
  });

  it("shows back button after selecting a variant", async () => {
    const original = makeItem({ catalog: "BOLT-001" });
    const variant = makeVariant("BOLT-002");
    const result = makeResult(original, [variant]);
    const rendered = await render(<ResultCard result={result} rank={0} />);

    await act(async () => {
      findAllWithTestID(rendered.root!, `select-variant-${variant.id}`)[0]!.props.onPress();
    });

    const backBtns = rendered.root!.queryAll(
      (n) =>
        typeof n.props.accessibilityLabel === "string" &&
        (n.props.accessibilityLabel as string).startsWith("Back to"),
      { includeSelf: true },
    );
    expect(backBtns.length).toBeGreaterThan(0);
  });

  it("restores original item and hides back button after pressing back", async () => {
    const original = makeItem({ catalog: "BOLT-001" });
    const variant = makeVariant("BOLT-002");
    const result = makeResult(original, [variant]);
    const rendered = await render(<ResultCard result={result} rank={0} />);

    await act(async () => {
      findAllWithTestID(rendered.root!, `select-variant-${variant.id}`)[0]!.props.onPress();
    });

    const backBtn = rendered.root!.queryAll(
      (n) =>
        typeof n.props.accessibilityLabel === "string" &&
        (n.props.accessibilityLabel as string).startsWith("Back to"),
      { includeSelf: true },
    )[0];
    await act(async () => {
      backBtn!.props.onPress();
    });

    const catalogTexts = rendered.root!.queryAll(
      (n) => String(n.props.children) === "BOLT-001",
      { includeSelf: true },
    );
    expect(catalogTexts.length).toBeGreaterThan(0);

    const backBtnsAfter = rendered.root!.queryAll(
      (n) =>
        typeof n.props.accessibilityLabel === "string" &&
        (n.props.accessibilityLabel as string).startsWith("Back to"),
      { includeSelf: true },
    );
    expect(backBtnsAfter).toHaveLength(0);
  });
});
