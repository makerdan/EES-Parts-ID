/**
 * Regression guard for SearchScreen's mobile results viewport and list scrolling.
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
jest.mock("@/components/ResultCard", () => ({ ResultCard: () => null }));
jest.mock("@/components/MeasurePartScreen", () => ({ MeasurePartScreen: () => null }));
jest.mock("@/components/FilterPanel", () => ({ FilterPanel: () => null, ConfidenceSlider: () => null }));
jest.mock("@/components/ReferenceModal", () => ({ ReferenceModal: () => null }));
jest.mock("@/components/PartDetailsEditor", () => ({ PartDetailsEditor: () => null }));
jest.mock("@/components/BrowseByAisle", () => ({ BrowseByAisle: () => null }));
jest.mock("@/components/BrowseByCategory", () => ({ BrowseByCategory: () => null }));
jest.mock("@/components/BarcodeScanModal", () => ({ BarcodeScanModal: () => null }));
jest.mock("@/components/BarcodeScreen", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/AISearchFallback", () => ({ AIZeroResultsCard: () => null, SearchedAsRow: () => null }));
jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: (props: Record<string, unknown>) => {
    const React = require("react");
    return React.createElement("rn-text-input", props);
  },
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
  buildSearchBody: jest.fn().mockReturnValue({ keywords: "", confidenceThreshold: 50 }),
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
import { render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SearchScreen from "../app/(tabs)/index";

const { useApp } = require("@/contexts/AppContext") as { useApp: jest.Mock };
const ReactNativeModule = require("react-native") as Record<string, unknown>;
const originalDimensionsHook = ReactNativeModule.useWindowDimensions;
const originalPlatformOS = (ReactNativeModule.Platform as { OS: string }).OS;
const originalFlatList = ReactNativeModule.FlatList as (...args: unknown[]) => React.ReactElement | null;

let viewport = { width: 400, height: 800 };
let flatListProps: Record<string, unknown> | undefined;

function searchData(count: number) {
  return {
    results: Array.from({ length: count }, (_, index) => ({
      item: { id: String(index), catalog: `CAT-${index}`, description: `Part ${index}`, binLocations: [], dimensions: null },
      confidence: 0.9,
      matchReason: "keyword",
      seriesLabel: null,
      variants: [],
    })),
    sizeUnknownResults: [],
    belowThreshold: 0,
    dimensionCounts: undefined,
  };
}

function makeMutation(data: ReturnType<typeof searchData>) {
  return {
    mutate: jest.fn(),
    mutateAsync: jest.fn(),
    isPending: false,
    isSuccess: true,
    isError: false,
    data,
    reset: jest.fn(),
  };
}

function listStyle() {
  const style = flatListProps?.style as { flex?: number; maxHeight?: number } | undefined;
  expect(style).toBeDefined();
  return style!;
}

function flattenStyle(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) {
    return Object.assign({}, ...value.map(flattenStyle));
  }
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

beforeAll(() => {
  ReactNativeModule.useWindowDimensions = () => viewport;
  ReactNativeModule.FlatList = (props: Record<string, unknown>) => {
    flatListProps = props;
    return originalFlatList(props);
  };
});

beforeEach(() => {
  viewport = { width: 400, height: 800 };
  flatListProps = undefined;
  (ReactNativeModule.Platform as { OS: string }).OS = "ios";
  useApp.mockReturnValue({
    settings: {
      textSize: "normal",
      defaultConfidenceThreshold: 50,
      themeMode: "system",
      shelfViewEnabled: true,
      scanSound: true,
      dimensionUnit: "mm",
    },
    updateSetting: jest.fn(),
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
  });
  mockUseSearchInventory.mockReturnValue(makeMutation(searchData(20)));
});

afterAll(() => {
  ReactNativeModule.useWindowDimensions = originalDimensionsHook;
  (ReactNativeModule.Platform as { OS: string }).OS = originalPlatformOS;
  ReactNativeModule.FlatList = originalFlatList;
});

describe("SearchScreen results viewport", () => {
  it.each(["web", "ios"])("keeps translation hints in the intended scroll owner on %s", async (platform) => {
    const { fireEvent } = require("@testing-library/react-native");
    const { runTranslateQuery } = require("@/utils/translateQuery");
    const { SearchedAsRow } = require("@/components/AISearchFallback");
    viewport = { width: 844, height: 390 };
    (ReactNativeModule.Platform as { OS: string }).OS = platform;
    runTranslateQuery.mockImplementation(async (...args: unknown[]) => {
      const dependencies = args[3] as {
        setAITranslation: (hint: { terms: string[]; interpretation: string }) => void;
      };
      dependencies.setAITranslation({ terms: ["breaker"], interpretation: "A long search interpretation" });
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    queryClient.setQueryData(["searchInventory", "active"], searchData(200));
    const screen = await render(<QueryClientProvider client={queryClient}><SearchScreen /></QueryClientProvider>);
    try {
      await fireEvent.changeText(screen.getByLabelText("Search parts by keyword, catalog number, or vendor"), "BREAKER");
      await fireEvent.press(screen.getByLabelText("Search"));
      expect(runTranslateQuery).toHaveBeenCalled();
      const header = flatListProps?.ListHeaderComponent as React.ReactElement<{ children: React.ReactNode }>;
      const children = React.Children.toArray(header.props.children);
      const assertOwnsHint = (nodes: React.ReactNode[]) => {
        expect(nodes.some(node => React.isValidElement(node) && node.type === SearchedAsRow)).toBe(true);
      };
      if (platform === "web") {
        assertOwnsHint(children);
        // Safe negative control: removing the hint from the header must fail ownership.
        expect(() => assertOwnsHint(children.filter(node => !React.isValidElement(node) || node.type !== SearchedAsRow))).toThrow();
        expect(flattenStyle(flatListProps?.contentContainerStyle)).toEqual(expect.objectContaining({ paddingBottom: 16 }));
      } else {
        expect(children.some(node => React.isValidElement(node) && node.type === SearchedAsRow)).toBe(false);
        expect(flattenStyle(flatListProps?.contentContainerStyle)).toEqual(expect.objectContaining({ paddingBottom: 84 }));
        expect(listStyle()).toEqual({ flex: 1, maxHeight: 292.5 });
      }
    } finally {
      runTranslateQuery.mockResolvedValue(null);
      await screen.unmount();
      queryClient.clear();
    }
  });

  it("caps a mobile results list at 75% of the current viewport and keeps long results scrollable", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    queryClient.setQueryData(["searchInventory", "active"], searchData(20));
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <SearchScreen />
      </QueryClientProvider>,
    );

    expect(listStyle()).toEqual({ flex: 1, maxHeight: 600 });
    expect(flatListProps?.data).toHaveLength(20);
    expect(flatListProps?.scrollEnabled).toBe(true);
    expect(flatListProps?.keyboardShouldPersistTaps).toBe("handled");

    await screen.unmount();
    queryClient.clear();
  });

  it("reduces the mobile results cap with a short keyboard-sized viewport", async () => {
    viewport = { width: 400, height: 320 };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    queryClient.setQueryData(["searchInventory", "active"], searchData(20));
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <SearchScreen />
      </QueryClientProvider>,
    );

    expect(listStyle()).toEqual({ flex: 1, maxHeight: 240 });
    expect(screen.root!.queryAll((node) => (node.type as string) === "rn-text-input", { includeSelf: true }).length).toBeGreaterThan(0);

    await screen.unmount();
    queryClient.clear();
  });

  it("leaves desktop results sizing unchanged", async () => {
    viewport = { width: 1280, height: 800 };
    (ReactNativeModule.Platform as { OS: string }).OS = "web";
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    queryClient.setQueryData(["searchInventory", "active"], searchData(20));
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <SearchScreen />
      </QueryClientProvider>,
    );

    expect(listStyle()).toEqual({ flex: 1, maxHeight: undefined });

    await screen.unmount();
    queryClient.clear();
  });

  it("fills the remaining web region for long results through mounted portrait/landscape resizing", async () => {
    (ReactNativeModule.Platform as { OS: string }).OS = "web";
    viewport = { width: 390, height: 844 };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(["searchInventory", "active"], searchData(200));
    const element = <QueryClientProvider client={client}><SearchScreen /></QueryClientProvider>;
    const screen = await render(element);
    for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
      viewport = size;
      await screen.rerender(<QueryClientProvider client={client}><SearchScreen /></QueryClientProvider>);
      expect(listStyle()).toEqual({ flex: 1, maxHeight: undefined });
      expect(flatListProps?.data).toHaveLength(200);
      expect(flatListProps?.scrollEnabled).toBe(true);
      const region = screen.root!.queryAll(node => node.props.testID === "search-results-region", { includeSelf: true })[0];
      expect(region?.props.style).toMatchObject({ flex: 1, minHeight: 0, minWidth: 0 });
    }
    await screen.unmount();
    client.clear();
  });

  it("bounds settings with a shrinkable body and keeps Done outside that body on short web screens", async () => {
    viewport = { width: 844, height: 390 };
    (ReactNativeModule.Platform as { OS: string }).OS = "web";
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const screen = await render(<QueryClientProvider client={client}><SearchScreen /></QueryClientProvider>);
    const settings = screen.root!.queryAll(node => node.props.accessibilityLabel === "Settings", { includeSelf: true })[0];
    const { act } = require("@testing-library/react-native");
    await act(async () => { settings!.props.onPress(); });
    const panel = screen.root!.queryAll(node => node.props.testID === "settings-panel", { includeSelf: true })[0];
    expect(panel?.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ maxHeight: "100%", minHeight: 0, flexShrink: 1 })]));
    const body = screen.root!.queryAll(node => node.props.testID === "settings-scroll-body", { includeSelf: true })[0];
    expect(body?.props.style).toEqual({ minHeight: 0, flexShrink: 1 });
    expect(body!.queryAll(node => node.props.accessibilityLabel === "Done", { includeSelf: true })).toHaveLength(0);
    expect(panel!.queryAll(node => node.props.accessibilityLabel === "Done", { includeSelf: true }).length).toBeGreaterThan(0);
    await screen.unmount();
    client.clear();
  });
});
