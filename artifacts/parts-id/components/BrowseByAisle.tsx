/**
 * BrowseByAisle — full-screen overlay for walking the warehouse digitally.
 *
 * Drill-down: Aisles → Sections → Parts (ShelfView or ResultCard list).
 * Works entirely from the locally cached inventory snapshot — no network needed.
 */
import { Feather } from "@expo/vector-icons";
import type { InventoryItem } from "@workspace/api-client-react";
import { router } from "expo-router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  FlatList,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { AddPartModal } from "@/components/AddPartModal";
import { ResultCard } from "@/components/ResultCard";
import { useColors } from "@/hooks/useColors";
import { useCommittedCallback } from "@/hooks/useCommittedCallback";
import { useWebDragScroll } from "@/hooks/useWebDragScroll";
import {
  type AisleHierarchy,
  type AisleNode,
  buildAisleHierarchy,
  type ExactBinTarget,
  filterSections,
  findExactBinTarget,
  type PartOnShelf,
  type SectionNode,
  type ShelfNode,
} from "@/lib/aisleHierarchy";

export interface BrowseByAisleProps {
  inventory: Array<InventoryItem>;
  isSyncing: boolean;
  shelfViewEnabled: boolean;
  fontScale?: number | undefined;
  onClose: () => void;
  onPartAdded?: ((item: InventoryItem) => void) | undefined;
  onRefresh?: (() => void | Promise<void>) | undefined;
  initialAisle?: number | undefined;
  sectionNumbers?: Array<number> | undefined;
  initialBinTarget?: ExactBinTarget | undefined;
  adminToken?: string | null | undefined;
  isAdmin?: boolean | undefined;
  onShowOnMap?: ((item: InventoryItem) => void) | undefined;
}

type CrumbState = {
  aisle: AisleNode | null;
  section: SectionNode | null;
};

// ── Swipe hooks ──────────────────────────────────────────────────────────────

function useSectionSwipe(
  onPrev: () => void,
  onNext: () => void,
  enabled = true,
) {
  const threshold = Platform.OS === "ios" ? 75 : 60;
  const releaseSwipe = useCommittedCallback((_event: unknown, gesture: { dx: number }) => {
    if (gesture.dx < -threshold) onNext();
    else if (gesture.dx > threshold) onPrev();
  });
  return useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          enabled &&
          Math.abs(g.dx) > threshold &&
          Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderRelease: releaseSwipe,
      }),
    [enabled, threshold, releaseSwipe],
  );
}

function useCardItemSwipe(
  onPrev: () => void,
  onNext: () => void,
  enabled = true,
) {
  const threshold = 40;
  const releaseSwipe = useCommittedCallback((_event: unknown, gesture: { dx: number }) => {
    if (gesture.dx < -threshold) onNext();
    else if (gesture.dx > threshold) onPrev();
  });
  return useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          enabled &&
          Platform.OS === "ios" &&
          Math.abs(g.dx) > threshold &&
          Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderRelease: releaseSwipe,
      }),
    [enabled, threshold, releaseSwipe],
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function BrowseHeader({
  title,
  subtitle,
  onBack,
  colors,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={[hdrStyles.row, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
      <Pressable
        onPress={onBack}
        hitSlop={10}
        style={hdrStyles.iconBtn}
        accessibilityLabel={`Back from ${title}`}
        accessibilityRole="button"
      >
        <Feather name="arrow-left" size={22} color={colors.primary} />
      </Pressable>
      <View style={{ flex: 1, alignItems: "center" }}>
        <Text style={[hdrStyles.title, { color: colors.foreground }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[hdrStyles.sub, { color: colors.mutedForeground }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={hdrStyles.iconBtn} />
    </View>
  );
}

const hdrStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  iconBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1 },
});

function DrillRow({
  label,
  hint,
  count,
  onPress,
  onAddHere,
  colors,
  fontScale = 1.0,
  highlighted = false,
}: {
  label: string;
  hint?: string;
  count: number;
  onPress: () => void;
  onAddHere?: () => void;
  colors: ReturnType<typeof useColors>;
  fontScale?: number;
  highlighted?: boolean;
}) {
  const [glowOpacity] = useState(() => new Animated.Value(0));
  const glowAnimationRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (!highlighted) return;
    glowOpacity.setValue(1);
    const animation = Animated.timing(glowOpacity, {
      toValue: 0,
      duration: 1200,
      useNativeDriver: true,
    });
    glowAnimationRef.current = animation;
    animation.start(() => {
      if (glowAnimationRef.current === animation) glowAnimationRef.current = null;
    });
    return () => {
      animation.stop();
      if (glowAnimationRef.current === animation) glowAnimationRef.current = null;
    };
  }, [highlighted, glowOpacity]);

  return (
    <View style={{ position: "relative" }}>
      <Animated.View
        style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: colors.primary + "44",
          opacity: glowOpacity,
          pointerEvents: "none",
        }}
      />
      <View
        style={[
          drillStyles.row,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          onPress={onPress}
          accessibilityLabel={`${label}, ${count} ${count === 1 ? "part" : "parts"}${hint ? `, ${hint}` : ""}`}
          accessibilityRole="button"
          style={({ pressed }) => [
            drillStyles.navigation,
            { backgroundColor: pressed ? colors.muted : colors.card },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[drillStyles.label, { color: colors.foreground, fontSize: Math.round(15 * fontScale) }]}>
              {label}
            </Text>
            {hint ? (
              <Text style={[drillStyles.hint, { color: colors.mutedForeground, fontSize: Math.round(12 * fontScale) }]}>
                {hint}
              </Text>
            ) : null}
          </View>
          <View style={[drillStyles.countBadge, { backgroundColor: colors.primary + "22" }]}>
            <Text style={[drillStyles.countText, { color: colors.primary, fontSize: Math.round(12 * fontScale) }]}>
              {count}
            </Text>
          </View>
          <Feather
            name="chevron-right"
            size={18}
            color={colors.mutedForeground}
            style={{ marginLeft: 4 }}
          />
        </Pressable>
        {onAddHere ? (
          <Pressable
            onPress={onAddHere}
            hitSlop={8}
            accessibilityLabel={`Add a part to ${label}`}
            accessibilityRole="button"
            style={[drillStyles.addHereBtn, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "44" }]}
          >
            <Feather name="plus" size={14} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const drillStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  navigation: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  label: { fontSize: 15, fontFamily: "SpaceMono_400Regular", letterSpacing: 0.4 },
  hint: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  countBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  countText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  addHereBtn: { width: 28, height: 28, borderRadius: 7, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});

function SectionNavBar({
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  prevLabel,
  nextLabel,
  colors,
}: {
  onPrev: () => void;
  onNext: () => void;
  prevDisabled: boolean;
  nextDisabled: boolean;
  prevLabel: string;
  nextLabel: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={[navStyles.bar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
      <Pressable
        onPress={onPrev}
        disabled={prevDisabled}
        accessibilityLabel={prevDisabled ? "No previous section" : `Previous section: ${prevLabel}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: prevDisabled }}
        style={[navStyles.btn, { opacity: prevDisabled ? 0.38 : 1 }]}
      >
        <Feather name="chevron-left" size={16} color={colors.primary} />
        <Text style={[navStyles.btnText, { color: colors.primary }]} numberOfLines={1}>
          {prevLabel}
        </Text>
      </Pressable>
      <View style={[navStyles.divider, { backgroundColor: colors.border }]} />
      <Pressable
        onPress={onNext}
        disabled={nextDisabled}
        accessibilityLabel={nextDisabled ? "No next section" : `Next section: ${nextLabel}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: nextDisabled }}
        style={[navStyles.btn, { opacity: nextDisabled ? 0.38 : 1, justifyContent: "flex-end" }]}
      >
        <Text style={[navStyles.btnText, { color: colors.primary }]} numberOfLines={1}>
          {nextLabel}
        </Text>
        <Feather name="chevron-right" size={16} color={colors.primary} />
      </Pressable>
    </View>
  );
}

const navStyles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    height: 44,
  },
  btn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 4,
    height: "100%",
  },
  btnText: { fontSize: 13, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
  divider: { width: 1, height: 24 },
});

function BinSlot({
  part,
  selected,
  onPress,
  gapRight,
  colors,
}: {
  part: PartOnShelf;
  selected: boolean;
  onPress: () => void;
  gapRight: number;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={`Select ${part.item.catalog} in bin ${part.bin.raw}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        slotStyles.slot,
        {
          backgroundColor: selected ? colors.primary : colors.muted,
          borderColor: selected ? colors.primary : colors.border,
          marginRight: gapRight,
        },
      ]}
    >
      <Text style={[slotStyles.binCode, { color: selected ? colors.primaryForeground : colors.foreground }]}>
        {part.bin.raw}
      </Text>
      <Text
        style={[slotStyles.catalog, { color: selected ? colors.primaryForeground : colors.foreground }]}
        numberOfLines={1}
      >
        {part.item.catalog}
      </Text>
    </Pressable>
  );
}

const slotStyles = StyleSheet.create({
  slot: {
    width: 84,
    height: 76,
    borderRadius: 8,
    borderWidth: 1.5,
    padding: 6,
    justifyContent: "space-between",
    alignItems: "center",
  },
  binCode: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.3, textAlign: "center" },
  catalog: { fontSize: 11, fontFamily: "Inter_700Bold", textAlign: "center" },
});

function ShelfRow({
  shelf,
  selectedKey,
  targetBinCode,
  onSelectPart,
  onAddHere,
  colors,
}: {
  shelf: ShelfNode;
  selectedKey: string | null;
  targetBinCode?: string | undefined;
  onSelectPart: (part: PartOnShelf) => void;
  onAddHere?: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  const scrollRef = useRef<FlatList>(null);
  useWebDragScroll(scrollRef);

  useEffect(() => {
    if (!targetBinCode) return;
    const targetIndex = shelf.parts.findIndex((part) => part.bin.raw === targetBinCode);
    if (targetIndex < 0) return;

    let offset = 12;
    for (let index = 0; index < targetIndex; index += 1) {
      const part = shelf.parts[index]!;
      const nextPart = shelf.parts[index + 1];
      const gap = nextPart
        ? Math.min(16, Math.max(4, (nextPart.bin.position - part.bin.position) * 2))
        : 12;
      offset += 84 + gap;
    }
    scrollRef.current?.scrollToOffset({ offset, animated: true });
  }, [shelf.parts, targetBinCode]);

  const renderBinSlot = useCallback(
    ({ item: part, index }: { item: PartOnShelf; index: number }) => {
      const nextPart = shelf.parts[index + 1];
      const gap = nextPart
        ? Math.min(16, Math.max(4, (nextPart.bin.position - part.bin.position) * 2))
        : 12;
      return (
        <BinSlot
          part={part}
          selected={selectedKey === `${part.item.id}-${part.bin.raw}`}
          onPress={() => onSelectPart(part)}
          gapRight={gap}
          colors={colors}
        />
      );
    },
    [shelf.parts, selectedKey, onSelectPart, colors],
  );

  return (
    <View>
      <View style={shelfRowStyles.labelRow}>
        <Text style={[shelfRowStyles.label, { color: colors.mutedForeground, flex: 1 }]}>
          {shelf.label}
        </Text>
        {onAddHere ? (
          <Pressable
            onPress={onAddHere}
            hitSlop={8}
            accessibilityLabel={`Add a part to shelf ${shelf.label}`}
            accessibilityRole="button"
            style={[shelfRowStyles.addHereBtn, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "44" }]}
          >
            <Feather name="plus" size={12} color={colors.primary} />
            <Text style={[shelfRowStyles.addHereText, { color: colors.primary }]}>Add Here</Text>
          </Pressable>
        ) : null}
      </View>
      <FlatList
        ref={scrollRef}
        horizontal
        data={shelf.parts}
        keyExtractor={(part) => `${part.item.id}-${part.bin.raw}`}
        renderItem={renderBinSlot}
        showsHorizontalScrollIndicator={false}
        style={shelfRowStyles.row}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 4, gap: 0 }}
        removeClippedSubviews={false}
      />
      {(shelf.shelfHundreds !== 9 || shelf.parts.length > 3) ? (
        <View style={[shelfRowStyles.plank, { backgroundColor: colors.steel + "55" }]} />
      ) : null}
    </View>
  );
}

const shelfRowStyles = StyleSheet.create({
  labelRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  label: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8 },
  addHereBtn: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  addHereText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  row: { paddingVertical: 4 },
  plank: { height: 6, marginHorizontal: 12, borderRadius: 3, marginBottom: 4 },
});

function SectionShelfView({
  section,
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  prevLabel,
  nextLabel,
  fontScale,
  onEditItem,
  onShowOnMap,
  onAddHereShelf,
  colors,
  cardItemPanHandlers,
  sectionPanHandlers,
  targetPart,
}: {
  section: SectionNode;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled: boolean;
  nextDisabled: boolean;
  prevLabel: string;
  nextLabel: string;
  fontScale: number;
  onEditItem?: (item: InventoryItem) => void;
  onShowOnMap?: (item: InventoryItem) => void;
  onAddHereShelf?: (shelfHundreds: number) => void;
  colors: ReturnType<typeof useColors>;
  cardItemPanHandlers: ReturnType<typeof PanResponder.create>["panHandlers"];
  sectionPanHandlers: ReturnType<typeof PanResponder.create>["panHandlers"];
  targetPart: PartOnShelf | null;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(
    targetPart ? `${targetPart.item.id}-${targetPart.bin.raw}` : null,
  );
  const [selectedPart, setSelectedPart] = useState<PartOnShelf | null>(targetPart);
  const selectedByExactTargetRef = useRef(targetPart !== null);
  const scrollRef = useRef<FlatList>(null);

  const handleSelectPart = useCallback((part: PartOnShelf) => {
    selectedByExactTargetRef.current = false;
    const key = `${part.item.id}-${part.bin.raw}`;
    setSelectedKey(prev => {
      if (prev === key) {
        setSelectedPart(null);
        return null;
      }
      setSelectedPart(part);
      return key;
    });
  }, []);

  useEffect(() => {
    if (!selectedPart || selectedByExactTargetRef.current) return;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [selectedPart]);

  const orderedShelves = useMemo(
    () => [...section.shelves].sort((a, b) => a.shelfHundreds - b.shelfHundreds),
    [section.shelves],
  );

  const targetShelfIndex = targetPart
    ? orderedShelves.findIndex((shelf) => shelf.shelfHundreds === targetPart.bin.shelfHundreds)
    : -1;
  const targetScrollRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (targetScrollRetryRef.current !== null) {
      clearTimeout(targetScrollRetryRef.current);
      targetScrollRetryRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (targetShelfIndex < 0) return;
    scrollRef.current?.scrollToIndex({
      index: targetShelfIndex,
      animated: true,
      viewPosition: 0.5,
    });
  }, [targetShelfIndex]);

  const renderShelf = useCallback(
    ({ item: shelf }: { item: ShelfNode }) => (
      <ShelfRow
        shelf={shelf}
        selectedKey={selectedKey}
        {...(targetPart?.bin.shelfHundreds === shelf.shelfHundreds
          ? { targetBinCode: targetPart.bin.raw }
          : {})}
        onSelectPart={handleSelectPart}
        {...(onAddHereShelf ? { onAddHere: () => onAddHereShelf(shelf.shelfHundreds) } : {})}
        colors={colors}
      />
    ),
    [selectedKey, targetPart, handleSelectPart, onAddHereShelf, colors],
  );

  const listFooter = selectedPart ? (
    <View style={{ marginHorizontal: 12, marginTop: 12 }}>
      <ResultCard
        key={selectedKey}
        result={{
          item: selectedPart.item,
          confidence: 1,
          matchReason: "",
          variants: [],
        }}
        {...(onEditItem ? { onEditItem } : {})}
        {...(onShowOnMap ? { onShowOnMap } : {})}
        rank={0}
        fontScale={fontScale}
      />
    </View>
  ) : (
    <View style={{ alignItems: "center", padding: 24, marginTop: 8 }}>
      <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 13 }}>
        Tap a bin above to view part details
      </Text>
    </View>
  );

  return (
    <View style={{ flex: 1 }} {...sectionPanHandlers}>
      <SectionNavBar
        onPrev={onPrev}
        onNext={onNext}
        prevDisabled={prevDisabled}
        nextDisabled={nextDisabled}
        prevLabel={prevLabel}
        nextLabel={nextLabel}
        colors={colors}
      />
      <View style={{ flex: 1 }} {...cardItemPanHandlers}>
        <FlatList
          ref={scrollRef}
          data={orderedShelves}
          keyExtractor={(shelf) => String(shelf.shelfHundreds)}
          renderItem={renderShelf}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            scrollRef.current?.scrollToOffset({
              offset: averageItemLength * index,
              animated: false,
            });
            if (targetScrollRetryRef.current !== null) {
              clearTimeout(targetScrollRetryRef.current);
            }
            targetScrollRetryRef.current = setTimeout(() => {
              targetScrollRetryRef.current = null;
              scrollRef.current?.scrollToIndex({
                index,
                animated: true,
                viewPosition: 0.5,
              });
            }, 100);
          }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 160 }}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          ListFooterComponent={listFooter}
        />
      </View>
    </View>
  );
}

function PartsListView({
  section,
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  prevLabel,
  nextLabel,
  fontScale,
  onEditItem,
  onShowOnMap,
  colors,
  sectionPanHandlers,
}: {
  section: SectionNode;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled: boolean;
  nextDisabled: boolean;
  prevLabel: string;
  nextLabel: string;
  fontScale: number;
  onEditItem?: (item: InventoryItem) => void;
  onShowOnMap?: (item: InventoryItem) => void;
  colors: ReturnType<typeof useColors>;
  sectionPanHandlers: ReturnType<typeof PanResponder.create>["panHandlers"];
}) {
  const allParts = useMemo(() => {
    const seen = new Set<number>();
    const out: Array<PartOnShelf> = [];
    for (const shelf of section.shelves) {
      for (const p of shelf.parts) {
        if (!seen.has(p.item.id)) {
          seen.add(p.item.id);
          out.push(p);
        }
      }
    }
    return out;
  }, [section]);

  return (
    <View style={{ flex: 1 }} {...sectionPanHandlers}>
      <SectionNavBar
        onPrev={onPrev}
        onNext={onNext}
        prevDisabled={prevDisabled}
        nextDisabled={nextDisabled}
        prevLabel={prevLabel}
        nextLabel={nextLabel}
        colors={colors}
      />
      <FlatList
        data={allParts}
        keyExtractor={p => `${p.item.id}-${p.bin.raw}`}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={true}
        maxToRenderPerBatch={8}
        windowSize={10}
        renderItem={({ item: part }) => (
          <View style={{ paddingHorizontal: 12, paddingTop: 8 }}>
            <ResultCard
              result={{
                item: part.item,
                confidence: 1,
                matchReason: `${section.label} · ${part.bin.raw}`,
                variants: [],
              }}
              {...(onEditItem ? { onEditItem } : {})}
              {...(onShowOnMap ? { onShowOnMap } : {})}
              rank={0}
              fontScale={fontScale}
            />
          </View>
        )}
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function BrowseByAisle({
  inventory,
  isSyncing,
  shelfViewEnabled,
  fontScale = 1.0,
  onClose,
  onPartAdded,
  onRefresh,
  initialAisle,
  sectionNumbers,
  initialBinTarget,
  adminToken,
  isAdmin = false,
  onShowOnMap,
}: BrowseByAisleProps) {
  "use no memo";
  const colors = useColors();
  const [addPartVisible, setAddPartVisible] = useState(false);
  const [pendingBin, setPendingBin] = useState("");
  const [aisleRefreshing, setAisleRefreshing] = useState(false);
  const mountedRef = useRef(true);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    mountedRef.current = false;
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  const handleEditItem = isAdmin
    ? (item: InventoryItem) => router.push({ pathname: "/edit-item", params: { item: JSON.stringify(item) } })
    : undefined;

  const hierarchy: AisleHierarchy = useMemo(
    () => buildAisleHierarchy(inventory),
    [inventory],
  );
  const exactTargetPart = useMemo(
    () => initialBinTarget ? findExactBinTarget(hierarchy, initialBinTarget) : null,
    [hierarchy, initialBinTarget],
  );

  const [crumbs, setCrumbs] = useState<CrumbState>({ aisle: null, section: null });
  const [highlightedSectionNum, setHighlightedSectionNum] = useState<number | null>(null);

  const level = crumbs.aisle === null ? "aisles" : crumbs.section === null ? "sections" : "parts";

  const filteredSections = useMemo(() => {
    if (!crumbs.aisle) return [];
    return filterSections(crumbs.aisle.sections, sectionNumbers);
  }, [crumbs.aisle, sectionNumbers]);

  const sectionsListRef = useRef<FlatList<SectionNode> | null>(null);
  const sectionsScrollOffset = useRef(0);

  const targetAisle = exactTargetPart?.bin.aisle ?? initialAisle;
  const drilledKey = targetAisle == null
    ? null
    : `${targetAisle}-${(sectionNumbers ?? []).join(",")}-${initialBinTarget?.itemId ?? ""}-${initialBinTarget?.binCode ?? ""}`;
  const [lastDrilledKey, setLastDrilledKey] = useState<string | null>(null);
  if (drilledKey !== null && lastDrilledKey !== drilledKey) {
    setLastDrilledKey(drilledKey);
    const aisleNode = hierarchy.aisles.find(a => a.aisleNum === targetAisle);
    if (exactTargetPart) {
      const sectionNode = aisleNode?.sections.find(
        (section) => section.sectionNum === exactTargetPart.bin.section,
      );
      if (aisleNode && sectionNode) setCrumbs({ aisle: aisleNode, section: sectionNode });
    } else if (aisleNode) {
      setCrumbs({ aisle: aisleNode, section: null });
    }
  }

  const goBack = useCallback(() => {
    if (crumbs.section !== null) {
      const sectionNum = crumbs.section.sectionNum;
      setCrumbs(prev => ({ ...prev, section: null }));
      setHighlightedSectionNum(sectionNum);
      if (highlightTimerRef.current !== null) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setHighlightedSectionNum(null);
        highlightTimerRef.current = null;
      }, 1400);
    } else if (crumbs.aisle !== null) {
      setCrumbs({ aisle: null, section: null });
    }
  }, [crumbs]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (level === "aisles") return false;
      goBack();
      return true;
    });
    return () => handler.remove();
  }, [level, goBack]);

  const aisleIdx = crumbs.aisle
    ? hierarchy.aisles.findIndex(a => a.aisleNum === crumbs.aisle?.aisleNum)
    : -1;
  const sectionIdx = crumbs.section
    ? filteredSections.findIndex(s => s.sectionNum === crumbs.section?.sectionNum)
    : -1;

  const goToPrevAisle = useCallback(() => {
    if (aisleIdx <= 0) return;
    const target = hierarchy.aisles[aisleIdx - 1];
    if (!target) return;
    setCrumbs({ aisle: target, section: null });
  }, [aisleIdx, hierarchy.aisles]);

  const goToNextAisle = useCallback(() => {
    if (aisleIdx < 0 || aisleIdx >= hierarchy.aisles.length - 1) return;
    const target = hierarchy.aisles[aisleIdx + 1];
    if (!target) return;
    setCrumbs({ aisle: target, section: null });
  }, [aisleIdx, hierarchy.aisles]);

  const goToPrevSection = useCallback(() => {
    if (sectionIdx <= 0) return;
    const target = filteredSections[sectionIdx - 1];
    if (!target) return;
    setCrumbs(prev => ({ ...prev, section: target }));
  }, [sectionIdx, filteredSections]);

  const goToNextSection = useCallback(() => {
    if (sectionIdx < 0 || sectionIdx >= filteredSections.length - 1) return;
    const target = filteredSections[sectionIdx + 1];
    if (!target) return;
    setCrumbs(prev => ({ ...prev, section: target }));
  }, [sectionIdx, filteredSections]);

  const cardItemSwipe = useCardItemSwipe(
    level === "parts" ? goToPrevSection : goToPrevAisle,
    level === "parts" ? goToNextSection : goToNextAisle,
    level === "parts",
  );

  const sectionSwipe = useSectionSwipe(
    level === "sections" ? goToPrevAisle : goToPrevSection,
    level === "sections" ? goToNextAisle : goToNextSection,
    level !== "aisles",
  );

  const headerTitle =
    level === "aisles"
      ? "Browse Aisles"
      : level === "sections"
      ? crumbs.aisle?.label ?? ""
      : `${crumbs.aisle?.label ?? ""} · ${crumbs.section?.label ?? ""}`;

  const headerSubtitle =
    level === "sections"
      ? `${filteredSections.length} section${filteredSections.length !== 1 ? "s" : ""}`
      : level === "parts"
      ? `${crumbs.section?.partCount ?? 0} part${(crumbs.section?.partCount ?? 0) !== 1 ? "s" : ""}`
      : undefined;

  const crumbsBin = useCallback(() => {
    if (!crumbs.aisle) return "";
    const aisleStr = String(crumbs.aisle.aisleNum).padStart(2, "0");
    if (!crumbs.section) return `${aisleStr}-`;
    const sectionStr = String(crumbs.section.sectionNum).padStart(2, "0");
    return `${aisleStr}-${sectionStr}-`;
  }, [crumbs]);

  const openAddHere = useCallback((bin: string) => {
    setPendingBin(bin);
    setAddPartVisible(true);
  }, []);

  const handleAddHereSection = useCallback((section: SectionNode) => {
    if (!crumbs.aisle) return;
    const aisleStr = String(crumbs.aisle.aisleNum).padStart(2, "0");
    const sectionStr = String(section.sectionNum).padStart(2, "0");
    openAddHere(`${aisleStr}-${sectionStr}`);
  }, [crumbs.aisle, openAddHere]);

  const handleAddHereShelf = useCallback((shelfHundreds: number) => {
    if (!crumbs.aisle || !crumbs.section) return;
    const aisleStr = String(crumbs.aisle.aisleNum).padStart(2, "0");
    const sectionStr = String(crumbs.section.sectionNum).padStart(2, "0");
    const shelfStr = String(shelfHundreds * 100).padStart(3, "0");
    openAddHere(`${aisleStr}-${sectionStr}-${shelfStr}`);
  }, [crumbs.aisle, crumbs.section, openAddHere]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <BrowseHeader
        title={headerTitle}
        {...(headerSubtitle !== undefined ? { subtitle: headerSubtitle } : {})}
        onBack={level === "aisles" ? onClose : goBack}
        colors={colors}
      />
      {initialBinTarget && !exactTargetPart ? (
        <View
          accessibilityRole="alert"
          style={{
            paddingHorizontal: 16,
            paddingVertical: 10,
            backgroundColor: colors.warning + "18",
            borderBottomWidth: 1,
            borderBottomColor: colors.warning + "55",
          }}
        >
          <Text style={{ color: colors.foreground, fontFamily: "Inter_500Medium", fontSize: 13 }}>
            Couldn’t highlight bin {initialBinTarget.binCode}. It may have changed in the browse inventory.
          </Text>
        </View>
      ) : null}

      {/* ── Aisles level ── */}
      {level === "aisles" ? (
        <FlatList
          data={hierarchy.aisles}
          keyExtractor={a => String(a.aisleNum)}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={true}
          maxToRenderPerBatch={10}
          windowSize={10}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={aisleRefreshing}
                onRefresh={async () => {
                  if (!mountedRef.current) return;
                  setAisleRefreshing(true);
                  try {
                    await onRefresh();
                  } finally {
                    if (mountedRef.current) setAisleRefreshing(false);
                  }
                }}
                tintColor={colors.primary}
                colors={[colors.primary]}
              />
            ) : undefined
          }
          ListHeaderComponent={
            isSyncing ? (
              <View style={{ flexDirection: "row", alignItems: "center", padding: 12, gap: 8 }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 12 }}>
                  Syncing inventory…
                </Text>
              </View>
            ) : hierarchy.aisles.length === 0 ? (
              <View style={{ padding: 32, alignItems: "center" }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", textAlign: "center" }}>
                  No bin data available yet. Try syncing the inventory cache.
                </Text>
              </View>
            ) : undefined
          }
          ListFooterComponent={
            hierarchy.unsorted.parts.length > 0 ? (
              <View style={[footerStyles.unsortedRow, { borderTopColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[footerStyles.unsortedLabel, { color: colors.mutedForeground }]}>Unsorted</Text>
                  <Text style={[footerStyles.unsortedHint, { color: colors.mutedForeground }]}>
                    {hierarchy.unsorted.parts.length} part{hierarchy.unsorted.parts.length !== 1 ? "s" : ""} with missing or unrecognized bin codes
                  </Text>
                </View>
              </View>
            ) : undefined
          }
          renderItem={({ item: aisle }) => (
            <DrillRow
              label={aisle.label}
              count={aisle.partCount}
              hint={`${aisle.sections.length} section${aisle.sections.length !== 1 ? "s" : ""}`}
              onPress={() => setCrumbs({ aisle, section: null })}
              colors={colors}
              fontScale={fontScale}
            />
          )}
          contentContainerStyle={{ paddingBottom: 80 }}
          showsVerticalScrollIndicator={false}
        />
      ) : null}

      {/* ── Sections level ── */}
      {level === "sections" ? (
        <View style={{ flex: 1 }} {...sectionSwipe.panHandlers}>
          <SectionNavBar
            onPrev={goToPrevAisle}
            onNext={goToNextAisle}
            prevDisabled={aisleIdx <= 0}
            nextDisabled={aisleIdx >= hierarchy.aisles.length - 1}
            prevLabel={hierarchy.aisles[aisleIdx - 1]?.label ?? ""}
            nextLabel={hierarchy.aisles[aisleIdx + 1]?.label ?? ""}
            colors={colors}
          />
          <FlatList
            ref={sectionsListRef}
            data={filteredSections}
            keyExtractor={s => String(s.sectionNum)}
            keyboardShouldPersistTaps="handled"
            removeClippedSubviews={true}
            maxToRenderPerBatch={10}
            windowSize={10}
            onScroll={e => { sectionsScrollOffset.current = e.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            onLayout={() => {
              if (sectionsScrollOffset.current > 0) {
                sectionsListRef.current?.scrollToOffset({
                  offset: sectionsScrollOffset.current,
                  animated: false,
                });
              }
            }}
            ListEmptyComponent={
              <View style={{ padding: 32, alignItems: "center" }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}>
                  No sections match the current filter.
                </Text>
              </View>
            }
            renderItem={({ item: section }) => (
              <DrillRow
                label={section.label}
                count={section.partCount}
                hint={`${section.shelves.length} shelf row${section.shelves.length !== 1 ? "s" : ""}`}
                onPress={() => {
                  setCrumbs(prev => ({ ...prev, section }));
                }}
                {...(isAdmin ? { onAddHere: () => handleAddHereSection(section) } : {})}
                colors={colors}
                fontScale={fontScale}
                highlighted={section.sectionNum === highlightedSectionNum}
              />
            )}
            contentContainerStyle={{ paddingBottom: 80 }}
            showsVerticalScrollIndicator={false}
          />
        </View>
      ) : null}

      {/* ── Parts level ── */}
      {level === "parts" ? (
        <View style={{ flex: 1 }}>
          {shelfViewEnabled || initialBinTarget !== undefined ? (
            <SectionShelfView
              key={`${crumbs.section!.sectionNum}-${exactTargetPart?.bin.raw ?? ""}`}
              section={crumbs.section!}
              onPrev={goToPrevSection}
              onNext={goToNextSection}
              prevDisabled={sectionIdx <= 0}
              nextDisabled={sectionIdx >= filteredSections.length - 1}
              prevLabel={filteredSections[sectionIdx - 1]?.label ?? ""}
              nextLabel={filteredSections[sectionIdx + 1]?.label ?? ""}
              fontScale={fontScale}
              {...(handleEditItem ? { onEditItem: handleEditItem } : {})}
              {...(onShowOnMap ? { onShowOnMap } : {})}
              {...(isAdmin ? { onAddHereShelf: handleAddHereShelf } : {})}
              colors={colors}
              cardItemPanHandlers={cardItemSwipe.panHandlers}
              sectionPanHandlers={sectionSwipe.panHandlers}
              targetPart={
                exactTargetPart &&
                exactTargetPart.bin.section === crumbs.section!.sectionNum
                  ? exactTargetPart
                  : null
              }
            />
          ) : (
            <PartsListView
              section={crumbs.section!}
              onPrev={goToPrevSection}
              onNext={goToNextSection}
              prevDisabled={sectionIdx <= 0}
              nextDisabled={sectionIdx >= filteredSections.length - 1}
              prevLabel={filteredSections[sectionIdx - 1]?.label ?? ""}
              nextLabel={filteredSections[sectionIdx + 1]?.label ?? ""}
              fontScale={fontScale}
              {...(handleEditItem ? { onEditItem: handleEditItem } : {})}
              {...(onShowOnMap ? { onShowOnMap } : {})}
              colors={colors}
              sectionPanHandlers={sectionSwipe.panHandlers}
            />
          )}
        </View>
      ) : null}

      {/* ── Admin: Add Part FAB ── */}
      {isAdmin ? (
        <Pressable
          onPress={() => { setPendingBin(crumbsBin()); setAddPartVisible(true); }}
          style={[browseStyles.addPartFab, { backgroundColor: colors.primary }]}
          accessibilityLabel="Add a part to this location"
          accessibilityRole="button"
        >
          <Feather name="plus" size={22} color={colors.primaryForeground} />
        </Pressable>
      ) : null}

      <AddPartModal
        visible={addPartVisible}
        adminToken={adminToken ?? null}
        defaultBin={pendingBin}
        onClose={() => setAddPartVisible(false)}
        onSuccess={(item) => {
          onPartAdded?.(item);
        }}
        {...(handleEditItem ? { onAddDetails: handleEditItem } : {})}
      />
    </View>
  );
}

const footerStyles = StyleSheet.create({
  unsortedRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
    gap: 10,
  },
  unsortedLabel: { fontSize: 14, fontFamily: "Inter_500Medium" },
  unsortedHint: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
});

const browseStyles = StyleSheet.create({
  addPartFab: {
    position: "absolute",
    bottom: 28,
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 3px 6px rgba(0,0,0,0.35)",
  },
});
