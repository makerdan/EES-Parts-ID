/**
 *
 * Regression guard: the persistent search bar (KeyboardDoneInput + Search/Clear
 * buttons) and the AI "Searched as:" chip row must be hidden when the user
 * switches to aisle or category browse mode, and visible in the default search
 * mode.
 *
 * Covers:
 *   1. Search bar is rendered in the default "search" mode.
 *   2. Search bar is absent after switching to "aisle" mode.
 *   3. Search bar is absent after switching to "category" mode.
 *   4. Invoking BrowseByAisle's onClose prop returns to search mode (search bar re-appears).
 *   5. Invoking BrowseByCategory's onClose prop returns to search mode (search bar re-appears).
 */

// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

// ─── AsyncStorage ──────────────────────────────────────────────────────────────

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem:    jest.fn().mockResolvedValue(null),
    setItem:    jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
    multiGet:   jest.fn().mockResolvedValue([]),
    multiSet:   jest.fn().mockResolvedValue(undefined),
    clear:      jest.fn().mockResolvedValue(undefined),
  },
}));

// ─── expo-router ───────────────────────────────────────────────────────────────

const mockSearchFocusCallbacks: Array<() => void> = [];

jest.mock("expo-router", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    router: { navigate: jest.fn(), push: jest.fn(), replace: jest.fn() },
    useFocusEffect: (cb: () => (() => void) | void) => {
      React.useEffect(() => {
        mockSearchFocusCallbacks.push(cb);
        const cleanup = cb();
        return () => {
          const index = mockSearchFocusCallbacks.indexOf(cb);
          if (index !== -1) mockSearchFocusCallbacks.splice(index, 1);
          cleanup?.();
        };
      }, [cb]);
    },
  };
});

// ─── fuse.js ───────────────────────────────────────────────────────────────────

jest.mock("fuse.js", () => {
  return jest.fn().mockImplementation(() => ({
    search: jest.fn().mockReturnValue([]),
    setCollection: jest.fn(),
  }));
});

// ─── @workspace/api-client-react ──────────────────────────────────────────────

const mockSearchMutation = jest.fn();

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  useSearchInventory: jest.fn(() => ({
    isPending: false,
    mutate: mockSearchMutation,
    reset: jest.fn(),
    mutateAsync: jest.fn().mockResolvedValue({ results: [], total: 0 }),
  })),
}));

// ─── @expo/vector-icons ────────────────────────────────────────────────────────

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
  MaterialCommunityIcons: () => null,
}));

// ─── AppContext override (needs more fields than the shared mock) ───────────────

const DEFAULT_SETTINGS = {
  textSize: "normal",
  defaultConfidenceThreshold: 50,
  themeMode: "system",
  shelfViewEnabled: true,
  scanSound: true,
  dimensionUnit: "mm",
};

jest.mock("@/contexts/AppContext", () => ({
  DEFAULT_SETTINGS,
  useApp: jest.fn(() => ({
    settings: { ...DEFAULT_SETTINGS },
    updateSetting: jest.fn(),
    logout: jest.fn(),
    clearCache: jest.fn(),
    textFontScale: 1,
    isLoading: false,
    isAdmin: false,
    adminToken: null,
    registerLogoutHandler: jest.fn(() => jest.fn()),
    setPendingMapFocus: jest.fn(),
    showToast: jest.fn(),
    setPinnedParts: jest.fn(),
    pendingMeasureSearch: null,
    setPendingMeasureSearch: jest.fn(),
    pendingInventorySearch: null,
    setPendingInventorySearch: jest.fn(),
  })),
}));

// ─── useColors ─────────────────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ─── KeyboardDoneInput — renders a tagged element so we can find it by placeholder

jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: function KDI(props: Record<string, unknown>) {
    const React = require("react");
    return React.createElement("rn-text-input", {
      placeholder: props.placeholder,
      value: props.value,
      onChangeText: props.onChangeText,
      onSubmitEditing: props.onSubmitEditing,
    });
  },
}));

// ─── Heavy child components — stub with a discoverable sentinel element ────────
//
// Each stub renders a uniquely-typed host element that carries the onClose prop
// so tests can retrieve and invoke it directly without relying on UI buttons
// inside the real (heavy) component.

jest.mock("@/components/BrowseByAisle", () => ({
  BrowseByAisle: function BrowseByAisleStub(props: Record<string, unknown>) {
    const React = require("react");
    return React.createElement("browse-by-aisle-stub", { onClose: props.onClose });
  },
}));

jest.mock("@/components/BrowseByCategory", () => ({
  BrowseByCategory: function BrowseByCategoryStub(props: Record<string, unknown>) {
    const React = require("react");
    return React.createElement("browse-by-category-stub", { onClose: props.onClose });
  },
}));

jest.mock("@/components/AISearchFallback", () => ({
  ...jest.requireActual("@/components/AISearchFallback"),
  AIZeroResultsCard: () => null,
}));

jest.mock("@/components/FilterPanel", () => ({
  FilterPanel: ({ children }: { children?: React.ReactNode }) =>
    require("react").createElement("filter-panel-stub", null, children),
  ConfidenceSlider: () => null,
}));

jest.mock("@/components/MeasurePartScreen", () => ({
  MeasurePartScreen: () => null,
}));

jest.mock("@/components/PartDetailsEditor", () => ({
  PartDetailsEditor: () => null,
}));

jest.mock("@/components/RecentSearchesPanel", () => ({
  RecentSearchesPanel: () => null,
}));

jest.mock("@/components/ReferenceModal", () => ({
  ReferenceModal: () => null,
}));

jest.mock("@/components/ResultCard", () => ({
  ResultCard: () => null,
}));

// ─── Utility stubs ─────────────────────────────────────────────────────────────

jest.mock("@/lib/aisleHierarchy", () => ({
  parseBin: jest.fn().mockReturnValue(null),
}));

jest.mock("@/styles/shared", () => ({
  secondaryBtnBase: {},
}));

jest.mock("@/utils/apiBase", () => ({
  API_BASE: "http://localhost:3000",
}));

jest.mock("@/utils/appAuth", () => ({
  fetchWithAuth: jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
}));

jest.mock("@/utils/offlineBarcode", () => ({
  FUSE_CACHE_KEY: "fuse_cache",
  FUSE_CACHE_SYNCED_AT_KEY: "fuse_synced_at",
  FUSE_SYNC_MAX_AGE_MS: 3_600_000,
  getFuseCacheSyncedAt: jest.fn().mockResolvedValue(null),
}));

jest.mock("@/utils/queryCacheBound", () => ({
  QUERY_CACHE_MAX_ENTRIES: 50,
  evictLRU: jest.fn((cache: unknown) => cache),
}));

jest.mock("@/utils/retryAsync", () => ({
  retryAsync: jest.fn((fn: () => unknown) => fn()),
}));

jest.mock("@/utils/searchHelpers", () => ({
  buildQueryKey: jest.fn(() => "key"),
  buildSearchBody: jest.fn((filters: unknown, categorySlug: unknown) => ({ filters, categorySlug })),
  fetchInventoryPages: jest.fn().mockResolvedValue([]),
  formatRelativeAge: jest.fn(() => "just now"),
  formatStaleCacheWarning: jest.fn(() => ""),
  pruneExpired: jest.fn((c: unknown) => c),
  QUERY_CACHE_KEY: "parts_id_query_cache_v1",
  resolveOfflineFallback: jest.fn().mockReturnValue({ cacheType: "fuse", results: [] }),
}));

jest.mock("@/contexts/UserHistoryContext", () => {
  const value = {
    history: { queryHistory: [], viewedHistory: [], scanHistory: [] },
    status: "ready",
    recordQuery: jest.fn().mockResolvedValue(undefined),
    clearQueries: jest.fn().mockResolvedValue(undefined),
    recordViewed: jest.fn().mockResolvedValue(undefined),
    clearViewed: jest.fn().mockResolvedValue(undefined),
    recordScan: jest.fn().mockResolvedValue(undefined),
    clearScans: jest.fn().mockResolvedValue(undefined),
  };
  return { useUserHistory: () => value };
});

jest.mock("@/utils/searchResetEvent", () => ({
  ...jest.requireActual("../utils/searchResetEvent"),
  searchResetEvent: {
    subscribe: jest.fn(() => jest.fn()),
    emit: jest.fn(),
  },
}));

jest.mock("@/utils/storageErrorReporter", () => ({
  reportStorageError: jest.fn(),
}));

jest.mock("@/utils/translateQuery", () => ({
  runTranslateQuery: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/utils/useTrackScreen", () => ({
  useTrackScreen: jest.fn(),
}));

// ─── Imports (after all mocks) ────────────────────────────────────────────────

import React from "react";
import { render, act, RenderResult } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TestInstance } from "test-renderer";
import SearchScreen from "../app/(tabs)/index";

const useAppMock = jest.requireMock("@/contexts/AppContext").useApp as jest.Mock;
const runTranslateQueryMock = jest.requireMock("@/utils/translateQuery").runTranslateQuery as jest.Mock;
const routerNavigateMock = jest.requireMock("expo-router").router.navigate as jest.Mock;
const buildSearchBodyMock = jest.requireMock("@/utils/searchHelpers").buildSearchBody as jest.Mock;
const searchRefreshEvent = jest.requireActual("../utils/searchResetEvent").searchRefreshEvent;
const alertMock = (jest.requireMock("react-native") as {
  Alert: { alert: jest.Mock };
}).Alert.alert;
const fetchWithAuthMock = jest.requireMock("@/utils/appAuth").fetchWithAuth as jest.Mock;

// ─── Helpers ──────────────────────────────────────────────────────────────────

type Inst = TestInstance;

const SEARCH_PLACEHOLDER = "Search parts — keyword, catalog #, vendor…";

/** Returns true when the search bar input is present in the tree. */
function hasSearchBar(root: NonNullable<RenderResult["root"]>): boolean {
  return root.queryAll(
    (n) =>
      (n.type as string) === "rn-text-input" &&
      (n.props as { placeholder?: string }).placeholder === SEARCH_PLACEHOLDER,
    { includeSelf: true },
  ).length > 0;
}

/**
 * Find the first rn-pressable whose rn-text descendant contains the given label.
 */
function findPressableByLabel(root: NonNullable<RenderResult["root"]>, label: string): Inst | null {
  function textOf(node: Inst): string {
    if ((node.type as string) === "Text") {
      const c = (node.props as { children?: unknown }).children;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.filter((x) => typeof x === "string").join("");
    }
    return node.children
      .filter((ch: Inst | string): ch is Inst => typeof ch !== "string")
      .map(textOf)
      .join("");
  }

  let found: Inst | null = null;

  function walk(node: Inst) {
    if (found) return;
    if ((node.type as string) === "rn-pressable" && textOf(node).includes(label)) {
      found = node;
      return;
    }
    node.children.forEach((ch: Inst | string) => { if (typeof ch !== "string") walk(ch as Inst); });
  }

  walk(root as unknown as Inst);
  return found;
}

function findPressableByAccessibilityLabel(
  root: NonNullable<RenderResult["root"]>,
  label: string,
): Inst | null {
  return root.queryAll(
    (node) =>
      (node.type as string) === "rn-pressable" &&
      (node.props as { accessibilityLabel?: string }).accessibilityLabel === label,
    { includeSelf: true },
  )[0] ?? null;
}

function treeText(node: Inst | string): string {
  if (typeof node === "string") return node;
  return node.children
    .map((child: Inst | string) => treeText(child))
    .join("");
}

function normalizedTreeText(node: Inst): string {
  return treeText(node).replace(/\s+/g, " ");
}

// ─── Tests ────────────────────────────────────────────────────────────────────

async function renderSearchScreen() {
  mockSearchFocusCallbacks.length = 0;
  mockSearchMutation.mockClear();
  buildSearchBodyMock.mockClear();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const result = await render(
    <QueryClientProvider client={queryClient}>
      <SearchScreen />
    </QueryClientProvider>,
  );
  return { queryClient, result };
}

function configureSearchTranslation(isAdmin: boolean) {
  useAppMock.mockReturnValue({
    settings: { ...DEFAULT_SETTINGS },
    updateSetting: jest.fn(),
    logout: jest.fn(),
    clearCache: jest.fn(),
    textFontScale: 1,
    isLoading: false,
    isAdmin,
    adminToken: isAdmin ? "search-admin-token" : null,
    registerLogoutHandler: jest.fn(() => jest.fn()),
    setPendingMapFocus: jest.fn(),
    showToast: jest.fn(),
    setPinnedParts: jest.fn(),
    pendingMeasureSearch: null,
    setPendingMeasureSearch: jest.fn(),
    pendingInventorySearch: null,
    setPendingInventorySearch: jest.fn(),
  });
  runTranslateQueryMock.mockImplementation((
    _query: string,
    _zeroResults: boolean,
    _generation: number,
    callbacks: {
      setAITranslation: (translation: { terms: Array<string>; interpretation: string }) => void;
    },
  ) => {
    callbacks.setAITranslation({
      terms: ["breaker coil"],
      interpretation: "A control relay coil",
    });
    return Promise.resolve(undefined);
  });
  routerNavigateMock.mockClear();
}

async function renderSearchWithTranslation(isAdmin: boolean) {
  configureSearchTranslation(isAdmin);
  const { queryClient, result } = await renderSearchScreen();
  const input = result.root!.queryAll(
    (node) =>
      (node.type as string) === "rn-text-input" &&
      (node.props as { placeholder?: string }).placeholder === SEARCH_PLACEHOLDER,
    { includeSelf: true },
  )[0];
  expect(input).toBeDefined();
  await act(async () => {
    (input!.props as { onChangeText?: (value: string) => void }).onChangeText?.("relay coil");
  });

  const searchButton = findPressableByLabel(result.root!, "Search");
  expect(searchButton).not.toBeNull();
  await act(async () => {
    (searchButton!.props as { onPress?: () => void }).onPress?.();
  });
  await act(async () => { await Promise.resolve(); });
  return { queryClient, result };
}

describe("SearchScreen — search bar visibility by mode", () => {
  it("uses a light label on the Search button in dark theme", async () => {
    const colorsModule = jest.requireMock("@/hooks/useColors") as {
      useColors: () => Record<string, unknown>;
    };
    const palette = (jest.requireActual("@/constants/colors") as {
      default: { dark: Record<string, unknown>; radius: number };
    }).default;
    const originalUseColors = colorsModule.useColors;
    colorsModule.useColors = () => ({ ...palette.dark, radius: palette.radius });

    let result!: RenderResult;
    try {
      ({ result } = await renderSearchScreen());
      const searchButton = findPressableByLabel(result.root!, "Search");
      expect(searchButton).not.toBeNull();
      const label = result.root!.queryAll(
        (node) =>
          (node.type as string) === "Text" &&
          normalizedTreeText(node).trim() === "🔍 Search",
        { includeSelf: true },
      )[0];
      expect(label).toBeDefined();
      expect((label!.props.style as Array<unknown>).flat()).toContainEqual({
        color: palette.dark.foreground,
      });
    } finally {
      colorsModule.useColors = originalUseColors;
      if (result) await result.unmount();
    }
  });

  it("renders the search bar in the default search mode", async () => {
    let result!: RenderResult;
    ({ result } = await renderSearchScreen());

    expect(hasSearchBar(result.root!)).toBe(true);

    await result.unmount();
  });

  it("hides the search bar after switching to aisle mode", async () => {
    let result!: RenderResult;
    ({ result } = await renderSearchScreen());

    // Search bar must be present before the switch.
    expect(hasSearchBar(result.root!)).toBe(true);

    // Press the "By Aisle" mode toggle button.
    const aisleBtn = findPressableByLabel(result.root!, "By Aisle");
    expect(aisleBtn).not.toBeNull();
    expect(aisleBtn!.props.accessibilityLabel).toBe("Browse by aisle");
    expect(aisleBtn!.props.accessibilityRole).toBe("button");
    expect(aisleBtn!.props.accessibilityState).toEqual({ selected: false });

    await act(async () => {
      (aisleBtn!.props as { onPress?: () => void }).onPress?.();
    });

    // Search bar must be gone in aisle mode.
    expect(hasSearchBar(result.root!)).toBe(false);

    await result.unmount();
  });

  it("announces current Settings choices and preserves the setting callback", async () => {
    const { result } = await renderSearchScreen();
    const settingsButton = findPressableByAccessibilityLabel(result.root!, "Settings");
    expect(settingsButton).not.toBeNull();
    await act(async () => { settingsButton!.props.onPress(); });

    const textSize = findPressableByAccessibilityLabel(result.root!, "Text size: Normal");
    const theme = findPressableByAccessibilityLabel(result.root!, "Theme: System");
    const unit = findPressableByAccessibilityLabel(result.root!, "Measure unit: mm");
    expect(textSize!.props.accessibilityRole).toBe("radio");
    expect(textSize!.props.accessibilityState).toEqual({ checked: true });
    expect(theme!.props.accessibilityRole).toBe("radio");
    expect(theme!.props.accessibilityState).toEqual({ checked: true });
    expect(unit!.props.accessibilityRole).toBe("radio");
    expect(unit!.props.accessibilityState).toEqual({ checked: true });

    const latestSettings = useAppMock.mock.results.at(-1)!.value as {
      updateSetting: jest.Mock;
    };
    await act(async () => { theme!.props.onPress(); });
    expect(latestSettings.updateSetting).toHaveBeenCalledWith("themeMode", "system");

    await result.unmount();
  });

  it("hides the search bar after switching to category mode", async () => {
    let result!: RenderResult;
    ({ result } = await renderSearchScreen());

    expect(hasSearchBar(result.root!)).toBe(true);

    const categoryBtn = findPressableByLabel(result.root!, "By Category");
    expect(categoryBtn).not.toBeNull();

    await act(async () => {
      (categoryBtn!.props as { onPress?: () => void }).onPress?.();
    });

    expect(hasSearchBar(result.root!)).toBe(false);

    await result.unmount();
  });

  it("restores the search bar when BrowseByAisle's onClose is invoked", async () => {
    let result!: RenderResult;
    ({ result } = await renderSearchScreen());

    // Switch to aisle mode — search bar disappears.
    const aisleBtn = findPressableByLabel(result.root!, "By Aisle");
    expect(aisleBtn).not.toBeNull();
    await act(async () => {
      (aisleBtn!.props as { onPress?: () => void }).onPress?.();
    });
    expect(hasSearchBar(result.root!)).toBe(false);

    // Find the BrowseByAisle sentinel element and invoke its onClose prop directly.
    const stub = result.root!.queryAll(
      (n) => (n.type as string) === "browse-by-aisle-stub",
      { includeSelf: true },
    );
    expect(stub.length).toBeGreaterThan(0);
    const onClose = (stub[0]!.props as { onClose?: () => void }).onClose;
    expect(typeof onClose).toBe("function");

    await act(async () => {
      onClose!();
    });

    // Search bar must be back in the tree now that mode is "search" again.
    expect(hasSearchBar(result.root!)).toBe(true);

    await result.unmount();
  });

  it("restores the search bar when BrowseByCategory's onClose is invoked", async () => {
    let result!: RenderResult;
    ({ result } = await renderSearchScreen());

    // Switch to category mode — search bar disappears.
    const categoryBtn = findPressableByLabel(result.root!, "By Category");
    expect(categoryBtn).not.toBeNull();
    await act(async () => {
      (categoryBtn!.props as { onPress?: () => void }).onPress?.();
    });
    expect(hasSearchBar(result.root!)).toBe(false);

    // Find the BrowseByCategory sentinel element and invoke its onClose prop directly.
    const stub = result.root!.queryAll(
      (n) => (n.type as string) === "browse-by-category-stub",
      { includeSelf: true },
    );
    expect(stub.length).toBeGreaterThan(0);
    const onClose = (stub[0]!.props as { onClose?: () => void }).onClose;
    expect(typeof onClose).toBe("function");

    await act(async () => {
      onClose!();
    });

    // Search bar must be back in the tree now that mode is "search" again.
    expect(hasSearchBar(result.root!)).toBe(true);

    await result.unmount();
  });
});

describe("SearchScreen — Settings modal dismissal", () => {
  it.each(["Done", "backdrop", "platform close request"])(
    "closes through %s without changing preferences or invoking account actions",
    async (dismissalPath) => {
      const savedSettings = {
        ...DEFAULT_SETTINGS,
        dimensionUnit: "in",
        shelfViewEnabled: false,
        scanSound: false,
        themeMode: "dark",
        textSize: "large",
        defaultConfidenceThreshold: 72,
      };
      const updateSetting = jest.fn();
      const logout = jest.fn();
      const clearCache = jest.fn();
      useAppMock.mockReturnValue({
        settings: savedSettings,
        updateSetting,
        logout,
        clearCache,
        textFontScale: 1,
        isLoading: false,
        isAdmin: false,
        adminToken: null,
        registerLogoutHandler: jest.fn(() => jest.fn()),
        setPendingMapFocus: jest.fn(),
        showToast: jest.fn(),
        setPinnedParts: jest.fn(),
        pendingMeasureSearch: null,
        setPendingMeasureSearch: jest.fn(),
        pendingInventorySearch: null,
        setPendingInventorySearch: jest.fn(),
      });
      alertMock.mockClear();
      fetchWithAuthMock.mockClear();

      const { result } = await renderSearchScreen();
      const settingsButton = findPressableByAccessibilityLabel(result.root!, "Settings");
      expect(settingsButton).not.toBeNull();
      await act(async () => {
        (settingsButton!.props as { onPress?: () => void }).onPress?.();
      });

      const modal = result.root!.queryAll(
        (node) => (node.type as string) === "rn-modal",
        { includeSelf: true },
      )[0];
      expect(modal).toBeDefined();

      await act(async () => {
        if (dismissalPath === "Done") {
          const doneButton = findPressableByLabel(result.root!, "Done");
          expect(doneButton).not.toBeNull();
          (doneButton!.props as { onPress?: () => void }).onPress?.();
        } else if (dismissalPath === "backdrop") {
          const backdrop = findPressableByAccessibilityLabel(result.root!, "Dismiss Settings");
          expect(backdrop).not.toBeNull();
          (backdrop!.props as { onPress?: () => void }).onPress?.();
        } else {
          const requestClose = (modal!.props as { onRequestClose?: () => void }).onRequestClose;
          expect(requestClose).toEqual(expect.any(Function));
          requestClose!();
        }
      });

      expect(result.root!.queryAll(
        (node) => (node.type as string) === "rn-modal",
        { includeSelf: true },
      )).toHaveLength(0);
      expect(savedSettings).toEqual({
        ...DEFAULT_SETTINGS,
        dimensionUnit: "in",
        shelfViewEnabled: false,
        scanSound: false,
        themeMode: "dark",
        textSize: "large",
        defaultConfidenceThreshold: 72,
      });
      expect(updateSetting).not.toHaveBeenCalled();
      expect(clearCache).not.toHaveBeenCalled();
      expect(logout).not.toHaveBeenCalled();
      expect(alertMock).not.toHaveBeenCalled();
      expect(fetchWithAuthMock).not.toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ method: "DELETE" }),
      );

      await result.unmount();
    },
  );
});

describe("SearchScreen — Add New Part from translated search", () => {
  it("refreshes results on return focus with the same query and filters", async () => {
    const { queryClient, result } = await renderSearchWithTranslation(true);
    const priorRequestBody = buildSearchBodyMock.mock.results.at(-1)?.value;
    const priorSearchCount = mockSearchMutation.mock.calls.length;
    expect(priorRequestBody).toMatchObject({
      filters: { keywords: "RELAY COIL" },
      categorySlug: null,
    });

    await act(async () => {
      queryClient.setQueryData(["searchInventory", "active"], {
        results: [{
          item: { id: 41, vendor: "ACME", catalog: "RELAY-41" },
          confidence: 1,
          matchReason: "catalog",
          seriesLabel: null,
          variants: [],
        }],
        sizeUnknownResults: [],
        total: 1,
      });
      searchRefreshEvent.emit();
    });

    await act(async () => {
      mockSearchFocusCallbacks[0]?.();
    });

    expect(mockSearchMutation).toHaveBeenCalledTimes(priorSearchCount + 1);
    expect(buildSearchBodyMock.mock.results.at(-1)?.value).toEqual(priorRequestBody);
    expect(normalizedTreeText(result.root!)).toContain("1 match found");

    await result.unmount();
  });

  it("shows the action only to admins, opens Warehouse directly, and retains search results", async () => {
    const { queryClient, result } = await renderSearchWithTranslation(true);
    expect(treeText(result.root!)).toContain("breaker coil");
    expect(treeText(result.root!)).toContain("A control relay coil");

    await act(async () => {
      queryClient.setQueryData(["searchInventory", "active"], {
        results: [{
          item: { id: 41, vendor: "ACME", catalog: "RELAY-41" },
          confidence: 1,
          matchReason: "catalog",
          seriesLabel: null,
          variants: [],
        }],
        sizeUnknownResults: [],
        total: 1,
      });
    });
    expect(normalizedTreeText(result.root!)).toContain("1 match found");

    expect(findPressableByAccessibilityLabel(result.root!, "Add New Part")).toBeNull();
    const advancedButton = findPressableByAccessibilityLabel(result.root!, "Advanced filters");
    expect(advancedButton).not.toBeNull();
    await act(async () => {
      (advancedButton!.props as { onPress?: () => void }).onPress?.();
    });
    const addButton = findPressableByAccessibilityLabel(result.root!, "Add New Part");
    expect(addButton).not.toBeNull();
    await act(async () => {
      (addButton!.props as { onPress?: () => void }).onPress?.();
    });

    expect(routerNavigateMock).toHaveBeenCalledWith({
      pathname: "/(tabs)/upload",
      params: { adminAction: "add-part" },
    });
    expect(normalizedTreeText(result.root!)).toContain("1 match found");
    expect(findPressableByAccessibilityLabel(result.root!, "Dismiss translation hint")).not.toBeNull();

    const dismissButton = findPressableByAccessibilityLabel(result.root!, "Dismiss translation hint");
    await act(async () => {
      (dismissButton!.props as { onPress?: () => void }).onPress?.();
    });
    expect(treeText(result.root!)).not.toContain("Searched as:");
    expect(normalizedTreeText(result.root!)).toContain("1 match found");

    await result.unmount();
  });

  it("keeps translated terms and dismiss behavior for non-admin users without showing the action", async () => {
    const { result } = await renderSearchWithTranslation(false);
    expect(treeText(result.root!)).toContain("breaker coil");
    expect(findPressableByAccessibilityLabel(result.root!, "Add New Part")).toBeNull();

    const dismissButton = findPressableByAccessibilityLabel(result.root!, "Dismiss translation hint");
    expect(dismissButton).not.toBeNull();
    await act(async () => {
      (dismissButton!.props as { onPress?: () => void }).onPress?.();
    });
    expect(treeText(result.root!)).not.toContain("Searched as:");

    await result.unmount();
  });
});
