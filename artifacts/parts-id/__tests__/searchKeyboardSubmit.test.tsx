// @ts-ignore — global augmentation for test environment only
global.IS_REACT_ACT_ENVIRONMENT = true;

/* eslint-disable import/first, simple-import-sort/imports, @typescript-eslint/no-require-imports */
jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

jest.mock("react-native", () => {
  const React = require("react");
  const helpers = require("./helpers/mapMocks");
  return helpers.createReactNativeMock({
    TextInput: (props: Record<string, unknown>) =>
      React.createElement("native-text-input", props),
  });
});

import React, { useState } from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { KeyboardDoneInput } from "@/components/KeyboardDoneInput";

describe("main search keyboard submission", () => {
  it("forwards one native submit using the latest query", async () => {
    const search = jest.fn();

    function SearchInputHarness() {
      const [query, setQuery] = useState("");
      return (
        <KeyboardDoneInput
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          submitBehavior="submit"
          onSubmitEditing={() => search(query)}
          accessibilityLabel="Search parts"
        />
      );
    }

    const result = await render(<SearchInputHarness />);
    const input = () =>
      result.root!.queryAll(
        (node) => (node.type as unknown as string) === "native-text-input",
        { includeSelf: true },
      )[0]!;

    expect(input().props.returnKeyType).toBe("search");
    expect(input().props.submitBehavior).toBe("submit");
    expect(input().props.onSubmitEditing).toEqual(expect.any(Function));

    await act(async () => {
      fireEvent.changeText(input(), "BR120");
    });
    await act(async () => {
      fireEvent(input(), "submitEditing", { nativeEvent: { text: "BR120" } });
    });

    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("BR120");
  });
});
