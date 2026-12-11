import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import colors from "@/constants/colors";

/** No app context, icons, or downloaded fonts: safe before either bootstrap gate. */
export function StartupProgress({ onLayout }: { onLayout?: () => void }) {
  const [takingLonger, setTakingLonger] = useState(false);
  // Match the app's default light appearance before user settings are available.
  const palette = colors.light;

  useEffect(() => {
    const timer = setTimeout(() => setTakingLonger(true), 15_000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View
      style={[styles.container, { backgroundColor: palette.background }]}
      onLayout={onLayout}
    >
      <ActivityIndicator color={palette.primary} accessibilityLabel="Starting Parts ID" />
      <View accessible accessibilityLiveRegion="polite" role="status">
        <Text style={[styles.title, { color: palette.foreground }]}>Starting Parts ID…</Text>
        <Text style={[styles.message, { color: palette.foreground }]}>
          {takingLonger
            ? "This is taking longer than usual. Check your internet connection. If this continues, refresh the page or close and reopen the app."
            : "Getting everything ready. Please wait."}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 20 },
  title: { fontSize: 22, fontWeight: "600", textAlign: "center", marginBottom: 12 },
  message: { fontSize: 16, lineHeight: 24, textAlign: "center", maxWidth: 360 },
});
