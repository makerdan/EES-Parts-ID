// @ts-ignore — global augmentation for test environment only
global.IS_REACT_ACT_ENVIRONMENT = true;

const mockLaunchImageLibraryAsync = jest.fn();
const mockRequestMediaLibraryPermissionsAsync = jest.fn();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: (...args: unknown[]) =>
    mockRequestMediaLibraryPermissionsAsync(...args),
  launchImageLibraryAsync: (...args: unknown[]) =>
    mockLaunchImageLibraryAsync(...args),
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  launchCameraAsync: jest.fn(),
}));

jest.mock("@/contexts/AppContext", () => ({
  useApp: () => ({ showToast: jest.fn() }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import { PartPhotoPicker } from "@/components/PartPhotoPicker";

describe("PartPhotoPicker", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequestMediaLibraryPermissionsAsync.mockResolvedValue({ status: "granted" });
    mockLaunchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: [] });
  });

  it("opens the same library picker from an empty placeholder and Upload Photo", async () => {
    const result = await render(
      <PartPhotoPicker
        slot={3}
        label="Detail 2"
        value={null}
        onChange={jest.fn()}
      />,
    );

    const placeholder = result.getByTestId("photo-slot-3-placeholder");
    await act(async () => { fireEvent.press(placeholder); });
    expect(mockLaunchImageLibraryAsync).toHaveBeenCalledTimes(1);

    const upload = result.getByLabelText("Upload from library");
    await act(async () => { fireEvent.press(upload); });
    expect(mockLaunchImageLibraryAsync).toHaveBeenCalledTimes(2);
  });

  it("lets users replace or remove an existing photo", async () => {
    const onChange = jest.fn();
    mockLaunchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///replacement.jpg" }],
    });
    const result = await render(
      <PartPhotoPicker
        slot={1}
        label="Photo"
        value="https://example.com/current.jpg"
        onChange={onChange}
      />,
    );

    await act(async () => { fireEvent.press(result.getByLabelText("Replace photo")); });
    expect(onChange).toHaveBeenCalledWith("file:///replacement.jpg");
    await act(async () => { fireEvent.press(result.getByLabelText("Remove photo")); });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("ignores a picker result that arrives after the editor locks", async () => {
    const onChange = jest.fn();
    const picker = (disabled: boolean) => (
      <PartPhotoPicker
        slot={1}
        label="Photo"
        value={null}
        disabled={disabled}
        onChange={onChange}
      />
    );
    const result = await render(picker(false));
    const pendingPicker = deferred<{ canceled: boolean; assets: Array<{ uri: string }> }>();
    mockLaunchImageLibraryAsync.mockReturnValue(pendingPicker.promise);
    let selecting!: Promise<void>;
    await act(async () => {
      selecting = (result.getByLabelText("Upload from library").props.onPress as () => Promise<void>)();
      await Promise.resolve();
    });

    await result.rerender(picker(true));
    pendingPicker.resolve({ canceled: false, assets: [{ uri: "file:///late-selection.jpg" }] });
    await act(async () => { await selecting; });
    expect(onChange).not.toHaveBeenCalled();
  });
});
