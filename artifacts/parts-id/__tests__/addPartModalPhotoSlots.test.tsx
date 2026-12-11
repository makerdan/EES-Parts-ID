// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";

const mockPhotoChanges = new Map<number, (uri: string | null) => void>();
const mockReadAsStringAsync = jest.fn().mockResolvedValue("photo-base64");

jest.mock("react-native", () => {
  const R = require("react") as typeof React;
  return require("./helpers/mapMocks").createReactNativeMock({
    Modal: (props: Record<string, unknown>) =>
      R.createElement("rn-modal", props, props.children as React.ReactNode),
  });
});

jest.mock("@expo/vector-icons", () => ({ Feather: () => null }));
jest.mock("expo-clipboard", () => ({ __esModule: true, default: { setStringAsync: jest.fn() } }));
jest.mock("expo-file-system/legacy", () => ({
  readAsStringAsync: (...args: unknown[]) => mockReadAsStringAsync(...args),
}));
jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());
jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://localhost:8080/api" }));
jest.mock("@/components/DismissKeyboard", () => ({
  DismissKeyboard: ({ children }: { children: React.ReactNode }) => children as React.ReactElement,
}));
jest.mock("@/components/KeyboardDoneInput", () => {
  const R = require("react");
  return {
    KeyboardDoneInput: (props: Record<string, unknown>) => R.createElement("rn-textinput", {
      ...props,
      testID: props.placeholder ?? "input",
    }),
  };
});
jest.mock("@/components/PartPhotoPicker", () => ({
  PartPhotoPicker: ({
    slot,
    onChange,
  }: {
    slot: number;
    onChange: (uri: string | null) => void;
  }) => {
    mockPhotoChanges.set(slot, onChange);
    return null;
  },
}));

import { AddPartModal } from "@/components/AddPartModal";

function textOf(node: TestInstance | string): string {
  if (typeof node === "string") return node;
  return (node.children ?? []).map((child) => textOf(child as TestInstance | string)).join("");
}

function findButton(root: TestInstance, label: string): TestInstance {
  const button = root
    .queryAll((node) => (node.type as string) === "rn-pressable", { includeSelf: true })
    .find((node) => textOf(node).includes(label));
  if (!button) throw new Error(`Button not found: ${label}`);
  return button;
}

describe("AddPartModal — five photo slots", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPhotoChanges.clear();
  });

  it("uploads selected and replaced photos by slot, and skips a removed selection", async () => {
    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          item: { id: 51, vendor: "ACME", catalog: "PART-51", binLocations: [], aiKeywords: [] },
        }),
      } as Response)
      .mockResolvedValue({ ok: true, status: 200 } as Response);
    (global as unknown as { fetch: jest.Mock }).fetch = fetchMock;

    const result = await render(
      <AddPartModal
        visible
        adminToken="test-token"
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    );

    await act(async () => { await fireEvent.changeText(result.getByTestId("e.g. BR120"), "PART-51"); });
    await act(async () => { await fireEvent.changeText(result.getByTestId("e.g. EATON"), "ACME"); });
    await act(async () => { await fireEvent.changeText(result.getByTestId("e.g. 01-05-210"), "BIN-51"); });
    await act(async () => {
      mockPhotoChanges.get(1)?.("/tmp/photo-1.jpg");
      mockPhotoChanges.get(2)?.("/tmp/photo-2.jpg");
      mockPhotoChanges.get(3)?.("/tmp/photo-3-old.jpg");
      mockPhotoChanges.get(3)?.("/tmp/photo-3-replacement.jpg");
      mockPhotoChanges.get(4)?.("/tmp/photo-4.jpg");
      mockPhotoChanges.get(4)?.(null);
      mockPhotoChanges.get(5)?.("/tmp/photo-5.jpg");
    });
    await act(async () => { await fireEvent.press(findButton(result.root!, "Add Part")); });

    const uploads = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/photo"))
      .map(([, options]) => JSON.parse((options as RequestInit).body as string));
    expect(uploads).toEqual([
      { imageBase64: "photo-base64", mimeType: "image/jpeg", slot: 1 },
      { imageBase64: "photo-base64", mimeType: "image/jpeg", slot: 2 },
      { imageBase64: "photo-base64", mimeType: "image/jpeg", slot: 3 },
      { imageBase64: "photo-base64", mimeType: "image/jpeg", slot: 5 },
    ]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({
      id: 51,
      vendor: "ACME",
      catalog: "PART-51",
    }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await result.unmount();
  });
});
