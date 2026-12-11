import type { InventoryItem } from "@workspace/api-client-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Dimensions,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { useColors } from "@/hooks/useColors";

export function getSizeLabel(
  size: string | null | undefined,
  description: string | null | undefined,
): string {
  if (size && size.trim()) return size.trim();
  const desc = (description ?? "").trim();
  if (!desc) return "—";
  return desc.length > 20 ? desc.slice(0, 20).trim() + "…" : desc;
}

interface SizeVariantDropdownProps {
  variants: Array<InventoryItem>;
  onSelect: (item: InventoryItem) => void;
  colors: ReturnType<typeof useColors>;
  fontScale?: number;
}

interface PanelPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  above: boolean;
  triggerTop: number;
  safeTop: number;
}

const PANEL_GAP = 4;
const PANEL_EDGE_MARGIN = 8;
const PANEL_MAX_HEIGHT = 220;

export function SizeVariantDropdown({
  variants,
  onSelect,
  colors,
  fontScale = 1.0,
}: SizeVariantDropdownProps) {
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<PanelPosition | null>(null);
  const triggerRef = useRef<React.ComponentRef<typeof View>>(null);
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const fs = (base: number) => Math.round(base * fontScale);

  // F-060: Escape key dismissal on web — must be declared before any early return
  // so hooks are always called in the same order on every render.
  useEffect(() => {
    if (!open || Platform.OS !== "web") return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // Access window safely in web environments
    (globalThis as unknown as { window?: Window }).window?.addEventListener("keydown", handler);
    return () => {
      (globalThis as unknown as { window?: Window }).window?.removeEventListener("keydown", handler);
    };
  }, [open]);

  const measureTrigger = useCallback((isCurrent: () => boolean) => {
    // Measure the trigger and choose the side with usable room. The panel's
    // actual height is refined in onLayout when it opens above the trigger.
    if (triggerRef.current && typeof triggerRef.current.measure === "function") {
      triggerRef.current.measure((
        _x: number,
        _y: number,
        width: number,
        height: number,
        pageX: number,
        pageY: number,
      ) => {
        if (!isCurrent()) return;
        const safeLeft = insets.left + PANEL_EDGE_MARGIN;
        const safeRight = viewportWidth - insets.right - PANEL_EDGE_MARGIN;
        const availableWidth = Math.max(1, safeRight - safeLeft);
        const panelWidth = Math.min(Math.max(width, 220), availableWidth);
        const left = Math.min(
          Math.max(pageX, safeLeft),
          Math.max(safeLeft, safeRight - panelWidth),
        );
        const safeTop = insets.top + PANEL_EDGE_MARGIN;
        const safeBottom = viewportHeight - insets.bottom - PANEL_EDGE_MARGIN;
        const aboveSpace = Math.max(0, pageY - PANEL_GAP - safeTop);
        const belowSpace = Math.max(0, safeBottom - (pageY + height + PANEL_GAP));
        const above = belowSpace < PANEL_MAX_HEIGHT && aboveSpace > belowSpace;
        const maxHeight = Math.max(
          1,
          Math.min(PANEL_MAX_HEIGHT, above ? aboveSpace : belowSpace),
        );
        const top = above
          ? Math.max(safeTop, pageY - PANEL_GAP - maxHeight)
          : Math.min(pageY + height + PANEL_GAP, safeBottom - maxHeight);

        setPanelPos({
          top,
          left,
          width: panelWidth,
          maxHeight,
          above,
          triggerTop: pageY,
          safeTop,
        });
      });
    } else if (isCurrent()) {
      setPanelPos(null);
    }
  }, [viewportWidth, viewportHeight, insets.left, insets.right, insets.top, insets.bottom]);

  useEffect(() => {
    if (!open) return;

    let active = true;
    const remeasure = () => measureTrigger(() => active);
    const subscription = Dimensions.addEventListener("change", remeasure);
    remeasure();

    return () => {
      active = false;
      subscription.remove();
    };
  }, [open, measureTrigger]);

  // F-065: hide trigger entirely when there are no variants (after all hooks)
  if (variants.length === 0) return null;

  const sorted = [...variants].sort((a, b) =>
    b.catalog.localeCompare(a.catalog, undefined, { numeric: true, sensitivity: "base" }),
  );

  const handleOpen = (e: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    if (open) {
      setOpen(false);
      return;
    }
    // Open immediately; the effect measures after layout and repeats with the
    // latest viewport bounds whenever the window dimensions change.
    setPanelPos(null);
    setOpen(true);
  };

  const fallbackWidth = Math.max(
    1,
    Math.min(300, viewportWidth - insets.left - insets.right - PANEL_EDGE_MARGIN * 2),
  );
  const fallbackLeft =
    insets.left +
    PANEL_EDGE_MARGIN +
    Math.max(
      0,
      (viewportWidth -
        insets.left -
        insets.right -
        PANEL_EDGE_MARGIN * 2 -
        fallbackWidth) /
        2,
    );
  const fallbackTop = insets.top + PANEL_EDGE_MARGIN;
  const fallbackMaxHeight = Math.max(
    1,
    Math.min(
      PANEL_MAX_HEIGHT,
      viewportHeight - insets.top - insets.bottom - PANEL_EDGE_MARGIN * 2,
    ),
  );
  const panelStyle = [
    dropStyles.panel,
    {
      backgroundColor: colors.card,
      borderColor: colors.border,
      position: "absolute" as const,
      top: panelPos?.top ?? fallbackTop,
      left: panelPos?.left ?? fallbackLeft,
      width: panelPos?.width ?? fallbackWidth,
      maxHeight: panelPos?.maxHeight ?? fallbackMaxHeight,
    },
  ];

  return (
    <View style={dropStyles.container}>
      {/* Trigger button */}
      <View ref={triggerRef} collapsable={false}>
        <Pressable
          onPress={handleOpen}
          style={[dropStyles.trigger, { backgroundColor: colors.muted, borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel={`Other sizes, ${variants.length} available`}
        >
          <Text style={[dropStyles.triggerText, { color: colors.primary, fontSize: fs(12) }]}>
            {`Other Sizes ${open ? "▴" : "▾"} (${variants.length})`}
          </Text>
        </Pressable>
      </View>

      {/* F-060: full-screen transparent backdrop via Modal — closes on outside tap,
          handles Android hardware Back via onRequestClose, and Escape on web via useEffect. */}
      <Modal
        visible={open}
        transparent
        animationType="none"
        onRequestClose={() => setOpen(false)}
        statusBarTranslucent
      >
        {/* Backdrop — tapping anywhere outside the panel closes it */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setOpen(false)}
          accessibilityLabel="Close size picker"
        >
          {/* Panel — stop propagation so tapping inside doesn't close the dropdown */}
          <Pressable
            testID="size-picker-panel"
            onPress={(e) => e.stopPropagation?.()}
            onLayout={(event) => {
              if (!panelPos?.above) return;
              const measuredTop = Math.max(
                panelPos.safeTop,
                panelPos.triggerTop - PANEL_GAP - event.nativeEvent.layout.height,
              );
              if (Math.abs(panelPos.top - measuredTop) > 1) {
                setPanelPos({ ...panelPos, top: measuredTop });
              }
            }}
            style={panelStyle}
          >
            <ScrollView
              scrollEnabled
              nestedScrollEnabled
              style={dropStyles.scroll}
              keyboardShouldPersistTaps="handled"
            >
              {sorted.map((v) => {
                const sizeLabel = getSizeLabel(
                  (v as unknown as { size?: string | null }).size,
                  v.description,
                );
                const binLocations = v.binLocations ?? [];
                const orderedBins = [
                  ...binLocations.filter((bin) => !bin.startsWith("50-")),
                  ...binLocations.filter((bin) => bin.startsWith("50-")),
                ];
                const binsLabel = orderedBins.length > 0 ? orderedBins.join(", ") : "—";
                return (
                  <Pressable
                    key={v.id}
                    onPress={(e) => {
                      e?.stopPropagation?.();
                      onSelect(v);
                      setOpen(false);
                    }}
                    style={({ pressed }) => [
                      dropStyles.row,
                      { borderBottomColor: colors.border },
                      pressed ? { backgroundColor: colors.muted } : null,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${v.catalog}, size ${sizeLabel}, bins ${binsLabel}`}
                  >
                    <Text style={[dropStyles.rowCatalog, { color: colors.primary, fontSize: fs(12) }]} numberOfLines={1}>
                      {v.catalog}
                    </Text>
                    <Text style={[dropStyles.rowSeparator, { color: colors.mutedForeground }]}>·</Text>
                    <Text style={[dropStyles.rowSize, { color: colors.foreground, fontSize: fs(12) }]} numberOfLines={1}>
                      {sizeLabel}
                    </Text>
                    <Text style={[dropStyles.rowSeparator, { color: colors.mutedForeground }]}>·</Text>
                    <Text style={[dropStyles.rowBin, { color: colors.mutedForeground, fontSize: fs(11) }]}>
                      {binsLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const dropStyles = StyleSheet.create({
  container: {
    marginTop: 6,
    marginBottom: 2,
  },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  triggerText: {
    fontFamily: "Inter_600SemiBold",
  },
  panel: {
    borderRadius: 8,
    borderWidth: 1,
    overflow: "hidden",
    maxHeight: 220,
    // Shadow so the panel lifts above surrounding content
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
  },
  scroll: {
    flexGrow: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  rowCatalog: {
    fontFamily: "Inter_600SemiBold",
    flex: 2,
  },
  rowSeparator: {
    fontFamily: "Inter_400Regular",
  },
  rowSize: {
    fontFamily: "Inter_500Medium",
    flex: 3,
  },
  rowBin: {
    fontFamily: "Inter_400Regular",
    flex: 2,
    textAlign: "right",
  },
});
