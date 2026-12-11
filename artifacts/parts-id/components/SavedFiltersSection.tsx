import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  Modal,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useColors } from "@/hooks/useColors";
import type { SavedFilterPreset } from "@/utils/savedFilters";

export function SavedFiltersSection({
  presets,
  isReady,
  isLoading,
  isAvailable,
  error,
  onSave,
  onApply,
  onDelete,
}: {
  presets: Array<SavedFilterPreset>;
  isReady: boolean;
  isLoading: boolean;
  isAvailable: boolean;
  error: string | null;
  onSave: (name: string) => Promise<void>;
  onApply: (preset: SavedFilterPreset) => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const colors = useColors();
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [name, setName] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    setIsSaving(true);
    setActionError(null);
    try {
      await onSave(name);
      setName("");
      setShowSaveDialog(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Could not save filter set.");
    } finally {
      setIsSaving(false);
    }
  };

  const remove = async (id: string) => {
    setActionError(null);
    try {
      await onDelete(id);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Could not delete saved filter.");
    }
  };

  return (
    <View style={[styles.container, { borderColor: colors.border }]}>
      <View style={styles.headingRow}>
        <Text style={[styles.heading, { color: colors.mutedForeground }]}>SAVED FILTERS</Text>
        <Pressable
          testID="save-current-filters"
          accessibilityRole="button"
          accessibilityLabel="Save current filters"
          disabled={!isReady || !isAvailable}
          onPress={() => {
            setName("");
            setActionError(null);
            setShowSaveDialog(true);
          }}
          style={[
            styles.saveButton,
            {
              backgroundColor: colors.primary + "18",
              borderColor: colors.primary + "66",
              opacity: isReady && isAvailable ? 1 : 0.5,
            },
          ]}
        >
          <Feather name="bookmark" size={13} color={colors.primary} />
          <Text style={[styles.saveButtonText, { color: colors.primary }]}>Save current</Text>
        </Pressable>
      </View>

      {!isAvailable ? (
        <Text style={[styles.message, { color: colors.mutedForeground }]}>
          Sign in to save filters to your account.
        </Text>
      ) : isLoading ? (
        <Text style={[styles.message, { color: colors.mutedForeground }]}>
          Loading saved filters…
        </Text>
      ) : !isReady ? (
        <Text style={[styles.message, { color: colors.mutedForeground }]}>
          Saved filters are unavailable.
        </Text>
      ) : presets.length === 0 ? (
        <Text style={[styles.message, { color: colors.mutedForeground }]}>
          No saved filters yet.
        </Text>
      ) : (
        <View style={styles.list}>
          {presets.map((preset) => (
            <View key={preset.id} style={[styles.presetRow, { borderColor: colors.border }]}>
              <Text numberOfLines={1} style={[styles.presetName, { color: colors.foreground }]}>
                {preset.name}
              </Text>
              <Pressable
                testID={`apply-saved-filter-${preset.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Apply saved filter ${preset.name}`}
                onPress={() => onApply(preset)}
                style={[styles.rowButton, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.rowButtonText, { color: colors.primaryForeground }]}>Apply</Text>
              </Pressable>
              <Pressable
                testID={`delete-saved-filter-${preset.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Delete saved filter ${preset.name}`}
                onPress={() => remove(preset.id)}
                hitSlop={8}
                style={styles.deleteButton}
              >
                <Feather name="trash-2" size={15} color={colors.mutedForeground} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {error || actionError ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
          {actionError ?? error}
        </Text>
      ) : null}

      <Modal
        visible={showSaveDialog}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSaveDialog(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.dialogTitle, { color: colors.foreground }]}>Save filter set</Text>
            <Text style={[styles.message, { color: colors.mutedForeground }]}>
              Give this combination a name so you can find it later.
            </Text>
            <TextInput
              testID="saved-filter-name-input"
              accessibilityLabel="Saved filter name"
              value={name}
              onChangeText={setName}
              placeholder="e.g. 20A breakers"
              placeholderTextColor={colors.mutedForeground}
              maxLength={60}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => name.trim() ? save() : undefined}
              style={[
                styles.nameInput,
                { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground },
              ]}
            />
            {actionError ? (
              <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
                {actionError}
              </Text>
            ) : null}
            <View style={styles.dialogActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel saving filters"
                onPress={() => setShowSaveDialog(false)}
                style={[styles.cancelButton, { borderColor: colors.border }]}
              >
                <Text style={[styles.cancelText, { color: colors.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="confirm-save-filters"
                accessibilityRole="button"
                accessibilityLabel="Confirm save filters"
                disabled={!name.trim() || isSaving}
                onPress={save}
                style={[
                  styles.confirmButton,
                  { backgroundColor: colors.primary, opacity: name.trim() && !isSaving ? 1 : 0.5 },
                ]}
              >
                <Text style={[styles.confirmText, { color: colors.primaryForeground }]}>
                  {isSaving ? "Saving…" : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderBottomWidth: 1, paddingBottom: 12, marginBottom: 12 },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 },
  heading: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8 },
  saveButton: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 6 },
  saveButtonText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  message: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  list: { gap: 6 },
  presetRow: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 5 },
  presetName: { flex: 1, minWidth: 0, fontSize: 12, fontFamily: "Inter_500Medium" },
  rowButton: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 },
  rowButtonText: { fontSize: 11, fontFamily: "Inter_700Bold" },
  deleteButton: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  error: { marginTop: 6, fontSize: 11, fontFamily: "Inter_500Medium" },
  modalBackdrop: { flex: 1, justifyContent: "center", padding: 20, backgroundColor: "#00000099" },
  dialog: { width: "100%", maxWidth: 420, alignSelf: "center", borderWidth: 1, borderRadius: 14, padding: 18 },
  dialogTitle: { fontSize: 18, fontFamily: "Inter_700Bold", marginBottom: 5 },
  nameInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginTop: 14 },
  dialogActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 16 },
  cancelButton: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 13, paddingVertical: 9 },
  cancelText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  confirmButton: { borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  confirmText: { fontSize: 13, fontFamily: "Inter_700Bold" },
});
