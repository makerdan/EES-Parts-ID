/**
 * Tests that the three admin nav rows in the "People & System" section
 * of UploadScreen render correctly and navigate to the right routes.
 *
 * ## What & Why
 *
 * The Dashboard, AI Log, and Inbox rows in upload.tsx (lines ~3251-3271)
 * are the sole entry points for those admin screens. This suite confirms:
 *
 *   1. All three rows appear when isAdmin=true and the People section is active.
 *   2. Each row calls router.push with the correct route when tapped.
 *   3. Non-admin users see the lock screen ("Admin Access Required"), not the rows.
 *
 * ## Approach
 *
 * § 1 — Source inspection: locks the route constants against the raw source
 *        so a route rename is caught before any component mount.
 *
 * § 2 — Component mount: renders the real UploadScreen, taps the "People &
 *        System" hub card to transition to activeSection="people", then
 *        asserts each nav row is visible and tappable.
 *
 * § 3 — Navigation: asserts router.push is called with the expected path
 *        for each nav row.
 *
 * § 4 — Non-admin gate: renders with isAdmin=false and asserts the lock
 *        screen appears instead of the nav rows.
 */

// Required for act() to work in the node test environment.
// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import * as fs from "fs";
import * as path from "path";
import React from "react";
import { render, act, fireEvent } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";

// ── Source path ───────────────────────────────────────────────────────────────

const UPLOAD_PATH = path.resolve(__dirname, "../app/(tabs)/upload.tsx");

// ── expo-router ───────────────────────────────────────────────────────────────

const mockRouterPush = jest.fn();
let mockTabPressListener: (() => void) | undefined;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockRouterPush, replace: jest.fn(), navigate: jest.fn() }),
  useNavigation: () => ({
    addListener: (_event: string, listener: () => void) => {
      mockTabPressListener = listener;
      return jest.fn();
    },
  }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));

// ── @react-native-async-storage/async-storage ─────────────────────────────────

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem:     jest.fn().mockResolvedValue(null),
  setItem:     jest.fn().mockResolvedValue(undefined),
  removeItem:  jest.fn().mockResolvedValue(undefined),
  multiRemove: jest.fn().mockResolvedValue(undefined),
}));

// ── @workspace/api-client-react ───────────────────────────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  useListInventory: jest.fn(() => ({
    data: null,
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  })),
  setAuthTokenGetter: jest.fn(),
  setBaseUrl: jest.fn(),
}));

// ── expo-document-picker ──────────────────────────────────────────────────────

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn().mockResolvedValue({ canceled: true }),
}));

// ── expo-file-system ──────────────────────────────────────────────────────────

jest.mock("expo-file-system", () => ({
  readAsStringAsync: jest.fn().mockResolvedValue(""),
  File: class {
    uri: string;
    constructor(u: string) { this.uri = u; }
    async text() { return ""; }
    async arrayBuffer() { return new ArrayBuffer(0); }
  },
  Paths: { cache: "/tmp/cache" },
}));

// ── expo-sharing ──────────────────────────────────────────────────────────────

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(false),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

// ── @expo/vector-icons ────────────────────────────────────────────────────────

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
  MaterialCommunityIcons: () => null,
}));

// ── read-excel-file/universal ─────────────────────────────────────────────────

jest.mock("read-excel-file/universal", () => ({
  readSheet: jest.fn().mockResolvedValue([]),
}));

// ── @/hooks/useApiStatus ──────────────────────────────────────────────────────

jest.mock("@/hooks/useApiStatus", () => ({
  useApiStatus: jest.fn(() => ({
    status: "ok",
    restarting: false,
    triggerRestart: jest.fn(),
    checkStatus: jest.fn().mockResolvedValue(undefined),
    bots: {},
    probeSingleBot: jest.fn().mockResolvedValue(undefined),
  })),
}));

// ── @/hooks/useColors ─────────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ── @/utils/adminUserActions ──────────────────────────────────────────────────

jest.mock("@/utils/adminUserActions", () => ({
  fetchAdminUsers: jest.fn().mockResolvedValue(undefined),
  handleUserAction: jest.fn().mockResolvedValue(undefined),
}));

// ── @/utils/apiBase ───────────────────────────────────────────────────────────

jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://localhost:3001/api" }));

// ── @/utils/useTrackScreen ────────────────────────────────────────────────────

jest.mock("@/utils/useTrackScreen", () => ({ useTrackScreen: jest.fn() }));

// ── @/utils/expandDescHandlers ────────────────────────────────────────────────

jest.mock("@/utils/expandDescHandlers", () => ({
  applyDiscardAll: jest.fn(),
  runSaveAll: jest.fn().mockResolvedValue(undefined),
}));

// ── @/utils/binSkipLogic ──────────────────────────────────────────────────────

jest.mock("@/utils/binSkipLogic", () => ({
  activeReplacementCount: jest.fn().mockReturnValue(0),
  preservedBinCount: jest.fn().mockReturnValue(0),
  serializeToCsv: jest.fn().mockReturnValue(""),
  toggleSkipAll: jest.fn((_rows: unknown, _v: unknown) => []),
  toggleSkipRow: jest.fn((_rows: unknown, _i: unknown) => []),
}));

// ── @/utils/exportCsv ─────────────────────────────────────────────────────────

jest.mock("@/utils/exportCsv", () => ({
  serializeInventoryToCsv: jest.fn().mockReturnValue(""),
}));

// ── @/styles/shared ───────────────────────────────────────────────────────────

jest.mock("@/styles/shared", () => ({ secondaryBtnBase: {} }));

// ── Child components ──────────────────────────────────────────────────────────

jest.mock("@/components/AddPartForm",       () => ({ AddPartForm:       () => null }));
jest.mock("@/components/BarcodeAddPart",    () => ({ BarcodeAddPart:    () => null }));
jest.mock("@/components/BinEditor",         () => ({ BinEditor:         () => null }));
jest.mock("@/components/BulkShelfAssign",   () => ({ BulkShelfAssign:   () => null }));
jest.mock("@/components/CatalogPdfUpload",  () => ({
  CatalogPdfUpload: () => require("react").createElement(require("react-native").Text, null, "PDF Catalog Import"),
}));
jest.mock("@/components/KeyboardDoneInput", () => ({ KeyboardDoneInput: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children) }));
jest.mock("@/components/MeasurePartScreen", () => ({ MeasurePartScreen: () => null }));
jest.mock("@/components/ReferenceModal",    () => ({ ReferenceModal:    () => null }));
jest.mock("@/components/ShelfCatalogEntry", () => ({ ShelfCatalogEntry: () => null }));
jest.mock("@/components/UserAdminButtonRow",() => ({ UserAdminButtonRow: () => null }));

// ── AppContext — mapped by jest.config.js to __mocks__/contexts/AppContext.js ──

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useApp } = require("@/contexts/AppContext") as { useApp: jest.Mock };

function makeAppMock(overrides: Record<string, unknown> = {}) {
  return {
    settings: {
      textSize: "normal" as const,
      defaultConfidenceThreshold: 50,
      themeMode: "system" as const,
      shelfViewEnabled: true,
      scanSound: true,
      dimensionUnit: "mm" as const,
    },
    updateSetting: jest.fn(),
    logout: jest.fn(),
    logoutAdmin: jest.fn(),
    clearCache: jest.fn(),
    isLoading: false,
    isAdmin: false,
    adminToken: null as string | null,
    registerLogoutHandler: jest.fn(() => () => {}),
    setPendingMapFocus: jest.fn(),
    showToast: jest.fn(),
    setPinnedParts: jest.fn(),
    pendingMeasureSearch: null,
    setPendingMeasureSearch: jest.fn(),
    pendingInventorySearch: null,
    setPendingInventorySearch: jest.fn(),
    textFontScale: 1.0,
    pinnedParts: [],
    approvalStatus: "approved" as const,
    ...overrides,
  };
}

// ── Render helpers ────────────────────────────────────────────────────────────

const ReactNativeModule = require("react-native") as typeof import("react-native");
const originalDimensionsHook = ReactNativeModule.useWindowDimensions;
let viewport: ReturnType<typeof originalDimensionsHook> = {
  width: 1024,
  height: 800,
  scale: 1,
  fontScale: 1,
  densityDpi: 160,
};

beforeAll(() => {
  ReactNativeModule.useWindowDimensions = () => viewport;
});

afterAll(() => {
  ReactNativeModule.useWindowDimensions = originalDimensionsHook;
});

async function renderComponent(ui: React.ReactElement) {
  const result = await render(ui);
  await act(async () => { await Promise.resolve(); });
  return result;
}

function flattenTestStyle(style: unknown): Record<string, unknown> {
  const entries = Array.isArray(style) ? style.flat(Infinity) : [style];
  return entries.reduce<Record<string, unknown>>((merged, entry) => {
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      Object.assign(merged, entry);
    }
    return merged;
  }, {});
}

function nodeWithId(result: Awaited<ReturnType<typeof render>>, id: string) {
  // Query the mounted host and fail with its ID/tree if missing or duplicated.
  return result.getByTestId(id);
}

const flushPromises = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});

// ── Instance-tree helpers ─────────────────────────────────────────────────────

type Inst = TestInstance;

function instText(node: Inst | string): string {
  if (typeof node === "string") return node;
  return (node.children ?? []).map((c: Inst | string) => instText(c as Inst | string)).join("");
}

function hasText(root: Inst, text: string): boolean {
  return instText(root).includes(text);
}

function findPressable(root: Inst, label: string): Inst | null {
  return (
    root.queryAll((n: TestInstance) => (n.type as string) === "rn-pressable", { includeSelf: true })
        .find((n: Inst) => instText(n).includes(label)) ?? null
  );
}

// ── Per-test teardown ─────────────────────────────────────────────────────────

let activeTree: Awaited<ReturnType<typeof render>> | null = null;

afterEach(async () => {
  if (activeTree) {
    await act(async () => { activeTree!.unmount(); });
    activeTree = null;
  }
  mockRouterPush.mockClear();
  mockTabPressListener = undefined;
  jest.clearAllMocks();
  viewport = { width: 1024, height: 800, scale: 1, fontScale: 1, densityDpi: 160 };
});

// ── Component under test ──────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-require-imports
const UploadScreen = (require("../app/(tabs)/upload") as { default: React.ComponentType }).default;

// ── Helper: render as admin and tap "People & System" to open the section ─────

async function renderAdminPeopleSection(tab: "people" | "operations" | "analytics" = "people") {
  const result = await renderAdminHub();
  const peopleCard = findPressable(result.root!, "People & System");
  await act(async () => { fireEvent.press(peopleCard!); });
  await flushPromises();
  await selectWorkflow(result, tab);
  return result;
}

async function selectWorkflow(result: Awaited<ReturnType<typeof render>>, id: string) {
  const tab = result.root!.queryAll(n => n.props.testID === `admin-workflow-${id}`, { includeSelf: true })[0];
  expect(tab).toBeDefined();
  await act(async () => { await fireEvent.press(tab!); });
  await flushPromises();
}

async function renderAdminHub() {
  useApp.mockReturnValue(makeAppMock({ isAdmin: true, adminToken: "tok-abc" }));
  activeTree = await renderComponent(React.createElement(UploadScreen));
  return activeTree;
}

// =============================================================================
// § 1 — Source inspection: nav row routes are correct in upload.tsx
// =============================================================================

describe("UploadScreen source — admin nav row routes", () => {
  let source: string;
  beforeAll(() => { source = fs.readFileSync(UPLOAD_PATH, "utf8"); });

  it("has a pressable that pushes /admin", () => {
    expect(source).toMatch(/router\.push\(["']\/admin["']\)/);
  });

  it("has a pressable that pushes /admin-inbox", () => {
    expect(source).toMatch(/router\.push\(["']\/admin-inbox["']\)/);
  });

  it("has a pressable that pushes /ai-log", () => {
    expect(source).toMatch(/router\.push\(["']\/ai-log["']\)/);
  });

  it("all three nav rows are inside the people section branch", () => {
    const peopleIdx = source.indexOf("People & System section");
    expect(peopleIdx).toBeGreaterThan(-1);
    const afterPeople = source.slice(peopleIdx);
    expect(afterPeople).toMatch(/router\.push\(["']\/admin["']\)/);
    expect(afterPeople).toMatch(/router\.push\(["']\/admin-inbox["']\)/);
    expect(afterPeople).toMatch(/router\.push\(["']\/ai-log["']\)/);
  });
});

// =============================================================================
// § 2 — Component mount: nav rows appear in the People section for admins
// =============================================================================

describe("UploadScreen — admin nav rows visible when isAdmin=true", () => {
  it("shows 'Admin Dashboard' in Analytics", async () => {
    const result = await renderAdminPeopleSection("analytics");
    expect(hasText(result.root!, "Admin Dashboard")).toBe(true);
  });

  it("shows 'Inbox' row in the People section", async () => {
    const result = await renderAdminPeopleSection();
    expect(hasText(result.root!, "Inbox")).toBe(true);
  });

  it("shows 'AI Log' in Operations & Logs", async () => {
    const result = await renderAdminPeopleSection("operations");
    expect(hasText(result.root!, "AI Log")).toBe(true);
  });

  it("separates People, Operations and Analytics tools", async () => {
    const result = await renderAdminPeopleSection();
    expect(findPressable(result.root!, "Inbox")).not.toBeNull();
    expect(hasText(result.root!, "User Management")).toBe(true);
    expect(findPressable(result.root!, "Admin Dashboard")).toBeNull();
    expect(findPressable(result.root!, "AI Log")).toBeNull();
    await selectWorkflow(result, "operations");
    expect(findPressable(result.root!, "AI Log")).not.toBeNull();
    expect(hasText(result.root!, "SQL Query")).toBe(true);
    expect(hasText(result.root!, "Database Backup")).toBe(true);
    expect(hasText(result.root!, "Audit Log")).toBe(true);
    expect(hasText(result.root!, "User Management")).toBe(false);
    await selectWorkflow(result, "analytics");
    expect(findPressable(result.root!, "Admin Dashboard")).not.toBeNull();
    expect(hasText(result.root!, "SQL Query")).toBe(false);
  });
});

// =============================================================================
// § 3 — Hub recovery and accessibility
// =============================================================================

describe("UploadScreen — admin hub section recovery", () => {
  it("keeps workflow choices, accessible touch targets and all relocated tools reachable", async () => {
    const result = await renderAdminHub();
    const press = async (text: string) => {
      const control = text === "Back to Admin Hub"
        ? result.root!.queryAll(n => n.props.accessibilityLabel === text, { includeSelf: true })[0]
        : findPressable(result.root!, text);
      expect(control).toBeTruthy();
      await act(async () => { await fireEvent.press(control!); });
      await flushPromises();
    };
    await press("AI & Enrichment");
    for (const label of ["Enrichment Coverage", "Measurement Enrichment", "Quick Enrich", "Expand Descriptions", "Database Description Expansion", "Enrich All"]) {
      expect(hasText(result.root!, label)).toBe(true);
    }
    expect(hasText(result.root!, "SQL Query")).toBe(false);
    expect(hasText(result.root!, "AI Status")).toBe(false);
    expect(hasText(result.root!, "PDF Catalog Import")).toBe(false);
    await selectWorkflow(result, "setup");
    expect(hasText(result.root!, "AI Status")).toBe(true);
    expect(hasText(result.root!, "Enrichment Coverage")).toBe(false);
    const tabs = result.root!.queryAll(n => (n.type as string) === "rn-pressable" && n.props.accessibilityRole === "tab", { includeSelf: true });
    expect(tabs).toHaveLength(2);
    for (const tab of tabs) expect(flattenTestStyle(tab.props.style).minHeight).toBe(44);
    expect(tabs.find(tab => tab.props.accessibilityLabel === "AI Setup")?.props.accessibilityState).toEqual({ selected: true });
    await press("Back to Admin Hub");
    await press("Warehouse");
    expect(hasText(result.root!, "Measure Part")).toBe(true);
    expect(hasText(result.root!, "Export CSV")).toBe(true);
    expect(hasText(result.root!, "Shelf Catalog Entry")).toBe(false);
    expect(hasText(result.root!, "SQL Query")).toBe(false);
    expect(hasText(result.root!, "Enrich All")).toBe(false);
    await selectWorkflow(result, "scanning");
    expect(hasText(result.root!, "Shelf Catalog Entry")).toBe(true);
    expect(hasText(result.root!, "Bulk Assign by Shelf")).toBe(true);
    expect(hasText(result.root!, "Scan to Assign Barcode")).toBe(true);
    expect(hasText(result.root!, "Export CSV")).toBe(false);
    await press("Back to Admin Hub");
    await press("AI & Enrichment");
    expect(hasText(result.root!, "AI Status")).toBe(true);
    await press("Back to Admin Hub");
    await press("Warehouse");
    expect(hasText(result.root!, "Shelf Catalog Entry")).toBe(true);
    await press("Back to Admin Hub");
    await press("Data Import");
    expect(hasText(result.root!, "Catalog")).toBe(true);
    expect(hasText(result.root!, "PDF Catalog Import")).toBe(true);
    expect(hasText(result.root!, "Floor Plan")).toBe(true);
    expect(result.root!.queryAll(n => n.props.accessibilityRole === "tab", { includeSelf: true })).toHaveLength(0);
  });

  it("returns to the Admin Hub when the bottom Admin tab is pressed", async () => {
    const result = await renderAdminPeopleSection("analytics");
    expect(hasText(result.root!, "Admin Dashboard")).toBe(true);
    expect(mockTabPressListener).toBeDefined();

    await act(async () => {
      mockTabPressListener!();
    });
    await flushPromises();

    expect(hasText(result.root!, "Admin Hub")).toBe(true);
    expect(hasText(result.root!, "Admin Dashboard")).toBe(false);
  });

  it("keeps the selected section visible and offers retry when persistence fails", async () => {
    const storage = jest.requireMock("@react-native-async-storage/async-storage") as {
      setItem: jest.Mock;
    };
    storage.setItem.mockRejectedValueOnce(new Error("storage unavailable"));

    const result = await renderAdminHub();
    const importCard = findPressable(result.root!, "Data Import");
    await act(async () => { fireEvent.press(importCard!); });
    await flushPromises();

    expect(hasText(result.root!, "Import File")).toBe(true);
    expect(hasText(result.root!, "Could not save your place — retry")).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith("admin_activeSection", "import");

    storage.setItem.mockResolvedValue(undefined);
    const retry = findPressable(result.root!, "Retry");
    await act(async () => { fireEvent.press(retry!); });
    await flushPromises();

    expect(hasText(result.root!, "Could not save your place — retry")).toBe(false);
    expect(storage.setItem).toHaveBeenLastCalledWith("admin_activeSection", "import");

    const storageWithRemove = jest.requireMock("@react-native-async-storage/async-storage") as {
      removeItem: jest.Mock;
    };
    storageWithRemove.removeItem.mockRejectedValueOnce(new Error("storage unavailable"));
    const backControl = result.root!.queryAll(
      (node) =>
        (node.type as string) === "rn-pressable" &&
        node.props.accessibilityLabel === "Back to Admin Hub",
      { includeSelf: true },
    );
    await act(async () => { fireEvent.press(backControl[0]!); });
    await flushPromises();

    expect(hasText(result.root!, "Admin Hub")).toBe(true);
    expect(hasText(result.root!, "Could not save your place — retry")).toBe(true);

    storageWithRemove.removeItem.mockResolvedValue(undefined);
    const removeRetry = findPressable(result.root!, "Retry");
    await act(async () => { fireEvent.press(removeRetry!); });
    await flushPromises();
    expect(hasText(result.root!, "Could not save your place — retry")).toBe(false);
  });

  it("restores the persisted section after the hub mounts", async () => {
    const storage = jest.requireMock("@react-native-async-storage/async-storage") as {
      getItem: jest.Mock;
    };
    // Other account-scoped reads may start first; storage values belong to keys,
    // not to whichever effect happens to request them first.
    storage.getItem.mockImplementation((key: string) =>
      Promise.resolve(key === "admin_activeSection" ? "warehouse" : null));
    try {
      const result = await renderAdminHub();
      await flushPromises();
      expect(storage.getItem).toHaveBeenCalledWith("admin_activeSection");
      expect(hasText(result.root!, "Measure Part")).toBe(true);
    } finally {
      storage.getItem.mockResolvedValue(null);
    }
  });

  it("gives each section card and the back control explicit accessible semantics", async () => {
    const result = await renderAdminHub();
    const expectedCards = [
      ["Data Import", "Open Data Import section"],
      ["AI & Enrichment", "Open AI and Enrichment section"],
      ["Warehouse", "Open Warehouse section"],
      ["People & System", "Open People and System section"],
    ];

    for (const [visibleLabel, accessibilityLabel] of expectedCards as Array<[string, string]>) {
      const card = findPressable(result.root!, visibleLabel);
      expect(card?.props.accessibilityRole).toBe("button");
      expect(card?.props.accessibilityLabel).toBe(accessibilityLabel);
      expect(card?.props.accessibilityState).toEqual({ selected: false });
    }

    const importCard = findPressable(result.root!, "Data Import");
    await act(async () => { fireEvent.press(importCard!); });
    await flushPromises();
    const backControl = result.root!.queryAll(
      (node) =>
        (node.type as string) === "rn-pressable" &&
        node.props.accessibilityLabel === "Back to Admin Hub",
      { includeSelf: true },
    );
    expect(backControl).toHaveLength(1);
    expect(backControl[0]?.props.accessibilityRole).toBe("button");
  });
});

describe("UploadScreen — responsive Admin sub-tab header", () => {
  const sections = [
    ["Data Import", "Data Import"],
    ["AI & Enrichment", "AI & Enrichment"],
    ["Warehouse", "Warehouse"],
    ["People & System", "People & System"],
  ] as const;

  it("stacks the title and status actions on narrow web widths for every Admin section", async () => {
    viewport = { width: 375, height: 800, scale: 1, fontScale: 1, densityDpi: 160 };
    const result = await renderAdminHub();

    for (const [cardLabel, sectionTitle] of sections) {
      const card = findPressable(result.root!, cardLabel);
      await act(async () => { fireEvent.press(card!); });
      await flushPromises();

      expect(hasText(result.root!, "🛡 Admin")).toBe(true);
      expect(hasText(result.root!, sectionTitle)).toBe(true);

      const headerRow = nodeWithId(result, "admin-header-row");
      const headerActions = nodeWithId(result, "admin-header-actions");
      expect(flattenTestStyle(headerRow?.props.style)).toMatchObject({
        flexDirection: "column",
        alignItems: "stretch",
      });
      expect(flattenTestStyle(headerActions?.props.style)).toMatchObject({
        width: "100%",
        maxWidth: "100%",
        justifyContent: "flex-end",
      });

      const backControl = result.root!.queryAll(
        node => node.props.accessibilityLabel === "Back to Admin Hub",
        { includeSelf: true },
      )[0];
      const apiStatus = result.root!.queryAll(
        node => typeof node.props.accessibilityLabel === "string" &&
          node.props.accessibilityLabel.startsWith("API status:"),
        { includeSelf: true },
      )[0];
      const restartApi = result.root!.queryAll(
        node => node.props.accessibilityLabel === "Restart API",
        { includeSelf: true },
      )[0];
      expect(backControl?.props.accessibilityRole).toBe("button");
      expect(apiStatus?.props.accessibilityRole).toBe("button");
      expect(restartApi?.props.accessibilityRole).toBe("button");

      await act(async () => { fireEvent.press(backControl!); });
      await flushPromises();
    }
  });

  it("keeps the existing single-row header at standard web widths", async () => {
    viewport = { width: 1024, height: 800, scale: 1, fontScale: 1, densityDpi: 160 };
    const result = await renderAdminHub();
    const card = findPressable(result.root!, "Data Import");
    await act(async () => { fireEvent.press(card!); });
    await flushPromises();

    const headerRow = nodeWithId(result, "admin-header-row");
    expect(flattenTestStyle(headerRow?.props.style)).toMatchObject({
      flexDirection: "row",
      justifyContent: "space-between",
    });
    expect(result.root!.queryAll(
      node => node.props.accessibilityLabel === "Back to Admin Hub",
      { includeSelf: true },
    )).toHaveLength(1);
    expect(hasText(result.root!, "● API: healthy")).toBe(true);
    expect(hasText(result.root!, "Restart API")).toBe(true);
  });
});

// =============================================================================
// § 4 — Navigation: each row pushes the correct route
// =============================================================================

describe("UploadScreen — populated shared header bounds", () => {
  // Configure the same mapped module instance that UploadScreen imports.
  const { useApiHealth } = require("@/contexts/ApiHealthContext") as {
    useApiHealth: jest.Mock;
  };
  const originalHealthImplementation = useApiHealth.getMockImplementation();
  const originalPlatform = ReactNativeModule.Platform.OS;
  const bots = {
    "Gemini-3.1-Pro": "ok",
    "Claude-Sonnet-4.5": "timeout",
    "Gemini-2.5-Pro": "error",
    "Claude-Haiku-4.5": "404",
  };
  let health: Record<string, unknown>;

  beforeEach(() => {
    ReactNativeModule.Platform.OS = "web";
    health = {
      status: "ok", checking: false, lastCheckedAt: null,
      restarting: false, restartState: "idle", bots,
      triggerRestart: jest.fn().mockResolvedValue("recovered"),
      dismissRestartNotice: jest.fn(),
      checkStatus: jest.fn().mockResolvedValue(undefined),
      probeSingleBot: jest.fn().mockResolvedValue(undefined),
    };
    useApiHealth.mockReturnValue(health);
  });

  afterEach(() => {
    ReactNativeModule.Platform.OS = originalPlatform;
    useApiHealth.mockImplementation(originalHealthImplementation);
  });

  function expectBoundedStatusColumn(style: Record<string, unknown>) {
    expect(style).toMatchObject({ flexShrink: 1, minWidth: 0, maxWidth: "100%" });
  }

  it.each([
    [320, 720], [390, 844], [599, 800], [600, 800],
    [601, 800], [1440, 900], [844, 390],
  ])("bounds populated web controls and preserves section reentry at %ix%i", async (width, height) => {
    viewport = { width, height, scale: 1, fontScale: 1, densityDpi: 160 };
    const result = await renderAdminHub();
    expect(useApiHealth).toHaveLastReturnedWith(health);
    const sections = [
      ["Data Import", "PDF Catalog Import"],
      ["AI & Enrichment", "Enrichment Coverage"],
      ["Warehouse", "Measure Part"],
      ["People & System", "User Management"],
    ] as const;
    for (const [section, tool] of sections) {
      const card = findPressable(result.root!, section);
      expect(card?.props.accessibilityRole).toBe("button");
      await act(async () => { await fireEvent.press(card!); });
      await flushPromises();

      expect(hasText(result.root!, "🛡 Admin")).toBe(true);
      expect(hasText(result.root!, section!)).toBe(true);
      expect(hasText(result.root!, tool!)).toBe(true);
      const columnStyle = flattenTestStyle(nodeWithId(result, "admin-status-column").props.style);
      expectBoundedStatusColumn(columnStyle);
      expect(flattenTestStyle(nodeWithId(result, "admin-provider-controls").props.style))
        .toMatchObject({ alignSelf: "stretch", minWidth: 0, maxWidth: "100%" });
      expect(flattenTestStyle(nodeWithId(result, "admin-provider-row").props.style))
        .toMatchObject({ flexWrap: "wrap" });
      expect(flattenTestStyle(nodeWithId(result, "admin-header-row").props.style).flexDirection)
        .toBe(width <= 600 ? "column" : "row");
      for (const [name, status] of Object.entries(bots)) {
        const control = result.root!.queryAll(n =>
          (n.type as string) === "rn-pressable" &&
          n.props.accessibilityLabel?.startsWith(`${name}: ${status}`),
        { includeSelf: true });
        expect(control).toHaveLength(1);
        expect(control[0]?.props.accessibilityRole).toBe("button");
        expect(typeof control[0]?.props.onPress).toBe("function");
      }
      for (const label of ["Restart API", "Back to Admin Hub"]) {
        expect(result.root!.queryAll(n => n.props.accessibilityLabel === label,
          { includeSelf: true })[0]?.props.accessibilityRole).toBe("button");
      }
      expect(hasText(result.root!, "● API: healthy")).toBe(true);
      const back = result.root!.queryAll(n => n.props.accessibilityLabel === "Back to Admin Hub",
        { includeSelf: true })[0];
      await act(async () => { await fireEvent.press(back!); });
      await flushPromises();
      expect(hasText(result.root!, "Admin Hub")).toBe(true);
    }
    expect(health.triggerRestart).not.toHaveBeenCalled();
    expect(health.probeSingleBot).not.toHaveBeenCalled();
  });

  it("detects an isolated omission of the web max-content boundary", async () => {
    viewport = { width: 390, height: 844, scale: 1, fontScale: 1, densityDpi: 160 };
    const result = await renderAdminHub();
    const style = flattenTestStyle(nodeWithId(result, "admin-status-column").props.style);
    expectBoundedStatusColumn(style);
    // Clone only the mounted style contract; never regress the live preview.
    const oldContract = { ...style };
    delete oldContract.maxWidth;
    delete oldContract.flexShrink;
    expect(() => expectBoundedStatusColumn(oldContract)).toThrow();
  });

  it("preserves native status column sizing and provider layout", async () => {
    ReactNativeModule.Platform.OS = "ios";
    const result = await renderAdminHub();
    expect(flattenTestStyle(nodeWithId(result, "admin-status-column").props.style))
      .toEqual({ alignItems: "flex-end", gap: 4 });
    expect(flattenTestStyle(nodeWithId(result, "admin-provider-controls").props.style))
      .toEqual({});
    expect(flattenTestStyle(nodeWithId(result, "admin-provider-row").props.style).flexWrap)
      .toBe("wrap");
  });
});

describe("UploadScreen — admin nav rows navigate to correct routes", () => {
  it("tapping 'Admin Dashboard' calls router.push('/admin')", async () => {
    const result = await renderAdminPeopleSection("analytics");
    const row = findPressable(result.root!, "Admin Dashboard");
    await act(async () => { fireEvent.press(row!); });
    expect(mockRouterPush).toHaveBeenCalledWith("/admin");
  });

  it("tapping 'Inbox' calls router.push('/admin-inbox')", async () => {
    const result = await renderAdminPeopleSection();
    const row = findPressable(result.root!, "Inbox");
    await act(async () => { fireEvent.press(row!); });
    expect(mockRouterPush).toHaveBeenCalledWith("/admin-inbox");
  });

  it("tapping 'AI Log' calls router.push('/ai-log')", async () => {
    const result = await renderAdminPeopleSection("operations");
    const row = findPressable(result.root!, "AI Log");
    await act(async () => { fireEvent.press(row!); });
    expect(mockRouterPush).toHaveBeenCalledWith("/ai-log");
  });
});

// =============================================================================
// § 4 — Non-admin gate: lock screen is shown instead of nav rows
// =============================================================================

describe("UploadScreen — non-admin sees lock screen, not nav rows", () => {
  it("shows 'Admin Access Required' when isAdmin=false", async () => {
    useApp.mockReturnValue(makeAppMock({ isAdmin: false, adminToken: null }));
    activeTree = await renderComponent(React.createElement(UploadScreen));
    await flushPromises();
    expect(hasText(activeTree!.root!, "Admin Access Required")).toBe(true);
  });

  it("does NOT show the 'Admin Dashboard' nav row when isAdmin=false", async () => {
    useApp.mockReturnValue(makeAppMock({ isAdmin: false, adminToken: null }));
    activeTree = await renderComponent(React.createElement(UploadScreen));
    await flushPromises();
    expect(hasText(activeTree!.root!, "Admin Dashboard")).toBe(false);
  });

  it("does NOT show the 'Inbox' nav row when isAdmin=false", async () => {
    useApp.mockReturnValue(makeAppMock({ isAdmin: false, adminToken: null }));
    activeTree = await renderComponent(React.createElement(UploadScreen));
    await flushPromises();
    expect(hasText(activeTree!.root!, "Inbox")).toBe(false);
  });

  it("does NOT show the 'AI Log' nav row when isAdmin=false", async () => {
    useApp.mockReturnValue(makeAppMock({ isAdmin: false, adminToken: null }));
    activeTree = await renderComponent(React.createElement(UploadScreen));
    await flushPromises();
    expect(hasText(activeTree!.root!, "AI Log")).toBe(false);
  });
});
