/**
 * Verifies the snapshot/rollback behaviour added to PartDetailsEditor.handleSave:
 *
 *   A. On mutation failure, queryClient.invalidateQueries is called for both
 *      the `inventory` and `searchInventory` query keys so any partial optimistic
 *      cache patches left by individual mutations are overwritten with fresh
 *      server data (the onError rollback + onSettled safety-net).
 *
 *   B. On mutation success, queryClient.invalidateQueries is still called for
 *      both keys (onSettled safety-net always fires).
 *
 *   C. The onMutate snapshot is taken — getQueriesData is called once for
 *      `inventory` and once for `searchInventory` before the ops run.
 */

// Required for act() to work correctly in the node test environment.
// @ts-ignore — global augmentation for test environment only
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { render, act, fireEvent } from "@testing-library/react-native";
import { AppState } from "react-native";
import type { TestInstance } from "test-renderer";
import { Alert } from "react-native";
import { PartDetailsEditor } from "@/components/PartDetailsEditor";
import type { InventoryItem } from "@workspace/api-client-react";

const mockPhotoCallbacks: Partial<Record<1 | 2 | 3 | 4 | 5, (uri: string | null) => void>> = {};
const mockMeasureConfirm: {
  current: ((dims: { length: number | null; width: number | null; height: number | null; diameter: number | null }) => unknown) | null;
} = { current: null };

// ─── Stable spies exposed to tests ───────────────────────────────────────────

const mockInvalidateQueries   = jest.fn().mockResolvedValue(undefined);
const mockInvalidateAllCachesAfterSave = jest.fn().mockResolvedValue(undefined);
const mockGetQueriesData      = jest.fn().mockReturnValue([]);
const mockSetQueryData        = jest.fn();
const mockSetQueriesData      = jest.fn();
const mockInvalidateListCache = jest.fn().mockResolvedValue(undefined);

// Mutable reference – tests can swap mutateAsync to reject for failure cases.
const mockBinsMutateAsync     = jest.fn().mockResolvedValue(undefined);

// ─── Module mocks ─────────────────────────────────────────────────────────────

jest.mock("@/components/PartPhotoPicker", () => ({
  PartPhotoPicker: ({ slot, onChange }: { slot: 1 | 2 | 3 | 4 | 5; onChange: (uri: string | null) => void }) => {
    mockPhotoCallbacks[slot] = onChange;
    return null;
  },
}));

jest.mock("expo-file-system/legacy", () => ({
  readAsStringAsync: jest.fn().mockResolvedValue("photo-base64"),
}));

jest.mock("react-native", () => {
  const R = require("react") as typeof React;
  return require("./helpers/mapMocks").createReactNativeMock({
    Modal: (props: Record<string, unknown>) =>
      R.createElement("rn-modal", props, props.children as React.ReactNode),
  });
});

let capturedConfirmDialogProps: {
  visible: boolean;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
} = {
  visible: false,
  confirmLabel: "",
  cancelLabel: "",
  onConfirm: jest.fn(),
  onCancel: jest.fn(),
};
let capturedInfoDialogProps: {
  visible: boolean;
  title: string;
  message: string;
  dismissLabel: string;
  onDismiss: () => void;
} = {
  visible: false,
  title: "",
  message: "",
  dismissLabel: "",
  onDismiss: jest.fn(),
};

jest.mock("@/components/ConfirmDialog", () => {
  return {
    ConfirmDialog: (props: typeof capturedConfirmDialogProps) => {
      capturedConfirmDialogProps = props;
      return null;
    },
    InfoDialog: (props: typeof capturedInfoDialogProps) => {
      capturedInfoDialogProps = props;
      return null;
    },
  };
});

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  useUpdateItemBins:        jest.fn(() => ({ mutateAsync: (...a: unknown[]) => mockBinsMutateAsync(...a) })),
  useUpdateItemKeywords:    jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
  getListInventoryQueryKey: jest.fn(() => ["inventory"]),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(() => ({
    getQueriesData: (...a: unknown[]) => mockGetQueriesData(...a),
    setQueryData:   (...a: unknown[]) => mockSetQueryData(...a),
    setQueriesData: (...a: unknown[]) => mockSetQueriesData(...a),
    invalidateQueries: (...a: unknown[]) => mockInvalidateQueries(...a),
  })),
}));

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

jest.mock("@/components/DismissKeyboard", () => ({
  DismissKeyboard: ({ children }: { children: React.ReactNode }) =>
    children as React.ReactElement,
}));

jest.mock("@/components/MeasurePartScreen", () => ({
  MeasurePartScreen: (props: {
    onConfirm: (dims: { length: number | null; width: number | null; height: number | null; diameter: number | null }) => unknown;
  }) => {
    mockMeasureConfirm.current = props.onConfirm;
    return null;
  },
}));

jest.mock("@/utils/editItemCache", () => {
  const actual = jest.requireActual("../utils/editItemCache") as typeof import("../utils/editItemCache");
  return {
    ...actual,
    invalidateAllCachesAfterSave: async (...args: Parameters<typeof actual.invalidateAllCachesAfterSave>) => {
      const mockedResult = await mockInvalidateAllCachesAfterSave(...args);
      if (mockedResult !== undefined) return mockedResult;
      return actual.invalidateAllCachesAfterSave(...args);
    },
    invalidateListCache: (...args: unknown[]) => mockInvalidateListCache(...args),
  };
});

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

jest.mock("@/utils/apiBase", () => ({
  API_BASE:   "http://localhost:8080/api",
  API_ORIGIN: "http://localhost:8080",
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

type Inst = TestInstance;

function instText(node: Inst | string): string {
  if (typeof node === "string") return node;
  return (node.children ?? []).map((c: Inst | string) => instText(c as Inst | string)).join("");
}

function findPressable(root: Inst, label: string): Inst | null {
  return (
    root
      .queryAll((n: TestInstance) => (n.type as string) === "rn-pressable", { includeSelf: true })
      .find((n: Inst) => instText(n).includes(label)) ?? null
  );
}

function findPressableByA11yLabel(root: Inst, label: string): Inst | null {
  return (
    root
      .queryAll((n: TestInstance) => (n.type as string) === "rn-pressable", { includeSelf: true })
      .find((n: Inst) => n.props.accessibilityLabel === label) ?? null
  );
}

function findInputByA11yLabel(root: Inst, label: string): Inst | null {
  return root.queryAll(
    (n: TestInstance) =>
      typeof n.props.onChangeText === "function" &&
      n.props.accessibilityLabel === label,
    { includeSelf: true },
  )[0] ?? null;
}

function findMainModal(root: Inst): Inst {
  const modal = root.queryAll(
    (n: TestInstance) => typeof n.props.onRequestClose === "function",
    { includeSelf: true },
  )[0];
  if (!modal) throw new Error("Expected the editor modal");
  return modal;
}

async function renderEditor(ui: React.ReactElement) {
  const result = await render(ui);
  return result;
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

async function renderEditorWithAppState(renderState: (state: string) => React.ReactElement) {
  installAppStateHarness();
  return render(<AppStateRenderHarness renderState={renderState} />);
}

function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 42,
    catalog: "PART-X",
    description: "Original description",
    vendor: "ACME",
    orderPurchase: 0,
    orderQuantity: 0,
    binLocations: ["AISLE-01"],
    aiKeywords: [],
    imageUrl: null,
    ...overrides,
  } as unknown as InventoryItem;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

// ─── Per-test teardown ────────────────────────────────────────────────────────

let activeTree: Awaited<ReturnType<typeof render>> | null = null;

afterEach(async () => {
  if (activeTree) {
    await activeTree.unmount();
    activeTree = null;
  }
  jest.clearAllMocks();
  jest.useRealTimers();
  mockSetQueriesData.mockReset();
  mockMeasureConfirm.current = null;
  for (const slot of [1, 2, 3, 4, 5] as const) delete mockPhotoCallbacks[slot];
  // Restore defaults after clearAllMocks wipes them.
  mockInvalidateQueries.mockResolvedValue(undefined);
  mockInvalidateAllCachesAfterSave.mockResolvedValue(undefined);
  mockGetQueriesData.mockReturnValue([]);
  mockBinsMutateAsync.mockResolvedValue(undefined);
  mockInvalidateListCache.mockResolvedValue(undefined);
  capturedConfirmDialogProps = {
    visible: false,
    confirmLabel: "",
    cancelLabel: "",
    onConfirm: jest.fn(),
    onCancel: jest.fn(),
  };
  capturedInfoDialogProps = {
    visible: false,
    title: "",
    message: "",
    dismissLabel: "",
    onDismiss: jest.fn(),
  };
});

// Helper: make Alert.alert immediately call the destructive "Remove" callback.
function autoConfirmAlert() {
  (Alert.alert as jest.Mock).mockImplementation(
    (
      _title: string,
      _msg: string,
      buttons?: Array<{ style?: string; onPress?: () => void }>,
    ) => {
      const destructive = buttons?.find(b => b.style === "destructive");
      destructive?.onPress?.();
    },
  );
}

// =============================================================================
// A. Mutation failure → invalidateQueries called for both keys (rollback)
// =============================================================================

describe("PartDetailsEditor – handleSave rollback on mutation failure", () => {
  it("calls invalidateQueries for inventory and searchInventory when the bins mutation rejects", async () => {
    mockBinsMutateAsync.mockRejectedValue(new Error("network error"));
    autoConfirmAlert();

    const item = makeItem({ binLocations: ["AISLE-01"] });
    const result = await renderEditor(
      <PartDetailsEditor
        item={item}
        adminToken="test-token"
        onClose={jest.fn()}
      />
    );
    activeTree = result;

    // Remove the existing bin via Alert auto-confirm so bins state ≠ item.binLocations.
    const removeBinBtn = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    expect(removeBinBtn).not.toBeNull();
    await act(async () => { fireEvent.press(removeBinBtn!); });

    // Now bins state is [] but item.binLocations is ["AISLE-01"] → hasChanges = true.
    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();

    await act(async () => { fireEvent.press(saveBtn!); });

    // onSettled must fire even on failure — both query keys must be invalidated.
    const invalidateCalls = mockInvalidateQueries.mock.calls.map(
      ([arg]: [{ queryKey: unknown[] }]) => arg.queryKey,
    );
    expect(invalidateCalls).toContainEqual(["searchInventory"]);

    // invalidateListCache is the invalidation path for the inventory key.
    expect(mockInvalidateListCache).toHaveBeenCalledTimes(1);
  });

  it("restores cache snapshots (setQueryData) for both keys on failure", async () => {
    mockBinsMutateAsync.mockRejectedValue(new Error("network error"));
    // Return non-empty snapshots so we can assert they are restored.
    const fakeInvSnapshot: Array<[unknown[], unknown]> = [
      [["inventory", { page: 1 }], { items: [{ id: 42, description: "Old" }] }],
    ];
    const fakeSearchSnapshot: Array<[unknown[], unknown]> = [
      [["searchInventory", "widget"], { results: [], sizeUnknownResults: [] }],
    ];
    mockGetQueriesData
      .mockReturnValueOnce(fakeInvSnapshot)   // inventory snapshot
      .mockReturnValueOnce(fakeSearchSnapshot); // searchInventory snapshot
    autoConfirmAlert();

    const item = makeItem({ binLocations: ["AISLE-01"] });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />
    );
    activeTree = result;

    const removeBinBtn = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    await act(async () => { fireEvent.press(removeBinBtn!); });

    const saveBtn = findPressable(result.root!, "Save Details");
    await act(async () => { fireEvent.press(saveBtn!); });

    // setQueryData must have been called to restore each snapshot entry.
    const setQueryDataCalls = mockSetQueryData.mock.calls as Array<[unknown, unknown]>;
    const restoredKeys = setQueryDataCalls.map(([key]) => key);
    expect(restoredKeys).toContainEqual(["inventory", { page: 1 }]);
    expect(restoredKeys).toContainEqual(["searchInventory", "widget"]);
  });

  it("takes a cache snapshot BEFORE invoking mutateAsync (preserves true pre-mutation state)", async () => {
    // Track the global call order across both mocks.
    const callLog: Array<"getQueriesData" | "mutateAsync"> = [];
    mockGetQueriesData.mockImplementation(() => {
      callLog.push("getQueriesData");
      return [];
    });
    mockBinsMutateAsync.mockImplementation(async () => {
      callLog.push("mutateAsync");
      throw new Error("fail");
    });
    autoConfirmAlert();

    const item = makeItem({ binLocations: ["AISLE-01"] });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />
    );
    activeTree = result;

    const removeBinBtn = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    await act(async () => { fireEvent.press(removeBinBtn!); });

    const saveBtn = findPressable(result.root!, "Save Details");
    await act(async () => { fireEvent.press(saveBtn!); });

    // getQueriesData must have been called for inventory and searchInventory.
    expect(callLog.filter(e => e === "getQueriesData").length).toBeGreaterThanOrEqual(2);
    expect(callLog).toContain("mutateAsync");

    // All getQueriesData calls must appear BEFORE mutateAsync in the call log.
    const firstMutateIdx = callLog.indexOf("mutateAsync");
    const lastSnapshotIdx = callLog.lastIndexOf("getQueriesData");
    expect(lastSnapshotIdx).toBeLessThan(firstMutateIdx);
  });
});

describe("PartDetailsEditor – dimension validation", () => {
  it("keeps malformed dimension text visible and blocks the save", async () => {
    global.fetch = jest.fn() as jest.Mock;
    const item = makeItem({
      dimensions: { length: null, width: null, height: null, diameter: null },
    });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;

    await act(async () => {
      fireEvent.changeText(findInputByA11yLabel(result.root!, "Length")!, "1..2");
    });
    await act(async () => {
      fireEvent.press(findPressable(result.root!, "Save Details")!);
    });

    expect(findInputByA11yLabel(result.root!, "Length")?.props.value).toBe("1..2");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(instText(result.root!)).toContain("Enter a non-negative number up to 100,000");
  });

  it("saves a blank dimension as null when clearing an existing value", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        dimensions: { length: null, width: 6, height: null, diameter: null },
      }),
    } as unknown as Response) as jest.Mock;
    const item = makeItem({
      dimensions: { length: 5, width: 6, height: null, diameter: null },
    });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;

    await act(async () => {
      fireEvent.changeText(findInputByA11yLabel(result.root!, "Length")!, "");
    });
    await act(async () => {
      fireEvent.press(findPressable(result.root!, "Save Details")!);
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0]![1].body)).toEqual({
      length: null,
      width: 6,
      height: null,
      diameter: null,
    });
  });

  it("rounds valid decimal input to one decimal place before saving", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    } as unknown as Response) as jest.Mock;
    const item = makeItem({
      dimensions: { length: null, width: null, height: null, diameter: null },
    });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;

    await act(async () => {
      fireEvent.changeText(findInputByA11yLabel(result.root!, "Length")!, "12.34");
    });
    await act(async () => {
      fireEvent.press(findPressable(result.root!, "Save Details")!);
    });

    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0]![1].body)).toEqual({
      length: 12.3,
      width: null,
      height: null,
      diameter: null,
    });
  });
});

describe("PartDetailsEditor – independent expanded-description save", () => {
  it("reconciles the latest item when Expanded Description finishes before Dimensions", async () => {
    const pendingDimensions = deferred<Response>();
    const pendingExpandedDescription = deferred<Response>();
    const fetchSpy = jest.fn((url: string) => {
      if (url.endsWith("/dimensions")) return pendingDimensions.promise;
      if (url.endsWith("/expanded-description")) return pendingExpandedDescription.promise;
      throw new Error(`Unexpected save endpoint: ${url}`);
    });
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true, failures: [] });
    const onItemSaved = jest.fn();
    const result = await renderEditor(
      <PartDetailsEditor
        item={makeItem({ expandedDescription: "Old expanded text" })}
        adminToken="test-token"
        onClose={jest.fn()}
        onItemSaved={onItemSaved}
      />,
    );
    activeTree = result;

    await fireEvent.changeText(
      result.root!.queryAll(
        (node: TestInstance) => node.props?.placeholder === "No expanded description yet…",
        { includeSelf: true },
      )[0]!,
      "Committed expanded text",
    );

    let savingDimensions!: Promise<void>;
    let savingExpandedDescription!: Promise<void>;
    await act(async () => {
      savingDimensions = mockMeasureConfirm.current?.({
        length: 5,
        width: 4,
        height: 3,
        diameter: null,
      }) as Promise<void>;
      savingExpandedDescription = (
        findPressable(result.root!, "Save Expanded Description")!.props.onPress as () => Promise<void>
      )();
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    pendingExpandedDescription.resolve({
      ok: true,
      status: 200,
      json: async () => ({ expandedDescription: "Committed expanded text" }),
    } as Response);
    await act(async () => { await savingExpandedDescription; });
    pendingDimensions.resolve({
      ok: true,
      status: 200,
      json: async () => ({}),
    } as Response);
    await act(async () => { await savingDimensions; });

    const expected = {
      dimensions: { length: 5, width: 4, height: 3, diameter: null },
      expandedDescription: "Committed expanded text",
    };
    expect(onItemSaved).toHaveBeenLastCalledWith(expect.objectContaining(expected));
    const reconciledItem = (mockInvalidateAllCachesAfterSave.mock.calls.at(-1)![0] as {
      updatedItem: InventoryItem;
    }).updatedItem;
    expect(reconciledItem).toEqual(expect.objectContaining(expected));
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual(expect.arrayContaining([
      expect.stringMatching(/\/inventory\/42\/dimensions$/),
      expect.stringMatching(/\/inventory\/42\/expanded-description$/),
    ]));
  });

  it("preserves a newer draft across delayed success and keeps Save Details separate", async () => {
    const pendingResponse = deferred<Response>();
    const fetchSpy = jest.fn((url: string, _init?: RequestInit) => {
      if (url.endsWith("/expanded-description")) return pendingResponse.promise;
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
    });
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true });
    const onItemSaved = jest.fn();
    const result = await renderEditor(
      <PartDetailsEditor
        item={makeItem({ expandedDescription: "Old expanded text" })}
        adminToken="test-token"
        onClose={jest.fn()}
        onItemSaved={onItemSaved}
      />,
    );
    activeTree = result;

    const expandedInput = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "No expanded description yet…",
      { includeSelf: true },
    )[0]!;
    await fireEvent.changeText(expandedInput, "Submitted expanded text");

    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(result.root!, "Save Expanded Description")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[0]![1]?.body))).toEqual({
      expandedDescription: "Submitted expanded text",
    });

    await fireEvent.changeText(
      result.root!.queryAll(
        (node: TestInstance) => node.props?.placeholder === "No expanded description yet…",
        { includeSelf: true },
      )[0]!,
      "Newer expanded draft",
    );
    const descriptionInput = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    await fireEvent.changeText(descriptionInput, "Separate details draft");

    const saveDetails = findPressable(result.root!, "Save Details")!;
    expect(saveDetails.props.disabled).toBe(true);
    await act(async () => {
      await (saveDetails.props.onPress as () => Promise<void>)();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    pendingResponse.resolve({
      ok: true,
      status: 200,
      json: async () => ({ expandedDescription: "Submitted expanded text" }),
    } as Response);
    await act(async () => { await saving; });

    const expandedAfterSuccess = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "No expanded description yet…",
      { includeSelf: true },
    )[0]!;
    expect(expandedAfterSuccess.props.value).toBe("Newer expanded draft");
    expect(expandedAfterSuccess.props.editable).toBe(true);
    expect(onItemSaved).toHaveBeenCalledWith(expect.objectContaining({
      expandedDescription: "Submitted expanded text",
    }));

    await act(async () => {
      await (findPressable(result.root!, "Save Details")!.props.onPress as () => Promise<void>)();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]![0])).toContain("/description");
    expect(JSON.parse(String(fetchSpy.mock.calls[1]![1]?.body))).toEqual({
      description: "Separate details draft",
    });
  });

  it("keeps a newer draft after a delayed clear failure and retries that draft", async () => {
    const pendingResponse = deferred<Response>();
    const fetchSpy = jest.fn()
      .mockImplementationOnce(() => pendingResponse.promise)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ expandedDescription: "Newer expanded draft" }),
      } as Response);
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true });

    const result = await renderEditor(
      <PartDetailsEditor
        item={makeItem({ expandedDescription: "Existing expanded text" })}
        adminToken="test-token"
        onClose={jest.fn()}
      />,
    );
    activeTree = result;

    let clearing!: Promise<void>;
    await act(async () => {
      clearing = (findPressableByA11yLabel(result.root!, "Clear expanded description")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    await fireEvent.changeText(
      result.root!.queryAll(
        (node: TestInstance) => node.props?.placeholder === "No expanded description yet…",
        { includeSelf: true },
      )[0]!,
      "Newer expanded draft",
    );
    pendingResponse.resolve({
      ok: false,
      status: 503,
      json: async () => ({ error: "Clear unavailable" }),
    } as Response);
    await act(async () => { await clearing; });

    const failedInput = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "No expanded description yet…",
      { includeSelf: true },
    )[0]!;
    expect(failedInput.props.value).toBe("Newer expanded draft");
    expect(failedInput.props.editable).toBe(true);
    await act(async () => {
      await (findPressableByA11yLabel(result.root!, "Retry saving expanded description")!.props.onPress as () => Promise<void>)();
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[1]![1]?.body))).toEqual({
      expandedDescription: "Newer expanded draft",
    });
  });
});

describe("PartDetailsEditor – OP/OQ formatting and save values", () => {
  it("saves a focused 1234 as integer 1234 and displays it grouped after blur", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    } as unknown as Response) as jest.Mock;
    const result = await renderEditor(
      <PartDetailsEditor item={makeItem()} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;

    const findOpoqInputs = () => result.root!.queryAll(
      (node: TestInstance) =>
        (node.type as string) === "rn-text-input" &&
        node.props.placeholder === "0",
      { includeSelf: true },
    );
    const input = findOpoqInputs()[0]!;
    await fireEvent(input, "focus");
    expect(findOpoqInputs()[0]!.props.value).toBe("0");
    await fireEvent.changeText(input, "1234");
    await fireEvent(input, "blur");
    expect(findOpoqInputs()[0]!.props.value).toBe("1,234");

    await fireEvent.press(findPressable(result.root!, "Save Details")!);
    const orderRequest = (global.fetch as jest.Mock).mock.calls.find(([url]) =>
      String(url).endsWith("/inventory/42/order"),
    );
    expect(orderRequest).toBeDefined();
    expect(JSON.parse(String((orderRequest![1] as RequestInit).body))).toEqual({
      orderPurchase: 1234,
      orderQuantity: 0,
    });
  });

  it("retains invalid OP/OQ and rejects every other changed field before writing", async () => {
    const fetchSpy = jest.fn();
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;
    const result = await renderEditor(
      <PartDetailsEditor item={makeItem()} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;
    const descriptionInput = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    const opInput = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "0",
      { includeSelf: true },
    )[0]!;
    await fireEvent.changeText(descriptionInput, "Retry this description");
    await fireEvent(opInput, "focus");
    await fireEvent.changeText(opInput, "-1");
    await fireEvent.press(findPressable(result.root!, "Save Details")!);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockBinsMutateAsync).not.toHaveBeenCalled();
    expect(mockGetQueriesData).not.toHaveBeenCalled();
    expect(mockSetQueriesData).not.toHaveBeenCalled();
    const attemptedDescription = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    const attemptedOp = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "0",
      { includeSelf: true },
    )[0]!;
    expect(attemptedDescription.props.value).toBe("Retry this description");
    expect(attemptedOp.props.value).toBe("-1");
    expect(instText(result.root!)).toContain("OP and OQ must be non-negative whole numbers.");
  });
});

describe("PartDetailsEditor – guarded close paths", () => {
  it("routes the header close through a discard / keep-editing confirmation", async () => {
    const onClose = jest.fn();
    const item = makeItem();
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={onClose} />,
    );
    activeTree = result;

    autoConfirmAlert();
    const removeBinButton = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    expect(removeBinButton).not.toBeNull();
    await act(async () => { fireEvent.press(removeBinButton!); });

    const closeButton = findPressableByA11yLabel(result.root!, "Close editor");
    expect(closeButton).not.toBeNull();
    await act(async () => { fireEvent.press(closeButton!); });

    expect(onClose).not.toHaveBeenCalled();
    expect(capturedConfirmDialogProps.visible).toBe(true);
    expect(capturedConfirmDialogProps.confirmLabel).toBe("Discard");
    expect(capturedConfirmDialogProps.cancelLabel).toBe("Keep Editing");

    await act(async () => {
      capturedConfirmDialogProps.onCancel();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(findPressableByA11yLabel(result.root!, "Remove bin AISLE-01")).toBeNull();
  });

  it("guards the system request-close path with the same confirmation", async () => {
    const onClose = jest.fn();
    const result = await renderEditor(
      <PartDetailsEditor item={makeItem()} adminToken="test-token" onClose={onClose} />,
    );
    activeTree = result;

    autoConfirmAlert();
    const removeBinButton = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    await act(async () => { fireEvent.press(removeBinButton!); });

    await act(async () => { findMainModal(result.root!).props.onRequestClose(); });
    expect(onClose).not.toHaveBeenCalled();
    expect(capturedConfirmDialogProps.visible).toBe(true);

    await act(async () => {
      capturedConfirmDialogProps.onConfirm();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not dismiss while a save is in flight and explains how to continue", async () => {
    const onClose = jest.fn();
    autoConfirmAlert();
    mockBinsMutateAsync.mockImplementation(() => new Promise<void>(() => undefined));
    const result = await renderEditor(
      <PartDetailsEditor item={makeItem()} adminToken="test-token" onClose={onClose} />,
    );
    activeTree = result;

    await act(async () => {
      fireEvent.press(findPressableByA11yLabel(result.root!, "Remove bin AISLE-01")!);
    });
    await act(async () => {
      fireEvent.press(findPressable(result.root!, "Save Details")!);
    });
    await act(async () => { findMainModal(result.root!).props.onRequestClose(); });

    expect(onClose).not.toHaveBeenCalled();
    expect(capturedInfoDialogProps.visible).toBe(true);
    expect(capturedInfoDialogProps.title).toBe("Save in progress");
    expect(capturedInfoDialogProps.dismissLabel).toBe("Keep Editing");
  });
});

// =============================================================================
// C. Partial failure: selective rollback — succeeded fields stay in cache
// =============================================================================

describe("PartDetailsEditor – selective cache rollback on partial failure", () => {
  it("calls setQueriesData to re-apply patches for succeeded fields when some ops fail", async () => {
    // Mock fetch: description PATCH succeeds, dimensions PATCH fails.
    // Policy: only failed fields are rolled back; succeeded fields remain visible
    // in the cache so the user sees what the server committed.
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn((url: string, opts?: RequestInit) => {
      const method = (opts?.method ?? "GET").toUpperCase();
      if (method === "PATCH" && String(url).includes("/description")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
      }
      if (method === "PATCH" && String(url).includes("/dimensions")) {
        return Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "DB error" }) } as Response);
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
    }) as jest.Mock;

    const item = makeItem({ description: "Original" });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />
    );
    activeTree = result;

    // Find description input by its placeholder (works regardless of type string).
    const descInput = result.root!.queryAll(
      (n: TestInstance) => n.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0];
    expect(descInput).toBeDefined();
    await act(async () => { fireEvent.changeText(descInput!, "New description"); });

    // Find first dimension TextInput (numeric keyboard) and change it.
    const dimInput = result.root!.queryAll(
      (n: TestInstance) => n.props?.keyboardType === "numeric" && typeof n.props?.onChangeText === "function",
      { includeSelf: true },
    )[0];
    expect(dimInput).toBeDefined();
    await act(async () => { fireEvent.changeText(dimInput!, "5"); });

    // Press Save.
    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();
    await act(async () => { fireEvent.press(saveBtn!); });

    // setQueriesData MUST be called in the failure path — description succeeded
    // so its patch must be re-applied after the full-snapshot restore.
    expect(mockSetQueriesData).toHaveBeenCalled();
  });

  it("does NOT call setQueriesData in the failure path when all ops fail (no succeeded fields to preserve)", async () => {
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(() => {
      return Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "DB error" }) } as Response);
    }) as jest.Mock;

    mockBinsMutateAsync.mockRejectedValue(new Error("Bins mutation failed"));
    autoConfirmAlert();

    const item = makeItem({ binLocations: ["AISLE-01"] });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />
    );
    activeTree = result;

    // Only remove the bin (triggers bins mutation) — no description change,
    // so no fetch PATCH is attempted. Bins mutation rejects → only op is bins
    // → no succeeded fields → setQueriesData should NOT be called.
    const removeBinBtn = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    await act(async () => { fireEvent.press(removeBinBtn!); });

    mockSetQueriesData.mockClear();

    const saveBtn = findPressable(result.root!, "Save Details");
    await act(async () => { fireEvent.press(saveBtn!); });

    // All ops failed — setQueriesData should NOT be called in the failure path
    // (no succeeded fields to re-apply).
    expect(mockSetQueriesData).not.toHaveBeenCalled();
  });
});

describe("PartDetailsEditor — five independent photo slots", () => {
  it("uploads only the selected fifth slot", async () => {
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ imageUrl5: "/api/inventory/42/photo?slot=5" }),
    } as Response);
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;

    const result = await renderEditor(
      <PartDetailsEditor item={makeItem()} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;

    await act(async () => { mockPhotoCallbacks[5]?.("file:///photo-5.jpg"); });
    await act(async () => { fireEvent.press(findPressable(result.root!, "Save Details")!); });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]![0]).toContain("/inventory/42/photo");
    expect(JSON.parse(fetchSpy.mock.calls[0]![1].body as string)).toEqual({
      imageBase64: "photo-base64",
      mimeType: "image/jpeg",
      slot: 5,
    });
  });

  it("removes only the selected third slot", async () => {
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ imageUrl3: null, thumbnailUrl3: null }),
    } as Response);
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;

    const result = await renderEditor(
      <PartDetailsEditor
        item={makeItem({ imageUrl2: "/photo-2.jpg", imageUrl3: "/photo-3.jpg", imageUrl4: "/photo-4.jpg" })}
        adminToken="test-token"
        onClose={jest.fn()}
      />,
    );
    activeTree = result;

    await act(async () => { mockPhotoCallbacks[3]?.(null); });
    await act(async () => { fireEvent.press(findPressable(result.root!, "Save Details")!); });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchSpy.mock.calls[0]![1].body as string)).toEqual({ remove: true, slot: 3 });
  });
});

describe("PartDetailsEditor – submitted draft lifecycle", () => {
  it("rejects late edits while pending and through auto-exit, then retries only failed fields", async () => {
    jest.useFakeTimers();
    autoConfirmAlert();
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true, failures: [] });
    const pendingBins = deferred<InventoryItem>();
    const retryBins = deferred<InventoryItem>();
    mockBinsMutateAsync
      .mockImplementationOnce(() => pendingBins.promise)
      .mockImplementationOnce(() => retryBins.promise);
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    } as Response);
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;
    const onClose = jest.fn();
    const result = await renderEditor(
      <PartDetailsEditor item={makeItem({ binLocations: ["AISLE-01"] })} adminToken="test-token" onClose={onClose} />,
    );
    activeTree = result;

    const descInput = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    await fireEvent.changeText(descInput, "Submitted description");
    await fireEvent.press(findPressableByA11yLabel(result.root!, "Remove bin AISLE-01")!);
    const saveButton = findPressable(result.root!, "Save Details")!;
    let firstSave!: Promise<void>;
    await act(async () => {
      firstSave = (saveButton.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });

    const lockedDescription = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    expect(lockedDescription.props.editable).toBe(false);
    expect(saveButton.props.disabled).toBe(true);
    await fireEvent.changeText(lockedDescription, "Late description");
    await act(async () => {
      (lockedDescription.props.onChangeText as (value: string) => void)("Late callback");
      mockPhotoCallbacks[5]?.("file:///late-photo.jpg");
      await mockMeasureConfirm.current?.({ length: 5, width: 4, height: 3, diameter: null });
      await (saveButton.props.onPress as () => Promise<void>)();
    });
    expect(mockBinsMutateAsync).toHaveBeenCalledTimes(1);
    expect(findInputByA11yLabel(result.root!, "Length")?.props.value).toBe("");

    pendingBins.reject(new Error("Bins save unavailable"));
    await act(async () => { await firstSave; });
    const unlockedDescription = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    expect(unlockedDescription.props.editable).toBe(true);
    expect(unlockedDescription.props.value).toBe("Submitted description");
    expect(onClose).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]![0]).toContain("/description");
    expect(mockBinsMutateAsync).toHaveBeenCalledTimes(1);

    let retry!: Promise<void>;
    await act(async () => {
      retry = (saveButton.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(saveButton.props.disabled).toBe(true);
    const duringRetry = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    expect(duringRetry.props.editable).toBe(false);
    await act(async () => {
      (duringRetry.props.onChangeText as (value: string) => void)("Late retry edit");
    });
    retryBins.resolve(makeItem({ binLocations: [] }));
    await act(async () => { await retry; });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(mockBinsMutateAsync).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();

    const lockedForExit = result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    expect(lockedForExit.props.editable).toBe(false);
    await act(async () => {
      (lockedForExit.props.onChangeText as (value: string) => void)("Edit during exit");
      jest.advanceTimersByTime(500);
    });
    expect(lockedForExit.props.value).toBe("Submitted description");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("PartDetailsEditor – app interruption during Save Details", () => {
  it.each([
    ["success", true],
    ["failure", false],
  ] as const)("keeps the submitted draft locked through background and resume (%s)", async (_label, succeeds) => {
    let persistedDescription = "Original description";
    let persistedDimensions = { length: null, width: null, height: null, diameter: null };
    const pendingDescription = deferred<Response>();
    const pendingDimensions = deferred<Response>();
    const fetchSpy = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/description")) {
        const result = await pendingDescription.promise;
        if (result.ok) persistedDescription = (JSON.parse(String(init?.body)) as { description: string }).description;
        return result;
      }
      const result = await pendingDimensions.promise;
      if (result.ok) {
        persistedDimensions = JSON.parse(String(init?.body)) as typeof persistedDimensions;
      }
      return result;
    });
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true, failures: [] });

    const item = makeItem({
      description: persistedDescription,
      dimensions: { ...persistedDimensions },
    });
    const result = await renderEditorWithAppState((state) =>
      React.createElement(
        "app-state-harness",
        { state },
        React.createElement(PartDetailsEditor, {
          item,
          adminToken: "test-token",
          onClose: jest.fn(),
        }),
      ),
    );
    activeTree = result;

    const findDescription = () => result.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    const findLength = () => findInputByA11yLabel(result.root!, "Length")!;
    await fireEvent.changeText(findDescription(), "Submitted across app interruption");
    await fireEvent.changeText(findLength(), "12");
    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(result.root!, "Save Details")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(findDescription().props.editable).toBe(false);
    expect(findLength().props.editable).toBe(false);
    expect(findPressableByA11yLabel(result.root!, "Save Details")!.props.disabled).toBe(true);

    await act(async () => { emitAppState("background"); });
    await act(async () => { emitAppState("active"); });
    expect(findDescription().props.editable).toBe(false);
    expect(findDescription().props.value).toBe("Submitted across app interruption");
    expect(findLength().props.value).toBe("12");
    expect(findLength().props.editable).toBe(false);
    expect(findPressableByA11yLabel(result.root!, "Save Details")!.props.disabled).toBe(true);

    pendingDescription.resolve({
      ok: true,
      status: 200,
      json: async () => ({ description: "Submitted across app interruption" }),
    } as Response);
    pendingDimensions.resolve(succeeds
      ? { ok: true, status: 200, json: async () => ({ dimensions: { length: 12, width: null, height: null, diameter: null } }) } as Response
      : { ok: false, status: 503, json: async () => ({ error: "Dimensions save unavailable" }) } as Response);
    await act(async () => { await saving; });

    expect(findDescription().props.value).toBe("Submitted across app interruption");
    expect(findDescription().props.editable).toBe(!succeeds);
    expect(findLength().props.value).toBe("12");
    expect(findLength().props.editable).toBe(!succeeds);
    expect(persistedDescription).toBe("Submitted across app interruption");
    expect(persistedDimensions).toEqual(succeeds
      ? { length: 12, width: null, height: null, diameter: null }
      : { length: null, width: null, height: null, diameter: null });
    if (succeeds) {
      expect(mockInvalidateAllCachesAfterSave).toHaveBeenCalledWith(
        expect.objectContaining({
          itemId: item.id,
          updatedItem: expect.objectContaining({
            description: "Submitted across app interruption",
            dimensions: { length: 12, width: null, height: null, diameter: null },
          }),
        }),
      );
    } else {
      expect(instText(result.root!)).toContain("Dimensions save unavailable");
      expect(mockInvalidateAllCachesAfterSave).toHaveBeenCalledWith(
        expect.objectContaining({
          updatedItem: expect.objectContaining({ description: "Submitted across app interruption" }),
        }),
      );
    }
  });

  it("reconciles shared search caches when a pending save settles after unmount", async () => {
    const pendingResponse = deferred<Response>();
    let persistedDescription = "Original description";
    const requestSignals: Array<AbortSignal | null> = [];
    const item = makeItem({ description: persistedDescription });
    let searchCache = {
      results: [{ item }],
      sizeUnknownResults: [],
    };
    mockSetQueriesData.mockImplementation((
      filters: { predicate: (query: { queryKey: unknown[] }) => boolean },
      updater: (old: unknown) => unknown,
    ) => {
      if (filters.predicate({ queryKey: ["searchInventory"] })) {
        searchCache = updater(searchCache) as typeof searchCache;
      }
    });
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      requestSignals.push(init?.signal ?? null);
      const result = await pendingResponse.promise;
      if (result.ok) {
        persistedDescription = (JSON.parse(String(init?.body)) as { description: string }).description;
      }
      return result;
    });

    activeTree = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />,
    );
    const descriptionInput = activeTree.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    await fireEvent.changeText(descriptionInput, "Persisted after editor recreation");

    let saving!: Promise<void>;
    await act(async () => {
      saving = (findPressable(activeTree!.root!, "Save Details")!.props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });
    await activeTree.unmount();
    activeTree = null;
    expect(requestSignals.length).toBeGreaterThan(0);
    expect(requestSignals.every((signal) => signal?.aborted === false)).toBe(true);
    activeTree = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />,
    );
    const recreatedDescription = activeTree.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!;
    await fireEvent.changeText(recreatedDescription, "Newer draft in recreated editor");

    pendingResponse.resolve({
      ok: true,
      status: 200,
      json: async () => ({ description: "Persisted after editor recreation" }),
    } as Response);
    await act(async () => { await saving; });

    expect(persistedDescription).toBe("Persisted after editor recreation");
    expect(searchCache.results[0]!.item.description).toBe("Persisted after editor recreation");
    expect(activeTree.root!.queryAll(
      (node: TestInstance) => node.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0]!.props.value).toBe("Newer draft in recreated editor");
    expect(mockInvalidateAllCachesAfterSave).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: item.id,
        updatedItem: expect.objectContaining({ description: "Persisted after editor recreation" }),
      }),
    );
  });
});

// =============================================================================
// D. Stale existingDims — background refetch must not cause spurious PATCH
// =============================================================================

describe("PartDetailsEditor – stale existingDims bug (itemRef fix)", () => {
  /**
   * Regression: if handleSave uses `existingDims` from its render-time closure
   * instead of `itemRef.current?.dimensions`, a background refetch that arrives
   * AFTER the handler was created but BEFORE the user taps Save can leave
   * `existingDims` stale.  In that window, if the user also typed a dim value
   * that now matches the freshly-fetched server dims, the stale closure
   * compares against the OLD server value and fires a spurious PATCH.
   *
   * We simulate this by:
   *  1. Mounting with null dims, then having the user type "12" into dimLength.
   *  2. Capturing the save-button's onPress from that render (which closes over
   *     existingDims = null — the old server value).
   *  3. Simulating a background refetch via result.rerender() so that
   *     itemRef.current.dimensions becomes { length: 12 } (server caught up).
   *  4. Calling the stale handler.
   *
   * With the OLD code (existingDims closure): oldDims = null, newDims = {length:12}
   * → dimsChanged = true → spurious PATCH.
   * With the FIX (itemRef.current?.dimensions): oldDims = {length:12}, newDims =
   * {length:12} → dimsChanged = false → no PATCH.
   */
  it("does NOT dispatch a spurious dimensions PATCH when a stale-closure handler runs after itemRef catches up to the server dims", async () => {
    const fetchSpy = jest.fn(() =>
      Promise.resolve({ ok: true, status: 200, json: async () => ({}) } as Response)
    );
    (global as unknown as { fetch: jest.Mock }).fetch = fetchSpy;

    // Step 1: mount with no server dims; dim inputs initialise as "".
    const item = makeItem({ description: "Original" });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />
    );
    activeTree = result;

    // Step 2a: user types "12" into the first numeric dim input.
    const dimInput = result.root!.queryAll(
      (n: TestInstance) => n.props?.keyboardType === "numeric" && typeof n.props?.onChangeText === "function",
      { includeSelf: true },
    )[0];
    expect(dimInput).toBeDefined();
    await act(async () => { fireEvent.changeText(dimInput!, "12"); });

    // Step 2b: change description so there is always at least one op queued —
    // without this handleSave returns early before reaching the dims check.
    const descInput = result.root!.queryAll(
      (n: TestInstance) => n.props?.placeholder === "Brief description of the part…",
      { includeSelf: true },
    )[0];
    await act(async () => { fireEvent.changeText(descInput!, "Updated description"); });

    // Step 2c: capture the stale save handler NOW (closure has existingDims = null).
    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();
    const staleSaveHandler = saveBtn!.props.onPress as () => void;

    // Step 3: simulate a background refetch — item prop gets dims = {length:12}.
    // This commits a new render so itemRef.current.dimensions becomes {length:12}.
    // existingDims in the STALE handler closure is still null.
    const updatedItem = makeItem({
      description: "Original",
      dimensions: { length: 12, width: null, height: null, diameter: null },
    });
    await act(async () => {
      result.rerender(
        <PartDetailsEditor item={updatedItem} adminToken="test-token" onClose={jest.fn()} />
      );
    });

    // Step 4: call the stale handler (pre-refetch closure).
    await act(async () => { staleSaveHandler(); });

    // With the fix, oldDims = itemRef.current?.dimensions = {length:12} which
    // matches newDims = {length:12} → dimsChanged = false → no PATCH for dims.
    const dimsPatchCalls = (fetchSpy.mock.calls as unknown as Array<[string, RequestInit]>).filter(
      ([url, opts]) =>
        (opts?.method ?? "GET").toUpperCase() === "PATCH" &&
        String(url).includes("/dimensions"),
    );
    expect(dimsPatchCalls).toHaveLength(0);
  });
});

// =============================================================================
// B. Mutation success → invalidateQueries still called (onSettled safety-net)
// =============================================================================

describe("PartDetailsEditor – handleSave onSettled invalidation on success", () => {
  it("calls invalidateQueries for searchInventory and invalidateListCache after a successful save", async () => {
    mockBinsMutateAsync.mockResolvedValue(undefined);
    autoConfirmAlert();

    const item = makeItem({ binLocations: ["AISLE-01"] });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />
    );
    activeTree = result;

    const removeBinBtn = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    await act(async () => { fireEvent.press(removeBinBtn!); });

    const saveBtn = findPressable(result.root!, "Save Details");
    await act(async () => { fireEvent.press(saveBtn!); });

    expect(mockInvalidateListCache).toHaveBeenCalledTimes(1);
    const invalidateCalls = mockInvalidateQueries.mock.calls.map(
      ([arg]: [{ queryKey: unknown[] }]) => arg.queryKey,
    );
    expect(invalidateCalls).toContainEqual(["searchInventory"]);
  });
});

describe("PartDetailsEditor – synchronous save re-entry guard", () => {
  it("does not dispatch a second request set when Save is activated twice in one tick", async () => {
    let resolveSave!: () => void;
    mockBinsMutateAsync.mockImplementation(
      () => new Promise<void>(resolve => { resolveSave = resolve; }),
    );
    autoConfirmAlert();

    const item = makeItem({ binLocations: ["AISLE-01"] });
    const result = await renderEditor(
      <PartDetailsEditor item={item} adminToken="test-token" onClose={jest.fn()} />,
    );
    activeTree = result;

    const removeBinBtn = findPressableByA11yLabel(result.root!, "Remove bin AISLE-01");
    await act(async () => { fireEvent.press(removeBinBtn!); });
    const saveBtn = findPressable(result.root!, "Save Details");

    await act(async () => {
      const firstSave = saveBtn!.props.onPress() as Promise<void>;
      const secondSave = saveBtn!.props.onPress() as Promise<void>;
      expect(mockBinsMutateAsync).toHaveBeenCalledTimes(1);
      resolveSave();
      await Promise.all([firstSave, secondSave]);
    });
  });
});
