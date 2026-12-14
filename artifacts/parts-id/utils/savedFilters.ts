import type { FilterValues } from "@/components/FilterPanel";

export interface SavedFilterPreset {
  id: string;
  name: string;
  filters: FilterValues;
  createdAt: number;
}

interface SavedFiltersDocument {
  version: 1;
  presets: Array<SavedFilterPreset>;
}

const STORAGE_KEY_PREFIX = "@partsid/saved-filters/v1/";
const MAX_SAVED_FILTERS = 50;
const MAX_NAME_LENGTH = 60;

const STRING_FILTER_KEYS: Array<keyof FilterValues> = [
  "keywords", "catalog", "vendor", "color", "size", "material", "textNumbers",
  "minLength", "maxLength", "minWidth", "maxWidth", "minHeight", "maxHeight",
  "minDiameter", "maxDiameter", "minWeight", "maxWeight",
  "category", "amperage", "colorChip", "manufacturer", "sizeChip", "rating",
  "wireType", "wireGauge", "conduitType", "conduitSize", "boxType",
  "boxGangCount", "mountingType", "environment", "voltage", "poleCount",
];

export function savedFiltersStorageKey(userId: string): string {
  if (!userId.trim()) throw new Error("A signed-in account is required to save filters.");
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId)}`;
}

function isFilterValues(value: unknown): value is FilterValues {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return STRING_FILTER_KEYS.every((key) => typeof candidate[key] === "string") &&
    typeof candidate.confidenceThreshold === "number" &&
    Number.isFinite(candidate.confidenceThreshold) &&
    candidate.confidenceThreshold >= 0 &&
    candidate.confidenceThreshold <= 100 &&
    typeof candidate.includeNullDimensions === "boolean";
}

function parsePreset(value: unknown): SavedFilterPreset | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.id !== "string" ||
    candidate.id.length === 0 ||
    typeof candidate.name !== "string" ||
    candidate.name.trim().length === 0 ||
    candidate.name.length > MAX_NAME_LENGTH ||
    typeof candidate.createdAt !== "number" ||
    !Number.isFinite(candidate.createdAt) ||
    !isFilterValues(candidate.filters)
  ) return null;

  return {
    id: candidate.id,
    name: candidate.name.trim(),
    filters: candidate.filters,
    createdAt: candidate.createdAt,
  };
}

export function parseSavedFilters(raw: string | null): Array<SavedFilterPreset> {
  if (raw === null) return [];
  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch {
    throw new Error("Saved filters could not be read because their stored data is invalid.");
  }
  if (
    typeof document !== "object" ||
    document === null ||
    Array.isArray(document) ||
    (document as Record<string, unknown>).version !== 1 ||
    !Array.isArray((document as Record<string, unknown>).presets)
  ) {
    throw new Error("Saved filters use an unsupported storage format.");
  }
  const presets = (document as SavedFiltersDocument).presets.map(parsePreset);
  if (presets.some((preset) => preset === null) || presets.length > MAX_SAVED_FILTERS) {
    throw new Error("Saved filters contain invalid entries.");
  }
  const parsed = presets as Array<SavedFilterPreset>;
  if (new Set(parsed.map((preset) => preset.id)).size !== parsed.length) {
    throw new Error("Saved filters contain duplicate entries.");
  }
  return parsed;
}

export function serializeSavedFilters(presets: Array<SavedFilterPreset>): string {
  if (presets.length > MAX_SAVED_FILTERS) {
    throw new Error(`You can save up to ${MAX_SAVED_FILTERS} filter sets.`);
  }
  return JSON.stringify({ version: 1, presets } satisfies SavedFiltersDocument);
}

export function createSavedFilterPreset(
  name: string,
  filters: FilterValues,
): SavedFilterPreset {
  const normalizedName = name.trim();
  if (!normalizedName || normalizedName.length > MAX_NAME_LENGTH) {
    throw new Error(`Enter a name between 1 and ${MAX_NAME_LENGTH} characters.`);
  }
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    name: normalizedName,
    filters: { ...filters },
    createdAt: Date.now(),
  };
}

