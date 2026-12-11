/**
 * sso-callback resilience tests (F-047).
 *
 * Covers:
 * - Queryless returns reach loaded Clerk resources, not a raw URL gate
 * - Shows a timeout error after 30s when handleRedirectCallback never resolves
 */

// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

// ── react-native — override Platform.OS to "web" so the useEffect actually runs
jest.mock("react-native", () => {
  const helpers = require("./helpers/mapMocks");
  const rn = helpers.createReactNativeMock();
  return helpers.createReactNativeMock({
    StyleSheet: {
      ...(rn.StyleSheet as Record<string, unknown>),
      absoluteFillObject: (rn.StyleSheet as Record<string, unknown>).absoluteFill,
    },
    Platform: {
      OS: "web",
      select: (opts: Record<string, unknown>) =>
        opts.web !== undefined ? opts.web : opts.default,
    },
  });
});

// ── expo-router ─────────────────────────────────────────────────────────────
const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
}));

// ── @clerk/expo ──────────────────────────────────────────────────────────────
const mockHandleRedirectCallback = jest.fn();
let mockLoaded = true;
const mockClerk = {
  handleRedirectCallback: mockHandleRedirectCallback,
  session: null as null | { status: string; currentTask: null },
};
jest.mock("@clerk/expo", () => {
  const {
    assertClerkMockContract,
    createClerkExpoMock,
  } = jest.requireActual("../__mocks__/clerk-expo");
  const clerkMock = createClerkExpoMock({
    useClerk: () => mockClerk,
    useAuth: () => ({ isLoaded: mockLoaded }),
  });
  return assertClerkMockContract(clerkMock, ["useClerk"], "ssoCallbackResilience");
});

// ── @/hooks/useColors ────────────────────────────────────────────────────────
jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    primary: "#3b82f6",
    primaryForeground: "#fff",
    mutedForeground: "#64748b",
  }),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import SsoCallback from "@/app/sso-callback";

// ── Helpers ──────────────────────────────────────────────────────────────────

const flushMicrotasks = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

// Snapshot the original global.window so we can restore it
const originalWindow = (global as Record<string, unknown>).window;

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
  mockReplace.mockClear();
  mockHandleRedirectCallback.mockReset();
  mockHandleRedirectCallback.mockResolvedValue(undefined);
  mockLoaded = true;
  mockClerk.session = null;
});

afterEach(() => {
  (global as Record<string, unknown>).window = originalWindow;
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("SsoCallback — Clerk owns callback validity", () => {
  it.each(["Google", "Apple"])("completes a queryless %s signup through Clerk", async () => {
    (global as Record<string, unknown>).window = { location: { search: "" } };
    mockHandleRedirectCallback.mockImplementation(async (options) => {
      // Model the SDK's successful transfer -> setActive navigation contract.
      await options.__internal_navigateOnSetActive({ session: { currentTask: null } });
    });

    const result = await render(<SsoCallback />);
    await flushMicrotasks();

    expect(mockHandleRedirectCallback).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/");
    expect(result.queryByText("Sign-in link invalid")).toBeNull();
    expect(mockHandleRedirectCallback.mock.calls[0][0]).toMatchObject({
      signInForceRedirectUrl: "/",
      signUpForceRedirectUrl: "/",
    });
  });

  it("delegates unrelated parameters to Clerk too", async () => {
    (global as Record<string, unknown>).window = {
      location: { search: "?foo=bar&baz=qux" },
    };

    const result = await render(<SsoCallback />);
    await flushMicrotasks();

    expect(mockHandleRedirectCallback).toHaveBeenCalledTimes(1);
    expect(result.queryByText("Sign-in link invalid")).toBeNull();
  });

  it("navigates to /login when the Go back button is pressed", async () => {
    (global as Record<string, unknown>).window = { location: { search: "" } };
    mockHandleRedirectCallback.mockRejectedValue(new Error("expired"));

    const result = await render(<SsoCallback />);
    await flushMicrotasks();

    // Error card is shown — press the "Go back to sign-in" button
    const btn = result.getByText("Go back to sign-in");
    await fireEvent.press(btn);
    await flushMicrotasks();

    expect(mockReplace).toHaveBeenCalledWith({ pathname: "/login" });
  });
});

describe("SsoCallback — initialization and recovery", () => {
  it("waits for initialization, then processes the callback exactly once", async () => {
    mockLoaded = false;
    const result = await render(<SsoCallback />);
    expect(mockHandleRedirectCallback).not.toHaveBeenCalled();
    mockLoaded = true;
    await result.rerender(<SsoCallback />);
    expect(mockHandleRedirectCallback).toHaveBeenCalledTimes(1);
    await result.rerender(<SsoCallback />);
    expect(mockHandleRedirectCallback).toHaveBeenCalledTimes(1);
  });

  it("bounds initialization and does not start after its deadline", async () => {
    mockLoaded = false;
    const result = await render(<SsoCallback />);
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(result.queryByText("Sign-in taking too long")).toBeTruthy();
    mockLoaded = true;
    await result.rerender(<SsoCallback />);
    expect(mockHandleRedirectCallback).not.toHaveBeenCalled();
  });

  it.each([
    ["expired", "Sign-in session expired"],
    ["cancelled", "Sign-in cancelled"],
    ["network", "Sign-in provider error"],
    ["rejected", "Unable to complete sign-in"],
  ])("shows recovery for %s", async (message, title) => {
    mockHandleRedirectCallback.mockRejectedValue(new Error(message));
    const result = await render(<SsoCallback />);
    expect(result.queryByText(title)).toBeTruthy();
    expect(result.queryByText("Go back to sign-in")).toBeTruthy();
  });

  it("returns an existing active session to the approval gate without reprocessing", async () => {
    mockClerk.session = { status: "active", currentTask: null };
    await render(<SsoCallback />);
    expect(mockHandleRedirectCallback).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/");
  });

  it("keeps no-op completion bounded instead of clearing the spinner deadline", async () => {
    const result = await render(<SsoCallback />);
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(result.queryByText("Sign-in taking too long")).toBeTruthy();
  });

  it.each(["timeout", "unmount"])("blocks late success and recovery navigation after %s", async (end) => {
    mockHandleRedirectCallback.mockReturnValue(new Promise(() => {}));
    const result = await render(<SsoCallback />);
    const [options, navigate] = mockHandleRedirectCallback.mock.calls[0];
    if (end === "timeout") {
      await act(async () => { jest.advanceTimersByTime(30_000); });
      await fireEvent.press(result.getByText("Go back to sign-in"));
      mockReplace.mockClear();
    } else {
      await result.unmount();
    }
    await act(async () => {
      await options.__internal_navigateOnSetActive({ session: { currentTask: null } });
      await navigate("/sign-up");
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("does not bypass additional session requirements", async () => {
    mockHandleRedirectCallback.mockImplementation(async (options) => {
      await options.__internal_navigateOnSetActive({ session: { currentTask: {} } });
    });
    const result = await render(<SsoCallback />);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(result.queryByText("Go back to sign-in")).toBeTruthy();
  });
});

describe("SsoCallback — 30-second callback timeout (F-047)", () => {
  it("shows timeout error after 30s when handleRedirectCallback never resolves", async () => {
    // Params are present so the effect proceeds to handleRedirectCallback
    (global as Record<string, unknown>).window = {
      location: { search: "?code=abc&state=xyz" },
    };

    // handleRedirectCallback hangs forever
    mockHandleRedirectCallback.mockReturnValue(new Promise(() => {}));

    const result = await render(<SsoCallback />);
    await flushMicrotasks();

    // handleRedirectCallback was called
    expect(mockHandleRedirectCallback).toHaveBeenCalled();

    // No timeout error yet
    expect(result.queryByText("Sign-in taking too long")).toBeNull();

    // Advance past the 30s timeout
    await act(async () => { jest.advanceTimersByTime(30_000); });
    await flushMicrotasks();

    // Timeout error card shown
    expect(result.queryByText("Sign-in taking too long")).toBeTruthy();
    expect(result.queryByText(/go back and try again/i)).toBeTruthy();
    const scroll = result.root!.queryAll(node => node.props.testID === "callback-error-scroll", { includeSelf: true })[0];
    expect(scroll).toBeDefined();
    expect(scroll!.props.contentContainerStyle).toEqual(expect.arrayContaining([expect.objectContaining({ flexGrow: 1 })]));
  });

  it("does NOT show timeout error if handleRedirectCallback resolves before 30s", async () => {
    (global as Record<string, unknown>).window = {
      location: { search: "?code=abc&state=xyz" },
    };

    // Resolves quickly via the navigate callback
    mockHandleRedirectCallback.mockImplementation(
      (_opts: unknown, navigate: (to: string) => Promise<void>) => {
        navigate("/");
        return Promise.resolve();
      },
    );

    const result = await render(<SsoCallback />);
    await flushMicrotasks();

    // Advance less than 30s
    await act(async () => { jest.advanceTimersByTime(10_000); });
    await flushMicrotasks();

    expect(result.queryByText("Sign-in taking too long")).toBeNull();
  });
});
