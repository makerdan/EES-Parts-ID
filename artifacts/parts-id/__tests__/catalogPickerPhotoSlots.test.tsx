// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { act, render } from "@testing-library/react-native";

const mockSearchData: { results: Array<{ item: Record<string, unknown> }> } = { results: [] };

jest.mock("react-native", () => {
  const React = require("react");
  return require("./helpers/mapMocks").createReactNativeMock({
    Image: (props: Record<string, unknown>) => React.createElement("rn-image", props),
  });
});

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  useSearchInventory: jest.fn(() => ({
    data: mockSearchData,
    isPending: false,
    mutate: jest.fn(),
    mutateAsync: jest.fn().mockResolvedValue({ results: [] }),
  })),
  useUpsertInventoryBatch: jest.fn(() => ({
    isPending: false,
    mutateAsync: jest.fn().mockResolvedValue({}),
  })),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(() => ({})),
}));

jest.mock("@expo/vector-icons", () => ({ Feather: () => null }));

jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: (props: Record<string, unknown>) => {
    const React = require("react");
    return React.createElement("rn-text-input", props);
  },
}));

jest.mock("@/components/RetryImage", () => ({
  RetryImage: (props: Record<string, unknown>) => {
    const React = require("react");
    return React.createElement("retry-image", props);
  },
}));

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

jest.mock("@/utils/editItemCache", () => ({
  invalidateListCache: jest.fn().mockResolvedValue(undefined),
}));

import { CatalogPickerModal } from "@/components/CatalogPickerModal";

function makeItem(photoFields: Record<string, unknown>) {
  return {
    id: 42,
    catalog: "ABC-123",
    vendor: "ACME",
    description: "Test part",
    binLocations: [],
    ...photoFields,
  };
}

function getPhotoButtons(result: Awaited<ReturnType<typeof render>>) {
  return result.root!.queryAll(
    (node) =>
      (node.type as string) === "rn-pressable" &&
      typeof node.props.accessibilityLabel === "string" &&
      (node.props.accessibilityLabel as string).startsWith("View photo"),
    { includeSelf: true },
  );
}

function getCurrentLightboxImage(result: Awaited<ReturnType<typeof render>>) {
  return result.root!.queryAll(
    (node) =>
      (node.type as string) === "rn-image" &&
      typeof node.props.source?.uri === "string",
    { includeSelf: true },
  )[0];
}

describe("CatalogPickerModal — photo slots", () => {
  it("shows five labeled previews and opens the ordered gallery at the selected slot", async () => {
    mockSearchData.results = [{
      item: makeItem({
        imageUrl: "https://example.com/img1.jpg",
        imageUrl2: "https://example.com/img2.jpg",
        imageUrl3: "https://example.com/img3.jpg",
        imageUrl4: "https://example.com/img4.jpg",
        imageUrl5: "https://example.com/img5.jpg",
      }),
    }];
    const result = await render(
      <CatalogPickerModal
        visible
        barcodeCode="123"
        initialQuery="ABC"
        onAssign={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    const photoButtons = getPhotoButtons(result);
    expect(photoButtons.map((node) => node.props.accessibilityLabel)).toEqual([
      "View photo 1 for ABC-123",
      "View photo 2 for ABC-123",
      "View photo 3 for ABC-123",
      "View photo 4 for ABC-123",
      "View photo 5 for ABC-123",
    ]);

    await act(async () => {
      photoButtons[4]!.props.onPress({ stopPropagation: jest.fn() });
    });
    expect(getCurrentLightboxImage(result)?.props.source.uri).toBe("https://example.com/img5.jpg");
    expect(getCurrentLightboxImage(result)?.props.accessibilityLabel).toBe("Photo 5");

    await result.unmount();
  });

  it("skips missing slots and uses a thumbnail-only slot in the correct gallery position", async () => {
    mockSearchData.results = [{
      item: makeItem({
        imageUrl: "https://example.com/img1.jpg",
        thumbnailUrl3: "https://example.com/thumb3.jpg",
        imageUrl5: "https://example.com/img5.jpg",
      }),
    }];
    const result = await render(
      <CatalogPickerModal
        visible
        barcodeCode="123"
        initialQuery="ABC"
        onAssign={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    const photoButtons = getPhotoButtons(result);
    expect(photoButtons.map((node) => node.props.accessibilityLabel)).toEqual([
      "View photo 1 for ABC-123",
      "View photo 3 for ABC-123",
      "View photo 5 for ABC-123",
    ]);

    const previews = result.root!.queryAll(
      (node) => (node.type as string) === "retry-image",
      { includeSelf: true },
    );
    expect(previews.map((node) => node.props.uri)).toEqual([
      "https://example.com/img1.jpg",
      "https://example.com/thumb3.jpg",
      "https://example.com/img5.jpg",
    ]);

    await act(async () => {
      photoButtons[1]!.props.onPress({ stopPropagation: jest.fn() });
    });
    expect(getCurrentLightboxImage(result)?.props.source.uri).toBe("https://example.com/thumb3.jpg");
    expect(getCurrentLightboxImage(result)?.props.accessibilityLabel).toBe("Photo 3");

    await result.unmount();
  });
});
