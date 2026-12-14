/**
 * @jest-environment node
 *
 * Saved filter storage must survive restarts without crossing Clerk identities.
 */
// @ts-ignore — global augmentation for the React test environment.
global.IS_REACT_ACT_ENVIRONMENT = true;

const mockAuth = {
  isLoaded: true,
  isSignedIn: true,
  userId: "user-a" as string | null,
};
const mockStorage = new Map<string, string>();
const mockSetItem = jest.fn(async (key: string, value: string) => {
  mockStorage.set(key, value);
});
const mockGetItem = jest.fn(async (key: string) => mockStorage.get(key) ?? null);
const mockRemoveItem = jest.fn(async (key: string) => {
  mockStorage.delete(key);
});

jest.mock("@clerk/expo", () => ({
  useAuth: () => mockAuth,
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: (...args: [string]) => mockGetItem(...args),
    setItem: (...args: [string, string]) => mockSetItem(...args),
    removeItem: (...args: [string]) => mockRemoveItem(...args),
  },
}));

jest.mock("@expo/vector-icons", () => ({ Feather: () => null }));

import React from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { SavedFiltersSection } from "@/components/SavedFiltersSection";
import { useSavedFilters } from "@/hooks/useSavedFilters";
import type { FilterValues } from "@/components/FilterPanel";
import {
  parseSavedFilters,
  savedFiltersStorageKey,
  serializeSavedFilters,
} from "@/utils/savedFilters";

const filters: FilterValues = {
  keywords: "breaker",
  catalog: "BR120",
  vendor: "Eaton",
  color: "",
  size: "",
  material: "",
  textNumbers: "",
  confidenceThreshold: 60,
  minLength: "",
  maxLength: "",
  minWidth: "",
  maxWidth: "",
  minHeight: "",
  maxHeight: "",
  minDiameter: "",
  maxDiameter: "",
  includeNullDimensions: true,
  minWeight: "",
  maxWeight: "",
  category: "Breaker",
  amperage: "20A",
  colorChip: "",
  manufacturer: "",
  sizeChip: "",
  rating: "",
  wireType: "",
  wireGauge: "",
  conduitType: "",
  conduitSize: "",
  boxType: "",
  boxGangCount: "",
  mountingType: "",
  environment: "",
  voltage: "",
  poleCount: "",
};

function FilterProbe() {
  const saved = useSavedFilters();
  return (
    <>
      <TextProbe testID="saved-filter-state">
        {JSON.stringify({ status: saved.status, presets: saved.presets, error: saved.error })}
      </TextProbe>
      <PressableProbe
        testID="save-probe"
        onPress={() => { void saved.save("20A breakers", filters).catch(() => {}); }}
      />
      <PressableProbe
        testID="save-second-probe"
        onPress={() => { void saved.save("Breaker size range", filters).catch(() => {}); }}
      />
    </>
  );
}

const TextProbe = Text;
const PressableProbe = Pressable;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function readState() {
  return JSON.parse(screen.getByTestId("saved-filter-state").props.children as string) as {
    status: string;
    presets: Array<{ name: string; filters: FilterValues }>;
    error: string | null;
  };
}

beforeEach(() => {
  mockAuth.isLoaded = true;
  mockAuth.isSignedIn = true;
  mockAuth.userId = "user-a";
  mockStorage.clear();
  mockSetItem.mockClear().mockImplementation(async (key, value) => {
    mockStorage.set(key, value);
  });
  mockGetItem.mockClear().mockImplementation(async (key) => mockStorage.get(key) ?? null);
  mockRemoveItem.mockClear();
});

describe("saved filter storage", () => {
  it("round-trips every supported filter value and keeps each user's key separate", () => {
    const preset = { id: "preset-1", name: "20A breakers", filters, createdAt: 1 };
    const raw = serializeSavedFilters([preset]);
    expect(parseSavedFilters(raw)).toEqual([preset]);
    expect(savedFiltersStorageKey("user-a")).not.toBe(savedFiltersStorageKey("user-b"));
    expect(parseSavedFilters(null)).toEqual([]);
  });

  it("rejects malformed saved values rather than silently replacing them", () => {
    expect(() => parseSavedFilters("{")).toThrow("stored data is invalid");
    expect(() => parseSavedFilters(JSON.stringify({
      version: 1,
      presets: [{ id: "broken", name: "Broken", filters: {}, createdAt: 1 }],
    }))).toThrow("invalid entries");
  });

  it("persists for one signed-in account and restores after remount", async () => {
    const first = await render(<FilterProbe />);
    await waitFor(() => expect(readState().status).toBe("ready"));
    await act(async () => { fireEvent.press(screen.getByTestId("save-probe")); });
    await waitFor(() => expect(readState().presets).toHaveLength(1));
    const persistedRaw = mockStorage.get(savedFiltersStorageKey("user-a"));
    expect(persistedRaw).toBeDefined();
    await first.unmount();

    await render(<FilterProbe />);
    await waitFor(() => expect(readState().presets[0]?.filters).toEqual(filters));
  });

  it("clears visible presets on account change and never loads another account's set", async () => {
    const view = await render(<FilterProbe />);
    await waitFor(() => expect(readState().status).toBe("ready"));
    await act(async () => { fireEvent.press(screen.getByTestId("save-probe")); });
    await waitFor(() => expect(readState().presets).toHaveLength(1));

    await act(async () => {
      mockAuth.userId = "user-b";
      await view.rerender(<FilterProbe />);
    });
    await waitFor(() => expect(readState().status).toBe("ready"));
    expect(readState().presets).toEqual([]);
    expect(mockGetItem).toHaveBeenCalledWith(savedFiltersStorageKey("user-b"));
  });

  it("ignores a delayed load after the signed-in account changes", async () => {
    const delayed = deferred<string | null>();
    mockGetItem.mockImplementation((key) =>
      key === savedFiltersStorageKey("user-a")
        ? delayed.promise
        : Promise.resolve(null),
    );
    const view = await render(<FilterProbe />);
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(savedFiltersStorageKey("user-a")));

    await act(async () => {
      mockAuth.userId = "user-b";
      await view.rerender(<FilterProbe />);
    });
    await waitFor(() => expect(readState().status).toBe("ready"));
    await act(async () => {
      delayed.resolve(serializeSavedFilters([
        { id: "from-user-a", name: "Private A", filters, createdAt: 1 },
      ]));
    });
    expect(readState().presets).toEqual([]);
  });

  it("keeps the old list and reports a failed write", async () => {
    const view = await render(<FilterProbe />);
    await waitFor(() => expect(readState().status).toBe("ready"));
    await act(async () => { fireEvent.press(screen.getByTestId("save-probe")); });
    await waitFor(() => expect(readState().presets).toHaveLength(1));
    mockSetItem.mockRejectedValueOnce(new Error("storage unavailable"));
    await act(async () => { fireEvent.press(screen.getByTestId("save-second-probe")); });
    await waitFor(() => expect(readState().error).toBe("storage unavailable"));
    expect(readState().presets).toHaveLength(1);
    await view.unmount();
  });
});

describe("saved filter controls", () => {
  it("saves a named filter set from the current controls", async () => {
    const onSave = jest.fn(async () => {});
    await render(
      <SavedFiltersSection
        presets={[]}
        isReady
        isLoading={false}
        isAvailable
        error={null}
        onSave={onSave}
        onApply={() => {}}
        onDelete={async () => {}}
      />,
    );
    fireEvent.press(await screen.findByTestId("save-current-filters"));
    const input = await screen.findByTestId("saved-filter-name-input");
    await act(async () => { input.props.onChangeText("  20A breakers  "); });
    await waitFor(() => expect(input.props.value).toBe("  20A breakers  "));
    const confirm = await screen.findByTestId("confirm-save-filters");
    await act(async () => { await confirm.props.onPress(); });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("  20A breakers  "));
    await waitFor(() => expect(screen.queryByTestId("saved-filter-name-input")).toBeNull());
  });

  it("passes the complete saved values to the existing apply callback", async () => {
    const onApply = jest.fn();
    const preset = { id: "preset-1", name: "20A breakers", filters, createdAt: 1 };
    await render(
      <SavedFiltersSection
        presets={[preset]}
        isReady
        isLoading={false}
        isAvailable
        error={null}
        onSave={async () => {}}
        onApply={onApply}
        onDelete={async () => {}}
      />,
    );
    fireEvent.press(await screen.findByTestId("apply-saved-filter-preset-1"));
    await waitFor(() => expect(onApply).toHaveBeenCalledWith(preset));
  });

  it("deletes the selected saved set", async () => {
    const onDelete = jest.fn(async () => {});
    const preset = { id: "preset-2", name: "Wire", filters, createdAt: 1 };
    await render(
      <SavedFiltersSection
        presets={[preset]}
        isReady
        isLoading={false}
        isAvailable
        error={null}
        onSave={async () => {}}
        onApply={() => {}}
        onDelete={onDelete}
      />,
    );
    const deleteButton = await screen.findByTestId("delete-saved-filter-preset-2");
    await act(async () => { await deleteButton.props.onPress(); });
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith("preset-2"));
  });
});

