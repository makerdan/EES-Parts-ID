// @ts-ignore — global augmentation for test environment only
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { act, render } from "@testing-library/react-native";
import type { RenderResult } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import { BrowseByCategory } from "../BrowseByCategory";
import { RecentSearchesPanel } from "../RecentSearchesPanel";

jest.mock("react-native", () => {
  const R = require("react");
  const helpers = require("../../__tests__/helpers/mapMocks");
  const rn = helpers.createReactNativeMock();
  const make = (tag: string) =>
    ({ children, ...props }: Record<string, unknown>) =>
      R.createElement(tag, props, children);
  class AnimatedValue {
    setValue() {}
    interpolate() { return "interpolated"; }
  }

  return {
    ...rn,
    ActivityIndicator: make("rn-activity"),
    Animated: {
      ...rn.Animated,
      Value: AnimatedValue,
      View: make("rn-animated-view"),
      timing: () => ({ start: jest.fn() }),
    },
    FlatList: function FlatList({
      data = [],
      renderItem,
      keyExtractor,
      ListHeaderComponent,
    }: {
      data?: unknown[];
      renderItem?: (args: { item: unknown; index: number }) => React.ReactNode;
      keyExtractor?: (item: unknown, index: number) => string;
      ListHeaderComponent?: React.ReactNode;
    }) {
      const header = typeof ListHeaderComponent === "function"
        ? R.createElement(ListHeaderComponent)
        : ListHeaderComponent;
      const rows = data.map((item, index) => {
        const element = renderItem?.({ item, index });
        return React.isValidElement(element)
          ? R.cloneElement(element, { key: keyExtractor?.(item, index) ?? String(index) })
          : element;
      });
      return R.createElement("rn-flat-list", null, header, ...rows);
    },
    Pressable: make("rn-pressable"),
    Text: make("Text"),
    View: make("rn-view"),
  };
});

jest.mock("@expo/vector-icons", () => ({ Feather: () => null }));
jest.mock("@/components/KeyboardDoneInput", () => ({
  KeyboardDoneInput: () => null,
}));
jest.mock("@/hooks/useColors", () => require("../../__tests__/helpers/mapMocks").createUseColorsMock());
jest.mock("@/utils/apiBase", () => ({ API_BASE: "http://localhost:3000" }));
jest.mock("@/utils/appAuth", () => ({
  fetchWithAuth: jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      categories: [{
        slug: "electrical",
        label: "Electrical",
        color: "#123456",
        count: 4,
        subcategories: [{
          slug: "breakers",
          label: "Breakers",
          count: 4,
          itemTypes: [],
        }],
      }],
    }),
  }),
  subscribeToTokenAvailable: jest.fn(),
  unsubscribeFromTokenAvailable: jest.fn(),
}));

type Root = NonNullable<RenderResult["root"]>;

function findByLabel(root: Root, label: string): TestInstance {
  const node = root.queryAll(
    item => item.props.accessibilityLabel === label,
    { includeSelf: true },
  )[0];
  if (!node) throw new Error(`Expected control labeled "${label}"`);
  return node;
}

describe("BrowseByCategory accessibility", () => {
  it("announces filter disclosure state and names category navigation controls", async () => {
    const onSelectCategory = jest.fn();
    const onDimFilterChange = jest.fn();
    const result = await render(
      <BrowseByCategory
        onSelectCategory={onSelectCategory}
        onClose={jest.fn()}
        dimFilters={{
          minWidth: "10",
          maxWidth: "",
          minHeight: "",
          maxHeight: "",
          minDiameter: "",
          maxDiameter: "",
        }}
        onDimFilterChange={onDimFilterChange}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const disclosure = findByLabel(result.root!, "Filter by size");
    expect(disclosure.props.accessibilityRole).toBe("button");
    expect(disclosure.props.accessibilityState).toEqual({ expanded: false });
    await act(async () => { disclosure.props.onPress(); });

    const clearAll = findByLabel(result.root!, "Clear all size filters");
    const stopPropagation = jest.fn();
    await act(async () => { clearAll.props.onPress({ stopPropagation }); });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(onDimFilterChange).toHaveBeenCalledWith("minWidth", "");
    expect(onDimFilterChange).toHaveBeenCalledWith("maxDiameter", "");

    const category = findByLabel(result.root!, "Electrical, 4 items");
    expect(category.props.accessibilityRole).toBe("button");
    await act(async () => { category.props.onPress(); });

    const subcategory = findByLabel(result.root!, "Breakers, 4 items");
    expect(subcategory.props.accessibilityRole).toBe("button");
    await act(async () => { subcategory.props.onPress(); });
    expect(onSelectCategory).toHaveBeenCalledWith("breakers", "Breakers");

    const back = findByLabel(result.root!, "Back to previous category");
    expect(back.props.accessibilityRole).toBe("button");
    await result.unmount();
  });

  it("names recent searches and viewed parts and preserves their actions", async () => {
    const onSelectQuery = jest.fn();
    const onSelectPart = jest.fn();
    const onClearQueries = jest.fn();
    const onClearViewed = jest.fn();
    const result = await render(
      <RecentSearchesPanel
        queryHistory={["GFCI outlet"]}
        viewedHistory={[{
          id: 12,
          catalog: "ABC-12",
          name: "Circuit breaker",
          vendor: "ACME",
          timestamp: "2026-01-01T00:00:00.000Z",
        }]}
        onSelectQuery={onSelectQuery}
        onSelectPart={onSelectPart}
        onClearQueries={onClearQueries}
        onClearViewed={onClearViewed}
      />,
    );

    for (const label of [
      "Re-run search: GFCI outlet",
      "View part: ABC-12",
      "Clear recent searches",
      "Clear recently viewed",
    ]) {
      expect(findByLabel(result.root!, label).props.accessibilityRole).toBe("button");
    }

    await act(async () => {
      findByLabel(result.root!, "Re-run search: GFCI outlet").props.onPress();
      findByLabel(result.root!, "View part: ABC-12").props.onPress();
      findByLabel(result.root!, "Clear recent searches").props.onPress();
      findByLabel(result.root!, "Clear recently viewed").props.onPress();
    });
    expect(onSelectQuery).toHaveBeenCalledWith("GFCI outlet");
    expect(onSelectPart).toHaveBeenCalledWith(12);
    expect(onClearQueries).toHaveBeenCalledTimes(1);
    expect(onClearViewed).toHaveBeenCalledTimes(1);
    await result.unmount();
  });
});
