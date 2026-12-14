import { useSignIn } from "@clerk/expo";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { KeyboardDoneInput } from "@/components/KeyboardDoneInput";
import { OAuthButtons } from "@/components/OAuthButtons";
import { useColors } from "@/hooks/useColors";

function getAuthErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const details = error as {
      errors?: Array<{ message?: unknown }>;
      message?: unknown;
    };
    const clerkMessage = details.errors?.find(
      (item) => typeof item.message === "string" && item.message.trim(),
    )?.message;
    if (typeof clerkMessage === "string") return clerkMessage;
    if (typeof details.message === "string" && details.message.trim()) {
      return details.message;
    }
  }
  return fallback;
}

function getIncompleteSignInMessage(status: string): string {
  if (status === "needs_new_password") {
    return "This account must update its password before sign-in can continue. Contact your administrator for help resetting it.";
  }
  if (status === "needs_client_trust") {
    return "This sign-in requires an additional device security check that this screen cannot complete. Contact your administrator for help.";
  }
  if (status === "needs_second_factor") {
    return "This account requires an additional verification step that this screen cannot complete. Contact your administrator for help.";
  }
  return "Sign-in could not finish because another verification step is required. Contact your administrator for help.";
}

export default function LoginScreen() {
  const colors = useColors();
  const router = useRouter();
  const { signIn, errors, fetchStatus } = useSignIn();

  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [emailSignupFocused, setEmailSignupFocused] = useState(false);

  const loading = fetchStatus === "fetching";

  const handleSubmit = async () => {
    if (loading) return;
    if (!emailAddress.trim() || !password) {
      setLocalError("Email and password are required");
      return;
    }
    setLocalError(null);

    try {
      const { error } = await signIn.password({ emailAddress, password });
      if (error) {
        setLocalError(getAuthErrorMessage(error, "Sign in failed. Please try again."));
        return;
      }

      if (signIn.status === "complete") {
        await signIn.finalize({
          navigate: ({ decorateUrl }) => {
            const url = decorateUrl("/");
            if (typeof window !== "undefined" && url.startsWith("http")) {
              window.location.href = url;
            } else {
              router.replace("/(tabs)");
            }
          },
        });
      } else {
        setLocalError(getIncompleteSignInMessage(signIn.status));
      }
    } catch (error) {
      setLocalError(getAuthErrorMessage(error, "Sign in failed. Please try again."));
    }
  };

  const displayError =
    localError ??
    (errors?.fields?.identifier?.message ||
      errors?.fields?.password?.message ||
      null);

  const levelOneHeadingProps = {
    "aria-level": 1,
  } as unknown as React.ComponentProps<typeof Text>;

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scroll: { flex: 1, width: "100%" },
    card: {
      width: "100%",
      maxWidth: 380,
      backgroundColor: colors.card,
      borderRadius: 10,
      padding: 32,
      borderWidth: 1,
      borderColor: colors.border,
    },
    scrollContent: {
      flexGrow: 1,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 32,
      paddingVertical: 16,
    },
    logo: { fontSize: 40, textAlign: "center", marginBottom: 8 },
    title: {
      fontSize: 26,
      fontWeight: "700",
      color: colors.foreground,
      textAlign: "center",
      fontFamily: "Inter_700Bold",
      letterSpacing: -0.5,
    },
    subtitle: {
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
      marginTop: 6,
      marginBottom: 18,
      fontFamily: "Inter_400Regular",
    },
    emailSignupButton: {
      width: "100%",
      minHeight: 48,
      paddingHorizontal: 12,
      paddingVertical: 12,
      marginTop: 12,
      borderWidth: 1,
      borderColor: colors.accentForeground,
      borderRadius: colors.radius,
      backgroundColor: colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    emailSignupButtonFocused: {
      borderWidth: 2,
      borderColor: colors.accentForeground,
    },
    emailSignupButtonText: {
      fontSize: 16,
      fontWeight: "600",
      color: colors.accentForeground,
      textAlign: "center",
      lineHeight: 20,
      flexShrink: 1,
      fontFamily: "Inter_600SemiBold",
    },
    label: {
      fontSize: 13,
      fontWeight: "600",
      color: colors.foreground,
      marginBottom: 8,
      fontFamily: "Inter_600SemiBold",
      letterSpacing: 0.5,
      textTransform: "uppercase",
    },
    input: {
      borderWidth: 1,
      borderColor: colors.input,
      backgroundColor: colors.muted,
      borderRadius: colors.radius,
      paddingHorizontal: 16,
      paddingVertical: 14,
      fontSize: 16,
      color: colors.foreground,
      fontFamily: "Inter_400Regular",
      marginBottom: 16,
    },
    inputError: { borderColor: colors.destructive },
    error: {
      fontSize: 13,
      color: colors.destructive,
      marginBottom: 8,
      fontFamily: "Inter_400Regular",
    },
    button: {
      marginTop: 4,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      paddingVertical: 15,
      alignItems: "center",
    },
    buttonText: {
      fontSize: 15,
      fontWeight: "700",
      color: colors.primaryForeground,
      fontFamily: "Inter_700Bold",
    },
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
      role="main"
    >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.card}>
        <Text style={styles.logo}>⚡</Text>
        <Text style={styles.title} role="heading" {...levelOneHeadingProps}>
          Parts ID
        </Text>
        <Text style={styles.subtitle}>
          Electrical parts identification{"\n"}& warehouse lookup
        </Text>

        <Text style={styles.label}>Email</Text>
        <KeyboardDoneInput
          style={[styles.input, displayError ? styles.inputError : null]}
          accessibilityLabel="Email"
          value={emailAddress}
          onChangeText={setEmailAddress}
          placeholder="Enter your email"
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          returnKeyType="next"
        />

        <Text style={styles.label}>Password</Text>
        <KeyboardDoneInput
          style={[styles.input, displayError ? styles.inputError : null]}
          accessibilityLabel="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="Enter your password"
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          returnKeyType="go"
          onSubmitEditing={handleSubmit}
        />

        {displayError ? <Text style={styles.error}>{displayError}</Text> : null}

        <Pressable
          testID="login-submit-button"
          style={[styles.button, loading && { opacity: 0.6 }]}
          onPress={handleSubmit}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Sign In"
          accessibilityState={{ disabled: loading, busy: loading }}
          aria-busy={loading}
        >
          {loading ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={styles.buttonText}>Sign In →</Text>
          )}
        </Pressable>

        <Pressable
          testID="email-signup-button"
          style={[
            styles.emailSignupButton,
            emailSignupFocused && styles.emailSignupButtonFocused,
          ]}
          onPress={() => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            router.push("/sign-up" as any);
          }}
          onFocus={() => setEmailSignupFocused(true)}
          onBlur={() => setEmailSignupFocused(false)}
          accessibilityRole="link"
          accessibilityLabel="Create account with email"
          focusable
        >
          <Text style={styles.emailSignupButtonText}>
            Create account with email
          </Text>
        </Pressable>

        <OAuthButtons mode="sign-in" />
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
