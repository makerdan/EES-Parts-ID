/**
 * OAuthButtons resilience tests (F-046).
 *
 * Covers:
 * - Shared oauthLoading flag disables both provider buttons while one flow is active
 * - 60-second timeout clears the loading flag and surfaces an error message
 * - Per-attempt token prevents a stale completion from overwriting a newer attempt
 *
 * Strategy: OAuthButtons renders text labels when idle and ActivityIndicator when loading.
 * We use RTLRN's queryByText to detect state (label visible ↔ idle; label absent ↔ loading)
 * and fireEvent.press on the label text (RTLRN bubbles to the enclosing Pressable's onPress).
 */

// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

// ── expo-router ─────────────────────────────────────────────────────────────
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

// ── expo-auth-session ───────────────────────────────────────────────────────
jest.mock("expo-auth-session", () => ({
  makeRedirectUri: jest.fn(() => "myapp://redirect"),
}));

// ── @clerk/expo ──────────────────────────────────────────────────────────────
// Platform.OS is "ios" in the RN mock, so the native path (startSSOFlow) runs.
const mockStartSSOFlow = jest.fn();
const mockAuthenticateWithRedirect = jest.fn();

jest.mock("@clerk/expo", () => {
  const {
    assertClerkMockContract,
    createClerkExpoMock,
  } = jest.requireActual("../__mocks__/clerk-expo");
  const clerkMock = createClerkExpoMock({
    useSSO: () => ({ startSSOFlow: mockStartSSOFlow }),
    useClerk: () => ({
      client: { signIn: { authenticateWithRedirect: mockAuthenticateWithRedirect } },
    }),
  });
  return assertClerkMockContract(
    clerkMock,
    ["useSSO", "useClerk"],
    "oauthButtonsResilience",
  );
});

// ── @/contexts/AppContext ────────────────────────────────────────────────────
const mockShowToast = jest.fn();
jest.mock("@/contexts/AppContext", () => ({
  useApp: () => ({ showToast: mockShowToast }),
}));

// ── @/hooks/useColors ────────────────────────────────────────────────────────
jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    foreground: "#000",
    background: "#fff",
    card: "#fff",
    border: "#ccc",
    primary: "#3b82f6",
    primaryForeground: "#fff",
    mutedForeground: "#64748b",
    destructive: "#ef4444",
    accentForeground: "#000",
    accent: "#f1f5f9",
    radius: 8,
  }),
}));

import React from "react";
import { Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";

import { OAuthButtons } from "@/components/OAuthButtons";

// ── Helpers ──────────────────────────────────────────────────────────────────

const flushMicrotasks = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

type RenderResult = Awaited<ReturnType<typeof render>>;

type Provider = "google" | "apple";
type Mode = "sign-in" | "sign-up";

async function pressOAuthWithoutAwaitingHandler(
  result: RenderResult,
  provider: Provider,
) {
  await act(async () => {
    result.getByTestId(`oauth-${provider}-button`).props.onPress();
    await Promise.resolve();
  });
}

function expectProviderFeedback(
  result: RenderResult,
  activeProvider: Provider | null,
) {
  for (const provider of ["google", "apple"] as const) {
    const button = result.getByTestId(`oauth-${provider}-button`);
    const selected = provider === activeProvider;
    const label =
      provider === "google" ? "Continue with Google" : "Continue with Apple";
    const icon = provider === "google" ? "G" : "\uF8FF";

    expect(button.props.accessibilityRole).toBe("button");
    expect(button.props.accessibilityLabel).toBe(label);
    expect(button.props.disabled).toBe(activeProvider !== null);
    expect(button.props.accessibilityState).toEqual({
      disabled: activeProvider !== null,
      busy: selected,
    });
    expect(button.props["aria-busy"]).toBe(selected);
    expect(result.queryByTestId(`oauth-${provider}-spinner`) !== null).toBe(
      selected,
    );
    expect(result.queryByText(label) !== null).toBe(!selected);
    expect(result.queryByText(icon) !== null).toBe(!selected);

    const styleEntries = Array.isArray(button.props.style)
      ? button.props.style.flat(Infinity)
      : [button.props.style];
    expect(
      styleEntries.some(
        (style) => style && typeof style === "object" && style.opacity === 0.6,
      ),
    ).toBe(selected);
  }
}

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  Platform.OS = "ios";
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
  mockReplace.mockClear();
  mockStartSSOFlow.mockReset();
  mockShowToast.mockClear();
  mockAuthenticateWithRedirect.mockReset();
});

describe("OAuthButtons — web redirect destinations", () => {
  const originalWindow = (global as Record<string, unknown>).window;
  const originalOrigin = process.env.EXPO_PUBLIC_APP_URL;
  afterEach(() => {
    Platform.OS = "ios";
    (global as Record<string, unknown>).window = originalWindow;
    if (originalOrigin === undefined) delete process.env.EXPO_PUBLIC_APP_URL;
    else process.env.EXPO_PUBLIC_APP_URL = originalOrigin;
  });

  it.each([
    ["sign-in", "google"], ["sign-in", "apple"],
    ["sign-up", "google"], ["sign-up", "apple"],
  ] as const)("uses distinct callback/completion destinations for %s %s", async (mode, provider) => {
    Platform.OS = "web";
    delete process.env.EXPO_PUBLIC_APP_URL;
    (global as Record<string, unknown>).window = {
      location: { origin: "https://test.example" },
    };
    mockAuthenticateWithRedirect.mockResolvedValue(undefined);
    const result = await render(<OAuthButtons mode={mode} />);
    await fireEvent.press(result.getByTestId(`oauth-${provider}-button`));
    expect(mockAuthenticateWithRedirect).toHaveBeenCalledWith({
      strategy: `oauth_${provider}`,
      redirectUrl: "https://test.example/sso-callback",
      redirectUrlComplete: "https://test.example/",
    });
    expect(mockStartSSOFlow).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("OAuthButtons — provider-specific feedback (F-046)", () => {
  it.each([
    ["sign-in", "google"],
    ["sign-in", "apple"],
    ["sign-up", "google"],
    ["sign-up", "apple"],
  ] as const)(
    "shows only %s %s as active while preventing a second provider launch",
    async (mode: Mode, provider: Provider) => {
      mockStartSSOFlow.mockReturnValue(new Promise(() => {}));
      const result = await render(<OAuthButtons mode={mode} />);

      expectProviderFeedback(result, null);
      await pressOAuthWithoutAwaitingHandler(result, provider);
      expectProviderFeedback(result, provider);

      const otherProvider = provider === "google" ? "apple" : "google";
      await fireEvent.press(result.getByTestId(`oauth-${otherProvider}-button`));
      expect(mockStartSSOFlow).toHaveBeenCalledTimes(1);
      expectProviderFeedback(result, provider);
    },
  );

  it.each([
    ["google", "success"],
    ["google", "cancellation"],
    ["google", "failure"],
    ["apple", "success"],
    ["apple", "cancellation"],
    ["apple", "failure"],
  ] as const)(
    "resets %s feedback after %s and allows retry",
    async (provider: Provider, outcome: "success" | "cancellation" | "failure") => {
      if (outcome === "success") {
        mockStartSSOFlow.mockResolvedValueOnce({
          createdSessionId: null,
          setActive: jest.fn(),
        });
      } else if (outcome === "cancellation") {
        mockStartSSOFlow.mockRejectedValueOnce(new Error("OAuth flow cancelled"));
      } else {
        mockStartSSOFlow.mockRejectedValueOnce(new Error("Network request failed"));
      }

      const result = await render(<OAuthButtons mode="sign-in" />);
      await pressOAuthWithoutAwaitingHandler(result, provider);
      await flushMicrotasks();
      expectProviderFeedback(result, null);

      mockStartSSOFlow.mockResolvedValueOnce({
        createdSessionId: null,
        setActive: jest.fn(),
      });
      await pressOAuthWithoutAwaitingHandler(result, provider);
      await flushMicrotasks();
      expect(mockStartSSOFlow).toHaveBeenCalledTimes(2);
      expectProviderFeedback(result, null);
    },
  );

  it.each(["google", "apple"] as const)(
    "clears only %s feedback on timeout and permits retry",
    async (provider: Provider) => {
      mockStartSSOFlow.mockReturnValueOnce(new Promise(() => {}));
      const result = await render(<OAuthButtons mode="sign-in" />);

      await pressOAuthWithoutAwaitingHandler(result, provider);
      expectProviderFeedback(result, provider);

      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      await flushMicrotasks();

      expectProviderFeedback(result, null);
      expect(
        result.queryByText("Sign-in timed out. Please try again."),
      ).toBeTruthy();
      expect(mockShowToast).toHaveBeenCalledWith(
        "Sign-in timed out. Please try again.",
        "error",
      );

      mockStartSSOFlow.mockResolvedValueOnce({
        createdSessionId: null,
        setActive: jest.fn(),
      });
      await pressOAuthWithoutAwaitingHandler(result, provider);
      await flushMicrotasks();
      expect(mockStartSSOFlow).toHaveBeenCalledTimes(2);
      expectProviderFeedback(result, null);
    },
  );

  it("does not let a timed-out Google attempt clear a newer Apple attempt", async () => {
    let resolveGoogle!: (value: unknown) => void;
    mockStartSSOFlow.mockReturnValueOnce(
      new Promise<unknown>((resolve) => {
        resolveGoogle = resolve;
      }),
    );

    const result = await render(<OAuthButtons mode="sign-in" />);
    await pressOAuthWithoutAwaitingHandler(result, "google");
    expectProviderFeedback(result, "google");

    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    await flushMicrotasks();
    expectProviderFeedback(result, null);

    mockStartSSOFlow.mockReturnValueOnce(new Promise(() => {}));
    await pressOAuthWithoutAwaitingHandler(result, "apple");
    expectProviderFeedback(result, "apple");

    await act(async () => {
      resolveGoogle({ createdSessionId: null, setActive: jest.fn() });
      await Promise.resolve();
    });
    await flushMicrotasks();
    expectProviderFeedback(result, "apple");
  });

  it("keeps Apple hidden on Android", async () => {
    Platform.OS = "android";
    const result = await render(<OAuthButtons mode="sign-in" />);

    expect(result.getByTestId("oauth-google-button")).toBeTruthy();
    expect(result.queryByTestId("oauth-apple-button")).toBeNull();
  });

  it("shows a toast when the provider flow fails", async () => {
    mockStartSSOFlow.mockRejectedValue(new Error("Network request failed"));
    const result = await render(<OAuthButtons mode="sign-in" />);

    await pressOAuthWithoutAwaitingHandler(result, "google");
    await flushMicrotasks();

    expect(
      result.queryByText("Google sign-in failed. Please try again."),
    ).toBeTruthy();
    expect(mockShowToast).toHaveBeenCalledWith(
      "Google sign-in failed. Please try again.",
      "error",
    );
    expectProviderFeedback(result, null);
  });
});
