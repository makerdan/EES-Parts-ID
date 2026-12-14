/**
 *
 * Verifies that photo-upload errors in EditItemScreen surface as visible
 * error banner text after the expo-file-system import was changed to
 * expo-file-system/legacy.
 *
 * Scenarios covered:
 *   1. FileSystem.readAsStringAsync (expo-file-system/legacy) throws →
 *      errorMsg banner shown ("Could not save changes. Check connection and try again."
 *      for generic errors, or the verbatim message for named errors)
 *   2. PATCH /photo returns a non-ok response → errorMsg banner shown
 *   3. Happy path: readAsStringAsync succeeds + PATCH ok →
 *      fetch called with correct imageBase64 body, no error banner
 */

// @ts-ignore — global augmentation for test environment only
global.IS_REACT_ACT_ENVIRONMENT = true;

// ─── expo-file-system/legacy mock ────────────────────────────────────────────

const mockReadAsStringAsync = jest.fn<Promise<string>, [string, { encoding: string }]>();

jest.mock("expo-file-system/legacy", () => ({
  readAsStringAsync: (...a: [string, { encoding: string }]) => mockReadAsStringAsync(...a),
  EncodingType: { Base64: "base64" },
}));

// ─── PartPhotoPicker mock — captures onChange per slot ────────────────────────

const mockPhotoCbs: {
  slot1?: ((uri: string | null) => void) | undefined;
  slot2?: ((uri: string | null) => void) | undefined;
  slot3?: ((uri: string | null) => void) | undefined;
  slot4?: ((uri: string | null) => void) | undefined;
  slot5?: ((uri: string | null) => void) | undefined;
} = {};
const mockPhotoOrder: Array<{ slot: number; label: string }> = [];
const mockPhotoValues = new Map<number, string | null>();

jest.mock("@/components/PartPhotoPicker", () => ({
  PartPhotoPicker: ({
    onChange,
    slot,
    label,
    value,
  }: {
    onChange: (uri: string | null) => void;
    slot?: number;
    label?: string;
    value: string | null;
  }) => {
    if (slot === 1) mockPhotoOrder.length = 0;
    if (slot) {
      mockPhotoOrder.push({ slot, label: label ?? "" });
      mockPhotoValues.set(slot, value);
      mockPhotoCbs[`slot${slot}` as keyof typeof mockPhotoCbs] = onChange;
    }
    return null;
  },
}));

// ─── fetch mock ───────────────────────────────────────────────────────────────

const mockFetch = jest.fn();
(global as unknown as { fetch: unknown }).fetch = mockFetch;

// ─── AppContext mock ──────────────────────────────────────────────────────────

const mockUseApp = jest.fn();

jest.mock("@/contexts/AppContext", () => ({
  useApp: () => mockUseApp(),
}));

// ─── expo-router mock ─────────────────────────────────────────────────────────

jest.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  useRouter:            jest.fn(() => ({ replace: jest.fn(), back: jest.fn() })),
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect:       jest.fn(),
  useNavigation:        jest.fn(() => ({
    addListener: jest.fn(() => jest.fn()),
    dispatch:    jest.fn(),
  })),
}));

// ─── Other module mocks ───────────────────────────────────────────────────────

jest.mock("expo-camera", () => ({
  CameraView:           () => null,
  useCameraPermissions: jest.fn(() => [{ granted: false }, jest.fn()]),
}));

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  useUpdateItemBins:        jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
  useUpdateItemBarcodes:    jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
  useUpdateItemKeywords:    jest.fn(() => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) })),
  getListInventoryQueryKey: jest.fn(() => ["inventory"]),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(() => ({
    getQueriesData:    jest.fn().mockReturnValue([]),
    setQueryData:      jest.fn(),
    setQueriesData:    jest.fn(),
    invalidateQueries: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem:     jest.fn().mockResolvedValue(null),
    setItem:     jest.fn().mockResolvedValue(undefined),
    removeItem:  jest.fn().mockResolvedValue(undefined),
    multiRemove: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

jest.mock("@/components/DismissKeyboard", () => ({
  DismissKeyboard: ({ children }: { children: React.ReactNode }) =>
    children as React.ReactElement,
}));

jest.mock("@/components/MeasurePartScreen", () => ({
  MeasurePartScreen: () => null,
}));

jest.mock("@/utils/editItemCache", () => ({
  invalidateListCache:           jest.fn().mockResolvedValue(undefined),
  evictDeletedItemFromAllCaches: jest.fn().mockResolvedValue(undefined),
  invalidateAllCachesAfterSave:  jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

jest.mock("@/utils/apiBase", () => ({
  API_BASE:   "http://localhost:8080/api",
  API_ORIGIN: "http://localhost:8080",
}));

jest.mock("@/components/KeyboardDoneInput", () => {
  const Rct = require("react");
  return {
    KeyboardDoneInput: (props: {
      placeholder?: string;
      value?: string;
      testID?: string;
      [k: string]: unknown;
    }) =>
      Rct.createElement("rn-textinput", {
        testID:       props.testID ?? props.placeholder ?? "",
        value:        props.value,
        placeholder:  props.placeholder,
      }),
  };
});

jest.mock("@/utils/useTrackScreen", () => ({
  useTrackScreen: jest.fn(),
}));

jest.mock("@/utils/adminGuard", () => ({
  shouldRedirectNonAdmin: jest.fn(() => false),
}));

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import React from "react";
import { render, act, fireEvent } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import type { InventoryItem } from "@workspace/api-client-react";

// ─── Helpers ──────────────────────────────────────────────────────────────────

type Inst = TestInstance;

function instText(node: Inst | string): string {
  if (typeof node === "string") return node;
  return (node.children ?? []).map((c: Inst | string) => instText(c as Inst | string)).join("");
}

function hasText(root: TestInstance, text: string): boolean {
  return instText(root as unknown as Inst).includes(text);
}

function findPressable(root: TestInstance, label: string): Inst | null {
  return (
    root
      .queryAll((n: TestInstance) => (n.type as string) === "rn-pressable", { includeSelf: true })
      .find((n: Inst) => instText(n).includes(label)) ?? null
  );
}

const flushPromises = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 99,
    catalog: "EDIT-TEST",
    description: "Edit item test part",
    vendor: "ACME",
    orderPurchase: 0,
    orderQuantity: 0,
    binLocations: [],
    aiKeywords: [],
    imageUrl: null,
    imageUrl2: null,
    imageUrl3: null,
    imageUrl4: null,
    imageUrl5: null,
    ...overrides,
  } as unknown as InventoryItem;
}

function makeAppContext(overrides: Record<string, unknown> = {}) {
  return {
    isLoading:           true,   // keeps shouldRedirectNonAdmin guard silent
    isAdmin:             true,
    adminToken:          "test-admin-token",
    settings:            {},
    logout:              jest.fn(),
    ...overrides,
  };
}

// Lazy-import the screen so all module mocks are in place first.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const getEditItemScreen = () =>
  require("@/app/edit-item").default as React.ComponentType;

async function renderScreen(item: InventoryItem) {
  const { useLocalSearchParams } = require("expo-router") as {
    useLocalSearchParams: jest.Mock;
  };
  useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

  jest.resetModules();
  const EditItemScreen = getEditItemScreen();
  const result = await render(<EditItemScreen />);
  return result;
}

// ─── Per-test teardown ────────────────────────────────────────────────────────

let activeTree: Awaited<ReturnType<typeof render>> | null = null;

afterEach(async () => {
  if (activeTree) {
    await activeTree.unmount();
    activeTree = null;
  }
  jest.clearAllMocks();
  mockPhotoCbs.slot1 = undefined;
  mockPhotoCbs.slot2 = undefined;
  mockPhotoCbs.slot3 = undefined;
  mockPhotoCbs.slot4 = undefined;
  mockPhotoCbs.slot5 = undefined;
  mockPhotoOrder.length = 0;
  mockPhotoValues.clear();
  // Restore safe defaults after clearAllMocks.
  mockFetch.mockResolvedValue({
    ok: true,
    json: jest.fn().mockResolvedValue({ imageUrl: "https://example.com/photo.jpg" }),
  });
  mockReadAsStringAsync.mockResolvedValue("base64data==");
  mockUseApp.mockReturnValue(makeAppContext());
});

beforeEach(() => {
  mockUseApp.mockReturnValue(makeAppContext());
});

// =============================================================================
// 1. readAsStringAsync throws → errorMsg banner shown
// =============================================================================

describe("EditItemScreen – FileSystem.readAsStringAsync failure surfaces as error banner", () => {
  it("shows an error banner when readAsStringAsync throws during photo save", async () => {
    mockReadAsStringAsync.mockRejectedValueOnce(new Error("disk read failed"));

    const item = makeItem();
    // Set up params before rendering.
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

    const EditItemScreen = getEditItemScreen();
    const result = await render(<EditItemScreen />);
    activeTree = result;

    // Trigger slot-1 photo picker onChange with a new URI.
    expect(mockPhotoCbs.slot1).toBeDefined();
    await act(async () => {
      mockPhotoCbs.slot1!("file:///new/photo.jpg");
    });

    // The Save Details button should now be enabled (hasChanges = true).
    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();

    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    // An error banner or inline field error must be visible.
    expect(
      hasText(result.root!, "disk read failed") ||
      hasText(result.root!, "check connection") ||
      hasText(result.root!, "Photo 1 failed") ||
      hasText(result.root!, "Could not save changes")
    ).toBe(true);
  });

  it("shows error banner (not a blank screen) when readAsStringAsync throws during slot-2 photo save", async () => {
    mockReadAsStringAsync.mockRejectedValueOnce(new Error("slot 2 disk error"));

    const item = makeItem();
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

    const EditItemScreen = getEditItemScreen();
    const result = await render(<EditItemScreen />);
    activeTree = result;

    expect(mockPhotoCbs.slot2).toBeDefined();
    await act(async () => {
      mockPhotoCbs.slot2!("file:///new/photo2.jpg");
    });

    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();

    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    expect(
      hasText(result.root!, "slot 2 disk error") ||
      hasText(result.root!, "check connection") ||
      hasText(result.root!, "Photo 2 failed") ||
      hasText(result.root!, "Could not save changes")
    ).toBe(true);
  });
});

// =============================================================================
// 2. PATCH /photo non-ok → errorMsg banner shown
// =============================================================================

describe("EditItemScreen – PATCH /photo non-ok response surfaces as error banner", () => {
  it("shows an error banner when the server returns a 400 for the photo upload", async () => {
    mockReadAsStringAsync.mockResolvedValue("base64data==");
    mockFetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: jest.fn().mockResolvedValue({ error: "Unsupported image format" }),
    });

    const item = makeItem();
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

    const EditItemScreen = getEditItemScreen();
    const result = await render(<EditItemScreen />);
    activeTree = result;

    await act(async () => { mockPhotoCbs.slot1!("file:///new/photo.jpg"); });

    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();

    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    // The specific error message from the server or generic fallback must appear.
    expect(
      hasText(result.root!, "Unsupported image format") ||
      hasText(result.root!, "check connection") ||
      hasText(result.root!, "Photo 1 failed") ||
      hasText(result.root!, "Could not save changes")
    ).toBe(true);
  });

  it("shows the session-expired message when the server returns a 401 for the photo upload", async () => {
    mockReadAsStringAsync.mockResolvedValue("base64data==");
    // Return empty json so the thrown message falls back to "HTTP 401",
    // which the handler detects via msg.includes("401").
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      json: jest.fn().mockResolvedValue({}),
    });

    const item = makeItem();
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

    const EditItemScreen = getEditItemScreen();
    const result = await render(<EditItemScreen />);
    activeTree = result;

    await act(async () => { mockPhotoCbs.slot1!("file:///new/photo.jpg"); });

    const saveBtn = findPressable(result.root!, "Save Details");
    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    expect(hasText(result.root!, "Admin session expired")).toBe(true);
  });
});

// =============================================================================
// 3. Happy path: readAsStringAsync + PATCH succeed → fetch called with imageBase64
// =============================================================================

describe("EditItemScreen – successful photo upload calls PATCH /photo with imageBase64", () => {
  it("shows five slots in the required order and retains every slot after save and reload", async () => {
    const savedPhotos = {
      imageUrl: "https://example.com/photo-1.jpg",
      imageUrl2: "https://example.com/photo-2.jpg",
      imageUrl3: "https://example.com/photo-3.jpg",
      imageUrl4: "https://example.com/photo-4.jpg",
      imageUrl5: "https://example.com/photo-5.jpg",
    };
    mockFetch.mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(savedPhotos),
    });
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(makeItem()) });

    const EditItemScreen = getEditItemScreen();
    let result = await render(<EditItemScreen />);
    activeTree = result;
    expect(mockPhotoOrder).toEqual([
      { slot: 1, label: "Photo" },
      { slot: 2, label: "Detail 1" },
      { slot: 3, label: "Detail 2" },
      { slot: 4, label: "Box / Label 1" },
      { slot: 5, label: "Box / Label 2" },
    ]);

    await act(async () => {
      for (const slot of [1, 2, 3, 4, 5]) {
        mockPhotoCbs[`slot${slot}` as keyof typeof mockPhotoCbs]!("file:///new/photo-" + slot + ".jpg");
      }
    });
    const saveBtn = findPressable(result.root!, "Save Details");
    expect(saveBtn).not.toBeNull();
    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    const uploadedSlots = mockFetch.mock.calls
      .map((call: [string, RequestInit]) => JSON.parse(String(call[1]?.body)).slot as number)
      .sort((a: number, b: number) => a - b);
    expect(uploadedSlots).toEqual([1, 2, 3, 4, 5]);

    await result.unmount();
    activeTree = null;
    useLocalSearchParams.mockReturnValue({
      item: JSON.stringify(makeItem(savedPhotos)),
    });
    result = await render(<EditItemScreen />);
    activeTree = result;
    expect([...mockPhotoValues.entries()]).toEqual([
      [1, savedPhotos.imageUrl],
      [2, savedPhotos.imageUrl2],
      [3, savedPhotos.imageUrl3],
      [4, savedPhotos.imageUrl4],
      [5, savedPhotos.imageUrl5],
    ]);
  });

  it("calls fetch with imageBase64 body and slot=1 when slot-1 photo is changed", async () => {
    const fakeBase64 = "ZmFrZWJhc2U2NA==";
    mockReadAsStringAsync.mockResolvedValue(fakeBase64);
    mockFetch.mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ imageUrl: "https://example.com/photo.jpg" }),
    });

    const item = makeItem();
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

    const EditItemScreen = getEditItemScreen();
    const result = await render(<EditItemScreen />);
    activeTree = result;

    await act(async () => { mockPhotoCbs.slot1!("file:///new/photo.jpg"); });
    const saveBtn = findPressable(result.root!, "Save Details");

    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/photo"),
      expect.objectContaining({
        method: "PATCH",
        body: expect.stringContaining(fakeBase64),
      }),
    );

    // No error banner shown after a successful upload.
    expect(
      hasText(result.root!, "Could not save changes") ||
      hasText(result.root!, "Admin session expired")
    ).toBe(false);
  });

  it("reads the photo URI from expo-file-system/legacy with base64 encoding", async () => {
    const photoUri = "file:///tmp/upload-test.jpg";
    mockReadAsStringAsync.mockResolvedValue("aGVsbG8=");
    mockFetch.mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ imageUrl: "https://example.com/photo.jpg" }),
    });

    const item = makeItem();
    const { useLocalSearchParams } = require("expo-router") as {
      useLocalSearchParams: jest.Mock;
    };
    useLocalSearchParams.mockReturnValue({ item: JSON.stringify(item) });

    const EditItemScreen = getEditItemScreen();
    const result = await render(<EditItemScreen />);
    activeTree = result;

    await act(async () => { mockPhotoCbs.slot1!(photoUri); });
    const saveBtn = findPressable(result.root!, "Save Details");

    await act(async () => { fireEvent.press(saveBtn!); });
    await flushPromises();

    expect(mockReadAsStringAsync).toHaveBeenCalledWith(
      photoUri,
      expect.objectContaining({ encoding: "base64" }),
    );
  });
});
