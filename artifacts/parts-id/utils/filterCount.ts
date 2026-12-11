import type { FilterValues } from "@/components/FilterPanel";

const TEXT_FIELD_KEYS = ["catalog", "vendor", "color", "size", "material", "textNumbers"] as const;
const CHIP_FILTER_KEYS = [
  "category",
  "amperage",
  "colorChip",
  "manufacturer",
  "sizeChip",
  "rating",
  "wireType",
  "wireGauge",
  "conduitType",
  "conduitSize",
  "boxType",
  "boxGangCount",
  "mountingType",
  "environment",
  "voltage",
  "poleCount",
] as const;

const DIMENSION_BOUND_KEYS = [
  "minLength",
  "maxLength",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "minDiameter",
  "maxDiameter",
  "minWeight",
  "maxWeight",
] as const;

function hasAdvancedFilterChanges(
  values: FilterValues,
  defaultConfidenceThreshold = 50,
): boolean {
  return TEXT_FIELD_KEYS.some(key => values[key] !== "") ||
    DIMENSION_BOUND_KEYS.some(key => values[key] !== "") ||
    CHIP_FILTER_KEYS.some(key => values[key] !== "") ||
    values.includeNullDimensions !== true ||
    values.confidenceThreshold !== defaultConfidenceThreshold;
}

export function getActiveTextFilterCount(values: FilterValues): number {
  const activeTextFieldCount = TEXT_FIELD_KEYS.filter(key => values[key].trim() !== "").length +
    (values.minLength.trim() !== "" || values.maxLength.trim() !== "" ? 1 : 0) +
    (values.minWidth.trim() !== "" || values.maxWidth.trim() !== "" ? 1 : 0) +
    (values.minHeight.trim() !== "" || values.maxHeight.trim() !== "" ? 1 : 0) +
    (values.minDiameter.trim() !== "" || values.maxDiameter.trim() !== "" ? 1 : 0);
  return activeTextFieldCount;
}

export function getActiveFilterCount(values: FilterValues): number {
  return getActiveTextFilterCount(values) +
    CHIP_FILTER_KEYS.filter(key => values[key] !== "").length;
}

export function hasActiveAdvancedFilters(
  values: FilterValues,
  defaultConfidenceThreshold = 50,
): boolean {
  return hasAdvancedFilterChanges(values, defaultConfidenceThreshold);
}
