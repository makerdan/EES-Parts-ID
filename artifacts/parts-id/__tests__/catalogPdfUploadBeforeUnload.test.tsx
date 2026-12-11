/**
 * @jest-environment node
 *
 * Verifies that CatalogPdfUpload attaches a window.beforeunload handler when
 * an upload is in progress on web, and removes it when the upload finishes.
 */

// @ts-ignore — required for act() to work correctly in the node environment
global.IS_REACT_ACT_ENVIRONMENT = true;

// ── expo-router ────────────────────────────────────────────────────────────────

const mockNavigationAddListener = jest.fn(() => jest.fn());
const mockNavigationDispatch = jest.fn();

jest.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  useRouter: () => ({ push: jest.fn() }),
  useNavigation: () => ({
    addListener: mockNavigationAddListener,
    dispatch: mockNavigationDispatch,
  }),
}));

// ── expo-document-picker ──────────────────────────────────────────────────────

const mockGetDocumentAsync = jest.fn();

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args),
}));

// ── expo-keep-awake ───────────────────────────────────────────────────────────

jest.mock("expo-keep-awake", () => ({
  activateKeepAwake: jest.fn(),
  deactivateKeepAwake: jest.fn(),
}));

// ── expo-file-system/legacy ───────────────────────────────────────────────────

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///mock-cache/",
  EncodingType: { UTF8: "utf8", Base64: "base64" },
  FileSystemUploadType: { BINARY_CONTENT: "BINARY_CONTENT" },
  FileSystemSessionType: { BACKGROUND: "BACKGROUND" },
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  createUploadTask: jest.fn(),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true, size: 512 }),
  readAsStringAsync: jest.fn().mockResolvedValue(""),
}));

// ── @/hooks/useColors ─────────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ── @/utils/readPdfAsBase64 ────────────────────────────────────────────────────

const mockReadPdfAsBytes = jest.fn<Promise<Uint8Array>, [string, File?]>();

jest.mock("@/utils/readPdfAsBase64", () => ({
  readPdfAsBytes: (...args: unknown[]) =>
    mockReadPdfAsBytes(...(args as [string, File?])),
  toFriendlyReadError: (err: unknown) =>
    (err instanceof Error ? err.message : String(err)),
  InvalidPdfError: class InvalidPdfError extends Error {
    constructor() { super("The selected file is not a valid PDF."); this.name = "InvalidPdfError"; }
  },
  EncryptedPdfError: class EncryptedPdfError extends Error {
    constructor() { super("Password-protected PDFs are not supported."); this.name = "EncryptedPdfError"; }
  },
  PdfTooLargeError: class PdfTooLargeError extends Error {
    constructor() { super("PDF is too large (max 25 MB)."); this.name = "PdfTooLargeError"; }
  },
  MAX_PDF_BYTES: 25 * 1024 * 1024,
}));

// ── @/utils/splitPdfIntoChunks ────────────────────────────────────────────────

jest.mock("@/utils/splitPdfIntoChunks", () => ({
  splitPdfIntoChunks: jest.fn(),
  getOrSplitChunks: jest.fn(async (cached: unknown, bytes: unknown, _ppc: unknown, splitFn: unknown) => {
    if (cached !== null) return cached;
    return (splitFn as (b: unknown, n: unknown) => Promise<unknown>)(bytes, 20);
  }),
  PAGES_PER_CHUNK: 20,
}));

// ── @/utils/aiFallbackHeaders ─────────────────────────────────────────────────

jest.mock("@/utils/aiFallbackHeaders", () => ({
  shouldUseFallback: jest.fn(() => false),
}));

// ── @/components/KeyboardDoneInput ────────────────────────────────────────────

let capturedOnChangeText: ((v: string) => void) | null = null;

jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: (props: { onChangeText?: (v: string) => void; [k: string]: unknown }) => {
    capturedOnChangeText = props.onChangeText ?? null;
    return null;
  },
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }),
}));

// ── Suppress console errors for act() warnings ────────────────────────────────

let origConsoleError: typeof console.error;
beforeAll(() => {
  origConsoleError = console.error.bind(console);
  jest.spyOn(console, "error").mockImplementation(
    (msg: unknown, ...args: unknown[]) => {
      if (
        typeof msg === "string" &&
        (msg.includes("act("))
      ) return;
      origConsoleError(msg, ...args);
    },
  );
});
afterAll(() => { (console.error as jest.Mock).mockRestore?.(); });

// ── Imports (after all jest.mock declarations) ────────────────────────────────

import React from "react";
import { render, act, RenderResult, fireEvent, waitFor } from "@testing-library/react-native";
import { CatalogPdfUpload } from "../components/CatalogPdfUpload";

// ── Helpers ───────────────────────────────────────────────────────────────────

const PDF_MAGIC = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
function makePdfBytes(): Uint8Array { return PDF_MAGIC; }
function makeFile(bytes: Uint8Array): File {
  return new File([bytes.buffer as ArrayBuffer], "catalog.pdf", { type: "application/pdf" });
}

// TestInstance is the resolved node type from the test renderer.
// RenderResult["root"] is TestInstance | null; we accept a non-null root here.
type RootInstance = NonNullable<RenderResult["root"]>;
type Inst = ReturnType<RootInstance["queryAll"]>[0];
function instText(node: Inst | string): string {
  if (typeof node === "string") return node;
  return (node.children ?? []).map((c: Inst | string) => instText(c)).join("");
}
function findPressable(root: RootInstance, label: string): Inst | null {
  return (
    root
      .queryAll((n) => (n.type as string) === "rn-pressable", { includeSelf: true })
      .find((n) => instText(n).includes(label)) ?? null
  );
}
const flushPromises = () =>
  act(async () => {
    await new Promise<void>((res) => setTimeout(res, 0));
    await new Promise<void>((res) => setTimeout(res, 0));
    await new Promise<void>((res) => setTimeout(res, 0));
  });

// ── XHR mock ──────────────────────────────────────────────────────────────────

type XhrEventName = "load" | "error" | "abort";
interface MockXhr {
  open: jest.Mock;
  setRequestHeader: jest.Mock;
  send: jest.Mock;
  abort: jest.Mock;
  status: number;
  responseText: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  upload: { onprogress: ((ev: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  fireEvent(name: XhrEventName): void;
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe("CatalogPdfUpload — beforeunload guard on web", () => {
  let originalPlatformOS: string;
  let mockXhr: MockXhr;
  let mockAddEventListener: jest.Mock;
  let mockRemoveEventListener: jest.Mock;
  let activeTree: RenderResult | null = null;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    const { Platform } = require("react-native") as { Platform: { OS: string } };
    originalPlatformOS = Platform.OS;
    (Platform as { OS: string }).OS = "web";

    mockXhr = {
      open: jest.fn(),
      setRequestHeader: jest.fn(),
      send: jest.fn(),
      abort: jest.fn(),
      status: 200,
      responseText: "",
      onload: null,
      onerror: null,
      onabort: null,
      upload: { onprogress: null },
      fireEvent(name: XhrEventName) {
        const handler = this[`on${name}`] as (() => void) | null;
        if (handler) handler.call(this);
      },
    };
    (global as unknown as { XMLHttpRequest: jest.Mock }).XMLHttpRequest = jest.fn(() => mockXhr);

    mockAddEventListener = jest.fn();
    mockRemoveEventListener = jest.fn();
    (global as unknown as { window: { addEventListener: jest.Mock; removeEventListener: jest.Mock } }).window = {
      addEventListener: mockAddEventListener,
      removeEventListener: mockRemoveEventListener,
    };
    originalFetch = global.fetch;
    // A 404 means an older API does not offer durable sessions, so the
    // importer deliberately falls back to the legacy XHR transport.
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) } as Response);
  });

  afterEach(async () => {
    if (activeTree) {
      await activeTree.unmount();
      activeTree = null;
    }
    capturedOnChangeText = null;
    jest.clearAllMocks();
    delete (global as unknown as { window?: unknown }).window;
    const { Platform } = require("react-native") as { Platform: { OS: string } };
    (Platform as { OS: string }).OS = originalPlatformOS;
    delete (global as unknown as { XMLHttpRequest?: jest.Mock }).XMLHttpRequest;
    global.fetch = originalFetch;
  });

  async function startWebUpload(): Promise<{ result: RenderResult; handler: unknown }> {
    const pdfBytes = makePdfBytes();
    const file = makeFile(pdfBytes);
    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "blob:http://localhost/catalog.pdf", name: "catalog.pdf", file }],
    });
    mockReadPdfAsBytes.mockResolvedValueOnce(pdfBytes);

    const result = await render(
      <CatalogPdfUpload adminToken="admin-tok" onSessionExpired={jest.fn()} />,
    );
    activeTree = result;

    await fireEvent.press(findPressable(result.root!, "Choose PDF File")!);
    await waitFor(() => expect(capturedOnChangeText).not.toBeNull());
    await act(async () => { capturedOnChangeText!("ACME"); });
    await fireEvent.press(findPressable(result.root!, "Start Extraction")!);

    await waitFor(() => {
      expect(mockAddEventListener).toHaveBeenCalledWith("beforeunload", expect.any(Function));
    });
    const call = (mockAddEventListener.mock.calls as [string, unknown][]).find(
      ([event]) => event === "beforeunload",
    );
    return { result, handler: call![1] };
  }

  async function expectMatchingHandlerRemoved(handler: unknown): Promise<void> {
    await waitFor(() => {
      expect(mockRemoveEventListener).toHaveBeenCalledWith("beforeunload", handler);
    });
  }

  it("attaches a beforeunload handler when loading becomes true on web", async () => {
    await startWebUpload();
  });

  it("removes the beforeunload handler when loading becomes false after upload completes", async () => {
    const { handler } = await startWebUpload();

    mockXhr.status = 200;
    mockXhr.responseText = JSON.stringify({ jobId: "job-1", status: "processing" });
    await act(async () => { mockXhr.fireEvent("load"); });
    await expectMatchingHandlerRemoved(handler);
  });

  it("removes the matching beforeunload handler when the upload fails", async () => {
    const { handler } = await startWebUpload();

    mockXhr.status = 500;
    mockXhr.responseText = JSON.stringify({ error: "Upload rejected" });
    await act(async () => { mockXhr.fireEvent("load"); });
    await expectMatchingHandlerRemoved(handler);
  });

  it("removes the matching beforeunload handler when the upload is cancelled", async () => {
    const { result, handler } = await startWebUpload();

    await fireEvent.press(findPressable(result.root!, "Cancel")!);
    expect(mockXhr.abort).toHaveBeenCalledTimes(1);
    await act(async () => { mockXhr.fireEvent("abort"); });
    await expectMatchingHandlerRemoved(handler);
  });

  it("does not attach a beforeunload handler on native (Platform.OS = 'ios')", async () => {
    const { Platform } = require("react-native") as { Platform: { OS: string } };
    (Platform as { OS: string }).OS = "ios";

    const pdfBytes = makePdfBytes();
    const file = makeFile(pdfBytes);

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file:///catalog.pdf", name: "catalog.pdf", file }],
    });
    mockReadPdfAsBytes.mockResolvedValueOnce(pdfBytes);

    const mockUploadTask = {
      uploadAsync: jest.fn().mockResolvedValue({ status: 200, body: JSON.stringify({ jobId: "job-2", status: "processing" }) }),
    };
    const { createUploadTask } = require("expo-file-system/legacy") as {
      createUploadTask: jest.Mock;
    };
    createUploadTask.mockReturnValueOnce(mockUploadTask);

    const result = await render(
      <CatalogPdfUpload adminToken="admin-tok" onSessionExpired={jest.fn()} />,
    );
    activeTree = result;

    const pickBtn = findPressable(result.root!, "Choose PDF File");
    await act(async () => { fireEvent.press(pickBtn!); });
    await flushPromises();

    if (capturedOnChangeText) {
      await act(async () => { capturedOnChangeText!("ACME"); });
    }

    const startBtn = findPressable(result.root!, "Start Extraction");
    if (startBtn) {
      await act(async () => { fireEvent.press(startBtn); });
      await flushPromises();
    }

    const beforeunloadCalls = (mockAddEventListener.mock.calls as [string, unknown][]).filter(
      ([event]) => event === "beforeunload",
    );
    expect(beforeunloadCalls.length).toBe(0);
  });
});
