/**
 * @jest-environment jsdom
 *
 * Real RN Web DOM/CSS contracts, NOT measured browser geometry.
 */
import { act, render } from "@testing-library/react";
import React, { useEffect } from "react";
import { Platform, ScrollView, View } from "react-native";

jest.mock("react-native", () => {
  const helpers = require("./helpers/mapMocks");
  const reactNativeWeb = jest.requireActual("react-native-web");
  return helpers.createReactNativeMock({
    View: reactNativeWeb.View,
    ScrollView: reactNativeWeb.ScrollView,
    useWindowDimensions: () => mockTabViewport,
  });
});
let mockTabViewport = { width: 1440, height: 900 };
const mockFonts = jest.fn((): [boolean, Error | null] => [false, null]);
let mockClerkReady = false;
let mockRoute = "login";
let mockRouteMounts = 0;
let mockTabOptions: { tabBarStyle: { position: string; height: number } };

jest.mock("@expo-google-fonts/inter", () => ({ useFonts: () => mockFonts() }));
jest.mock("@clerk/expo", () => ({
  ClerkProvider: ({ children }: React.PropsWithChildren) => children,
  ClerkLoaded: ({ children }: React.PropsWithChildren) => mockClerkReady ? children : null,
  ClerkLoading: ({ children }: React.PropsWithChildren) => mockClerkReady ? null : children,
}));
jest.mock("@clerk/expo/token-cache", () => ({ tokenCache: undefined }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock("expo-web-browser", () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { fetch: jest.fn().mockResolvedValue({ isConnected: false }) },
}));
jest.mock("@expo/vector-icons", () => ({ Feather: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children, style }: React.PropsWithChildren<{ style: object }>) => <View style={style}>{children}</View>,
}));
jest.mock("expo-router", () => {
  const Stack = () => {
    useEffect(() => { mockRouteMounts++; }, []);
    return <ScrollView testID="route-scroll"><View style={{ height: 5000 }}><span>{mockRoute}</span></View></ScrollView>;
  };
  Stack.Screen = () => null;
  const Tabs = ({ screenOptions }: { screenOptions: typeof mockTabOptions }) => {
    mockTabOptions = screenOptions;
    return <View testID="tabs-contract" />;
  };
  Tabs.Screen = () => null;
  return { Stack, Tabs };
});
jest.mock("@/components/WarehouseMapView", () => ({ prefetchSvgAsset: jest.fn() }));
jest.mock("@/components/AuthGate", () => ({ AuthGate: () => null }));
jest.mock("@/components/ErrorBoundary", () => ({ ErrorBoundary: ({ children }: React.PropsWithChildren) => children }));
jest.mock("@/contexts/AppContext", () => ({
  AppProvider: ({ children }: React.PropsWithChildren) => children,
  useApp: () => ({ isAuthenticated: true }),
}));
jest.mock("@/contexts/ApiHealthContext", () => ({ ApiHealthProvider: ({ children }: React.PropsWithChildren) => children }));
jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({ primary: "gold", foreground: "black", background: "white", border: "gray" }),
  useIsDark: () => false,
}));
jest.mock("@/utils/searchResetEvent", () => ({ searchResetEvent: { emit: jest.fn() } }));

import RootLayout from "../app/_layout";
import TabLayout from "../app/(tabs)/_layout";
import { WebTableViewport } from "../components/WebTableViewport";
import { WebViewportFrame } from "../components/WebViewportFrame";

const nativePlatform = Platform.OS;

function assertViewportRules(css: string) {
  expect(css).toMatch(/#root\s*\{\s*height:\s*100vh;\s*height:\s*100dvh;/);
  expect(css).toMatch(/\[data-testid="web-viewport-frame"\]\s*\{\s*height:\s*100vh;\s*height:\s*100dvh;/);
  expect(css).not.toMatch(/overflow:\s*hidden|transform:\s*scale|zoom:/);
}

beforeEach(() => {
  Platform.OS = "web";
  mockFonts.mockReturnValue([false, null]);
  mockClerkReady = false;
  mockRoute = "login";
  mockRouteMounts = 0;
  mockTabViewport = { width: 1440, height: 900 };
});
afterEach(() => { Platform.OS = nativePlatform; });

describe("web viewport boundary contracts", () => {
  it("wraps font loading, auth loading and every stack destination in the same shrinkable frame", () => {
    const screen = render(<RootLayout />);
    const frame = screen.getByTestId("web-viewport-frame");
    const css = frame.querySelector("style")!.textContent!;
    assertViewportRules(css);
    expect(getComputedStyle(frame).minHeight).toBe("0px");
    expect(getComputedStyle(frame).minWidth).toBe("0px");
    expect(getComputedStyle(frame).flexShrink).toBe("1");
    expect(screen.getByText("Starting Parts ID…")).toBeTruthy();
    mockFonts.mockReturnValue([true, null]);
    screen.rerender(<RootLayout />);
    expect(screen.getByTestId("web-viewport-frame")).toBe(frame);
    expect(screen.getByText("Starting Parts ID…")).toBeTruthy();
    mockClerkReady = true;
    for (mockRoute of ["login", "sign-up", "pending", "banned", "sso-callback", "/", "photo", "map", "upload", "help", "catalog-review", "edit-item", "ai-log", "admin-inbox", "admin", "admin-map-calibration", "admin-audit-log", "+not-found"]) {
      screen.rerender(<RootLayout />);
      expect(frame.contains(screen.getByText(mockRoute))).toBe(true);
      expect(getComputedStyle(screen.getByTestId("route-scroll")).overflowY).toBe("auto");
    }
    expect(mockRouteMounts).toBe(1);
    for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [844, 390]]) {
      act(() => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
        window.dispatchEvent(new Event("resize"));
      });
      expect(screen.getByTestId("web-viewport-frame")).toBe(frame);
      assertViewportRules(frame.querySelector("style")!.textContent!);
    }
    expect(mockRouteMounts).toBe(1);
    screen.unmount();
  });

  it("detects an omitted dynamic/fallback boundary with a safe negative control", () => {
    const screen = render(<WebViewportFrame><View style={{ width: 5000, height: 5000 }} /></WebViewportFrame>);
    const css = screen.getByTestId("web-viewport-frame").querySelector("style")!.textContent!;
    assertViewportRules(css);
    expect(() => assertViewportRules(css.replace(/^\s*#root\s*\{[^}]*\}\s*/m, ""))).toThrow();
    expect(() => assertViewportRules(css.replaceAll("height: 100dvh;", ""))).toThrow();
    screen.unmount();
  });

  it("allocates the real web tab height instead of overlaying the route", () => {
    const screen = render(<TabLayout />);
    expect(mockTabOptions.tabBarStyle.position).toBe("relative");
    expect(mockTabOptions.tabBarStyle.height).toBe(84);
    mockTabViewport = { width: 844, height: 390 };
    screen.rerender(<TabLayout />);
    expect(mockTabOptions.tabBarStyle.position).toBe("relative");
    expect(mockTabOptions.tabBarStyle.height).toBe(52);
    mockTabViewport = { width: 390, height: 844 };
    screen.rerender(<TabLayout />);
    expect(mockTabOptions.tabBarStyle.height).toBe(84);
    screen.unmount();
  });

  it("keeps wide columns in a horizontal scroll owner inside the frame", () => {
    const screen = render(
      <WebViewportFrame><WebTableViewport><span>Final column</span></WebTableViewport></WebViewportFrame>,
    );
    const scroll = screen.getByTestId("local-table-scroll");
    expect(getComputedStyle(scroll).overflowX).toBe("auto");
    expect(getComputedStyle(scroll).maxWidth).toBe("100%");
    expect(getComputedStyle(scroll).minWidth).toBe("0px");
    expect(scroll.contains(screen.getByText("Final column"))).toBe(true);
    screen.unmount();
  });

  it.each(["ios", "android"] as const)("does not add web viewport constraints or table wrappers on %s", (platform) => {
    Platform.OS = platform;
    const screen = render(<WebViewportFrame><WebTableViewport><span>Native content</span></WebTableViewport></WebViewportFrame>);
    expect(screen.queryByTestId("web-viewport-frame")).toBeNull();
    expect(screen.queryByTestId("local-table-scroll")).toBeNull();
    expect(screen.container.querySelector("style")).toBeNull();
    expect(screen.getByText("Native content")).toBeTruthy();
    screen.unmount();
    const tabs = render(<TabLayout />);
    expect(mockTabOptions.tabBarStyle.position).toBe("absolute");
    tabs.unmount();
  });
});
