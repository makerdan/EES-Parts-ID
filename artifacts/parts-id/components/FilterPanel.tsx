import { Feather } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  LayoutAnimation,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  UIManager,
  View,
} from "react-native";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { KeyboardDoneInput } from "@/components/KeyboardDoneInput";
import { SavedFiltersSection } from "@/components/SavedFiltersSection";
import { useColors } from "@/hooks/useColors";
import { useCommittedCallback } from "@/hooks/useCommittedCallback";
import { usePersistedCollapse } from "@/hooks/usePersistedCollapse";
import { useWebHorizontalScroll } from "@/hooks/useWebHorizontalScroll";
import {
  getActiveFilterCount,
  getActiveTextFilterCount,
  hasActiveAdvancedFilters,
} from "@/utils/filterCount";
import type { SavedFilterPreset } from "@/utils/savedFilters";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export interface FilterValues {
  // ── 7 text / numeric search fields ───────────────────────────────────────
  keywords: string;
  catalog: string;
  vendor: string;
  color: string;
  size: string;
  material: string;
  textNumbers: string;
  confidenceThreshold: number;
  // ── Physical dimensions size-range filter (mm) ────────────────────────────
  minLength: string;
  maxLength: string;
  minWidth: string;
  maxWidth: string;
  minHeight: string;
  maxHeight: string;
  minDiameter: string;
  maxDiameter: string;
  includeNullDimensions: boolean;
  minWeight: string;
  maxWeight: string;
  // ── 16 structured chip dimensions (AND-logic on server) ───────────────────
  category: string;       // Part category / type
  amperage: string;       // Current rating
  colorChip: string;      // Quick-pick color (separate from free-text color field)
  manufacturer: string;   // Major manufacturer quick-pick
  sizeChip: string;       // Quick-pick size (conduit/box/wire size)
  rating: string;         // NEMA / IP / UL enclosure or equipment rating
  wireType: string;       // Wire insulation type
  wireGauge: string;      // AWG gauge
  conduitType: string;    // Conduit material/type
  conduitSize: string;    // Conduit trade size
  boxType: string;        // Electrical box type
  boxGangCount: string;   // Box gang count
  mountingType: string;   // Mounting method
  environment: string;    // Installation environment
  voltage: string;        // Voltage rating
  poleCount: string;      // Pole count (breakers/switches)
}

export type DimensionCounts = Record<string, Record<string, number>>;

interface FilterPanelProps {
  values: FilterValues;
  onChange: (key: keyof FilterValues, value: string | number | boolean) => void;
  /** Per-chip counts returned from the last search (key → option → count) */
  dimensionCounts?: DimensionCounts | undefined;
  /** Called when the user taps either Apply button inside the expanded panel */
  onApply?: (() => void) | undefined;
  /** Render the filter controls open and without the inline disclosure header. */
  forceExpanded?: boolean | undefined;
  /** User's saved confidence default; falls back to 50 when omitted. */
  defaultConfidenceThreshold?: number | undefined;
  /** Optional related actions rendered alongside the filter controls. */
  children?: React.ReactNode;
  savedFilters?: Array<SavedFilterPreset>;
  savedFiltersLoading?: boolean;
  savedFiltersReady?: boolean;
  savedFiltersAvailable?: boolean;
  savedFiltersError?: string | null;
  onSaveSavedFilter?: (name: string) => Promise<void>;
  onApplySavedFilter?: (preset: SavedFilterPreset) => void;
  onDeleteSavedFilter?: (id: string) => Promise<void>;
}

// ── 16 required chip dimensions (must mirror CHIP_DIMS_SERVER in inventory.ts) ─
const CHIP_DIMS: Array<{
  key: keyof FilterValues;
  label: string;
  options: Array<string>;
}> = [
  {
    key: "category",
    label: "Category",
    options: ["Receptacle","Switch","Breaker","Wire","Conduit","Fitting","Box","Panel","Transformer","Fuse","Lighting","Motor","Connector","Dimmer","Sensor","Enclosure"],
  },
  {
    key: "amperage",
    label: "Amperage",
    options: ["15A","20A","30A","40A","50A","60A","100A","150A","200A","400A"],
  },
  {
    key: "colorChip",
    label: "Color",
    options: ["White","Black","Gray","Ivory","Almond","Red","Blue","Brown","Orange","Yellow"],
  },
  {
    key: "manufacturer",
    label: "Manufacturer",
    options: ["Eaton","Square D","Hubbell","Leviton","Siemens","GE","Legrand","Cooper","Lutron","3M","Panduit","T&B","Belden","Southwire","ABB","Rockwell"],
  },
  {
    key: "sizeChip",
    label: "Size",
    options: ['1/2"','3/4"','1"','1-1/4"','1-1/2"','2"','2-1/2"','3"','4"','6"'],
  },
  {
    key: "rating",
    label: "Rating",
    options: ["NEMA 1","NEMA 3R","NEMA 4","NEMA 4X","NEMA 12","NEMA 7","IP65","IP67","UL Listed","CSA"],
  },
  {
    key: "wireType",
    label: "Wire Type",
    options: ["THHN","THWN","NM-B","MC","UF","SER","Armored","Plenum","URD","USE"],
  },
  {
    key: "wireGauge",
    label: "Wire Gauge",
    options: ["#14","#12","#10","#8","#6","#4","#2","1/0","2/0","3/0","4/0","350","500"],
  },
  {
    key: "conduitType",
    label: "Conduit Type",
    options: ["EMT","PVC","RMC","IMC","FMC","LFMC","ENT","HDPE","RTRC","GRC"],
  },
  {
    key: "conduitSize",
    label: "Conduit Size",
    options: ['1/2"','3/4"','1"','1-1/4"','1-1/2"','2"','2-1/2"','3"','4"'],
  },
  {
    key: "boxType",
    label: "Box Type",
    options: ["New Work","Old Work","Junction","Weatherproof","Fan Box","Handy","Pull Box","Extension"],
  },
  {
    key: "boxGangCount",
    label: "Box Gang Count",
    options: ["1-Gang","2-Gang","3-Gang","4-Gang","Multi-Gang"],
  },
  {
    key: "mountingType",
    label: "Mounting Type",
    options: ["Surface","Flush","DIN Rail","Panel Mount","Pole Mount","Pendant","Track"],
  },
  {
    key: "environment",
    label: "Environment",
    options: ["Indoor","Outdoor","Wet","Damp","Plenum","Direct Burial","Hazardous"],
  },
  {
    key: "voltage",
    label: "Voltage",
    options: ["120V","240V","208V","277V","480V","24V","12V","600V"],
  },
  {
    key: "poleCount",
    label: "Pole Count",
    options: ["1 Pole","2 Pole","3 Pole","4 Pole"],
  },
];

const TEXT_FIELD_KEYS = ["catalog", "vendor", "color", "size", "material", "textNumbers"] as const;

function ChipRow({
  label,
  options,
  value,
  onChange,
  colors,
  counts,
}: {
  label: string;
  options: Array<string>;
  value: string;
  onChange: (v: string) => void;
  colors: ReturnType<typeof useColors>;
  /** Live per-option match counts from last search; undefined = not yet searched */
  counts?: Record<string, number>;
}) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useWebHorizontalScroll(scrollRef);
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={[chipStyles.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 6, paddingVertical: 2 }}>
          {options.map((opt) => {
            const active = value === opt;
            const count = counts?.[opt];
            const hasCount = count !== undefined;
            const disabled = hasCount && count === 0 && !active;
            return (
              <Pressable
                key={opt}
                onPress={() => !disabled && onChange(active ? "" : opt)}
                disabled={disabled}
                accessibilityLabel={`${label}: ${opt}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled }}
                style={[
                  chipStyles.chip,
                  {
                    backgroundColor: active ? colors.primary : disabled ? colors.muted + "55" : colors.muted,
                    borderColor: active ? colors.primary : disabled ? colors.border + "55" : colors.border,
                    opacity: disabled ? 0.45 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    chipStyles.chipText,
                    { color: active ? colors.primaryForeground : disabled ? colors.mutedForeground : colors.foreground },
                  ]}
                >
                  {opt}
                </Text>
                {hasCount && (
                  <Text
                    style={[
                      chipStyles.countBadge,
                      { color: active ? colors.primaryForeground + "cc" : colors.mutedForeground },
                    ]}
                  >
                    {count > 99 ? "99+" : count}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  colors,
  autoCapitalize = "none",
  onSubmitEditing,
  returnKeyType,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  colors: ReturnType<typeof useColors>;
  autoCapitalize?: "none" | "words" | "sentences" | "characters";
  onSubmitEditing?: () => void;
  returnKeyType?: "search" | "done" | "go" | "next" | "send";
}) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>{label}</Text>
      <KeyboardDoneInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        style={[
          fieldStyles.input,
          {
            backgroundColor: colors.muted,
            borderColor: value ? colors.primary : colors.border,
            color: colors.foreground,
          },
        ]}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        blurOnSubmit={false}
        accessibilityLabel={label.replace(/:$/, "")}
      />
    </View>
  );
}

// Continuous 0–100 confidence slider using PanResponder (no native module needed)
export function ConfidenceSlider({
  value,
  onChange,
  colors,
  presets = [0, 20, 40, 60, 80],
}: {
  value: number;
  onChange: (v: number) => void;
  colors: ReturnType<typeof useColors>;
  /** Quick-pick preset values. Defaults to [0,20,40,60,80]. Pass a custom list to hide 0/"All". */
  presets?: Array<number>;
}) {
  "use no memo";
  // value is 0–100 (integer percentage)
  const pct = Math.round(value);
  const trackWidth = useRef(0);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const trackPageXRef = useRef(0);
  const grantPan = useCommittedCallback((e: { nativeEvent: { pageX: number; locationX: number } }) => {
    if (trackWidth.current === 0) return;
    trackPageXRef.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
    onChangeRef.current(clamp((e.nativeEvent.locationX / trackWidth.current) * 100));
  });
  const movePan = useCommittedCallback((e: { nativeEvent: { pageX: number } }) => {
    if (trackWidth.current === 0) return;
    const x = e.nativeEvent.pageX - trackPageXRef.current;
    onChangeRef.current(clamp((x / trackWidth.current) * 100));
  });

  const [panResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: grantPan,
      onPanResponderMove: movePan,
    }),
  );

  const thumbPos = pct;

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 10 }}>
        <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>MIN CONFIDENCE</Text>
        <View style={[sliderStyles.pctBadge, { backgroundColor: colors.primary + "22" }]}>
          <Text style={[sliderStyles.pctLabel, { color: colors.primary }]}>{pct}%</Text>
        </View>
      </View>

      {/* Track */}
      <View
        style={sliderStyles.trackContainer}
        onLayout={(e: LayoutChangeEvent) => { trackWidth.current = e.nativeEvent.layout.width; }}
        accessible
        accessibilityLabel="Minimum confidence"
        accessibilityRole="adjustable"
        accessibilityValue={{ min: 0, max: 100, now: pct, text: `${pct}%` }}
        accessibilityActions={[
          { name: "increment", label: "Increase confidence" },
          { name: "decrement", label: "Decrease confidence" },
        ]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "increment") onChange(clamp(pct + 1));
          if (event.nativeEvent.actionName === "decrement") onChange(clamp(pct - 1));
        }}
        {...panResponder.panHandlers}
      >
        <View style={[sliderStyles.trackBg, { backgroundColor: colors.muted, borderColor: colors.border }]}>
          <View style={[sliderStyles.trackFill, { backgroundColor: colors.primary, width: `${thumbPos}%` }]} />
          <View
            style={[
              sliderStyles.thumb,
              {
                backgroundColor: colors.primary,
                borderColor: colors.primaryForeground,
                left: `${thumbPos}%`,
              },
            ]}
          />
        </View>
      </View>

      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6 }}>
        <Text style={[sliderStyles.rangeLabel, { color: colors.mutedForeground }]}>0% lenient</Text>
        <Text style={[sliderStyles.rangeLabel, { color: colors.mutedForeground }]}>100% strict</Text>
      </View>

      {/* Quick presets */}
      <View style={{ flexDirection: "row", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
        {presets.map((s) => (
          <Pressable
            key={s}
            onPress={() => onChange(s)}
            accessibilityLabel={s === 0 ? "All confidence levels" : `Minimum confidence ${s}%`}
            accessibilityRole="button"
            accessibilityState={{ selected: pct === s }}
            style={[
              sliderStyles.presetChip,
              {
                backgroundColor: pct === s ? colors.primary : colors.muted,
                borderColor: pct === s ? colors.primary : colors.border,
              },
            ]}
          >
            <Text style={[sliderStyles.presetText, { color: pct === s ? colors.primaryForeground : colors.mutedForeground }]}>
              {s === 0 ? "All" : `${s}%`}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}


export function FilterPanel({
  values,
  onChange,
  dimensionCounts,
  onApply,
  forceExpanded = false,
  defaultConfidenceThreshold = 50,
  children,
  savedFilters = [],
  savedFiltersLoading = false,
  savedFiltersReady = false,
  savedFiltersAvailable = false,
  savedFiltersError = null,
  onSaveSavedFilter,
  onApplySavedFilter,
  onDeleteSavedFilter,
}: FilterPanelProps) {
  "use no memo";
  const colors = useColors();
  const activeTextFieldCount = getActiveTextFilterCount(values);
  const activeChipOnlyCount = CHIP_DIMS.filter(d => values[d.key]).length;
  const activeChipCount = getActiveFilterCount(values);
  const hasAdvancedChanges = hasActiveAdvancedFilters(values, defaultConfidenceThreshold);

  const resetChips = useCallback(() => {
    CHIP_DIMS.forEach(d => onChange(d.key, ""));
  }, [onChange]);

  const resetTextFields = useCallback(() => {
    TEXT_FIELD_KEYS.forEach(k => onChange(k, ""));
    onChange("minLength", "");
    onChange("maxLength", "");
    onChange("minWidth", "");
    onChange("maxWidth", "");
    onChange("minHeight", "");
    onChange("maxHeight", "");
    onChange("minDiameter", "");
    onChange("maxDiameter", "");
    onChange("minWeight", "");
    onChange("maxWeight", "");
    onChange("includeNullDimensions", true);
  }, [onChange]);

  const resetAllAdvancedFilters = useCallback(() => {
    resetTextFields();
    resetChips();
    onChange("confidenceThreshold", defaultConfidenceThreshold);
  }, [defaultConfidenceThreshold, onChange, resetChips, resetTextFields]);

  // ── Advanced Filters collapse state ──────────────────────────────────────
  const [dimCollapsed, , setDimCollapsed, dimCollapsedLoaded] =
    usePersistedCollapse("@partsid/dim_collapsed", true);
  const [dimChevronAnim] = useState(() => new Animated.Value(0));

  // Silently sync the chevron to the value loaded from AsyncStorage (no animation)
  useEffect(() => {
    if (dimCollapsedLoaded) {
      dimChevronAnim.setValue(dimCollapsed ? 0 : 1);
    }
  // Only fire once when the persisted value first becomes available
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimCollapsedLoaded]);

  const toggleDimensions = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    const toCollapsed = !dimCollapsed;
    setDimCollapsed(toCollapsed);
    Animated.timing(dimChevronAnim, {
      toValue: toCollapsed ? 0 : 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [dimCollapsed, setDimCollapsed, dimChevronAnim]);

  const dimChevronRotate = dimChevronAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "180deg"],
  });
  const isCollapsed = forceExpanded ? false : dimCollapsed;

  return (
    <View style={[
      forceExpanded ? { flex: 1 } : undefined,
      Platform.OS === "web" ? { minHeight: 0, minWidth: 0, maxHeight: "100%", flexShrink: 1 } : undefined,
    ]}>
      {/* ── Advanced Filters collapsible card ── */}
      <View style={[
        chipAreaStyles.container,
        forceExpanded && chipAreaStyles.modalContainer,
        { backgroundColor: colors.card, paddingVertical: isCollapsed ? 4 : 12 },
        Platform.OS === "web" ? { minHeight: 0, maxHeight: "100%", flexShrink: 1 } : undefined,
      ]}>
        {!forceExpanded ? (
          <Pressable
            style={[chipAreaStyles.header, { marginBottom: isCollapsed ? 0 : 12, paddingHorizontal: 10, paddingVertical: 4 }]}
            onPress={toggleDimensions}
            accessibilityLabel="Advanced Filters"
            accessibilityRole="button"
            accessibilityState={{ expanded: !isCollapsed }}
          >
            <Text style={[chipAreaStyles.title, { color: colors.foreground, flex: 1, textAlign: "center" }]}>Advanced Filters</Text>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              {activeChipCount > 0 && (
                <View style={[chipAreaStyles.badge, { backgroundColor: colors.primary }]}>
                  <Text style={[chipAreaStyles.badgeText, { color: colors.primaryForeground }]}>
                    {activeChipCount} active
                  </Text>
                </View>
              )}
              <Animated.View style={{ transform: [{ rotate: dimChevronRotate }] }}>
                <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
              </Animated.View>
            </View>
          </Pressable>
        ) : null}

        {hasAdvancedChanges && (
          <View style={chipAreaStyles.clearAllRow}>
            <Pressable
              onPress={resetAllAdvancedFilters}
              hitSlop={8}
              accessibilityLabel="Clear all advanced filters"
              accessibilityRole="button"
            >
              <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>
                Clear all advanced filters
              </Text>
            </Pressable>
          </View>
        )}

        {!isCollapsed && onApply && (
          <Pressable
            onPress={onApply}
            accessibilityLabel="Apply filters"
            accessibilityRole="button"
            style={[applyBtnStyles.btn, { backgroundColor: colors.primary, marginBottom: 10 }]}
          >
            <Text style={[applyBtnStyles.label, { color: colors.primaryForeground }]}>Apply</Text>
          </Pressable>
        )}

        {!isCollapsed && (
          <View style={chipAreaStyles.dimHeader}>
            <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
              ADVANCED FILTERS
            </Text>
          </View>
        )}

        {!isCollapsed && (
          <KeyboardAwareScrollViewCompat
            nestedScrollEnabled
            showsVerticalScrollIndicator
            testID="advanced-filter-scroll-body"
            style={Platform.OS === "web"
              ? { minHeight: 0, flexShrink: 1, ...(forceExpanded ? { flex: 1 } : { maxHeight: 480 }) }
              : forceExpanded ? { flex: 1 } : undefined}
            keyboardShouldPersistTaps="handled"
          >
            {onSaveSavedFilter && onApplySavedFilter && onDeleteSavedFilter ? (
              <SavedFiltersSection
                presets={savedFilters}
                isReady={savedFiltersReady}
                isLoading={savedFiltersLoading}
                isAvailable={savedFiltersAvailable}
                error={savedFiltersError}
                onSave={onSaveSavedFilter}
                onApply={onApplySavedFilter}
                onDelete={onDeleteSavedFilter}
              />
            ) : null}
            {/* ── Text fields header + clear button ── */}
            <View style={chipAreaStyles.dimHeader}>
              <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
                TEXT FILTERS
              </Text>
              {activeTextFieldCount > 0 && (
                <Pressable
                  onPress={resetTextFields}
                  hitSlop={8}
                  accessibilityLabel="Clear text filters"
                  accessibilityRole="button"
                >
                  <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>
                    Clear text
                  </Text>
                </Pressable>
              )}
            </View>

            {/* ── Text fields ── */}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Catalog #:"
                  value={values.catalog}
                  onChange={v => onChange("catalog", v.toUpperCase())}
                  placeholder="e.g. BR120..."
                  colors={colors}
                  autoCapitalize="characters"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Vendor:"
                  value={values.vendor}
                  onChange={v => onChange("vendor", v)}
                  placeholder="Eaton, SQD..."
                  colors={colors}
                  autoCapitalize="words"
                />
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Color:"
                  value={values.color}
                  onChange={v => onChange("color", v)}
                  placeholder="White, Black..."
                  colors={colors}
                  autoCapitalize="words"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Size / Rating:"
                  value={values.size}
                  onChange={v => onChange("size", v)}
                  placeholder={'20A, 1/2", #12...'}
                  colors={colors}
                />
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Material:"
                  value={values.material}
                  onChange={v => onChange("material", v)}
                  placeholder="Steel, PVC, Copper..."
                  colors={colors}
                  autoCapitalize="words"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Text / Numbers:"
                  value={values.textNumbers}
                  onChange={v => onChange("textNumbers", v)}
                  placeholder="Markings, UPC..."
                  colors={colors}
                />
              </View>
            </View>

            {/* ── Physical size range filter ── */}
            <View style={chipAreaStyles.dimHeader}>
              <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
                SIZE RANGE (mm)
              </Text>
              {(values.minLength.trim() !== "" || values.maxLength.trim() !== "") && (
                <Pressable
                  onPress={() => { onChange("minLength", ""); onChange("maxLength", ""); }}
                  hitSlop={8}
                  accessibilityLabel="Clear length filters"
                  accessibilityRole="button"
                >
                  <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>Clear</Text>
                </Pressable>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Min length</Text>
                <KeyboardDoneInput
                  value={values.minLength}
                  onChangeText={v => onChange("minLength", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 30"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Minimum length in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Max length</Text>
                <KeyboardDoneInput
                  value={values.maxLength}
                  onChangeText={v => onChange("maxLength", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 60"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Maximum length in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
            </View>

            {/* ── Width range filter ── */}
            <View style={chipAreaStyles.dimHeader}>
              <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
                WIDTH RANGE (mm)
              </Text>
              {(values.minWidth.trim() !== "" || values.maxWidth.trim() !== "") && (
                <Pressable
                  onPress={() => { onChange("minWidth", ""); onChange("maxWidth", ""); }}
                  hitSlop={8}
                  accessibilityLabel="Clear width filters"
                  accessibilityRole="button"
                >
                  <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>Clear</Text>
                </Pressable>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Min width</Text>
                <KeyboardDoneInput
                  value={values.minWidth}
                  onChangeText={v => onChange("minWidth", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 20"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Minimum width in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Max width</Text>
                <KeyboardDoneInput
                  value={values.maxWidth}
                  onChangeText={v => onChange("maxWidth", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 50"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Maximum width in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
            </View>

            {/* ── Height range filter ── */}
            <View style={chipAreaStyles.dimHeader}>
              <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
                HEIGHT RANGE (mm)
              </Text>
              {(values.minHeight.trim() !== "" || values.maxHeight.trim() !== "") && (
                <Pressable
                  onPress={() => { onChange("minHeight", ""); onChange("maxHeight", ""); }}
                  hitSlop={8}
                  accessibilityLabel="Clear height filters"
                  accessibilityRole="button"
                >
                  <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>Clear</Text>
                </Pressable>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Min height</Text>
                <KeyboardDoneInput
                  value={values.minHeight}
                  onChangeText={v => onChange("minHeight", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 15"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Minimum height in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Max height</Text>
                <KeyboardDoneInput
                  value={values.maxHeight}
                  onChangeText={v => onChange("maxHeight", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 40"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Maximum height in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
            </View>

            {/* ── Diameter range filter ── */}
            <View style={chipAreaStyles.dimHeader}>
              <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
                DIAMETER RANGE (mm)
              </Text>
              {(values.minDiameter.trim() !== "" || values.maxDiameter.trim() !== "") && (
                <Pressable
                  onPress={() => { onChange("minDiameter", ""); onChange("maxDiameter", ""); }}
                  hitSlop={8}
                  accessibilityLabel="Clear diameter filters"
                  accessibilityRole="button"
                >
                  <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>Clear</Text>
                </Pressable>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Min diameter</Text>
                <KeyboardDoneInput
                  value={values.minDiameter}
                  onChangeText={v => onChange("minDiameter", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 10"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Minimum diameter in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>Max diameter</Text>
                <KeyboardDoneInput
                  value={values.maxDiameter}
                  onChangeText={v => onChange("maxDiameter", v.replace(/[^0-9.]/g, ""))}
                  placeholder="e.g. 25"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  accessibilityLabel="Maximum diameter in millimeters"
                  style={[fieldStyles.input, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                />
              </View>
            </View>

            {/* ── Include items without measured dimensions toggle ── */}
            <Pressable
              onPress={() => onChange("includeNullDimensions", !values.includeNullDimensions)}
              style={[nullDimStyles.row, { borderColor: values.includeNullDimensions ? colors.primary + "55" : colors.border, backgroundColor: values.includeNullDimensions ? colors.primary + "0d" : "transparent" }]}
              hitSlop={4}
              accessibilityLabel="Include items without measured dimensions"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: values.includeNullDimensions }}
            >
              <View style={[nullDimStyles.checkbox, { borderColor: values.includeNullDimensions ? colors.primary : colors.border, backgroundColor: values.includeNullDimensions ? colors.primary : "transparent" }]}>
                {values.includeNullDimensions && (
                  <Feather name="check" size={11} color={colors.primaryForeground} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[nullDimStyles.label, { color: colors.foreground }]}>
                  Include items without measured dimensions
                </Text>
                <Text style={[nullDimStyles.hint, { color: colors.mutedForeground }]}>
                  Show parts with no recorded dimensions alongside size-filtered results
                </Text>
              </View>
            </Pressable>

            {/* ── Chip dimensions header + reset button ── */}
            <View style={chipAreaStyles.dimHeader}>
              <Text style={[chipAreaStyles.dimHeaderLabel, { color: colors.mutedForeground }]}>
                DIMENSIONS
              </Text>
              {activeChipOnlyCount > 0 && (
                <Pressable
                  onPress={resetChips}
                  hitSlop={8}
                  accessibilityLabel="Reset dimension filters"
                  accessibilityRole="button"
                >
                  <Text style={[chipAreaStyles.resetBtn, { color: colors.primary }]}>
                    Reset chips
                  </Text>
                </Pressable>
              )}
            </View>

            {/* ── Chip dimensions ── */}
            {CHIP_DIMS.map((dim) => {
              const dimCounts = dimensionCounts?.[dim.key];
              return (
                <ChipRow
                  key={dim.key}
                  label={dim.label}
                  options={dim.options}
                  value={String(values[dim.key] ?? "")}
                  onChange={(v) => onChange(dim.key, v)}
                  colors={colors}
                  {...(dimCounts !== undefined ? { counts: dimCounts } : {})}
                />
              );
            })}
            <ConfidenceSlider
              value={values.confidenceThreshold}
              onChange={v => onChange("confidenceThreshold", v)}
              colors={colors}
            />
            {children}
            {onApply && (
              <Pressable
                onPress={onApply}
                style={[applyBtnStyles.btn, { backgroundColor: colors.primary, marginTop: 10 }]}
                accessibilityLabel="Apply filters"
                accessibilityRole="button"
              >
                <Text style={[applyBtnStyles.label, { color: colors.primaryForeground }]}>Apply</Text>
              </Pressable>
            )}
          </KeyboardAwareScrollViewCompat>
        )}
      </View>

    </View>
  );
}

const applyBtnStyles = StyleSheet.create({
  btn: {
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
});

const chipStyles = StyleSheet.create({
  rowLabel: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 5,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  chipText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  countBadge: { fontSize: 10, fontFamily: "Inter_400Regular" },
});

const chipAreaStyles = StyleSheet.create({
  container: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  modalContainer: {
    flex: 1,
    marginBottom: 0,
    borderRadius: 0,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  clearAllRow: {
    alignItems: "flex-end",
    marginBottom: 8,
  },
  title: { fontSize: 13, fontFamily: "Inter_700Bold" },
  dimHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  dimHeaderLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
    textDecorationLine: "underline",
  },
  resetBtn: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  badgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  liveLabel: { fontSize: 10, fontFamily: "Inter_400Regular", fontStyle: "italic" },
});

const nullDimStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
    flexShrink: 0,
  },
  label: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 2,
  },
  hint: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    lineHeight: 15,
  },
});

const sliderStyles = StyleSheet.create({
  pctBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  pctLabel: { fontSize: 14, fontFamily: "Inter_700Bold" },
  trackContainer: { height: 36, justifyContent: "center" },
  trackBg: {
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    overflow: "visible",
    position: "relative",
  },
  trackFill: { height: "100%", borderRadius: 4 },
  thumb: {
    position: "absolute",
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    top: -7,
    marginLeft: -11,
  },
  rangeLabel: { fontSize: 10, fontFamily: "Inter_400Regular" },
  presetChip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  presetText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
});

const fieldStyles = StyleSheet.create({
  label: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
});

