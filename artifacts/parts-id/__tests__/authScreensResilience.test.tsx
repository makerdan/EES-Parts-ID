/**
 * Auth screen resilience tests.
 *
 * Covers the user-visible recovery paths for:
 * - password sign-in and sign-in finalization errors
 * - invalid/expired sign-up verification codes
 * - verification code send/resend failures
 * - banned-screen logout failures
 */

// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

// ── expo-router ──────────────────────────────────────────────────────────────
const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  Link: ({
    children,
    href,
  }: {
    children: unknown;
    href: string;
  }) => {
    const React = require("react");
    const { Pressable } = require("react-native");
    const onPress = () => mockPush(href);
    return React.createElement(
      Pressable,
      { accessibilityRole: "link", onPress },
      children,
    );
  },
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}));

// ── @clerk/expo ──────────────────────────────────────────────────────────────
const mockSignInPassword = jest.fn();
const mockSignInFinalize = jest.fn();
const mockSignIn = {
  password: mockSignInPassword,
  finalize: mockSignInFinalize,
  status: "idle" as string,
};
const mockUseSignIn = jest.fn();

const mockSignUpPassword = jest.fn();
const mockSendEmailCode = jest.fn();
const mockVerifyEmailCode = jest.fn();
const mockSignUpFinalize = jest.fn();
const mockSignUp = {
  password: mockSignUpPassword,
  finalize: mockSignUpFinalize,
  status: "idle" as string,
  unverifiedFields: [] as string[],
  missingFields: [] as string[],
  verifications: {
    sendEmailCode: mockSendEmailCode,
    verifyEmailCode: mockVerifyEmailCode,
  },
};
const mockUseSignUp = jest.fn();

const mockColors = {
  background: "#fff",
  foreground: "#000",
  card: "#fff",
  border: "#ccc",
  input: "#ccc",
  muted: "#f8fafc",
  primary: "#3b82f6",
  primaryForeground: "#fff",
  mutedForeground: "#64748b",
  destructive: "#ef4444",
  accentForeground: "#92400e",
  accent: "#fef3c7",
  radius: 8,
};

jest.mock("@clerk/expo", () => {
  const {
    assertClerkMockContract,
    createClerkExpoMock,
  } = jest.requireActual("../__mocks__/clerk-expo");
  const clerkMock = createClerkExpoMock({
    useSignIn: () => mockUseSignIn(),
    useSignUp: () => mockUseSignUp(),
  });
  return assertClerkMockContract(
    clerkMock,
    ["useSignIn", "useSignUp"],
    "authScreensResilience",
  );
});

// ── @/contexts/AppContext ────────────────────────────────────────────────────
const mockLogout = jest.fn();
const mockShowToast = jest.fn();
const mockUseApp = jest.fn();
const mockOAuthGoogle = jest.fn();
const mockOAuthApple = jest.fn();

jest.mock("@/contexts/AppContext", () => ({
  useApp: () => mockUseApp(),
}));

// ── @/components/OAuthButtons ────────────────────────────────────────────────
jest.mock("@/components/OAuthButtons", () => ({
  OAuthButtons: () => {
    const React = require("react");
    const { Pressable, Text, View } = require("react-native");
    return React.createElement(
      View,
      { testID: "oauth-buttons-region" },
      React.createElement(
        Pressable,
        { accessibilityLabel: "Continue with Google", onPress: mockOAuthGoogle },
        React.createElement(Text, null, "Continue with Google"),
      ),
      React.createElement(
        Pressable,
        { accessibilityLabel: "Continue with Apple", onPress: mockOAuthApple },
        React.createElement(Text, null, "Continue with Apple"),
      ),
    );
  },
}));

// ── @/hooks/useColors ────────────────────────────────────────────────────────
jest.mock("@/hooks/useColors", () => ({
  useColors: () => mockColors,
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";

import BannedScreen from "@/app/banned";
import LoginScreen from "@/app/login";
import SignUpScreen from "@/app/sign-up";

// ── Helpers ──────────────────────────────────────────────────────────────────

type RenderResult = Awaited<ReturnType<typeof render>>;

function findTextInput(result: RenderResult, placeholder: string): TestInstance {
  const input = result.root!
    .queryAll(
      (node: TestInstance) =>
        (node.type as string) === "rn-text-input" &&
        node.props.placeholder === placeholder,
      { includeSelf: true },
    )
    .at(0);
  if (!input) throw new Error(`Missing text input: ${placeholder}`);
  return input;
}

function findPressable(result: RenderResult, label: string): TestInstance {
  const button = result.root!
    .queryAll(
      (node: TestInstance) => (node.type as string) === "rn-pressable",
      { includeSelf: true },
    )
    .find((node) =>
      node.queryAll(
        (child: TestInstance) => child.children?.some((value) => value === label) ?? false,
        { includeSelf: true },
      ).length > 0,
    );
  if (!button) throw new Error(`Missing pressable: ${label}`);
  return button;
}

async function changeText(result: RenderResult, placeholder: string, value: string) {
  await act(async () => {
    findTextInput(result, placeholder).props.onChangeText(value);
  });
}

async function press(result: RenderResult, label: string) {
  const button = findPressable(result, label);
  await act(async () => {
    await button.props.onPress();
  });
}

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockReplace.mockClear();
  mockPush.mockClear();
  mockOAuthGoogle.mockReset();
  mockOAuthApple.mockReset();
  Object.assign(mockColors, {
    accentForeground: "#92400e",
    accent: "#fef3c7",
  });

  mockSignInPassword.mockReset().mockResolvedValue({ error: null });
  mockSignInFinalize.mockReset().mockResolvedValue(undefined);
  mockSignIn.status = "idle";
  mockUseSignIn.mockReturnValue({
    signIn: mockSignIn,
    errors: { fields: {} },
    fetchStatus: "idle",
  });

  mockSignUpPassword.mockReset().mockResolvedValue({ error: null });
  mockSendEmailCode.mockReset().mockResolvedValue(undefined);
  mockVerifyEmailCode.mockReset().mockResolvedValue({ error: null });
  mockSignUpFinalize.mockReset().mockResolvedValue(undefined);
  mockSignUp.status = "idle";
  mockSignUp.unverifiedFields = [];
  mockSignUp.missingFields = [];
  mockUseSignUp.mockReturnValue({
    signUp: mockSignUp,
    errors: { fields: {} },
    fetchStatus: "idle",
  });

  mockLogout.mockReset().mockResolvedValue(undefined);
  mockShowToast.mockClear();
  mockUseApp.mockReturnValue({
    logout: mockLogout,
    showToast: mockShowToast,
    settings: {},
    updateSetting: jest.fn(),
  });
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("LoginScreen — password error recovery", () => {
  it("keeps email signup directly below Sign In and before OAuth without submitting login", async () => {
    const login = await render(<LoginScreen />);
    const signupButton = login.getByTestId("email-signup-button");

    expect(signupButton.props.accessibilityRole).toBe("link");
    expect(signupButton.props.accessibilityLabel).toBe(
      "Create account with email",
    );
    expect(signupButton.props.focusable).toBe(true);

    const buttonStyle = signupButton.props.style;
    expect(buttonStyle).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          width: "100%",
          minHeight: 48,
          marginTop: 12,
          backgroundColor: "#fef3c7",
          borderColor: "#92400e",
        }),
      ]),
    );

    await act(async () => signupButton.props.onFocus());
    expect(login.getByTestId("email-signup-button").props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ borderWidth: 2 })]),
    );
    await act(async () =>
      login.getByTestId("email-signup-button").props.onBlur(),
    );
    expect(
      login.getByText("Create account with email").props.style,
    ).toMatchObject({ fontSize: 16, color: "#92400e" });

    const treeOrder = login.root!.queryAll(() => true, { includeSelf: true });
    expect(treeOrder.indexOf(signupButton)).toBeGreaterThan(
      treeOrder.indexOf(findTextInput(login, "Enter your email")),
    );
    expect(treeOrder.indexOf(signupButton)).toBeGreaterThan(
      treeOrder.indexOf(findTextInput(login, "Enter your password")),
    );
    expect(treeOrder.indexOf(signupButton)).toBeGreaterThan(
      treeOrder.indexOf(login.getByTestId("login-submit-button")),
    );
    expect(treeOrder.indexOf(signupButton)).toBeLessThan(
      treeOrder.indexOf(login.getByTestId("oauth-buttons-region")),
    );
    expect(login.queryByText("Don't have an account?")).toBeNull();
    expect(login.queryByText("Sign up")).toBeNull();

    await press(login, "Create account with email");

    expect(mockPush).toHaveBeenCalledWith("/sign-up");
    expect(mockSignInPassword).not.toHaveBeenCalled();
    expect(mockOAuthGoogle).not.toHaveBeenCalled();
    expect(mockOAuthApple).not.toHaveBeenCalled();
    await login.unmount();

    const signup = await render(<SignUpScreen />);
    expect(signup.getByText("Email")).toBeTruthy();
    expect(signup.getByText("Password")).toBeTruthy();
    expect(signup.getByText("Create Account →")).toBeTruthy();

    await press(signup, "Sign in");
    expect(mockPush).toHaveBeenLastCalledWith("/login");
    expect(mockSignUpPassword).not.toHaveBeenCalled();
    await signup.unmount();

    Object.assign(mockColors, {
      accentForeground: "#f59e0b",
      accent: "#30363d",
    });
    const darkLogin = await render(<LoginScreen />);
    const darkSignupButton = darkLogin.getByTestId("email-signup-button");
    expect(darkSignupButton.props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          backgroundColor: "#30363d",
          borderColor: "#f59e0b",
        }),
      ]),
    );
    expect(
      darkLogin.getByText("Create account with email").props.style,
    ).toMatchObject({ color: "#f59e0b" });
    await darkLogin.unmount();
  });

  it("exposes Sign In as a named button with busy and disabled state", async () => {
    const result = await render(<LoginScreen />);
    const signInButton = result.getByTestId("login-submit-button");

    expect(signInButton.props.accessibilityRole).toBe("button");
    expect(signInButton.props.accessibilityLabel).toBe("Sign In");
    expect(signInButton.props.disabled).toBe(false);
    expect(signInButton.props.accessibilityState).toEqual({
      disabled: false,
      busy: false,
    });
    expect(signInButton.props["aria-busy"]).toBe(false);

    mockUseSignIn.mockReturnValue({
      signIn: mockSignIn,
      errors: { fields: {} },
      fetchStatus: "fetching",
    });
    const busyResult = await render(<LoginScreen />);
    const busySignInButton = busyResult.getByTestId("login-submit-button");

    expect(busySignInButton.props.disabled).toBe(true);
    expect(busySignInButton.props.accessibilityState).toEqual({
      disabled: true,
      busy: true,
    });
    expect(busySignInButton.props["aria-busy"]).toBe(true);
  });

  it("renders a readable message when password sign-in throws", async () => {
    mockSignInPassword.mockRejectedValue(new Error("Incorrect password"));

    const result = await render(<LoginScreen />);
    await changeText(result, "Enter your email", "worker@example.com");
    await changeText(result, "Enter your password", "wrong-password");

    await press(result, "Sign In →");

    expect(result.queryByText("Incorrect password")).toBeTruthy();
  });

  it.each([
    ["needs_identifier", "another verification step is required"],
    ["needs_first_factor", "another verification step is required"],
    ["needs_second_factor", "requires an additional verification step"],
    ["needs_client_trust", "additional device security check"],
    ["needs_new_password", "must update its password"],
    ["needs_protect_check", "another verification step is required"],
    ["unrecognized_status", "another verification step is required"],
  ])("shows recovery guidance when Clerk returns %s", async (status, message) => {
    mockSignIn.status = status;

    const result = await render(<LoginScreen />);
    await changeText(result, "Enter your email", "worker@example.com");
    await changeText(result, "Enter your password", "correct-password");

    await press(result, "Sign In →");

    expect(result.queryByText(new RegExp(message))).toBeTruthy();
    expect(mockSignInFinalize).not.toHaveBeenCalled();
  });

  it("finalizes and navigates when password sign-in completes", async () => {
    mockSignIn.status = "complete";

    const result = await render(<LoginScreen />);
    await changeText(result, "Enter your email", "worker@example.com");
    await changeText(result, "Enter your password", "correct-password");

    await press(result, "Sign In →");

    expect(mockSignInFinalize).toHaveBeenCalledTimes(1);
    expect(result.queryByText(/another verification step is required/i)).toBeNull();
  });

  it("renders a readable message when finalizing a successful sign-in throws", async () => {
    mockSignIn.status = "complete";
    mockSignInFinalize.mockRejectedValue(new Error("Unable to create session"));

    const result = await render(<LoginScreen />);
    await changeText(result, "Enter your email", "worker@example.com");
    await changeText(result, "Enter your password", "correct-password");

    await press(result, "Sign In →");

    expect(mockSignInPassword).toHaveBeenCalledWith({
      emailAddress: "worker@example.com",
      password: "correct-password",
    });
    expect(result.queryByText("Unable to create session")).toBeTruthy();
  });
});

describe("SignUpScreen — verification and send error recovery", () => {
  function useVerificationState() {
    mockSignUp.status = "missing_requirements";
    mockSignUp.unverifiedFields = ["email_address"];
    mockSignUp.missingFields = [];
  }

  it("renders a readable message for an invalid verification code returned by Clerk", async () => {
    useVerificationState();
    mockVerifyEmailCode.mockResolvedValue({
      error: { errors: [{ message: "That verification code is invalid." }] },
    });

    const result = await render(<SignUpScreen />);
    await changeText(result, "Enter 6-digit code", "123456");

    await press(result, "Verify Email →");

    expect(result.queryByText("That verification code is invalid.")).toBeTruthy();
  });

  it("renders a readable message when an expired verification code throws", async () => {
    useVerificationState();
    mockVerifyEmailCode.mockRejectedValue(new Error("This verification code has expired."));

    const result = await render(<SignUpScreen />);
    await changeText(result, "Enter 6-digit code", "654321");

    await press(result, "Verify Email →");

    expect(result.queryByText("This verification code has expired.")).toBeTruthy();
  });

  it("renders an inline error when sending a replacement code returns an error", async () => {
    useVerificationState();
    mockSendEmailCode.mockResolvedValue({
      error: { message: "Email delivery is temporarily unavailable." },
    });

    const result = await render(<SignUpScreen />);
    await press(result, "Resend code");

    expect(result.queryByText("Email delivery is temporarily unavailable.")).toBeTruthy();
  });

  it("renders an inline error when sending a replacement code throws", async () => {
    useVerificationState();
    mockSendEmailCode.mockRejectedValue(new Error("Unable to send email."));

    const result = await render(<SignUpScreen />);
    await press(result, "Resend code");

    expect(result.queryByText("Unable to send email.")).toBeTruthy();
  });
});

describe("BannedScreen — logout error recovery", () => {
  it("re-enables sign out and shows a failure toast when logout throws", async () => {
    mockLogout.mockRejectedValue(new Error("Session cleanup failed"));

    const result = await render(<BannedScreen />);
    await press(result, "Sign Out");

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith(
      "Sign out failed. Please try again.",
      "error",
    );

    const signOutButton = result.getByText("Sign Out").parent;
    expect(signOutButton?.props.disabled).toBe(false);
  });
});