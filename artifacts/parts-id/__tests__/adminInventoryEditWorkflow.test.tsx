/**
 * Rendered regression coverage for the administrator inventory edit workflow.
 *
 * This suite mounts the real EditItemScreen, changes the description through
 * its controlled input, persists it through the screen's authenticated PATCH,
 * verifies the synchronous cache update and success state, then remounts the
 * screen from the persisted item. Failure and protected-state assertions stay
 * in this same workflow suite so they cannot regress independently of the
 * screen that owns the behavior.
 */

// Required for act() to work correctly in the node test environment.
// @ts-ignore — global augmentation for test environment only
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AppState } from "react-native";
import type { TestInstance } from "test-renderer";
import type {
  InventoryItem,
  InventoryListResponse,
  SearchInventoryResponse,
} from "@workspace/api-client-react";
import { useApp } from "@/contexts/AppContext";

// ─── Mutable test doubles ─────────────────────────────────────────────────────

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;
const mockUseApp = useApp as unknown as jest.Mock;
const mockSetQueriesData = jest.fn();
const mockSetQueryData = jest.fn();
const mockInvalidateAllCachesAfterSave = jest.fn().mockResolvedValue(undefined);
const mockInvalidateListCache = jest.fn().mockResolvedValue(undefined);
const mockRouter = { back: jest.fn(), replace: jest.fn() };
const mockBarcodeScanned: { current: ((event: { data: string }) => void) | null } = { current: null };
const mockUseCameraPermissions = jest.fn(
  (): [{ granted: boolean }, jest.Mock] => [{ granted: false }, jest.fn()],
);
const mockNavigation = {
  addListener: jest.fn(() => jest.fn()),
  dispatch: jest.fn(),
};

let serverItem: InventoryItem;
let routeItem: InventoryItem | null;
let failDescriptionSave = false;
let inventoryCache: InventoryListResponse;
let searchCache: SearchInventoryResponse;

// ─── Module mocks ─────────────────────────────────────────────────────────────

jest.mock("@/components/PartPhotoPicker", () => ({
  PartPhotoPicker: () => null,
}));

jest.mock("@/components/MeasurePartScreen", () => ({
  MeasurePartScreen: () => null,
}));

jest.mock("@/components/KeyboardDoneInput", () => {
  const R = require("react") as typeof React;
  return {
    KeyboardDoneInput: (props: Record<string, unknown>) =>
      R.createElement("rn-textinput", props),
  };
});

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  getListInventoryQueryKey: jest.fn(() => ["inventory"]),
  useUpdateItemBins: jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
  useUpdateItemBarcodes: jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
  useUpdateItemKeywords: jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(() => ({
    getQueriesData: (filters: { predicate: (query: { queryKey: unknown[] }) => boolean }) => {
      const listQuery = { queryKey: ["inventory"] };
      return filters.predicate(listQuery)
        ? [[listQuery.queryKey, inventoryCache]]
        : [[["searchInventory"], searchCache]];
    },
    setQueriesData: (...args: unknown[]) => {
      mockSetQueriesData(...args);
      const [filters, updater] = args as [
        { predicate: (query: { queryKey: unknown[] }) => boolean },
        (old: unknown) => unknown,
      ];
      if (filters.predicate({ queryKey: ["inventory"] })) {
        inventoryCache = updater(inventoryCache) as InventoryListResponse;
      } else if (filters.predicate({ queryKey: ["searchInventory"] })) {
        searchCache = updater(searchCache) as SearchInventoryResponse;
      }
    },
    setQueryData: (...args: unknown[]) => {
      mockSetQueryData(...args);
    },
    invalidateQueries: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("@/utils/editItemCache", () => {
  const actual = jest.requireActual("@/utils/editItemCache") as {
    INVENTORY_REFRESH_WARNING: string;
    invalidateAllCachesAfterSave: (...args: unknown[]) => Promise<unknown>;
  };
  return {
    INVENTORY_REFRESH_WARNING: actual.INVENTORY_REFRESH_WARNING,
    evictDeletedItemFromAllCaches: jest.fn().mockResolvedValue(undefined),
    invalidateAllCachesAfterSave: async (...args: unknown[]) => {
      const mockedResult = await mockInvalidateAllCachesAfterSave(...args);
      if (mockedResult !== undefined) return mockedResult;
      return actual.invalidateAllCachesAfterSave(...args);
    },
    invalidateListCache: (...args: unknown[]) => mockInvalidateListCache(...args),
  };
});

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

jest.mock("@expo/vector-icons", () => require("./helpers/mapMocks").createVectorIconsMock());

jest.mock("expo-camera", () => ({
  CameraView: (props: { onBarcodeScanned: (event: { data: string }) => void }) => {
    mockBarcodeScanned.current = props.onBarcodeScanned;
    return null;
  },
  useCameraPermissions: () => mockUseCameraPermissions(),
}));

jest.mock("@/utils/apiBase", () => ({
  API_BASE: "http://localhost:8080/api",
  API_ORIGIN: "http://localhost:8080",
}));

jest.mock("@/utils/useTrackScreen", () => ({
  useTrackScreen: jest.fn(),
}));

jest.mock("@/utils/adminGuard", () => ({
  shouldRedirectNonAdmin: jest.fn(() => false),
}));

jest.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  useRouter: jest.fn(() => mockRouter),
  useLocalSearchParams: jest.fn(() => (
    routeItem ? { item: JSON.stringify(routeItem) } : {}
  )),
  useFocusEffect: jest.fn(),
  useNavigation: jest.fn(() => mockNavigation),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

type Inst = TestInstance;

function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 42,
    catalog: "EDIT-WORKFLOW",
    description: "Original description",
    vendor: "ACME",
    orderPurchase: 0,
    orderQuantity: 0,
    totalOpOq: 0,
    binLocations: ["AISLE-01"],
    aiKeywords: ["relay"],
    barcodes: [],
    dimensions: null,
    imageUrl: null,
    imageUrl2: null,
    ...overrides,
  } as unknown as InventoryItem;
}

function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function instText(node: Inst | string): string {
  if (typeof node === "string") return node;
  return (node.children ?? [])
    .map((child) => instText(child as Inst | string))
    .join("");
}

function findTextInput(root: Inst, placeholder: string): Inst | null {
  return root.queryAll(
    (node: TestInstance) =>
      (node.type as string) === "rn-textinput" &&
      (node.props.placeholder === placeholder || node.props.testID === placeholder),
    { includeSelf: true },
  )[0] ?? null;
}

function findPressable(root: Inst, label: string): Inst | null {
  return root.queryAll(
    (node: TestInstance) =>
      (node.type as string) === "rn-pressable" &&
      instText(node).includes(label),
    { includeSelf: true },
  )[0] ?? null;
}

function findByA11yLabel(root: Inst, label: string): Inst | null {
  return root.queryAll(
    (node: TestInstance) => node.props.accessibilityLabel === label,
    { includeSelf: true },
  )[0] ?? null;
}

function hasText(root: Inst, value: string): boolean {
  return instText(root).includes(value);
}

type AppStateListener = (state: string) => void;
const appStateListeners = new Set<AppStateListener>();

function AppStateRenderHarness({ renderState }: {
  renderState: (state: string) => React.ReactElement;
}) {
  const [state, setState] = React.useState("active");
  React.useEffect(() => {
    const subscription = AppState.addEventListener("change", setState);
    return () => subscription.remove();
  }, []);
  return renderState(state);
}

function installAppStateHarness() {
  appStateListeners.clear();
  (AppState.addEventListener as unknown as jest.Mock).mockImplementation(
    (_event: string, listener: AppStateListener) => {
      appStateListeners.add(listener);
      return { remove: () => appStateListeners.delete(listener) };
    },
  );
}

function emitAppState(state: string) {
  for (const listener of [...appStateListeners]) listener(state);
}

async function renderScreen() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const EditItemScreen = require("@/app/edit-item").default as React.ComponentType;
  return render(<EditItemScreen />);
}

async function renderScreenWithAppState() {
  installAppStateHarness();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const EditItemScreen = require("@/app/edit-item").default as React.ComponentType;
  return render(
    <AppStateRenderHarness renderState={() => <EditItemScreen />} />,
  );
}

function makeCaches(item: InventoryItem) {
  inventoryCache = {
    items: [{ ...item }],
    total: 1,
  } as unknown as InventoryListResponse;
  searchCache = {
    results: [{ item: { ...item }, score: 1 }],
    sizeUnknownResults: [],
  } as unknown as SearchInventoryResponse;
}

// ─── Per-test setup ──────────────────────────────────────────────────────────

let activeTree: Awaited<ReturnType<typeof render>> | null = null;

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
  serverItem = makeItem();
  routeItem = { ...serverItem };
  failDescriptionSave = false;
  makeCaches(serverItem);

  mockUseApp.mockReturnValue({
    adminToken: "admin-test-token",
    isAdmin: true,
    isLoading: false,
  });

  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith(`/inventory/${serverItem.id}/description`) && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body)) as { description: string };
      if (failDescriptionSave) {
        return response({ error: "Description save unavailable" }, 503);
      }
      serverItem = { ...serverItem, description: body.description };
      return response({ id: serverItem.id, description: serverItem.description });
    }
    return response({});
  });

  mockSetQueriesData.mockReset();
  mockSetQueryData.mockClear();
  mockInvalidateAllCachesAfterSave.mockClear();
  mockInvalidateAllCachesAfterSave.mockResolvedValue(undefined);
  mockInvalidateListCache.mockClear();
  mockInvalidateListCache.mockResolvedValue(undefined);
  mockRouter.back.mockClear();
  mockRouter.replace.mockClear();
  mockUseCameraPermissions.mockReturnValue([{ granted: false }, jest.fn()]);
  mockBarcodeScanned.current = null;
  mockNavigation.addListener.mockClear();
  mockNavigation.dispatch.mockClear();
});

afterEach(async () => {
  if (activeTree) {
    await activeTree.unmount();
    activeTree = null;
  }
  jest.useRealTimers();
  jest.clearAllMocks();
});

// =============================================================================
// Full admin workflow
// =============================================================================

describe("EditItemScreen — administrator inventory edit workflow", () => {
  it("keeps saved OP/OQ values and selects them on focus with the numeric keypad", async () => {
    routeItem = makeItem({ orderPurchase: 12, orderQuantity: 34, totalOpOq: 46 });
    activeTree = await renderScreen();

    const inputs = activeTree.root!.queryAll(
      (node) =>
        (node.type as string) === "rn-textinput" &&
        node.props.placeholder === "0",
      { includeSelf: true },
    );
    expect(inputs).toHaveLength(2);
    expect(inputs.map((input) => input.props.value)).toEqual(["12", "34"]);
    for (const input of inputs) {
      expect(input.props.selectTextOnFocus).toBe(true);
      expect(input.props.keyboardType).toBe("number-pad");
    }
  });

  it("groups OP/OQ after blur and saves the ungrouped integer values", async () => {
    routeItem = makeItem({ orderPurchase: 1234, orderQuantity: 2345, totalOpOq: 3579 });
    serverItem = { ...routeItem };
    makeCaches(serverItem);
    activeTree = await renderScreen();

    const inputs = activeTree.root!.queryAll(
      (node) =>
        (node.type as string) === "rn-textinput" &&
        node.props.placeholder === "0",
      { includeSelf: true },
    );
    expect(inputs.map((input) => input.props.value)).toEqual(["1,234", "2,345"]);

    await fireEvent(inputs[0]!, "focus");
    expect(
      activeTree.root!.queryAll(
        (node) =>
          (node.type as string) === "rn-textinput" &&
          node.props.placeholder === "0",
        { includeSelf: true },
      )[0]!.props.value,
    ).toBe("1234");
    await fireEvent.changeText(inputs[0]!, "1,235");
    expect(
      activeTree.root!.queryAll(
        (node) =>
          (node.type as string) === "rn-textinput" &&
          node.props.placeholder === "0",
        { includeSelf: true },
      )[0]!.props.value,
    ).toBe("1235");
    await fireEvent(inputs[0]!, "blur");
    expect(
      activeTree.root!.queryAll(
        (node) =>
          (node.type as string) === "rn-textinput" &&
          node.props.placeholder === "0",
        { includeSelf: true },
      )[0]!.props.value,
    ).toBe("1,235");
    expect(findByA11yLabel(activeTree.root!, "Total OP/OQ 3,580")).not.toBeNull();

    const saveButton = findPressable(activeTree.root!, "Save Details");
    expect(saveButton).not.toBeNull();
    await fireEvent.press(saveButton!);

    const orderRequest = mockFetch.mock.calls.find(([url]) =>
      String(url).endsWith("/inventory/42/order"),
    );
    expect(orderRequest).toBeDefined();
    expect(JSON.parse(String((orderRequest![1] as RequestInit).body))).toEqual({
      orderPurchase: 1235,
      orderQuantity: 2345,
    });
  });

  it("shows a read-only live OP/OQ total", async () => {
    activeTree = await renderScreen();

    const total = findByA11yLabel(activeTree.root!, "Total OP/OQ 0");
    expect(total).not.toBeNull();
    expect(total!.props.editable).not.toBe(true);

    const opInput = findTextInput(activeTree.root!, "0");
    const oqInput = activeTree.root!.queryAll(
      (node) =>
        (node.type as string) === "rn-textinput" &&
        node.props.placeholder === "0",
      { includeSelf: true },
    )[1];
    expect(opInput).not.toBeNull();
    expect(oqInput).not.toBeNull();

    await act(async () => {
      fireEvent.changeText(opInput!, "7");
      fireEvent.changeText(oqInput!, "8");
    });

    expect(findByA11yLabel(activeTree.root!, "Total OP/OQ 15")).not.toBeNull();
    expect(hasText(activeTree.root!, "Total OP/OQ")).toBe(true);
  });

  it("loads, saves through the authenticated API, patches caches, and shows the persisted value after reload", async () => {
    activeTree = await renderScreen();

    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…");
    expect(descriptionInput).not.toBeNull();
    expect(descriptionInput!.props.value).toBe("Original description");

    await act(async () => {
      fireEvent.changeText(descriptionInput!, "Persisted workflow description");
    });
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("Persisted workflow description");

    const saveButton = findPressable(activeTree.root!, "Save Details");
    expect(saveButton).not.toBeNull();
    expect(saveButton!.props.disabled).toBe(false);
    expect(typeof saveButton!.props.onPress).toBe("function");
    await act(async () => {
      await (saveButton!.props.onPress as () => Promise<void>)();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:8080/api/inventory/42/description",
      expect.objectContaining({
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer admin-test-token",
        },
        body: JSON.stringify({ description: "Persisted workflow description" }),
      }),
    );
    expect(mockInvalidateAllCachesAfterSave).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: 42 }),
    );
    expect(mockSetQueriesData).toHaveBeenCalledTimes(2);
    expect(inventoryCache.items[0]!.description).toBe("Persisted workflow description");
    expect(searchCache.results[0]!.item.description).toBe("Persisted workflow description");
    expect(hasText(activeTree.root!, "✓ Saved")).toBe(true);

    // Remount from the record held by the fake server, rather than relying on
    // the prior component state, to prove a later item view sees persistence.
    await activeTree.unmount();
    activeTree = null;
    routeItem = { ...serverItem };
    activeTree = await renderScreen();

    const reloadedInput = findTextInput(activeTree.root!, "Brief description of the part…");
    expect(reloadedInput).not.toBeNull();
    expect(reloadedInput!.props.value).toBe("Persisted workflow description");
  });

  it("keeps the failed field available for retry and shows actionable feedback", async () => {
    failDescriptionSave = true;
    activeTree = await renderScreen();

    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…");
    expect(descriptionInput).not.toBeNull();
    await act(async () => {
      fireEvent.changeText(descriptionInput!, "This must not persist");
    });
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("This must not persist");

    await act(async () => {
      const saveButton = findPressable(activeTree!.root!, "Save Details");
      await (saveButton!.props.onPress as () => Promise<void>)();
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("This must not persist");
    expect(hasText(activeTree.root!, "Description failed")).toBe(true);
    expect(hasText(activeTree.root!, "✓ Saved")).toBe(false);
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(inventoryCache.items[0]!.description).toBe("Original description");
    expect(searchCache.results[0]!.item.description).toBe("Original description");
    expect(serverItem.description).toBe("Original description");
  });

  it("locks the submitted draft through a delayed success and scheduled exit", async () => {
    activeTree = await renderScreen();
    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    await fireEvent.changeText(descriptionInput, "Submitted description");

    const pendingResponse = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      const res = await pendingResponse.promise;
      const submitted = JSON.parse(String(init?.body)) as { description: string };
      serverItem = { ...serverItem, description: submitted.description };
      return res;
    });
    const saveButton = findPressable(activeTree.root!, "Save Details")!;
    let saving!: Promise<void>;
    await act(async () => {
      saving = (saveButton.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });

    const lockedInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    expect(lockedInput.props.editable).toBe(false);
    expect(saveButton.props.disabled).toBe(true);
    await fireEvent.changeText(lockedInput, "Late edit");
    await act(async () => {
      (lockedInput.props.onChangeText as (value: string) => void)("Late callback");
      await (saveButton.props.onPress as () => Promise<void>)();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("Submitted description");

    pendingResponse.resolve(response({ id: 42, description: "Submitted description" }));
    await act(async () => { await saving; });
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.editable).toBe(false);
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("Submitted description");
    expect(serverItem.description).toBe("Submitted description");

    await act(async () => { jest.advanceTimersByTime(500); });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("unlocks editing after a delayed rejection without losing the submitted draft", async () => {
    activeTree = await renderScreen();
    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    await fireEvent.changeText(descriptionInput, "Retryable description");

    const pendingResponse = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(() => pendingResponse.promise);
    const saveButton = findPressable(activeTree.root!, "Save Details")!;
    let saving!: Promise<void>;
    await act(async () => {
      saving = (saveButton.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.editable).toBe(false);

    pendingResponse.resolve(response({ error: "Description save unavailable" }, 503));
    await act(async () => { await saving; });
    const inputAfterFailure = findTextInput(activeTree.root!, "Brief description of the part…")!;
    expect(inputAfterFailure.props.editable).toBe(true);
    expect(inputAfterFailure.props.value).toBe("Retryable description");
    expect(serverItem.description).toBe("Original description");
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it.each([
    ["success", true],
    ["failure", false],
  ] as const)("keeps the Save Details draft consistent across background and resume (%s)", async (_label, succeeds) => {
    const blankDimensions = { length: null, width: null, height: null, diameter: null };
    serverItem = makeItem({ dimensions: blankDimensions });
    routeItem = { ...serverItem };
    makeCaches(serverItem);
    activeTree = await renderScreenWithAppState();
    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    await fireEvent.changeText(descriptionInput, "Submitted across app interruption");
    await fireEvent.changeText(findByA11yLabel(activeTree.root!, "Length")!, "12");

    const pendingDescription = deferred<ReturnType<typeof response>>();
    const pendingDimensions = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/inventory/${serverItem.id}/description`)) {
        const result = await pendingDescription.promise;
        if (result.ok) {
          const body = JSON.parse(String(init?.body)) as { description: string };
          serverItem = { ...serverItem, description: body.description };
        }
        return result;
      }
      if (url.endsWith(`/inventory/${serverItem.id}/dimensions`)) {
        const result = await pendingDimensions.promise;
        if (result.ok) {
          const dimensions = JSON.parse(String(init?.body)) as NonNullable<InventoryItem["dimensions"]>;
          serverItem = { ...serverItem, dimensions };
        }
        return result;
      }
      return response({});
    });

    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(activeTree!.root!, "Save Details")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.editable).toBe(false);
    expect(findByA11yLabel(activeTree.root!, "Length")!.props.editable).toBe(false);

    await act(async () => { emitAppState("background"); });
    await act(async () => { emitAppState("active"); });
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.editable).toBe(false);
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("Submitted across app interruption");
    expect(findByA11yLabel(activeTree.root!, "Length")!.props.value).toBe("12");
    expect(findByA11yLabel(activeTree.root!, "Save Details")!.props.disabled).toBe(true);

    pendingDescription.resolve(response({ id: serverItem.id, description: "Submitted across app interruption" }));
    pendingDimensions.resolve(succeeds
      ? response({ id: serverItem.id, dimensions: { length: 12, width: null, height: null, diameter: null } })
      : response({ error: "Dimensions save unavailable" }, 503));
    await act(async () => { await saving; });

    const settledInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    const settledLength = findByA11yLabel(activeTree.root!, "Length")!;
    expect(settledInput.props.value).toBe("Submitted across app interruption");
    expect(settledInput.props.editable).toBe(!succeeds);
    expect(settledLength.props.value).toBe("12");
    expect(settledLength.props.editable).toBe(!succeeds);
    expect(serverItem.description).toBe("Submitted across app interruption");
    expect(serverItem.dimensions).toEqual(succeeds
      ? { length: 12, width: null, height: null, diameter: null }
      : blankDimensions);
    if (succeeds) {
      expect(searchCache.results[0]!.item.description).toBe("Submitted across app interruption");
      expect(searchCache.results[0]!.item.dimensions).toEqual({ length: 12, width: null, height: null, diameter: null });
      expect(hasText(activeTree.root!, "✓ Saved")).toBe(true);
    } else {
      expect(hasText(activeTree.root!, "Dimensions save unavailable")).toBe(true);
      expect(searchCache.results[0]!.item.description).toBe("Submitted across app interruption");
      expect(searchCache.results[0]!.item.dimensions).toEqual(blankDimensions);
    }
  });

  it("reconciles Search after a pending save settles on an unmounted editor", async () => {
    activeTree = await renderScreen();
    await fireEvent.changeText(
      findTextInput(activeTree.root!, "Brief description of the part…")!,
      "Persisted while editor was recreated",
    );

    const pendingResponse = deferred<ReturnType<typeof response>>();
    const requestSignals: Array<AbortSignal | null> = [];
    mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      requestSignals.push(init?.signal ?? null);
      const result = await pendingResponse.promise;
      const body = JSON.parse(String(init?.body)) as { description: string };
      serverItem = { ...serverItem, description: body.description };
      return result;
    });
    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(activeTree!.root!, "Save Details")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });

    await activeTree.unmount();
    activeTree = null;
    expect(requestSignals.length).toBeGreaterThan(0);
    expect(requestSignals.every((signal) => signal?.aborted === false)).toBe(true);
    routeItem = { ...serverItem, description: "Original description" };
    activeTree = await renderScreen();
    await fireEvent.changeText(
      findTextInput(activeTree.root!, "Brief description of the part…")!,
      "Newer draft in recreated editor",
    );
    pendingResponse.resolve(response({
      id: serverItem.id,
      description: "Persisted while editor was recreated",
    }));
    await act(async () => { await saving; });

    expect(serverItem.description).toBe("Persisted while editor was recreated");
    expect(searchCache.results[0]!.item.description).toBe("Persisted while editor was recreated");
    expect(findTextInput(activeTree.root!, "Brief description of the part…")!.props.value)
      .toBe("Newer draft in recreated editor");
  });

  it("keeps a delayed partial save locked, preserves successful fields, and retries only the failed field", async () => {
    activeTree = await renderScreen();
    const tree = activeTree!;
    const descriptionInput = findTextInput(tree.root!, "Brief description of the part…")!;
    const lengthInput = findByA11yLabel(tree.root!, "Length")!;
    const initialDimensions = serverItem.dimensions;
    expect(lengthInput).not.toBeNull();

    await fireEvent.changeText(descriptionInput, "Submitted description");
    await fireEvent.changeText(lengthInput, "12.34");

    const pendingDescription = deferred<ReturnType<typeof response>>();
    const pendingDimensions = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/inventory/${serverItem.id}/description`)) {
        const result = await pendingDescription.promise;
        if (result.ok) {
          const body = JSON.parse(String(init?.body)) as { description: string };
          serverItem = { ...serverItem, description: body.description };
        }
        return result;
      }
      if (url.endsWith(`/inventory/${serverItem.id}/dimensions`)) {
        const result = await pendingDimensions.promise;
        if (result.ok) {
          const dimensions = JSON.parse(String(init?.body)) as NonNullable<InventoryItem["dimensions"]>;
          serverItem = { ...serverItem, dimensions };
        }
        return result;
      }
      return response({});
    });

    const saveButton = findPressable(tree.root!, "Save Details")!;
    let saving!: Promise<void>;
    await act(async () => {
      saving = (saveButton.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const lockedDescription = findTextInput(tree.root!, "Brief description of the part…")!;
    const lockedLength = findByA11yLabel(tree.root!, "Length")!;
    expect(lockedDescription.props.editable).toBe(false);
    expect(lockedLength.props.editable).toBe(false);

    await fireEvent.changeText(lockedDescription, "Late description");
    await fireEvent.changeText(lockedLength, "99");
    expect(findTextInput(tree.root!, "Brief description of the part…")!.props.value)
      .toBe("Submitted description");
    expect(findByA11yLabel(tree.root!, "Length")!.props.value).toBe("12.34");

    pendingDescription.resolve(response({ id: serverItem.id, description: "Submitted description" }));
    pendingDimensions.resolve(response({ error: "Dimensions save unavailable" }, 503));
    await act(async () => { await saving; });

    const afterPartialDescription = findTextInput(tree.root!, "Brief description of the part…")!;
    const afterPartialLength = findByA11yLabel(tree.root!, "Length")!;
    expect(afterPartialDescription.props.editable).toBe(true);
    expect(afterPartialDescription.props.value).toBe("Submitted description");
    expect(afterPartialLength.props.editable).toBe(true);
    expect(afterPartialLength.props.value).toBe("12.34");
    expect(hasText(tree.root!, "Dimensions failed")).toBe(true);
    expect(serverItem.description).toBe("Submitted description");
    expect(serverItem.dimensions).toEqual(initialDimensions);
    expect(inventoryCache.items[0]!.description).toBe("Submitted description");
    expect(inventoryCache.items[0]!.dimensions).toEqual(initialDimensions);
    expect(searchCache.results[0]!.item.description).toBe("Submitted description");
    expect(searchCache.results[0]!.item.dimensions).toEqual(initialDimensions);
    expect(mockRouter.back).not.toHaveBeenCalled();

    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/inventory/${serverItem.id}/description`)) {
        const body = JSON.parse(String(init?.body)) as { description: string };
        serverItem = { ...serverItem, description: body.description };
        return response({ id: serverItem.id, description: body.description });
      }
      if (url.endsWith(`/inventory/${serverItem.id}/dimensions`)) {
        const dimensions = JSON.parse(String(init?.body)) as NonNullable<InventoryItem["dimensions"]>;
        serverItem = { ...serverItem, dimensions };
        return response({ id: serverItem.id, dimensions });
      }
      return response({});
    });
    await act(async () => {
      await (findPressable(tree.root!, "Save Details")!.props.onPress as () => Promise<void>)();
    });

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:8080/api/inventory/42/description",
      "http://localhost:8080/api/inventory/42/dimensions",
      "http://localhost:8080/api/inventory/42/dimensions",
    ]);
    expect(serverItem.dimensions).toEqual({ length: 12.3, width: null, height: null, diameter: null });
    expect(inventoryCache.items[0]!.dimensions)
      .toEqual({ length: 12.3, width: null, height: null, diameter: null });
    expect(searchCache.results[0]!.item.dimensions)
      .toEqual({ length: 12.3, width: null, height: null, diameter: null });
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it("keeps the saved draft editable and retryable after a cache refresh warning", async () => {
    activeTree = await renderScreen();
    const tree = activeTree!;
    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    await fireEvent.changeText(descriptionInput, "Saved despite refresh warning");
    mockInvalidateAllCachesAfterSave.mockResolvedValue(undefined);
    mockSetQueriesData.mockImplementation(() => {
      throw new Error("cache refresh unavailable");
    });

    await act(async () => {
      await (findPressable(tree.root!, "Save Details")!.props.onPress as () => Promise<void>)();
    });
    const afterWarning = findTextInput(activeTree.root!, "Brief description of the part…")!;
    expect(afterWarning.props.editable).toBe(true);
    expect(afterWarning.props.value).toBe("Saved despite refresh warning");
    expect(mockInvalidateAllCachesAfterSave).toHaveBeenCalled();
    expect(mockSetQueriesData).toHaveBeenCalled();
    expect(hasText(activeTree.root!, "Saved, but refresh failed. Search may be stale.")).toBe(true);
    expect(mockRouter.back).not.toHaveBeenCalled();

    await fireEvent.changeText(afterWarning, "Retry after warning");
    mockSetQueriesData.mockReset();
    await act(async () => {
      await (findPressable(tree.root!, "Save Details")!.props.onPress as () => Promise<void>)();
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(serverItem.description).toBe("Retry after warning");
  });

  it("preserves a newer Size draft across a delayed save and keeps Save Details separate", async () => {
    activeTree = await renderScreen();
    const tree = activeTree!;
    const sizeInput = findTextInput(tree.root!, 'e.g. 1/2"')!;
    await fireEvent.changeText(sizeInput, "Submitted size");

    const pendingResponse = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(() => pendingResponse.promise);
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: false });

    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(tree.root!, "Save")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(JSON.parse(String(mockFetch.mock.calls[0]![1]?.body))).toEqual({ size: "Submitted size" });
    expect(findTextInput(tree.root!, 'e.g. 1/2"')!.props.editable).toBe(true);

    await fireEvent.changeText(findTextInput(tree.root!, 'e.g. 1/2"')!, "Newer size draft");
    const saveDetails = findPressable(tree.root!, "Save Details")!;
    await act(async () => {
      await (saveDetails.props.onPress as () => Promise<void>)();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    pendingResponse.resolve(response({ id: 42, size: "Submitted size" }));
    await act(async () => { await saving; });
    expect(findTextInput(tree.root!, 'e.g. 1/2"')!.props.value).toBe("Newer size draft");
    expect(findTextInput(tree.root!, 'e.g. 1/2"')!.props.editable).toBe(true);
    expect(findPressable(tree.root!, "Save")!.props.disabled).toBe(false);
    expect(hasText(tree.root!, "Saved, but refresh failed. Search may be stale.")).toBe(true);

    mockFetch.mockResolvedValue(response({ id: 42, size: "Newer size draft" }));
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true });
    await act(async () => {
      await (findPressable(tree.root!, "Save")!.props.onPress as () => Promise<void>)();
    });
    expect(JSON.parse(String(mockFetch.mock.calls[1]![1]?.body))).toEqual({ size: "Newer size draft" });
  });

  it.each([
    { firstResolvedField: "size" as const },
    { firstResolvedField: "expandedDescription" as const },
  ])(
    "preserves simultaneous Size and Expanded Description saves when $firstResolvedField resolves first",
    async ({ firstResolvedField }) => {
      routeItem = makeItem({ size: "Original size", expandedDescription: "Original expanded text" });
      serverItem = { ...routeItem };
      makeCaches(serverItem);
      activeTree = await renderScreen();
      const tree = activeTree!;

      await fireEvent.changeText(findTextInput(tree.root!, 'e.g. 1/2"')!, "Committed size");
      await fireEvent.changeText(
        findTextInput(tree.root!, "No expanded description yet…")!,
        "Committed expanded text",
      );

      const sizeResponse = deferred<ReturnType<typeof response>>();
      const expandedDescriptionResponse = deferred<ReturnType<typeof response>>();
      mockFetch.mockImplementation((url: string) => {
        if (url.endsWith("/size")) return sizeResponse.promise;
        if (url.endsWith("/expanded-description")) return expandedDescriptionResponse.promise;
        throw new Error(`Unexpected save endpoint: ${url}`);
      });
      mockInvalidateAllCachesAfterSave.mockResolvedValue(undefined);

      let savingSize!: Promise<void>;
      let savingExpandedDescription!: Promise<void>;
      await act(async () => {
        savingSize = (findPressable(tree.root!, "Save")!.props.onPress as () => Promise<void>)();
        savingExpandedDescription = (
          findPressable(tree.root!, "Save Expanded Description")!.props.onPress as () => Promise<void>
        )();
        await Promise.resolve();
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(JSON.parse(String(mockFetch.mock.calls[0]![1]?.body))).toEqual({ size: "Committed size" });
      expect(JSON.parse(String(mockFetch.mock.calls[1]![1]?.body))).toEqual({
        expandedDescription: "Committed expanded text",
      });

      if (firstResolvedField === "size") {
        sizeResponse.resolve(response({ id: 42, size: "Committed size" }));
        await act(async () => { await savingSize; });
        expandedDescriptionResponse.resolve(response({
          id: 42,
          expandedDescription: "Committed expanded text",
        }));
        await act(async () => { await savingExpandedDescription; });
      } else {
        expandedDescriptionResponse.resolve(response({
          id: 42,
          expandedDescription: "Committed expanded text",
        }));
        await act(async () => { await savingExpandedDescription; });
        sizeResponse.resolve(response({ id: 42, size: "Committed size" }));
        await act(async () => { await savingSize; });
      }

      const requestUrls = mockFetch.mock.calls.map(([url]) => String(url));
      expect(requestUrls).toEqual(expect.arrayContaining([
        expect.stringMatching(/\/inventory\/42\/size$/),
        expect.stringMatching(/\/inventory\/42\/expanded-description$/),
      ]));
      expect(requestUrls).toHaveLength(2);
      expect(requestUrls.some((url) => url.endsWith("/description"))).toBe(false);

      expect(inventoryCache.items[0]).toEqual(expect.objectContaining({
        size: "Committed size",
        expandedDescription: "Committed expanded text",
      }));
      expect(searchCache.results[0]!.item).toEqual(expect.objectContaining({
        size: "Committed size",
        expandedDescription: "Committed expanded text",
      }));
      const reconciledItem = (mockInvalidateAllCachesAfterSave.mock.calls.at(-1)![0] as {
        updatedItem: InventoryItem;
      }).updatedItem;
      expect(reconciledItem).toEqual(expect.objectContaining({
        size: "Committed size",
        expandedDescription: "Committed expanded text",
      }));
    },
  );

  it("shows separately saved Size and Expanded Description after reopening refreshed inventory data", async () => {
    serverItem = makeItem({
      size: "Original size",
      expandedDescription: "Original expanded text",
    });
    routeItem = { ...serverItem };
    makeCaches(serverItem);
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/size")) {
        const { size } = JSON.parse(String(init?.body)) as {
          size: Exclude<InventoryItem["size"], undefined>;
        };
        serverItem = { ...serverItem, size };
        return response({ id: serverItem.id, size: serverItem.size });
      }
      if (url.endsWith("/expanded-description")) {
        const { expandedDescription } = JSON.parse(String(init?.body)) as {
          expandedDescription: Exclude<InventoryItem["expandedDescription"], undefined>;
        };
        serverItem = { ...serverItem, expandedDescription };
        return response({ id: serverItem.id, expandedDescription: serverItem.expandedDescription });
      }
      throw new Error(`Unexpected save endpoint: ${url}`);
    });

    activeTree = await renderScreen();
    await fireEvent.changeText(findTextInput(activeTree.root!, 'e.g. 1/2"')!, "Saved size");
    await fireEvent.changeText(
      findTextInput(activeTree.root!, "No expanded description yet…")!,
      "Saved expanded text",
    );

    await act(async () => {
      await (findPressable(activeTree!.root!, "Save")!.props.onPress as () => Promise<void>)();
    });
    await act(async () => {
      await (
        findPressable(activeTree!.root!, "Save Expanded Description")!.props.onPress as () => Promise<void>
      )();
    });

    expect(mockFetch.mock.calls.map(([url]) => String(url))).toEqual([
      "http://localhost:8080/api/inventory/42/size",
      "http://localhost:8080/api/inventory/42/expanded-description",
    ]);
    expect(mockFetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { size: "Saved size" },
      { expandedDescription: "Saved expanded text" },
    ]);
    expect(serverItem).toEqual(expect.objectContaining({
      size: "Saved size",
      expandedDescription: "Saved expanded text",
    }));

    // Simulate a fresh inventory result, then unmount so the editor's local draft
    // cannot satisfy the reopened-value assertions.
    makeCaches(serverItem);
    expect(inventoryCache.items[0]).toEqual(expect.objectContaining({
      size: "Saved size",
      expandedDescription: "Saved expanded text",
    }));
    routeItem = { ...inventoryCache.items[0]! };
    await activeTree.unmount();
    activeTree = await renderScreen();

    expect(findTextInput(activeTree.root!, 'e.g. 1/2"')!.props.value).toBe("Saved size");
    expect(findTextInput(activeTree.root!, "No expanded description yet…")!.props.value)
      .toBe("Saved expanded text");
  });

  it("preserves an expanded-description edit made during its delayed save", async () => {
    activeTree = await renderScreen();
    const tree = activeTree!;
    const expandedInput = findTextInput(tree.root!, "No expanded description yet…")!;
    await fireEvent.changeText(expandedInput, "Submitted expanded text");

    const pendingResponse = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(() => pendingResponse.promise);
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true });

    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(tree.root!, "Save Expanded Description")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(JSON.parse(String(mockFetch.mock.calls[0]![1]?.body))).toEqual({
      expandedDescription: "Submitted expanded text",
    });

    await fireEvent.changeText(
      findTextInput(tree.root!, "No expanded description yet…")!,
      "Newer expanded draft",
    );
    const saveDetails = findPressable(tree.root!, "Save Details")!;
    await act(async () => {
      await (saveDetails.props.onPress as () => Promise<void>)();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    pendingResponse.resolve(response({ id: 42, expandedDescription: "Submitted expanded text" }));
    await act(async () => { await saving; });
    expect(findTextInput(tree.root!, "No expanded description yet…")!.props.value)
      .toBe("Newer expanded draft");
    expect(findPressable(tree.root!, "Save Expanded Description")!.props.disabled).toBe(false);
  });

  it("keeps a newer expanded-description draft after a delayed clear failure", async () => {
    routeItem = makeItem({ expandedDescription: "Existing expanded text" });
    serverItem = { ...routeItem };
    activeTree = await renderScreen();
    const tree = activeTree!;
    const pendingResponse = deferred<ReturnType<typeof response>>();
    mockFetch
      .mockImplementationOnce(() => pendingResponse.promise)
      .mockResolvedValueOnce(response({ id: 42, expandedDescription: "Newer expanded draft" }));

    let clearing!: Promise<void>;
    await act(async () => {
      clearing = (findByA11yLabel(tree.root!, "Clear expanded description")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    await fireEvent.changeText(
      findTextInput(tree.root!, "No expanded description yet…")!,
      "Newer expanded draft",
    );
    pendingResponse.resolve(response({ error: "Clear unavailable" }, 503));
    await act(async () => { await clearing; });

    expect(findTextInput(tree.root!, "No expanded description yet…")!.props.value)
      .toBe("Newer expanded draft");
    const retry = findByA11yLabel(tree.root!, "Retry saving expanded description")!;
    await act(async () => {
      await (retry.props.onPress as () => Promise<void>)();
    });
    expect(JSON.parse(String(mockFetch.mock.calls[1]![1]?.body))).toEqual({
      expandedDescription: "Newer expanded draft",
    });
  });

  it("ignores a scanner result delivered after Save Details starts", async () => {
    mockUseCameraPermissions.mockReturnValue([{ granted: true }, jest.fn()]);
    activeTree = await renderScreen();
    const tree = activeTree!;
    await fireEvent.press(findByA11yLabel(tree.root!, "Scan barcode with camera")!);
    expect(mockBarcodeScanned.current).toEqual(expect.any(Function));

    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…")!;
    await fireEvent.changeText(descriptionInput, "Submitted description");
    const pendingResponse = deferred<ReturnType<typeof response>>();
    mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      const res = await pendingResponse.promise;
      serverItem = { ...serverItem, description: (JSON.parse(String(init?.body)) as { description: string }).description };
      return res;
    });
    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(tree.root!, "Save Details")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    await act(async () => { mockBarcodeScanned.current?.({ data: "late-scanned-barcode" }); });
    expect(hasText(activeTree.root!, "late-scanned-barcode")).toBe(false);

    pendingResponse.resolve(response({ id: 42, description: "Submitted description" }));
    await act(async () => { await saving; });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(serverItem.barcodes ?? []).toEqual([]);
    expect(hasText(activeTree.root!, "late-scanned-barcode")).toBe(false);
  });
});

// =============================================================================
// Protected paths
// =============================================================================

describe("EditItemScreen — protected inventory mutations", () => {
  it("does not expose delete and does not invoke a protected save for a non-admin", async () => {
    mockUseApp.mockReturnValue({
      adminToken: null,
      isAdmin: false,
      isLoading: false,
    });
    activeTree = await renderScreen();

    expect(findByA11yLabel(activeTree.root!, "Delete this part")).toBeNull();

    const descriptionInput = findTextInput(activeTree.root!, "Brief description of the part…");
    await act(async () => {
      fireEvent.changeText(descriptionInput!, "Unauthorized change");
    });
    await act(async () => {
      fireEvent.press(findPressable(activeTree!.root!, "Save Details")!);
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(hasText(activeTree.root!, "Admin session expired")).toBe(true);
  });

  it("does not expose or invoke delete when the route contains no item", async () => {
    routeItem = null;
    activeTree = await renderScreen();

    expect(hasText(activeTree.root!, "Item not found.")).toBe(true);
    expect(findByA11yLabel(activeTree.root!, "Delete this part")).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});