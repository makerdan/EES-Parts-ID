import type { InventoryItem } from "@workspace/api-client-react";
import { router } from "expo-router";
import { useCallback } from "react";

import { getSizeLabel } from "@/components/SizeVariantDropdown";
import type { PendingMapBinIntent, PinnedPart } from "@/contexts/AppContext";
import { parseBin } from "@/lib/aisleHierarchy";

type SetPinnedParts = (
  value: Array<PinnedPart> | ((prev: Array<PinnedPart>) => Array<PinnedPart>),
) => void;

type SetPendingMapFocus = (focus: {
  aisleNum: number;
  sectionNum: number;
  label: string;
} | null) => void;

interface UseMapPinHandlersOptions {
  setPinnedParts: SetPinnedParts;
  setPendingMapFocus: SetPendingMapFocus;
  setPendingMapBinIntent: (intent: PendingMapBinIntent | null) => void;
  showToast: (message: string) => void;
}

/**
 * Returns stable `handleShowOnMap` and `handleVariantsToggle` callbacks shared
 * across the Search and Photo ID tabs. Both handlers manipulate the global
 * pinned-parts and map-focus state; extracting them here ensures any future
 * bug fix is made in exactly one place.
 */
export function useMapPinHandlers({
  setPinnedParts,
  setPendingMapFocus,
  setPendingMapBinIntent,
  showToast,
}: UseMapPinHandlersOptions) {
  const handleShowOnMap = useCallback(
    (item: InventoryItem) => {
      setPendingMapBinIntent(null);
      const bins = item.binLocations ?? [];
      if (bins.length === 0) {
        showToast("No bin location assigned — add a bin to this item first.");
        return;
      }
      const sizeLabel = getSizeLabel(
        (item as unknown as { size?: string | null }).size,
        item.description,
      );
      const newPins: Array<PinnedPart> = [];
      let firstParsed: ReturnType<typeof parseBin> | null = null;
      for (const bin of bins) {
        const parsed = parseBin(bin);
        if (parsed) {
          if (!firstParsed) firstParsed = parsed;
          newPins.push({
            binCode: bin,
            label: item.catalog,
            aisleNum: parsed.aisle,
            partId: item.id,
            sizeLabel,
          });
        }
      }
      if (!firstParsed) {
        showToast(`No map zone found for "${bins[0]}" — bin format not recognised.`);
        return;
      }
      setPinnedParts(newPins);
      setPendingMapFocus({
        aisleNum: firstParsed.aisle,
        sectionNum: firstParsed.section,
        label: `Aisle ${String(firstParsed.aisle).padStart(2, "0")} · Section ${firstParsed.section}`,
      });
      setPendingMapBinIntent({
        itemId: item.id,
        itemLabel: item.catalog,
        bins: [...new Set(newPins.map((pin) => parseBin(pin.binCode)?.raw).filter(
          (bin): bin is string => bin !== undefined,
        ))],
        focusAisleNum: firstParsed.aisle,
        focusSectionNum: firstParsed.section,
      });
      router.navigate("/(tabs)/map");
    },
    [setPendingMapFocus, setPendingMapBinIntent, setPinnedParts, showToast],
  );

  /**
   * Called when the user switches size variants on a ResultCard that already
   * has a primary map pin.  Updates the sizeLabel on any existing primary pins
   * that belong to the base item so the map badge stays in sync.
   */
  const handleVariantSelect = useCallback(
    (baseItem: InventoryItem, selectedVariant: InventoryItem) => {
      const sizeLabel = getSizeLabel(
        (selectedVariant as unknown as { size?: string | null }).size,
        selectedVariant.description,
      );
      const variantPins: Array<PinnedPart> = [];
      for (const bin of selectedVariant.binLocations ?? []) {
        const parsed = parseBin(bin);
        if (!parsed) continue;
        variantPins.push({
          binCode: bin,
          label: selectedVariant.catalog,
          aisleNum: parsed.aisle,
          partId: baseItem.id,
          sizeLabel,
        });
      }

      // Keep the current pins if this variant has no usable location. Otherwise
      // replace only this result's primary pins; unrelated and expanded-variant
      // pins belong to other map selections and must remain untouched.
      if (variantPins.length === 0) return;
      setPinnedParts((prev) => [
        ...prev.filter((p) => p.partId !== baseItem.id || p.variant),
        ...variantPins,
      ]);
    },
    [setPinnedParts],
  );

  const handleVariantsToggle = useCallback(
    (item: InventoryItem, variantItems: Array<InventoryItem>, isOpen: boolean) => {
      if (!isOpen) {
        // Only remove variant pins that belong to THIS item via groupId.
        // Other expanded cards' variant pins remain on the map, allowing
        // multiple cards to be expanded simultaneously without interfering.
        setPinnedParts((prev) => prev.filter((p) => !(p.variant && p.groupId === item.id)));
        return;
      }
      const variantPins: Array<PinnedPart> = [];
      for (const v of variantItems) {
        for (const bin of v.binLocations ?? []) {
          const parsed = parseBin(bin);
          if (parsed && v.id !== item.id) {
            variantPins.push({
              binCode: bin,
              label: v.catalog,
              aisleNum: parsed.aisle,
              variant: true,
              groupId: item.id,
            });
          }
        }
      }
      // Clear any existing pins for THIS item before adding fresh ones
      setPinnedParts((prev) => [
        ...prev.filter((p) => !(p.variant && p.groupId === item.id)),
        ...variantPins,
      ]);
    },
    [setPinnedParts],
  );

  return { handleShowOnMap, handleVariantsToggle, handleVariantSelect };
}
