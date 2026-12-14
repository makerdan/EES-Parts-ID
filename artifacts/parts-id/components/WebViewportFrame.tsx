import React from "react";
import { Platform, StyleSheet, View } from "react-native";

// Keep the fallback first: older browsers ignore the second height declaration.
// Do not disable document overflow here: screens must own reachable scroll areas.
const WEB_VIEWPORT_CSS = `
html, body, #root { min-width: 0; min-height: 0; width: 100%; max-width: 100%; }
#root { height: 100vh; height: 100dvh; }
[data-testid="web-viewport-frame"] { height: 100vh; height: 100dvh; }
[aria-modal="true"] { height: 100vh; height: 100dvh; min-height: 0; min-width: 0; }
`;

/** Bounds every startup/auth/route state without changing the native view tree. */
export function WebViewportFrame({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== "web") return <>{children}</>;

  return (
    <View testID="web-viewport-frame" style={styles.frame}>
      {React.createElement("style", null, WEB_VIEWPORT_CSS)}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 0,
    minWidth: 0,
    width: "100%",
    maxWidth: "100%",
  },
});
