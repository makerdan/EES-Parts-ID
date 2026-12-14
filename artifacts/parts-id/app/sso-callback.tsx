import { useAuth, useClerk } from "@clerk/expo";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useColors } from "@/hooks/useColors";

const SSO_TIMEOUT_MS = 30_000;

function getSsoErrorMessage(error: unknown): {
  title: string;
  body: string;
} {
  const rawMessage =
    error && typeof error === "object" && "errors" in error
      ? ((error as { errors?: Array<{ message?: unknown; code?: unknown }> }).errors?.[0]
          ?.message ?? "")
      : error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "";
  const message = String(rawMessage).toLowerCase();

  if (message.includes("cancel")) {
    return {
      title: "Sign-in cancelled",
      body: "Sign-in was cancelled. Please try again when you're ready.",
    };
  }
  if (message.includes("expired") || message.includes("session")) {
    return {
      title: "Sign-in session expired",
      body: "Your sign-in session expired. Please go back and try again.",
    };
  }
  if (
    message.includes("provider") ||
    message.includes("oauth") ||
    message.includes("redirect") ||
    message.includes("network") ||
    message.includes("connection")
  ) {
    return {
      title: "Sign-in provider error",
      body: "The sign-in provider couldn't complete the request. Please try again.",
    };
  }
  return {
    title: "Unable to complete sign-in",
    body: "We couldn't complete sign-in. Please go back and try again.",
  };
}

/**
 * Dedicated OAuth callback page for web.
 *
 * Clerk completes Google/Apple returns from its loaded resources, including
 * queryless returns and automatic first-time transfers to sign-up. Raw URL
 * code/state parameters are not a prerequisite.
 *
 * AuthGate in _layout.tsx exempts this route from the redirect-to-login guard, so
 * the redirect-to-login logic doesn't fire before Clerk has finished processing
 * the token. Once the session is active (isSignedIn flips to true), AuthGate is
 * the single source of truth for routing the user to the correct screen (tabs,
 * pending, or banned) — we hand navigation back to it via the customNavigate
 * callback below.
 *
 * On native this route is never reached: the native useSSO flow resolves the
 * session in-place, so the effect is a no-op there.
 *
 * The 30s deadline includes SDK initialization. Timeout, unmount and recovery
 * invalidate navigation from a late callback.
 */
export default function SsoCallback() {
  const colors = useColors();
  const clerk = useClerk();
  const { isLoaded } = useAuth();
  const router = useRouter();
  const stopped = useRef(false);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);

  // "timedOut" = callback never resolved within SSO_TIMEOUT_MS
  const [errorKind, setErrorKind] = useState<
    "timedOut" | "callbackError" | null
  >(null);
  const [callbackError, setCallbackError] = useState<{
    title: string;
    body: string;
  } | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web") return;

    stopped.current = false;
    deadline.current = setTimeout(() => {
      stopped.current = true;
      setErrorKind("timedOut");
    }, SSO_TIMEOUT_MS);
    return () => {
      stopped.current = true;
      if (deadline.current) clearTimeout(deadline.current);
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" || !isLoaded || stopped.current) return;
    let cancelled = false;
    const navigate = async (to: string) => {
      if (cancelled || stopped.current) return;
      if (deadline.current) clearTimeout(deadline.current);
      // @ts-ignore — Clerk supplies strings, whereas Expo uses typed routes.
      router.replace(to);
    };
    // Use an async boundary to also catch synchronous SDK errors.
    void (async () => {
      if (clerk.session?.status === "active" && !clerk.session.currentTask) {
        await navigate("/");
        return;
      }
      await clerk.handleRedirectCallback(
        {
          signInUrl: "/login",
          signUpUrl: "/sign-up",
          continueSignUpUrl: "/sign-up",
          signInForceRedirectUrl: "/",
          signUpForceRedirectUrl: "/",
          signInFallbackRedirectUrl: "/",
          signUpFallbackRedirectUrl: "/",
          // Clerk 6.23 uses this hook for completed sessions; customNavigate
          // alone handles only intermediate/recovery destinations.
          __internal_navigateOnSetActive: async ({ session }) => {
            if (session?.currentTask) {
              throw new Error("Additional authentication requirements");
            }
            await navigate("/");
          },
        },
        navigate,
      );
      // Do not clear the deadline on a no-op resolution: it must not leave an
      // indefinite spinner if the SDK has not navigated.
    })()
      .catch((error: unknown) => {
        if (!cancelled && !stopped.current) {
          stopped.current = true;
          if (deadline.current) clearTimeout(deadline.current);
          setCallbackError(getSsoErrorMessage(error));
          setErrorKind("callbackError");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clerk, isLoaded, router]);

  const s = StyleSheet.create({
    container: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      padding: 32,
    },
    label: {
      fontSize: 15,
      fontFamily: "Inter_400Regular",
    },
    errorTitle: {
      fontSize: 17,
      fontFamily: "Inter_600SemiBold",
      textAlign: "center",
    },
    errorBody: {
      fontSize: 14,
      fontFamily: "Inter_400Regular",
      textAlign: "center",
      lineHeight: 20,
    },
    button: {
      marginTop: 8,
      paddingHorizontal: 24,
      paddingVertical: 12,
      borderRadius: 8,
      alignItems: "center",
    },
    buttonText: {
      fontSize: 14,
      fontFamily: "Inter_600SemiBold",
    },
  });

  if (errorKind) {
    const callbackErrorContent =
      errorKind === "callbackError" ? callbackError : null;
    const title =
      callbackErrorContent?.title ??
      (errorKind === "timedOut"
        ? "Sign-in taking too long"
        : "Unable to complete sign-in");
    const body =
      callbackErrorContent?.body ??
      (errorKind === "timedOut"
        ? "The sign-in process didn't complete in time. Please go back and try again."
         : "We couldn't complete sign-in. Please go back and try again.");

    const ErrorSurface = Platform.OS === "web" ? ScrollView : View;
    const errorSurfaceProps = Platform.OS === "web"
      ? { testID: "callback-error-scroll", style: { flex: 1, backgroundColor: colors.background }, contentContainerStyle: [s.container, { flex: undefined, flexGrow: 1 }] }
      : { style: [s.container, { backgroundColor: colors.background }] };
    return (
      <ErrorSurface {...errorSurfaceProps}>
        <Text style={[s.errorTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[s.errorBody, { color: colors.mutedForeground }]}>{body}</Text>
        <Pressable
          style={[s.button, { backgroundColor: colors.primary }]}
          onPress={() => {
            stopped.current = true;
            router.replace({ pathname: "/login" });
          }}
        >
          <Text style={[s.buttonText, { color: colors.primaryForeground }]}>
            Go back to sign-in
          </Text>
        </Pressable>
      </ErrorSurface>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[styles.label, { color: colors.mutedForeground }]}>
        Completing sign-in…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  label: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
});
