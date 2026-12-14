import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useColors } from "@/hooks/useColors";

export type AdminWorkflow = "enrichment" | "setup" | "inventory" | "scanning" | "people" | "operations" | "analytics";

export const ADMIN_WORKFLOWS = {
  enrichment: [{ id: "enrichment", label: "Enrichment" }, { id: "setup", label: "AI Setup" }],
  warehouse: [{ id: "inventory", label: "Inventory" }, { id: "scanning", label: "Scanning & Shelves" }],
  people: [{ id: "people", label: "People" }, { id: "operations", label: "Operations & Logs" }, { id: "analytics", label: "Analytics" }],
} as const;

export function AdminWorkflowTabs({ section, selected, onSelect }: {
  section: keyof typeof ADMIN_WORKFLOWS;
  selected: AdminWorkflow;
  onSelect: (tab: AdminWorkflow) => void;
}) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Admin workflows" style={styles.tabs}>
      {ADMIN_WORKFLOWS[section].map(tab => (
        <Pressable
          key={tab.id}
          testID={`admin-workflow-${tab.id}`}
          accessibilityRole="tab"
          accessibilityLabel={tab.label}
          accessibilityState={{ selected: selected === tab.id }}
          onPress={() => onSelect(tab.id)}
          style={[styles.tab, {
            borderColor: selected === tab.id ? colors.primary : colors.border,
            backgroundColor: selected === tab.id ? colors.primary : colors.card,
          }]}
        >
          <Text style={[styles.label, { color: selected === tab.id ? colors.primaryForeground : colors.foreground }]}>
            {tab.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  tab: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderRadius: 8 },
  label: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
