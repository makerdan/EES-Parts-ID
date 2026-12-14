import React from "react";
import { act, render } from "@testing-library/react-native";
import { Text, View } from "react-native";

const mockUseFonts = jest.fn();
let mockClerkLoaded = false;
const mockAppMounted = jest.fn();
const mockHideSplash = jest.fn(() => Promise.resolve());

jest.mock("@expo-google-fonts/inter", () => ({
  useFonts: () => mockUseFonts(),
}));
jest.mock("../assets/fonts/Feather.ttf", () => 1);
jest.mock("@clerk/expo", () => {
  const { createClerkExpoMock } = jest.requireActual("../__mocks__/clerk-expo");
  return createClerkExpoMock({
    ClerkLoaded: ({ children }: React.PropsWithChildren) => mockClerkLoaded ? children : null,
    ClerkLoading: ({ children }: React.PropsWithChildren) => mockClerkLoaded ? null : children,
  });
});
jest.mock("@clerk/expo/token-cache", () => ({ tokenCache: undefined }));
jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: () => mockHideSplash(),
}));
jest.mock("expo-web-browser", () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: React.PropsWithChildren) => <View>{children}</View>,
}));
jest.mock("expo-router", () => {
  const Stack = () => <Text>Login form route</Text>;
  Stack.Screen = () => null;
  return { Stack };
});
jest.mock("@/components/WarehouseMapView", () => ({ prefetchSvgAsset: jest.fn() }));
jest.mock("@/components/AuthGate", () => ({ AuthGate: () => null }));
jest.mock("@/components/DismissKeyboard", () => ({
  DismissKeyboard: ({ children }: React.PropsWithChildren) => <View>{children}</View>,
}));
jest.mock("@/components/ErrorBoundary", () => ({
  ErrorBoundary: ({ children }: React.PropsWithChildren) => <View>{children}</View>,
}));
jest.mock("@/contexts/AppContext", () => ({
  AppProvider: ({ children }: React.PropsWithChildren) => {
    mockAppMounted();
    return <View>{children}</View>;
  },
}));
jest.mock("@/contexts/ApiHealthContext", () => ({
  ApiHealthProvider: ({ children }: React.PropsWithChildren) => <View>{children}</View>,
}));

import RootLayout from "../app/_layout";

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  mockUseFonts.mockReturnValue([false, null]);
  mockClerkLoaded = false;
  mockAppMounted.mockClear();
  mockHideSplash.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("root bootstrap readiness", () => {
  it.each([false, true])("shows accessible feedback while fonts wait, Clerk ready=%s", async (clerkReady) => {
    mockClerkLoaded = clerkReady;
    const screen = await render(<RootLayout />);
    expect(screen.getByText("Starting Parts ID…")).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("Login form route")).toBeNull();
    expect(mockAppMounted).not.toHaveBeenCalled();
    const fallback = screen.root!;
    await act(async () => { fallback.props.onLayout(); });
    expect(mockHideSplash).toHaveBeenCalled();
    await screen.unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("keeps the app unmounted while Clerk waits, then replaces progress with the route", async () => {
    const screen = await render(<RootLayout />);
    mockUseFonts.mockReturnValue([true, null]);
    await screen.rerender(<RootLayout />);
    expect(screen.getByText("Starting Parts ID…")).toBeTruthy();
    expect(mockAppMounted).not.toHaveBeenCalled();
    expect(screen.queryByText("Login form route")).toBeNull();
    mockClerkLoaded = true;
    await screen.rerender(<RootLayout />);
    expect(screen.queryByText("Starting Parts ID…")).toBeNull();
    expect(screen.getByText("Login form route")).toBeTruthy();
    expect(mockAppMounted).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
    await screen.unmount();
  });

  it("preserves font-error recovery without bypassing Clerk readiness", async () => {
    mockUseFonts.mockReturnValue([false, new Error("font unavailable")]);
    const screen = await render(<RootLayout />);
    expect(screen.getByText("Starting Parts ID…")).toBeTruthy();
    expect(mockAppMounted).not.toHaveBeenCalled();
    mockClerkLoaded = true;
    await screen.rerender(<RootLayout />);
    expect(screen.getByText("Login form route")).toBeTruthy();
    await screen.unmount();
  });

  it.each(["fonts", "Clerk"])("offers prolonged-wait guidance for pending %s and clears its timer", async (gate) => {
    if (gate === "Clerk") mockUseFonts.mockReturnValue([true, null]);
    const screen = await render(<RootLayout />);
    expect(screen.queryByText(/Check your internet connection/)).toBeNull();
    await act(async () => { jest.advanceTimersByTime(15_000); });
    expect(screen.getByText(/Check your internet connection/)).toBeTruthy();
    expect(mockAppMounted).not.toHaveBeenCalled();
    await screen.unmount();
    expect(jest.getTimerCount()).toBe(0);
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(mockAppMounted).not.toHaveBeenCalled();
  });
});
