import React from "react";
import { Platform, ScrollView, View } from "react-native";

/** Keep import columns readable without making the screen/document wider. */
export function WebTableViewport({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== "web") return <>{children}</>;
  return (
    <ScrollView
      testID="local-table-scroll"
      horizontal
      showsHorizontalScrollIndicator
      style={{ minWidth: 0, maxWidth: "100%", flexShrink: 1 }}
      contentContainerStyle={{ minWidth: "100%" }}
    >
      <View style={{ minWidth: 720, flexGrow: 1 }}>{children}</View>
    </ScrollView>
  );
}
