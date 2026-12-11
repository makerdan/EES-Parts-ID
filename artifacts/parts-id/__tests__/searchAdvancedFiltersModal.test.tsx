/**
 * Regression guard for the mobile Advanced Filters modal and its related actions.
 */

// @ts-ignore — React Native Testing Library uses this environment flag.
global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("expo-router", () => ({
  router: { navigate: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
    multiGet: jest.fn().mockResolvedValue([]),
    multiSet: jest.fn().mockResolvedValue([]),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => jest.fn()),
    fetch: jest.fn().mockResolvedValue({ isConnected: true }),
  },
}));

jest.mock("fuse.js", () => jest.fn().mockImplementation(() => ({ search: jest.fn().mockReturnValue([]) })));

const mockUseSearchInventory = jest.fn();
const mockUsePersistedCollapse = jest.fn();
jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  useSearchInventory: (...args: unknown[]) => mockUseSearchInventory(...args),
  useAiIdentifyPart: jest.fn(() => ({ mutateAsync: jest.fn(), isPending: false, isSuccess: false, isError: false, reset: jest.fn() })),
  setAuthTokenGetter: jest.fn(),
  setBaseUrl: jest.fn(),
  lookupByBarcode: jest.fn(),
}));

jest.mock("@expo/vector-icons", () => ({ Feather: () => null, MaterialCommunityIcons: () => null }));
jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());
jest.mock("@/hooks/usePersistedCollapse", () => ({
  usePersistedCollapse: (...args: unknown[]) => mockUsePersistedCollapse(...args),
}));
jest.mock("@/hooks/useWebHorizontalScroll", () => ({ useWebHorizontalScroll: jest.fn() }));
jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: (props: Record<string, unknown>) => {
    const React = require("react");
    return React.createElement("rn-text-input", props);
  },
}));
jest.mock("@/components/ResultCard", () => ({ ResultCard: () => null }));
jest.mock("@/components/MeasurePartScreen", () => ({ MeasurePartScreen: () => null }));
jest.mock("@/components/ReferenceModal", () => ({ ReferenceModal: () => null }));
jest.mock("@/components/PartDetailsEditor", () => ({ PartDetailsEditor: () => null }));
jest.mock("@/components/BrowseByAisle", () => ({ BrowseByAisle: () => null }));
jest.mock("@/components/BrowseByCategory", () => ({
  BrowseByCategory: ({ onSelectCategory }: {
    onSelectCategory: (slug: string, label: string) => void;
  }) => {
    const React = require("react");
    return React.createElement(
      "rn-pressable",
      {
        accessibilityLabel: "Select test category",
        onPress: () => onSelectCategory("electrical", "Electrical"),
      },
    );
  },
}));
jest.mock("@/components/BarcodeScanModal", () => ({ BarcodeScanModal: () => null }));
jest.mock("@/components/BarcodeScreen", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/AISearchFallback", () => ({
  ...jest.requireActual("@/components/AISearchFallback"),
  AIZeroResultsCard: () => null,
}));
jest.mock("@/components/RecentSearchesPanel", () => ({ RecentSearchesPanel: () => null }));
jest.mock("@/utils/storageErrorReporter", () => ({ reportStorageError: jest.fn(), setStorageErrorHandler: jest.fn() }));
jest.mock("@/utils/retryAsync", () => ({ retryAsync: jest.fn((fn: () => unknown) => fn()) }));
jest.mock("@/utils/queryCacheBound", () => ({ evictLRU: jest.fn((c: unknown) => c), QUERY_CACHE_MAX_ENTRIES: 100 }));
jest.mock("@/utils/offlineBarcode", () => ({
  FUSE_CACHE_KEY: "fuse_cache",
  FUSE_CACHE_SYNCED_AT_KEY: "fuse_synced_at",
  FUSE_SYNC_MAX_AGE_MS: Infinity,
  FUSE_SOFT_STALE_MS: Infinity,
  getFuseCacheSyncedAt: jest.fn().mockResolvedValue(Date.now()),
  parseFuseCacheItems: jest.fn().mockReturnValue([]),
}));
jest.mock("@/utils/offlineInventory", () => ({
  deleteOfflineItem: jest.fn(),
  hasOfflineItem: jest.fn(),
  offlineSnapshotInfo: jest.fn(),
  searchOfflineInventory: jest.fn(),
  syncOfflineInventory: jest.fn(),
  upsertOfflineItem: jest.fn(),
}));
jest.mock("@/utils/searchHelpers", () => ({
  QUERY_CACHE_KEY: "query_cache",
  buildQueryKey: jest.fn().mockReturnValue("test-key"),
  buildSearchBody: jest.fn((filters: unknown, categorySlug: unknown) => ({ filters, categorySlug })),
  pruneExpired: jest.fn((c: unknown) => c),
  formatStaleCacheWarning: jest.fn().mockReturnValue(""),
  formatRelativeAge: jest.fn().mockReturnValue("1 hour ago"),
  resolveOfflineFallback: jest.fn().mockReturnValue({ results: [], cacheType: null }),
  fetchInventoryPages: jest.fn().mockResolvedValue([]),
}));
jest.mock("@/utils/useTrackScreen", () => ({ useTrackScreen: jest.fn() }));
jest.mock("@/utils/searchResetEvent", () => ({
  searchResetEvent: { subscribe: jest.fn(() => jest.fn()), emit: jest.fn() },
  searchRefreshEvent: { subscribe: jest.fn(() => jest.fn()), emit: jest.fn() },
}));
jest.mock("@/utils/translateQuery", () => ({ runTranslateQuery: jest.fn().mockResolvedValue(null) }));
jest.mock("@/contexts/UserHistoryContext", () => ({
  useUserHistory: () => ({
    history: { queryHistory: [], viewedHistory: [], scanHistory: [] },
    recordQuery: jest.fn().mockResolvedValue(undefined),
    clearQueries: jest.fn(),
    recordViewed: jest.fn(),
    clearViewed: jest.fn(),
  }),
}));
jest.mock("@/lib/aisleHierarchy", () => ({ parseBin: jest.fn().mockReturnValue(null) }));
jest.mock("@/styles/shared", () => ({ secondaryBtnBase: {} }));
jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://localhost:3000" }));
jest.mock("@/utils/appAuth", () => ({ fetchWithAuth: jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TestInstance } from "test-renderer";
import SearchScreen from "../app/(tabs)/index";

const { useApp } = require("@/contexts/AppContext") as { useApp: jest.Mock };
const routerNavigate = jest.requireMock("expo-router").router.navigate as jest.Mock;
const buildSearchBody = jest.requireMock("@/utils/searchHelpers").buildSearchBody as jest.Mock;
const runTranslateQuery = jest.requireMock("@/utils/translateQuery").runTranslateQuery as jest.Mock;
const ReactNativeModule = require("react-native") as Record<string, unknown>;
const originalDimensionsHook = ReactNativeModule.useWindowDimensions;
const originalPlatformOS = (ReactNativeModule.Platform as { OS: string }).OS;
const originalFlatList = ReactNativeModule.FlatList as (...args: unknown[]) => React.ReactElement | null;
let appContext: Record<string, unknown>;
let updateSetting: jest.Mock;

type Inst = TestInstance;
type SearchData = {
  results: Array<{
    item: { id: number; catalog: string; description: string; binLocations: unknown[]; dimensions: null };
    confidence: number;
    matchReason: string;
    seriesLabel: null;
    variants: unknown[];
  }>;
  sizeUnknownResults: [];
  belowThreshold: number;
  dimensionCounts: undefined;
};

let viewport = { width: 390, height: 844 };
let flatListProps: Record<string, unknown> | undefined;
let searchMutation: jest.Mock;

function searchData(resultCount: number, belowThreshold = 0): SearchData {
  return {
    results: Array.from({ length: resultCount }, (_, index) => ({
      item: {
        id: index + 1,
        catalog: `CAT-${index + 1}`,
        description: `Part ${index + 1}`,
        binLocations: [],
        dimensions: null,
      },
      confidence: 0.9,
      matchReason: "keyword",
      seriesLabel: null,
      variants: [],
    })),
    sizeUnknownResults: [],
    belowThreshold,
    dimensionCounts: undefined,
  };
}

function textOf(node: Inst | string): string {
  if (typeof node === "string") return node;
  return node.children.map(textOf).join("");
}

function findByLabel(root: Inst, label: string): Inst | null {
  return root.queryAll(
    node => node.props.accessibilityLabel === label,
    { includeSelf: true },
  )[0] ?? null;
}

function findTextInput(root: Inst, label: string): Inst | null {
  return root.queryAll(
    node => (node.type as string) === "rn-text-input" && node.props.accessibilityLabel === label,
    { includeSelf: true },
  )[0] ?? null;
}

async function renderSearch({
  isAdmin = false,
  initialData = searchData(2),
}: {
  isAdmin?: boolean;
  initialData?: SearchData | null;
} = {}) {
  const appState = (useApp.getMockImplementation()?.() ?? {}) as Record<string, unknown>;
  useApp.mockReturnValue({
    ...appState,
    isAdmin,
    adminToken: isAdmin ? "test-admin-token" : null,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  if (initialData !== null) {
    queryClient.setQueryData(["searchInventory", "active"], initialData);
  }
  const result = await render(
    <QueryClientProvider client={queryClient}>
      <SearchScreen />
    </QueryClientProvider>,
  );
  return { queryClient, result };
}

beforeAll(() => {
  ReactNativeModule.useWindowDimensions = () => viewport;
  ReactNativeModule.FlatList = (props: Record<string, unknown>) => {
    flatListProps = props;
    return originalFlatList(props);
  };
});

beforeEach(() => {
  viewport = { width: 390, height: 844 };
  flatListProps = undefined;
  (ReactNativeModule.Platform as { OS: string }).OS = "ios";
  searchMutation = jest.fn();
  mockUseSearchInventory.mockReturnValue({
    mutate: searchMutation,
    mutateAsync: jest.fn(),
    isPending: false,
    isSuccess: true,
    isError: false,
    data: undefined,
    reset: jest.fn(),
  });
  updateSetting = jest.fn();
  appContext = {
    settings: {
      textSize: "normal",
      defaultConfidenceThreshold: 50,
      themeMode: "system",
      shelfViewEnabled: true,
      scanSound: true,
      dimensionUnit: "mm",
    },
    updateSetting,
    logout: jest.fn(),
    clearCache: jest.fn(),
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
    textFontScale: 1,
  };
  useApp.mockReturnValue(appContext);
  mockUsePersistedCollapse.mockReturnValue([true, jest.fn(), jest.fn(), true]);
  runTranslateQuery.mockImplementation((
    _query: string,
    _zeroResults: boolean,
    _generation: number,
    callbacks: { setAITranslation: (value: { terms: string[]; interpretation: string }) => void },
  ) => {
    callbacks.setAITranslation({ terms: ["breaker coil"], interpretation: "A control relay coil" });
    return Promise.resolve(undefined);
  });
  buildSearchBody.mockClear();
  routerNavigate.mockClear();
});

afterAll(() => {
  ReactNativeModule.useWindowDimensions = originalDimensionsHook;
  (ReactNativeModule.Platform as { OS: string }).OS = originalPlatformOS;
  ReactNativeModule.FlatList = originalFlatList;
});

describe("SearchScreen mobile Advanced Filters modal", () => {
  it("clears advanced drafts without searching or closing, then applies once with retained inputs", async () => {
    (appContext.settings as { defaultConfidenceThreshold: number }).defaultConfidenceThreshold = 35;
    const { result, queryClient } = await renderSearch({ initialData: searchData(2) });

    const keyword = "  RELAY / 東京  ";
    await act(async () => {
      findTextInput(result.root!, "Search parts by keyword, catalog number, or vendor")!
        .props.onChangeText(keyword);
    });
    await act(async () => {
      findByLabel(result.root!, "Advanced filters")!.props.onPress();
    });
    await act(async () => {
      findTextInput(result.root!, "Catalog #")!.props.onChangeText("BR120");
      findByLabel(result.root!, "Include items without measured dimensions")!.props.onPress();
      findByLabel(result.root!, "Minimum confidence 60%")!.props.onPress();
    });

    const modal = result.root!.queryAll(node => (node.type as string) === "rn-modal", { includeSelf: true })[0];
    expect(modal?.props.presentationStyle).toBe("fullScreen");
    const activeResultsBeforeReset = queryClient.getQueryData(["searchInventory", "active"]);
    updateSetting.mockClear();
    const clearAll = findByLabel(result.root!, "Clear all advanced filters");
    expect(clearAll).not.toBeNull();
    await act(async () => {
      clearAll!.props.onPress();
    });

    expect(searchMutation).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["searchInventory", "active"])).toEqual(activeResultsBeforeReset);
    expect(findByLabel(result.root!, "Close advanced filters")).not.toBeNull();
    expect(findTextInput(result.root!, "Search parts by keyword, catalog number, or vendor")!.props.value)
      .toBe(keyword);
    expect(findTextInput(result.root!, "Catalog #")!.props.value).toBe("");
    expect(findByLabel(result.root!, "Minimum confidence")!.props.accessibilityValue)
      .toMatchObject({ now: 35, text: "35%" });
    expect(updateSetting).not.toHaveBeenCalled();

    await act(async () => {
      findByLabel(result.root!, "Apply filters")!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(searchMutation).toHaveBeenCalledTimes(1);
    expect(buildSearchBody.mock.calls.at(-1)?.[0]).toMatchObject({
      keywords: keyword,
      catalog: "",
      minWeight: "",
      confidenceThreshold: 35,
      includeNullDimensions: true,
    });
    expect(buildSearchBody.mock.calls.at(-1)?.[1]).toBeNull();
    expect(findByLabel(result.root!, "Close advanced filters")).toBeNull();

    await result.unmount();
    queryClient.clear();
  });

  it("preserves a browsed category through reset until explicit Apply", async () => {
    const { result, queryClient } = await renderSearch({ initialData: null });

    await act(async () => {
      findByLabel(result.root!, "Browse by category")!.props.onPress();
    });
    await act(async () => {
      findByLabel(result.root!, "Select test category")!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(searchMutation).toHaveBeenCalledTimes(1);
    expect(textOf(result.root!)).toContain("Electrical");

    await act(async () => {
      findByLabel(result.root!, "Advanced filters")!.props.onPress();
    });
    await act(async () => {
      findTextInput(result.root!, "Catalog #")!.props.onChangeText("BR120");
    });
    const clearAll = findByLabel(result.root!, "Clear all advanced filters");
    expect(clearAll).not.toBeNull();
    await act(async () => {
      clearAll!.props.onPress();
    });
    expect(searchMutation).toHaveBeenCalledTimes(1);
    expect(findByLabel(result.root!, "Close advanced filters")).not.toBeNull();
    expect(textOf(result.root!)).toContain("Electrical");

    await act(async () => {
      findByLabel(result.root!, "Apply filters")!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(searchMutation).toHaveBeenCalledTimes(2);
    expect(buildSearchBody.mock.calls.at(-1)?.[1]).toBe("electrical");

    await result.unmount();
    queryClient.clear();
  });

  it("resets the expanded desktop inline panel and applies retained inputs only on request", async () => {
    viewport = { width: 1280, height: 800 };
    (ReactNativeModule.Platform as { OS: string }).OS = "web";
    mockUsePersistedCollapse.mockImplementation(() => {
      const [collapsed, setCollapsed] = React.useState(true);
      return [collapsed, jest.fn(), setCollapsed, true];
    });
    const { result, queryClient } = await renderSearch();
    const keyword = "  RELAY / 東京  ";
    await act(async () => {
      findTextInput(result.root!, "Search parts by keyword, catalog number, or vendor")!
        .props.onChangeText(keyword);
    });
    await act(async () => {
      findByLabel(result.root!, "Advanced Filters")!.props.onPress();
    });
    await act(async () => {
      findTextInput(result.root!, "Catalog #")!.props.onChangeText("BR120");
      findByLabel(result.root!, "Minimum confidence 60%")!.props.onPress();
    });
    const resultsBeforeReset = queryClient.getQueryData(["searchInventory", "active"]);
    const clearAll = findByLabel(result.root!, "Clear all advanced filters");
    expect(clearAll).not.toBeNull();
    await act(async () => {
      clearAll!.props.onPress();
    });
    expect(searchMutation).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["searchInventory", "active"])).toEqual(resultsBeforeReset);
    expect(findByLabel(result.root!, "Advanced Filters")!.props.accessibilityState)
      .toEqual({ expanded: true });
    expect(findByLabel(result.root!, "Clear all advanced filters")).toBeNull();
    expect(findTextInput(result.root!, "Search parts by keyword, catalog number, or vendor")!.props.value)
      .toBe(keyword);
    expect(findTextInput(result.root!, "Catalog #")!.props.value).toBe("");

    await act(async () => {
      findByLabel(result.root!, "Apply filters")!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(searchMutation).toHaveBeenCalledTimes(1);
    expect(buildSearchBody.mock.calls.at(-1)?.[0]).toMatchObject({
      keywords: keyword,
      catalog: "",
      minWeight: "",
      confidenceThreshold: 50,
      includeNullDimensions: true,
    });
    expect(findByLabel(result.root!, "Advanced Filters")!.props.accessibilityState)
      .toEqual({ expanded: true });

    await result.unmount();
    queryClient.clear();
  });

  it("replaces New Search with Advanced and retains draft values until Apply", async () => {
    const { result, queryClient } = await renderSearch();
    expect(findByLabel(result.root!, "Advanced filters")).not.toBeNull();
    expect(findByLabel(result.root!, "Start a new search")).toBeNull();
    expect(findByLabel(result.root!, "Advanced Filters")).toBeNull();

    await act(async () => {
      findByLabel(result.root!, "Advanced filters")!.props.onPress();
    });
    expect(findByLabel(result.root!, "Advanced filters")!.props.accessibilityState).toEqual({ expanded: true });
    expect(findTextInput(result.root!, "Catalog #")).not.toBeNull();
    expect(findByLabel(result.root!, "Close advanced filters")).not.toBeNull();

    await act(async () => {
      findTextInput(result.root!, "Catalog #")!.props.onChangeText("BR120");
    });
    await act(async () => {
      findByLabel(result.root!, "Close advanced filters")!.props.onPress();
    });
    expect(searchMutation).not.toHaveBeenCalled();
    expect(findByLabel(result.root!, "Advanced filters, 1 active")).not.toBeNull();

    await act(async () => {
      findByLabel(result.root!, "Advanced filters, 1 active")!.props.onPress();
    });
    expect(findTextInput(result.root!, "Catalog #")!.props.value).toBe("BR120");
    await act(async () => {
      findByLabel(result.root!, "Apply filters")!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(findByLabel(result.root!, "Close advanced filters")).toBeNull();
    expect(searchMutation).toHaveBeenCalledTimes(1);
    expect(buildSearchBody.mock.calls.at(-1)?.[0]).toMatchObject({ catalog: "BR120" });

    await result.unmount();
    queryClient.clear();
  });

  it("closes through the platform request without searching or discarding filter edits", async () => {
    const { result, queryClient } = await renderSearch();
    await act(async () => {
      findByLabel(result.root!, "Advanced filters")!.props.onPress();
    });
    await act(async () => {
      findTextInput(result.root!, "Catalog #")!.props.onChangeText("EATON");
    });

    const modal = result.root!.queryAll(node => (node.type as string) === "rn-modal", { includeSelf: true })[0];
    expect(modal).toBeDefined();
    await act(async () => {
      modal!.props.onRequestClose();
    });
    expect(searchMutation).not.toHaveBeenCalled();
    expect(findByLabel(result.root!, "Advanced filters, 1 active")!.props.accessibilityState).toEqual({ expanded: false });

    await act(async () => {
      findByLabel(result.root!, "Advanced filters, 1 active")!.props.onPress();
    });
    expect(findTextInput(result.root!, "Catalog #")!.props.value).toBe("EATON");

    await result.unmount();
    queryClient.clear();
  });

  it.each([
    ["populated", 2],
    ["empty", 0],
  ])("keeps lower-confidence search available for %s results", async (_kind, count) => {
    const { result, queryClient } = await renderSearch({ initialData: searchData(count, 4) });
    const keyword = findTextInput(result.root!, "Search parts by keyword, catalog number, or vendor");
    expect(keyword).not.toBeNull();
    await act(async () => {
      keyword!.props.onChangeText("relay");
    });

    expect(findByLabel(result.root!, "Search with a lower confidence threshold of 30 percent")).toBeNull();
    await act(async () => {
      findByLabel(result.root!, "Advanced filters")!.props.onPress();
    });
    const lowerButton = findByLabel(result.root!, "Search with a lower confidence threshold of 30 percent");
    expect(lowerButton).not.toBeNull();
    await act(async () => {
      lowerButton!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(searchMutation).toHaveBeenCalledTimes(1);
    expect(buildSearchBody.mock.calls.at(-1)?.[0]).toMatchObject({
      keywords: "RELAY",
      confidenceThreshold: 30,
    });
    expect(findByLabel(result.root!, "Close advanced filters")).toBeNull();

    await result.unmount();
    queryClient.clear();
  });

  it("moves the admin Add New Part action into the modal and preserves translated context", async () => {
    const { result, queryClient } = await renderSearch({ isAdmin: true });
    const keyword = findTextInput(result.root!, "Search parts by keyword, catalog number, or vendor");
    await act(async () => {
      keyword!.props.onChangeText("relay coil");
    });
    await act(async () => {
      findByLabel(result.root!, "Search")!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      queryClient.setQueryData(["searchInventory", "active"], searchData(1));
    });

    expect(textOf(result.root!)).toContain("breaker coil");
    expect(textOf(result.root!)).toContain("A control relay coil");
    expect(findByLabel(result.root!, "Add New Part")).toBeNull();
    await act(async () => {
      findByLabel(result.root!, "Advanced filters")!.props.onPress();
    });
    expect(textOf(result.root!)).toContain("Searched as:");
    const addAction = findByLabel(result.root!, "Add New Part");
    expect(addAction).not.toBeNull();
    await act(async () => {
      addAction!.props.onPress();
    });
    expect(routerNavigate).toHaveBeenCalledWith({
      pathname: "/(tabs)/upload",
      params: { adminAction: "add-part" },
    });
    expect(textOf(result.root!)).toContain("A control relay coil");

    await result.unmount();
    queryClient.clear();
  });

  it("keeps the inline disclosure and New Search action on desktop", async () => {
    viewport = { width: 1280, height: 800 };
    (ReactNativeModule.Platform as { OS: string }).OS = "web";
    const { result, queryClient } = await renderSearch();
    expect(findByLabel(result.root!, "Advanced filters")).toBeNull();
    expect(findByLabel(result.root!, "Start a new search")).not.toBeNull();
    expect(findByLabel(result.root!, "Advanced Filters")).not.toBeNull();
    expect(findByLabel(result.root!, "Close advanced filters")).toBeNull();

    await result.unmount();
    queryClient.clear();
  });

  it("keeps a shrinkable scroll owner and persistent close action in compact web filters", async () => {
    viewport = { width: 390, height: 320 };
    (ReactNativeModule.Platform as { OS: string }).OS = "web";
    const { result, queryClient } = await renderSearch();
    await act(async () => { findByLabel(result.root!, "Advanced filters")!.props.onPress(); });
    const body = result.root!.queryAll(node => node.props.testID === "advanced-filter-scroll-body", { includeSelf: true })[0];
    expect(body?.props.style).toMatchObject({ minHeight: 0, flexShrink: 1, flex: 1 });
    expect(findByLabel(result.root!, "Close advanced filters")).not.toBeNull();
    expect(body!.queryAll(node => node.props.accessibilityLabel === "Close advanced filters", { includeSelf: true })).toHaveLength(0);
    expect(findByLabel(result.root!, "Apply filters")).not.toBeNull();
    await result.unmount();
    queryClient.clear();
  });
});
