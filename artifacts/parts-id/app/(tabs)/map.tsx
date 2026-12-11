/**
 * Warehouse Map tab — pan/zoom SVG floor plan with DB zone overlays.
 *
 * WarehouseMapView is used on all platforms (web and native).
 *
 * Zone sync:
 *   - useWarehouseZones fetches on mount, on tab focus, and on app foreground.
 *   - Cached data is served immediately; background refresh keeps it fresh.
 */
import { Feather } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { InventoryItem } from "@workspace/api-client-react";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { AisleSummarySheet } from "@/components/AisleSummarySheet";
import { BrowseByAisle } from "@/components/BrowseByAisle";
import { WarehouseMapView } from "@/components/WarehouseMapView";
import { ZoneActionMenu } from "@/components/ZoneActionMenu";
import { type PendingMapBinIntent, useApp } from "@/contexts/AppContext";
import { useColors } from "@/hooks/useColors";
import { type ApiWarehouseZone, useWarehouseZones } from "@/hooks/useWarehouseZones";
import { type ExactBinTarget, parseBin, type WarehouseZone } from "@/lib/aisleHierarchy";
import { FUSE_CACHE_KEY, parseFuseCacheItems } from "@/utils/offlineBarcode";
import { readOfflineMapInventory } from "@/utils/offlineInventory";
import { subscribeOfflineInventory } from "@/utils/offlineInventoryEvents";
import { reportStorageError } from "@/utils/storageErrorReporter";
import { useTrackScreen } from "@/utils/useTrackScreen";

const CYCLE_COUNTED_KEY = "CYCLE_COUNTED_IDS";
const SAVED_ANCHOR_MISMATCH_WARNING =
  "Saved anchors do not match this floor plan. Using the original drawing frame; review them in Anchor Calibration.";
const SAVED_ANCHOR_WARNING_MAX_MS = 5_000;

function toAisleZone(zone: ApiWarehouseZone): WarehouseZone {
  const aisleNum = parseInt(zone.aisleId, 10) || 0;
  return {
    aisleNum,
    ...(zone.sectionNum === null ? {} : { sectionNumbers: [zone.sectionNum] }),
  };
}

export default function MapScreen() {
  "use no memo";
  useTrackScreen("Map");
  const colors = useColors();
  const router = useRouter();
  const {
    settings,
    isAdmin,
    textFontScale,
    pendingMapFocus,
    setPendingMapFocus,
    pendingMapBinIntent,
    setPendingMapBinIntent,
    declinedMapBinIntent,
    setDeclinedMapBinIntent,
    pinnedParts,
    setPinnedParts,
    showToast,
    mapAnchorWarningDismissed,
    mapAnchorWarningStartedAt,
    beginMapAnchorWarning,
    clearMapAnchorWarningStartedAt,
    dismissMapAnchorWarning,
  } = useApp();

  // Derived at render time so that tests can control EXPO_PUBLIC_DOMAIN via process.env.
  // In production builds the env var is baked in at build time, so the value is stable.
  const zoneEditorUrl: string | null = process.env.EXPO_PUBLIC_DOMAIN
    ? `https://${process.env.EXPO_PUBLIC_DOMAIN}/__mockup/zone-editor`
    : null;

  /**
   * For each pinned aisle, build a label containing the actual bin code
   * (which encodes aisle + section + position, e.g. "17-06-204") and, when
   * multiple bins share the same aisle, the additional section numbers so the
   * worker knows exactly where in the aisle to look.
   */
  const pinnedBinLabels = useMemo(() => {
    const m = new Map<number, string>();
    const aisleSections = new Map<number, Set<number>>();
    const aisleSizeLabels = new Map<number, string | undefined>();
    for (const p of pinnedParts) {
      const parsed = parseBin(p.binCode);
      if (!parsed) continue;
      // First bin in this aisle → use its full code as the primary label
      if (!m.has(p.aisleNum)) {
        m.set(p.aisleNum, p.binCode);
        aisleSizeLabels.set(p.aisleNum, p.sizeLabel);
      }
      // Track all distinct sections so we can append extras
      const secs = aisleSections.get(p.aisleNum) ?? new Set<number>();
      secs.add(parsed.section);
      aisleSections.set(p.aisleNum, secs);
    }
    // When more than one section exists in an aisle, append "·§SS" for each extra
    for (const [aisle, secs] of aisleSections) {
      const firstCode = m.get(aisle)!;
      const sizeLabel = aisleSizeLabels.get(aisle);
      if (secs.size > 1) {
        const firstSection = parseBin(firstCode)?.section ?? -1;
        const extras = [...secs]
          .filter(s => s !== firstSection)
          .sort((a, b) => a - b)
          .map(s => `§${String(s).padStart(2, "0")}`);
        const binPart = `${firstCode} ${extras.join("·")}`;
        m.set(aisle, sizeLabel ? `${binPart} · ${sizeLabel}` : binPart);
      } else if (sizeLabel) {
        m.set(aisle, `${firstCode} · ${sizeLabel}`);
      }
    }
    return m;
  }, [pinnedParts]);

  /**
   * Maps aisleNum → list of distinct section numbers (0-99) for PRIMARY pins.
   * Passed to WarehouseMapView so each aisle zone can render per-section
   * Circle markers that show the worker exactly where in the aisle to walk.
   */
  const pinnedSections = useMemo(() => {
    const m = new Map<number, Array<number>>();
    for (const p of pinnedParts) {
      if (p.variant) continue;
      const parsed = parseBin(p.binCode);
      if (!parsed) continue;
      const secs = m.get(p.aisleNum) ?? [];
      if (!secs.includes(parsed.section)) secs.push(parsed.section);
      m.set(p.aisleNum, secs);
    }
    return m;
  }, [pinnedParts]);

  /**
   * Maps aisleNum → list of distinct section numbers for VARIANT pins.
   */
  const variantSections = useMemo(() => {
    const m = new Map<number, Array<number>>();
    for (const p of pinnedParts) {
      if (!p.variant) continue;
      const parsed = parseBin(p.binCode);
      if (!parsed) continue;
      const secs = m.get(p.aisleNum) ?? [];
      if (!secs.includes(parsed.section)) secs.push(parsed.section);
      m.set(p.aisleNum, secs);
    }
    return m;
  }, [pinnedParts]);

  const hasPrimaryPins = pinnedParts.some(p => !p.variant);
  const hasVariantPins = pinnedParts.some(p => !!p.variant);

  /**
   * Human-readable chip label — distinct primary labels, first + count,
   * e.g. "Part 42A" or "Part 42A +2 more".
   */
  const pinnedChipLabel = useMemo(() => {
    const primaryLabels = [...new Set(pinnedParts.filter(p => !p.variant).map(p => p.label))];
    if (primaryLabels.length > 0) {
      const first = primaryLabels[0];
      return primaryLabels.length === 1 ? `📍 ${first}` : `📍 ${first} +${primaryLabels.length - 1} more`;
    }
    const variantLabels = [...new Set(pinnedParts.map(p => p.label))];
    if (variantLabels.length > 0) {
      const first = variantLabels[0];
      return variantLabels.length === 1 ? `📍 ${first}` : `📍 ${first} +${variantLabels.length - 1} more`;
    }
    return "📍 Pinned";
  }, [pinnedParts]);

  const primaryBinText = useMemo(() => {
    const first = pinnedParts.find(p => !p.variant);
    return first?.binCode ?? null;
  }, [pinnedParts]);

  // Keep a ref to pinnedParts so useFocusEffect can read the latest value
  // without needing to add it as a dependency (which would re-register the effect).
  const pinnedPartsRef = useRef(pinnedParts);
  useEffect(() => { pinnedPartsRef.current = pinnedParts; }, [pinnedParts]);

  useEffect(() => {
    if (!declinedMapBinIntent) return;
    const intentBins = declinedMapBinIntent.bins.map((binCode) => parseBin(binCode)?.raw);
    const intentStillMatchesPins = intentBins.every((binCode) =>
      binCode !== undefined &&
      pinnedParts.some((part) =>
        part.partId === declinedMapBinIntent.itemId &&
        parseBin(part.binCode)?.raw === binCode,
      ),
    );
    if (!intentStillMatchesPins) setDeclinedMapBinIntent(null);
  }, [declinedMapBinIntent, pinnedParts, setDeclinedMapBinIntent]);

  // Aisle (and optional section) to auto-center the map on when the user navigates
  // here via "Show on Map". Set from useFocusEffect when pendingMapFocus is consumed.
  const [focusAisleNum, setFocusAisleNum] = useState<number | null>(null);
  const [focusSectionNum, setFocusSectionNum] = useState<number | null>(null);

  // Zone data — owned at this level so useFocusEffect can trigger refetch
  const { zones, alignment: zoneAlignment, alignmentStale, anchors: mapAnchors, calibrationFetchWarning, loading: zonesLoading, error: zonesError, refetch: refetchZones } = useWarehouseZones();

  // Anchor-point calibration — applies to all authenticated users.
  // computeAnchorTransform returns null when fewer than 3 anchors are saved,
  // which signals WarehouseMapView to fall back to ZoneAlignment sliders.
  const [calibrationStatus, setCalibrationStatus] = useState<{
    anchorsActive: boolean; warning: string | null;
  }>({ anchorsActive: false, warning: null });
  const [hasCalibrationStatus, setHasCalibrationStatus] = useState(false);
  const handleCalibrationStatus = useCallback((status: {
    anchorsActive: boolean;
    warning: string | null;
  }) => {
    setCalibrationStatus(status);
    setHasCalibrationStatus(true);
  }, []);
  const anchorWarningTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSavedAnchorMismatch =
    calibrationStatus.warning === SAVED_ANCHOR_MISMATCH_WARNING;
  const showSavedAnchorMismatch =
    isAdmin && hasSavedAnchorMismatch && !mapAnchorWarningDismissed;

  useEffect(() => {
    if (anchorWarningTimer.current) {
      clearTimeout(anchorWarningTimer.current);
      anchorWarningTimer.current = null;
    }

    if (!showSavedAnchorMismatch) {
      if (
        hasCalibrationStatus &&
        !mapAnchorWarningDismissed &&
        mapAnchorWarningStartedAt !== null
      ) {
        clearMapAnchorWarningStartedAt();
      }
      return;
    }

    if (mapAnchorWarningStartedAt === null) {
      beginMapAnchorWarning(Date.now());
      return;
    }

    const remainingMs =
      SAVED_ANCHOR_WARNING_MAX_MS - (Date.now() - mapAnchorWarningStartedAt);
    if (remainingMs <= 0) {
      dismissMapAnchorWarning();
      return;
    }

    anchorWarningTimer.current = setTimeout(dismissMapAnchorWarning, remainingMs);
    return () => {
      if (anchorWarningTimer.current) {
        clearTimeout(anchorWarningTimer.current);
        anchorWarningTimer.current = null;
      }
    };
  }, [
    showSavedAnchorMismatch,
    hasCalibrationStatus,
    mapAnchorWarningDismissed,
    mapAnchorWarningStartedAt,
    beginMapAnchorWarning,
    clearMapAnchorWarningStartedAt,
    dismissMapAnchorWarning,
  ]);

  useEffect(() => () => {
    if (anchorWarningTimer.current) {
      clearTimeout(anchorWarningTimer.current);
      anchorWarningTimer.current = null;
    }
  }, []);

  /**
   * Zone IDs for primary pins — highlights every zone whose aisle contains
   * a pinned section, regardless of section parity.
   */
  const pinnedZoneIds = useMemo(() => {
    const ids = new Set<ApiWarehouseZone["id"]>();
    for (const zone of zones) {
      const aisleNum = parseInt(zone.aisleId, 10);
      const sections = pinnedSections.get(aisleNum);
      if (zone.sectionNum !== null && sections && sections.includes(zone.sectionNum)) {
        ids.add(zone.id);
      }
    }
    return ids;
  }, [zones, pinnedSections]);

  /** Same as pinnedZoneIds but for variant/related-size pins. */
  const variantZoneIds = useMemo(() => {
    const ids = new Set<ApiWarehouseZone["id"]>();
    for (const zone of zones) {
      const aisleNum = parseInt(zone.aisleId, 10);
      const sections = variantSections.get(aisleNum);
      if (zone.sectionNum !== null && sections && sections.includes(zone.sectionNum)) {
        ids.add(zone.id);
      }
    }
    return ids;
  }, [zones, variantSections]);

  // Mirror pendingMapFocus into a ref so useFocusEffect can read it without
  // re-registering the effect every time the value changes.
  const pendingMapFocusRef = useRef(pendingMapFocus);
  useEffect(() => { pendingMapFocusRef.current = pendingMapFocus; }, [pendingMapFocus]);
  const pendingMapBinIntentRef = useRef(pendingMapBinIntent);
  useEffect(() => { pendingMapBinIntentRef.current = pendingMapBinIntent; }, [pendingMapBinIntent]);

  // Re-sync zones every time the tab comes into focus.  The map deliberately
  // does not lock orientation: locking portrait during blur made the map
  // briefly blur and discarded the native map gesture surface on rotation.
  // Also consume any pending map focus set from the Search tab ("Show on map").
  useFocusEffect(
    useCallback(() => {
      refetchZones();
      const focus = pendingMapFocusRef.current;
      if (focus) {
        setPendingMapFocus(null);
        // Auto-center the map on the first primary pinned aisle (and section when
        // known) so the worker does not have to scroll to find the right zone.
        setFocusAisleNum(focus.aisleNum);
        setFocusSectionNum(focus.sectionNum ?? null);
      }

    }, [refetchZones, setPendingMapFocus]),
  );

  const [focusFailedBanner, setFocusFailedBanner] = useState<string | null>(null);

  const [drilldown, setDrilldown] = useState<WarehouseZone | null>(null);
  const [exactBinTarget, setExactBinTarget] = useState<ExactBinTarget | null>(null);
  const [exactBinDialog, setExactBinDialog] = useState<
    | { kind: "offer"; intent: PendingMapBinIntent }
    | { kind: "choose"; intent: PendingMapBinIntent }
    | null
  >(null);
  const [summaryZone, setSummaryZone] = useState<WarehouseZone | null>(null);
  const [selectedZone, setSelectedZone] = useState<ApiWarehouseZone | null>(null);
  const [inventory, setInventory] = useState<Array<InventoryItem>>([]);
  const refreshInventoryRef = useRef<() => void>(() => {});

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== "web") refreshInventoryRef.current();
  }, []));

  // ── Select / zone-tap mode ─────────────────────────────────────────────────
  const [selectMode, setSelectMode] = useState(false);

  // ── Cycle count layer ──────────────────────────────────────────────────────
  const [cycleMode, setCycleMode] = useState(false);
  const [showZoneEditorTooltip, setShowZoneEditorTooltip] = useState(false);
  const zoneTooltipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoneEditorLongPressed = useRef(false);
  const [showCycleCountTooltip, setShowCycleCountTooltip] = useState(false);
  const cycleCountTooltipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cycleCountLongPressed = useRef(false);

  useEffect(() => () => {
    if (zoneTooltipTimer.current) clearTimeout(zoneTooltipTimer.current);
    if (cycleCountTooltipTimer.current) clearTimeout(cycleCountTooltipTimer.current);
  }, []);
  const [countedZoneIds, setCountedZoneIds] = useState<Set<ApiWarehouseZone["id"]>>(new Set());

  React.useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(CYCLE_COUNTED_KEY).then((raw) => {
      if (!alive || !raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          console.warn('[map] CYCLE_COUNTED_KEY: expected array, got', typeof parsed);
          return;
        }
        const ids = parsed.filter(
          (v): v is ApiWarehouseZone["id"] => typeof v === "number" || typeof v === "string",
        );
        setCountedZoneIds(new Set(ids));
      } catch (err) {
        console.error('[map] parse cycle counted ids', err);
      }
    }).catch(err => reportStorageError('AsyncStorage read failed (CYCLE_COUNTED_KEY)', err));
    return () => { alive = false; };
  }, []);

  React.useEffect(() => {
    let alive = true;
    if (Platform.OS !== "web") {
      // Coalesce events instead of queuing a full catalog read for every write.
      // A write during a read invalidates its result before it can reach the UI.
      let reading = false;
      let dirty = false;
      const refresh = async () => {
        dirty = true;
        if (reading) return;
        reading = true;
        try {
          while (alive && dirty) {
            dirty = false;
            const items = await readOfflineMapInventory();
            if (alive && !dirty) setInventory(items);
          }
        } catch (err) {
          if (alive) {
            setInventory([]);
            console.error("[map] read offline inventory", err);
            showToast("Could not load offline map inventory. Reopen Map to retry.", "error");
          }
        } finally {
          reading = false;
        }
      };
      const requestRefresh = () => { void refresh(); };
      refreshInventoryRef.current = requestRefresh;
      const unsubscribe = subscribeOfflineInventory(requestRefresh);
      const foreground = AppState.addEventListener("change", state => {
        if (state === "active") requestRefresh();
      });
      requestRefresh();
      return () => {
        alive = false;
        refreshInventoryRef.current = () => {};
        unsubscribe();
        foreground.remove();
      };
    }
    AsyncStorage.getItem(FUSE_CACHE_KEY)
      .then(raw => {
        if (!alive || !raw) return;
        // parseFuseCacheItems handles both the new envelope format
        // { items, syncedAt } and the legacy plain-array format.
        const items = parseFuseCacheItems(raw);
        if (!items) {
          let gotType: string;
          try { gotType = typeof JSON.parse(raw); } catch { gotType = 'invalid-json'; }
          console.warn('[map] FUSE_CACHE_KEY: expected array, got', gotType);
          return;
        }
        setInventory(items);
      })
      .catch((err: unknown) => {
        console.error('[map] parse fuse cache', err);
      });
    return () => { alive = false; };
  }, [showToast]);

  const handleZoneTap = useCallback((zone: ApiWarehouseZone) => {
    setSelectedZone(zone);
  }, []);

  const handleGoToSection = useCallback(() => {
    if (!selectedZone) return;
    setDrilldown(toAisleZone(selectedZone));
    setSelectedZone(null);
  }, [selectedZone]);

  const handleZoneMenuDismiss = useCallback(() => {
    setSelectedZone(null);
  }, []);

  const handleMapPanStart = useCallback(() => {
    setSelectedZone(null);
  }, []);

  const handleZoneLongPress = useCallback((zone: ApiWarehouseZone) => {
    if (cycleMode) {
      setCountedZoneIds((prev) => {
        const next = new Set(prev);
        if (next.has(zone.id)) {
          next.delete(zone.id);
        } else {
          next.add(zone.id);
        }
        const serialized = JSON.stringify([...next]);
        // Await the write; revert toggle and show toast on failure (F-041).
        AsyncStorage.setItem(CYCLE_COUNTED_KEY, serialized).catch(() => {
          setCountedZoneIds(prev);
          showToast("Couldn't save cycle count — please try again", "error");
        });
        return next;
      });
      return;
    }
    setSummaryZone(toAisleZone(zone));
  }, [cycleMode, showToast]);

  const handleBrowseFromSheet = useCallback((zone: WarehouseZone) => {
    setSummaryZone(null);
    setDrilldown(zone);
  }, []);

  const handleBrowseClose = useCallback(() => {
    setDrilldown(null);
    setExactBinTarget(null);
  }, []);

  const openExactBin = useCallback((intent: PendingMapBinIntent, binCode: string) => {
    const parsed = parseBin(binCode);
    if (!parsed) {
      showToast(`Couldn’t open exact bin ${binCode}. The location code is not recognized.`, "error");
      setExactBinDialog(null);
      return;
    }
    setDeclinedMapBinIntent(null);
    setExactBinTarget({ itemId: intent.itemId, binCode: parsed.raw });
    setDrilldown({
      aisleNum: parsed.aisle,
      sectionNumbers: [parsed.section],
    });
    setExactBinDialog(null);
  }, [setDeclinedMapBinIntent, showToast]);

  const handleDismissExactBinOffer = useCallback(() => {
    if (exactBinDialog?.kind === "offer") {
      setDeclinedMapBinIntent(exactBinDialog.intent);
    }
    setExactBinDialog(null);
  }, [exactBinDialog, setDeclinedMapBinIntent]);

  const handleReopenDeclinedExactBin = useCallback(() => {
    if (!declinedMapBinIntent) return;
    if (declinedMapBinIntent.bins.length === 1) {
      openExactBin(declinedMapBinIntent, declinedMapBinIntent.bins[0]!);
      return;
    }
    setExactBinDialog({ kind: "choose", intent: declinedMapBinIntent });
  }, [declinedMapBinIntent, openExactBin]);

  const handleMapFocusConsumed = useCallback(() => {
    const intent = pendingMapBinIntentRef.current;
    if (
      intent &&
      intent.focusAisleNum === focusAisleNum &&
      intent.focusSectionNum === focusSectionNum
    ) {
      // Clear before showing the dialog so duplicate callbacks cannot present
      // this follow-up twice for the same Map It action.
      pendingMapBinIntentRef.current = null;
      setPendingMapBinIntent(null);
      setExactBinDialog({ kind: "offer", intent });
    }
    setFocusAisleNum(null);
    setFocusSectionNum(null);
  }, [focusAisleNum, focusSectionNum, setPendingMapBinIntent]);

  const handleMapFocusFailed = useCallback(() => {
    const intent = pendingMapBinIntentRef.current;
    if (
      intent &&
      intent.focusAisleNum === focusAisleNum &&
      intent.focusSectionNum === focusSectionNum
    ) {
      pendingMapBinIntentRef.current = null;
      setPendingMapBinIntent(null);
    }
    setFocusFailedBanner(`No map zone found for aisle ${focusAisleNum} — check the warehouse configuration.`);
    setFocusAisleNum(null);
    setFocusSectionNum(null);
  }, [focusAisleNum, focusSectionNum, setPendingMapBinIntent]);

  const handleAcceptExactBinOffer = useCallback(() => {
    if (exactBinDialog?.kind !== "offer") return;
    if (exactBinDialog.intent.bins.length === 1) {
      openExactBin(exactBinDialog.intent, exactBinDialog.intent.bins[0]!);
      return;
    }
    setExactBinDialog({ kind: "choose", intent: exactBinDialog.intent });
  }, [exactBinDialog, openExactBin]);

  if (drilldown !== null) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <BrowseByAisle
          inventory={inventory}
          isSyncing={false}
          shelfViewEnabled={settings.shelfViewEnabled}
          fontScale={textFontScale}
          onClose={handleBrowseClose}
          onRefresh={refetchZones}
          initialAisle={drilldown?.aisleNum}
          sectionNumbers={drilldown?.sectionNumbers}
          {...(exactBinTarget
            ? {
                initialBinTarget: exactBinTarget,
                shelfViewEnabled: true,
              }
            : {})}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={styles.headerTitleRow}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Warehouse Map</Text>
          {isAdmin && calibrationStatus.anchorsActive && (
            <View style={[styles.anchorActiveBadge, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "50" }]}>
              <Text style={[styles.anchorActiveBadgeText, { color: colors.primary }]}>Anchors active</Text>
            </View>
          )}
        </View>
        <View style={styles.headerActions}>
          <View style={styles.cycleCountWrapper}>
            <Pressable
              onPress={() => {
                if (cycleCountLongPressed.current) {
                  cycleCountLongPressed.current = false;
                  return;
                }
                setCycleMode((v) => !v);
              }}
              onLongPress={() => {
                cycleCountLongPressed.current = true;
                if (cycleCountTooltipTimer.current) clearTimeout(cycleCountTooltipTimer.current);
                setShowCycleCountTooltip(true);
                cycleCountTooltipTimer.current = setTimeout(() => setShowCycleCountTooltip(false), 1500);
              }}
              onHoverIn={() => setShowCycleCountTooltip(true)}
              onHoverOut={() => setShowCycleCountTooltip(false)}
              delayLongPress={400}
              style={[
                styles.iconBtn,
                { borderColor: cycleMode ? colors.primary : colors.border },
              ]}
              accessibilityLabel={cycleMode ? "Hide cycle count layer" : "Show cycle count layer"}
              accessibilityHint="Long-press to see label"
            >
              <Feather
                name="layers"
                size={15}
                color={cycleMode ? colors.primary : colors.mutedForeground}
              />
            </Pressable>
            {showCycleCountTooltip && (
              <View style={[styles.zoneEditorTooltip, { backgroundColor: colors.foreground }]}>
                <Text style={[styles.zoneEditorTooltipText, { color: colors.background }]}>
                  Show Layers
                </Text>
              </View>
            )}
          </View>
          {/* Zone Editor: only shown to admins when EXPO_PUBLIC_DOMAIN is configured */}
          {isAdmin && zoneEditorUrl !== null && <View style={styles.zoneEditorWrapper}>
              <Pressable
                onPress={() => {
                  if (zoneEditorLongPressed.current) {
                    zoneEditorLongPressed.current = false;
                    return;
                  }
                  // Catch URL-open failures and surface the URL so the admin
                  // can copy it manually (F-042).
                  Linking.openURL(zoneEditorUrl!).catch(() => {
                    showToast(`Could not open Zone Editor. Copy the URL: ${zoneEditorUrl}`, "error");
                  });
                }}
                onLongPress={() => {
                  zoneEditorLongPressed.current = true;
                  if (zoneTooltipTimer.current) clearTimeout(zoneTooltipTimer.current);
                  setShowZoneEditorTooltip(true);
                  zoneTooltipTimer.current = setTimeout(() => setShowZoneEditorTooltip(false), 1500);
                }}
                onHoverIn={() => setShowZoneEditorTooltip(true)}
                onHoverOut={() => setShowZoneEditorTooltip(false)}
                delayLongPress={400}
                style={[styles.iconBtn, { borderColor: colors.border }]}
                accessibilityLabel="Open Zone Editor"
                accessibilityHint="Long-press to see label"
              >
                <Feather name="edit-2" size={15} color={colors.foreground} />
              </Pressable>
              {showZoneEditorTooltip && (
                <View style={[styles.zoneEditorTooltip, { backgroundColor: colors.foreground }]}>
                  <Text style={[styles.zoneEditorTooltipText, { color: colors.background }]}>
                    Zone Editor
                  </Text>
                </View>
              )}
            </View>}
        </View>
      </View>

      {isAdmin && alignmentStale && (
        <View style={[styles.alignmentStaleBanner, { backgroundColor: "#fff3cd", borderBottomColor: "#ffc107" }]}>
          <Feather name="alert-triangle" size={14} color="#856404" />
          <Text style={[styles.alignmentStaleBannerText, { color: "#856404" }]}>
            Saved calibration is out of range — zone overlay is using identity. Re-save in the Zone Editor to fix.
          </Text>
        </View>
      )}
      {showSavedAnchorMismatch && (
        <View style={[styles.alignmentStaleBanner, { backgroundColor: "#fff3cd", borderBottomColor: "#ffc107" }]}>
          <Feather name="alert-triangle" size={14} color="#856404" />
          <Text style={[styles.alignmentStaleBannerText, { color: "#856404" }]}>
            {calibrationStatus.warning}
          </Text>
          <Pressable
            onPress={dismissMapAnchorWarning}
            hitSlop={8}
            accessibilityLabel="Dismiss saved anchor warning"
            accessibilityHint="Hides this warning for the rest of this sign-in session"
            accessibilityRole="button"
            style={styles.anchorWarningDismiss}
          >
            <Feather name="x" size={16} color="#856404" />
          </Pressable>
        </View>
      )}
      {isAdmin && calibrationStatus.warning && !hasSavedAnchorMismatch && (
        <View style={[styles.alignmentStaleBanner, { backgroundColor: "#fff3cd", borderBottomColor: "#ffc107" }]}>
          <Feather name="alert-triangle" size={14} color="#856404" />
          <Text style={[styles.alignmentStaleBannerText, { color: "#856404" }]}>
            {calibrationStatus.warning}
          </Text>
        </View>
      )}
      {isAdmin && calibrationFetchWarning && (
        <View style={[styles.alignmentStaleBanner, { backgroundColor: "#fff3cd", borderBottomColor: "#ffc107" }]}>
          <Feather name="alert-triangle" size={14} color="#856404" />
          <Text style={[styles.alignmentStaleBannerText, { color: "#856404" }]}>
            Calibration could not be refreshed. Showing the last loaded placement; retry when connected.
          </Text>
        </View>
      )}

      {pinnedParts.length > 0 && (
        <View style={[styles.pinBanner, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          <View style={styles.pinBannerLeft}>
            <Text
              style={[styles.pinBannerLabel, { color: colors.foreground }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {pinnedChipLabel}
            </Text>
            {primaryBinText !== null && (
              <Text
                style={[styles.pinBannerBin, { color: colors.mutedForeground }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {primaryBinText}
              </Text>
            )}
            {declinedMapBinIntent && (
              <Pressable
                onPress={handleReopenDeclinedExactBin}
                style={[styles.pinBannerClear, { borderColor: colors.primary, alignSelf: "flex-start" }]}
                accessibilityLabel="Reopen exact bin navigation"
                accessibilityRole="button"
              >
                <Feather name="map-pin" size={13} color={colors.primary} />
                <Text style={[styles.pinBannerClearText, { color: colors.primary }]}>View exact bin</Text>
              </Pressable>
            )}
          </View>
          <View style={styles.pinBannerRight}>
            {(hasPrimaryPins || hasVariantPins) && (
              <View style={styles.legendRow}>
                {hasPrimaryPins && (
                  <>
                    <View style={[styles.legendDot, { backgroundColor: "#f59e0b" }]} />
                    <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>Primary</Text>
                  </>
                )}
                {hasVariantPins && (
                  <>
                    <View style={[styles.legendDot, { backgroundColor: "#8b5cf6" }]} />
                    <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>Variant</Text>
                  </>
                )}
              </View>
            )}
            <Pressable
              onPress={() => setPinnedParts([])}
              style={[styles.pinBannerClear, { borderColor: colors.border }]}
              accessibilityLabel="Clear pinned parts"
            >
              <Feather name="x" size={13} color={colors.mutedForeground} />
              <Text style={[styles.pinBannerClearText, { color: colors.mutedForeground }]}>Clear</Text>
            </Pressable>
          </View>
        </View>
      )}

      {focusFailedBanner ? (
        <View style={[styles.focusFailBanner, { backgroundColor: colors.warning + "18", borderBottomColor: colors.warning + "44" }]}>
          <Text style={[styles.focusFailBannerText, { color: colors.warning, flex: 1 }]} numberOfLines={2}>
            {focusFailedBanner}
          </Text>
          <Pressable
            onPress={() => { setFocusFailedBanner(null); router.navigate("/"); }}
            style={[styles.focusFailBackBtn, { backgroundColor: colors.warning, }]}
            accessibilityLabel="Back to search results"
            accessibilityRole="button"
          >
            <Text style={styles.focusFailBackBtnText}>Back to results</Text>
          </Pressable>
          <Pressable
            onPress={() => setFocusFailedBanner(null)}
            hitSlop={8}
            accessibilityLabel="Dismiss zone not found message"
            accessibilityRole="button"
          >
            <Feather name="x" size={16} color={colors.warning} />
          </Pressable>
        </View>
      ) : null}

      <Modal
        visible={exactBinDialog !== null}
        transparent
        animationType="fade"
        onRequestClose={handleDismissExactBinOffer}
      >
        <View style={styles.exactBinDialogOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleDismissExactBinOffer}
            accessibilityLabel="Dismiss exact bin prompt"
          />
          <View style={[styles.exactBinDialogCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {exactBinDialog?.kind === "offer" ? (
              <>
                <Text style={[styles.exactBinDialogTitle, { color: colors.foreground }]}>
                  View the exact bin?
                </Text>
                <Text style={[styles.exactBinDialogMessage, { color: colors.mutedForeground }]}>
                  {exactBinDialog.intent.itemLabel} is pinned on the map. Open Browse by Aisle at its exact location?
                </Text>
                <View style={styles.exactBinDialogActions}>
                  <Pressable
                    onPress={handleDismissExactBinOffer}
                    accessibilityRole="button"
                    accessibilityLabel="Keep map visible"
                    style={[styles.exactBinCancelButton, { borderColor: colors.border, backgroundColor: colors.muted }]}
                  >
                    <Text style={[styles.exactBinCancelText, { color: colors.foreground }]}>Stay on map</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleAcceptExactBinOffer}
                    accessibilityRole="button"
                    accessibilityLabel={exactBinDialog.intent.bins.length === 1 ? "View exact bin" : "Choose a bin"}
                    style={[styles.exactBinConfirmButton, { backgroundColor: colors.primary }]}
                  >
                    <Text style={[styles.exactBinConfirmText, { color: colors.primaryForeground }]}>
                      {exactBinDialog.intent.bins.length === 1 ? "View bin" : "Choose bin"}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : exactBinDialog?.kind === "choose" ? (
              <>
                <Text style={[styles.exactBinDialogTitle, { color: colors.foreground }]}>
                  Choose a bin
                </Text>
                <Text style={[styles.exactBinDialogMessage, { color: colors.mutedForeground }]}>
                  Select the location to show for {exactBinDialog.intent.itemLabel}.
                </Text>
                <ScrollView style={styles.exactBinChoices} keyboardShouldPersistTaps="handled">
                  {exactBinDialog.intent.bins.map((binCode) => (
                    <Pressable
                      key={binCode}
                      onPress={() => openExactBin(exactBinDialog.intent, binCode)}
                      accessibilityRole="button"
                      accessibilityLabel={`Show bin ${binCode}`}
                      style={[styles.exactBinChoice, { borderColor: colors.border }]}
                    >
                      <Text style={[styles.exactBinChoiceText, { color: colors.foreground }]}>
                        {binCode}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Pressable
                  onPress={() => setExactBinDialog(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel bin selection"
                  style={[styles.exactBinCancelButton, { borderColor: colors.border, backgroundColor: colors.muted }]}
                >
                  <Text style={[styles.exactBinCancelText, { color: colors.foreground }]}>Cancel</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      <View style={styles.mapWrapper}>
        <WarehouseMapView
          zones={zones}
          anchors={mapAnchors}
          onCalibrationStatus={handleCalibrationStatus}
          zoneAlignment={zoneAlignment}
          zonesLoading={zonesLoading}
          zonesError={zonesError}
          onZonesRetry={refetchZones}
          onZoneTap={handleZoneTap}
          onZoneLongPress={handleZoneLongPress}
          isAdmin={isAdmin}
          cycleMode={cycleMode}
          selectMode={selectMode}
          onSelectModeChange={setSelectMode}
          countedZoneIds={countedZoneIds}
          pinnedZoneIds={pinnedZoneIds.size > 0 ? pinnedZoneIds : undefined}
          variantZoneIds={variantZoneIds.size > 0 ? variantZoneIds : undefined}
          pinnedBinLabels={pinnedBinLabels.size > 0 ? pinnedBinLabels : undefined}
          pinnedSectionsMap={pinnedSections.size > 0 ? pinnedSections : undefined}
          variantSectionsMap={variantSections.size > 0 ? variantSections : undefined}
          focusAisleNum={focusAisleNum}
          focusSectionNum={focusSectionNum}
          onFocusConsumed={handleMapFocusConsumed}
          onFocusFailed={handleMapFocusFailed}
          selectedZoneId={selectedZone?.id}
          onPanStart={handleMapPanStart}
          onZoneEditorLaunchFailed={(url) => {
            showToast(`Could not open Zone Editor. Copy the URL: ${url}`, "error");
          }}
        />

        {selectedZone !== null && (
          <>
            <Pressable
              style={styles.menuDismissOverlay}
              onPress={handleZoneMenuDismiss}
              accessibilityLabel="Dismiss zone menu"
            />
            <ZoneActionMenu
              zone={selectedZone}
              onGoToSection={handleGoToSection}
              onDismiss={handleZoneMenuDismiss}
            />
          </>
        )}
      </View>

      <AisleSummarySheet
        zone={summaryZone}
        inventory={inventory}
        onClose={() => setSummaryZone(null)}
        onBrowse={handleBrowseFromSheet}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  mapWrapper: {
    flex: 1,
    position: "relative",
  },
  menuDismissOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  anchorActiveBadge: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  anchorActiveBadgeText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cycleCountWrapper: {
    position: "relative",
  },
  zoneEditorWrapper: {
    position: "relative",
  },
  zoneEditorTooltip: {
    position: "absolute",
    top: 35,
    right: 0,
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    zIndex: 100,
  },
  zoneEditorTooltipText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  iconBtn: {
    borderWidth: 1,
    borderRadius: 6,
    padding: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  pinBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  pinBannerLeft: {
    flex: 1,
    flexDirection: "column",
    gap: 1,
  },
  pinBannerLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  pinBannerBin: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  pinBannerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 0,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginRight: 4,
  },
  pinBannerClear: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  pinBannerClearText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  focusFailBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  alignmentStaleBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  anchorWarningDismiss: {
    minWidth: 32,
    minHeight: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  alignmentStaleBannerText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    lineHeight: 17,
  },
  focusFailBannerText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    lineHeight: 18,
  },
  focusFailBackBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    flexShrink: 0,
  },
  focusFailBackBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  exactBinDialogOverlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: "rgba(15, 23, 42, 0.48)",
  },
  exactBinDialogCard: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "80%",
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    gap: 12,
  },
  exactBinDialogTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  exactBinDialogMessage: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  exactBinDialogActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 4 },
  exactBinCancelButton: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  exactBinCancelText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  exactBinConfirmButton: {
    minHeight: 42,
    borderRadius: 9,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  exactBinConfirmText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  exactBinChoices: { maxHeight: 320 },
  exactBinChoice: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    justifyContent: "center",
    marginBottom: 8,
  },
  exactBinChoiceText: { fontSize: 14, fontFamily: "SpaceMono_400Regular" },
});
