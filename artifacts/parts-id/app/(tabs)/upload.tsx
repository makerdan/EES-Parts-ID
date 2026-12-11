import { useAuth } from "@clerk/expo";
import { Feather } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { InventoryItem } from "@workspace/api-client-react";
import { applyAdminUpload, previewAdminUpload, useListInventory } from "@workspace/api-client-react";
import * as DocumentPicker from "expo-document-picker";
import { File as FsFile, Paths as FsPaths } from "expo-file-system";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  FlatList,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import type { SheetData } from "read-excel-file/universal";
import { readSheet } from "read-excel-file/universal";
import { z } from "zod";

import { AddPartForm } from "@/components/AddPartForm";
import { type AdminWorkflow, AdminWorkflowTabs } from "@/components/AdminWorkflowTabs";
import { BarcodeAddPart } from "@/components/BarcodeAddPart";
import { BinEditor } from "@/components/BinEditor";
import { BulkShelfAssign } from "@/components/BulkShelfAssign";
import { CatalogPdfUpload } from "@/components/CatalogPdfUpload";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { KeyboardDoneInput } from "@/components/KeyboardDoneInput";
import type { PartDimensions } from "@/components/MeasurePartScreen";
import { MeasurePartScreen } from "@/components/MeasurePartScreen";
import { ReferenceModal } from "@/components/ReferenceModal";
import { ShelfCatalogEntry } from "@/components/ShelfCatalogEntry";
import { UserAdminButtonRow } from "@/components/UserAdminButtonRow";
import { WebTableViewport } from "@/components/WebTableViewport";
import { useApiHealth } from "@/contexts/ApiHealthContext";
import { useApp } from "@/contexts/AppContext";
import type { RestartState } from "@/hooks/useApiStatus";
import { useColors } from "@/hooks/useColors";
import { useCommittedCallback } from "@/hooks/useCommittedCallback";
import { secondaryBtnBase } from "@/styles/shared";
import {
  deleteAdminUser,
  fetchAdminUsers,
  type FetchAdminUsersResult,
  handleUserAction as runUserAction,
} from "@/utils/adminUserActions";
import { API_BASE } from "@/utils/apiBase";
import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithAuth } from "@/utils/appAuth";
import {
  activeReplacementCount,
  type BinDiffRow,
  type ParsedRow,
  preservedBinCount,
  type SelectiveUpdateField,
  serializeToCsv,
  toggleSkipAll,
  toggleSkipRow,
} from "@/utils/binSkipLogic";
import {
  applyDiscardAll,
  type ExpandDescResult,
  runSaveAll,
} from "@/utils/expandDescHandlers";
import { serializeInventoryToCsv } from "@/utils/exportCsv";
import { fetchInventoryForExport } from "@/utils/fetchInventoryForExport";
import {
  clearImportDraft,
  loadImportDraft,
  saveImportDraft,
} from "@/utils/importDraftStorage";
import {
  BARCODE_ALIASES,
  BIN_ALIASES,
  CATALOG_ALIASES,
  DESC_ALIASES,
  findSpreadsheetColumn,
  normalizeSpreadsheetRows,
  OP_ALIASES,
  OQ_ALIASES,
  parseBinCell,
  parseOds,
  PRIMARY_BIN_ALIASES,
  SECONDARY_BIN_ALIASES,
  VENDOR_ALIASES,
} from "@/utils/importSpreadsheet";
import { searchRefreshEvent } from "@/utils/searchResetEvent";
import { reportStorageError } from "@/utils/storageErrorReporter";
import { useTrackScreen } from "@/utils/useTrackScreen";

const EXPAND_DESC_DRAFT_KEY = "@expandDesc:draft";
type ExpandDescDraft = {
  results: Array<ExpandDescResult>;
  streamDone: boolean;
  model: string | null;
  remaining: number | null;
  savedAt: number;
};

type AdminSection = "import" | "enrichment" | "warehouse" | "people";

function getRestartNotice(state: RestartState): { title: string; message: string } | null {
  switch (state) {
    case "recovered":
      return {
        title: "API server recovered",
        message: "The API server is back online and the latest health check confirmed it.",
      };
    case "authorization":
      return {
        title: "Restart was not allowed",
        message: "Current approved-admin access is required. Check your session before trying again.",
      };
    case "rejected":
      return {
        title: "Restart was not accepted",
        message: "The API server did not accept the request, so no restart was confirmed.",
      };
    case "timeout":
      return {
        title: "Restart request timed out",
        message: "The server did not respond in time. It was not treated as restarted.",
      };
    case "server_failure":
      return {
        title: "Restart request failed",
        message: "The API server could not process the request. Check its status before trying again.",
      };
    case "recovery_failed":
      return {
        title: "API server did not recover",
        message: "The restart was accepted, but the server did not come back online before the recovery window ended.",
      };
    case "cancelled":
      return {
        title: "Restart monitoring stopped",
        message: "Recovery was not confirmed after the screen or app was interrupted. Check the API status before trying again.",
      };
    default:
      return null;
  }
}

function getApiFailure(error: unknown, fallback: string): { status?: number; message: string } {
  if (!error || typeof error !== "object") return { message: fallback };
  const value = error as { status?: unknown; data?: unknown; message?: unknown };
  const body = value.data && typeof value.data === "object"
    ? value.data as { error?: unknown }
    : null;
  return {
    ...(typeof value.status === "number" ? { status: value.status } : {}),
    message: typeof body?.error === "string"
      ? body.error
      : typeof value.message === "string" ? value.message : fallback,
  };
}
type AiStatusPayload = {
  provider: "poe" | "openai";
  registry: {
    source: "configured_registry";
    version: string;
    models: Array<{
      id: string;
      name: string;
      modalities: Array<string>;
      capabilities: { text: boolean | null; vision: boolean | null; structuredOutput: boolean | null };
    }>;
  };
  bots: Record<string, string>;
  verification: {
    models: Record<string, { status: string; verifiedAt: string | null }>;
    lastOperation: {
      startedAt: string;
      finishedAt: string;
      requested: number;
      attempted: number;
      completed: number;
      budgetLimited: boolean;
    } | null;
  };
  routes: Array<{ feature: string; primary: string; fallbacks: Array<string>; effective: Array<string> }>;
  reference: { provider: string; readOnly: boolean; note: string };
};

function isAiStatusPayload(value: unknown): value is AiStatusPayload {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<AiStatusPayload>;
  const registry = data.registry;
  const modelsValid =
    !!registry &&
    typeof registry === "object" &&
    registry.source === "configured_registry" &&
    typeof registry.version === "string" &&
    Array.isArray(registry.models) &&
    registry.models.every((model) =>
      !!model &&
      typeof model === "object" &&
      typeof model.id === "string" &&
      typeof model.name === "string" &&
      Array.isArray(model.modalities) &&
      !!model.capabilities &&
      typeof model.capabilities === "object" &&
      ["text", "vision", "structuredOutput"].every((key) => {
        const capability = model.capabilities[key as keyof typeof model.capabilities];
        return typeof capability === "boolean" || capability === null;
      }),
    );
  return (
    (data.provider === "poe" || data.provider === "openai") &&
    modelsValid &&
    !!data.bots &&
    typeof data.bots === "object" &&
    !!data.verification &&
    typeof data.verification === "object" &&
    Array.isArray(data.routes) &&
    !!data.reference &&
    typeof data.reference === "object"
  );
}

function getAiMutationError(data: unknown, status: number, fallback: string): string {
  if (data && typeof data === "object") {
    const error = (data as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return status ? `${fallback} (HTTP ${status})` : fallback;
}

const SQL_EXAMPLES: Array<{ label: string; group: string; sql: string }> = [
  {
    group: "Browse",
    label: "All parts (paginated)",
    sql: "SELECT id, vendor, catalog, description\nFROM inventory\nORDER BY vendor, catalog\nLIMIT 50",
  },
  {
    group: "Browse",
    label: "Part count by vendor",
    sql: "SELECT vendor, COUNT(*) AS parts\nFROM inventory\nGROUP BY vendor\nORDER BY parts DESC",
  },
  {
    group: "Search & Filter",
    label: "Search description",
    sql: "SELECT id, vendor, catalog, description\nFROM inventory\nWHERE description ILIKE '%contactor%'\nLIMIT 50",
  },
  {
    group: "Search & Filter",
    label: "Parts in a bin",
    sql: "SELECT id, vendor, catalog, description, bin_locations\nFROM inventory\nWHERE bin_locations && ARRAY['A01']\nLIMIT 50",
  },
  {
    group: "Search & Filter",
    label: "Parts missing a bin",
    sql: "SELECT id, vendor, catalog, description\nFROM inventory\nWHERE array_length(bin_locations, 1) = 0\n   OR bin_locations IS NULL\nLIMIT 50",
  },
  {
    group: "Enrichment",
    label: "Enrichment summary",
    sql: "SELECT\n  COUNT(*) AS total,\n  COUNT(enriched_at) AS enriched,\n  COUNT(*) FILTER (WHERE enriched_at IS NULL) AS pending\nFROM inventory",
  },
  {
    group: "Enrichment",
    label: "Parts not yet enriched",
    sql: "SELECT id, vendor, catalog, description\nFROM inventory\nWHERE enriched_at IS NULL\nLIMIT 50",
  },
  {
    group: "Dimensions",
    label: "Parts with measured dimensions",
    sql: "SELECT vendor, catalog,\n  (dimensions->>'length')::numeric AS length_mm,\n  (dimensions->>'width')::numeric AS width_mm,\n  (dimensions->>'height')::numeric AS height_mm,\n  (dimensions->>'diameter')::numeric AS diameter_mm\nFROM inventory\nWHERE dimensions IS NOT NULL\nLIMIT 50",
  },
  {
    group: "Warehouse",
    label: "All map zones",
    sql: "SELECT aisle_id, section_num, is_inventory\nFROM warehouse_zone\nORDER BY aisle_id, section_num",
  },
];

type BinDiffSummary = {
  willReplaceBins: number;
  willAddBins: number;
  willPreserveBins: number;
  noChange: number;
  rows: Array<BinDiffRow>;
  willReplaceBarcodes: number;
  willAddBarcodes: number;
  willPreserveBarcodes: number;
  willBarcodeConflicts: number;
};

type ImportMode = "full" | "selective";
const SELECTIVE_UPDATE_OPTIONS: Array<{ value: SelectiveUpdateField; label: string }> = [
  { value: "opoq", label: "OP/OQ" },
  { value: "binLocations", label: "Bin Locations" },
  { value: "description", label: "Description" },
  { value: "barcodes", label: "Barcodes" },
];
type ImportFileType = "csv" | "xlsx" | "ods";
type SelectedImportFile = {
  name: string;
  type: ImportFileType;
  rowCount: number;
  status: "parsing" | "ready" | "failed";
};
type EnrichProgress = {
  progress: number;
  total: number;
  batchSize?: number;
  etaSeconds?: number | null;
  done?: boolean;
  error?: string;
  item?: { id: number; keywords: Array<string> };
};

type BulkJobStatus = {
  status: "idle" | "running" | "stopping" | "completed" | "cancelled" | "failed";
  running: boolean;
  stopRequested: boolean;
  force: boolean;
  startedAt: string | null;
  processed: number;
  errors: number;
  total: number | null;
  finishedAt: string | null;
  lastError: string | null;
  model: string | null;
};

type DescriptionExpansionJobStatus = {
  status: "idle" | "running" | "stopping" | "completed" | "cancelled" | "failed";
  running: boolean;
  stopRequested: boolean;
  cursor: number;
  model: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  total: number | null;
  processed: number;
  saved: number;
  discarded: number;
  errors: number;
  remaining: number | null;
  lastError: string | null;
};

type MeasureJobStatus = {
  running: boolean;
  startedAt: string | null;
  processed: number;
  updated: number;
  total: number | null;
  finishedAt: string | null;
  lastError: string | null;
};

type ManualInventoryBackupStatus = {
  status: "running" | "completed" | "failed";
  persistence: "saved" | "unavailable";
  startedAt: string;
  finishedAt: string | null;
  rowCount: number | null;
  snapshotId: string | null;
  error: string | null;
  warning: string | null;
};

type ManualInventoryBackupHistoryEntry = {
  id: number;
  adminClerkUserId: string;
  snapshotId: string;
  rowCount: number | null;
  outcome: "completed" | "failed";
  createdAt: string;
};

type EnrichSummary = {
  total: number;
  enriched: number;
  unenriched: number;
};

const EnrichSummarySchema = z.object({ total: z.number(), enriched: z.number(), unenriched: z.number() });
const BulkJobStatusSchema = z.object({
  status: z.enum(["idle", "running", "stopping", "completed", "cancelled", "failed"]).default("idle"),
  running: z.boolean(),
  stopRequested: z.boolean(),
  force: z.boolean(),
  startedAt: z.string().nullable(),
  processed: z.number(),
  errors: z.number(),
  total: z.number().nullable(),
  finishedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  model: z.string().nullable(),
});
const MeasureJobStatusSchema = z.object({
  running: z.boolean(),
  startedAt: z.string().nullable(),
  processed: z.number(),
  updated: z.number(),
  total: z.number().nullable(),
  finishedAt: z.string().nullable(),
  lastError: z.string().nullable(),
});
const ManualInventoryBackupStatusSchema = z.object({
  status: z.enum(["running", "completed", "failed"]),
  persistence: z.enum(["saved", "unavailable"]),
  startedAt: z.string().min(1),
  finishedAt: z.string().nullable(),
  rowCount: z.number().int().nonnegative().nullable(),
  snapshotId: z.string().nullable(),
  error: z.string().nullable(),
  warning: z.string().nullable(),
});
const ManualInventoryBackupHistoryPageSchema = z.object({
  rows: z.array(z.object({
    id: z.number().int().positive(),
    adminClerkUserId: z.string().min(1),
    snapshotId: z.string().min(1),
    rowCount: z.number().int().nonnegative().nullable(),
    outcome: z.enum(["completed", "failed"]),
    createdAt: z.string().min(1),
  })),
  nextCursor: z.number().int().positive().nullable(),
});
const SseExpandDescDataSchema = z.object({
  status: z.string().optional(),
  done: z.boolean().optional(),
  processed: z.number().optional(),
  total: z.number().optional(),
  remaining: z.number().optional(),
  id: z.number().optional(),
  partNumber: z.string().optional(),
  originalDescription: z.string().optional(),
  expandedDescription: z.string().nullable().optional(),
  error: z.string().optional(),
  progress: z.number().optional(),
  model: z.string().optional(),
  confidence: z.number().nullable().optional(),
  autoSaved: z.boolean().optional(),
});
const BinDiffSummarySchema = z.object({
  willReplaceBins: z.number(),
  willAddBins: z.number(),
  willPreserveBins: z.number(),
  noChange: z.number(),
  rows: z.array(z.unknown()),
  willReplaceBarcodes: z.number(),
  willAddBarcodes: z.number(),
  willPreserveBarcodes: z.number(),
  willBarcodeConflicts: z.number(),
});
const BulkJobWrapperSchema = z.object({ job: BulkJobStatusSchema });
const DescriptionExpansionJobStatusSchema = z.object({
  status: z.enum(["idle", "running", "stopping", "completed", "cancelled", "failed"]),
  running: z.boolean(),
  stopRequested: z.boolean(),
  cursor: z.number(),
  model: z.string().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  total: z.number().nullable(),
  processed: z.number(),
  saved: z.number(),
  discarded: z.number(),
  errors: z.number(),
  remaining: z.number().nullable(),
  lastError: z.string().nullable(),
});
const DescriptionExpansionJobWrapperSchema = z.object({ job: DescriptionExpansionJobStatusSchema });
const MeasureJobWrapperSchema = z.object({ job: MeasureJobStatusSchema });
const ApiErrorSchema = z.object({ error: z.string().optional(), code: z.string().optional() });
const UploadResultSchema = z.object({
  inserted: z.number(),
  updated: z.number(),
  total: z.number(),
  unknownSkipped: z.number().optional(),
});
const QueryResultSchema = z.object({
  columns: z.array(z.string().min(1)),
  rows: z.array(z.record(z.string(), z.unknown())),
  rowCount: z.number().int().nonnegative(),
  truncated: z.boolean().optional(),
  strippedColumns: z.array(z.string()).optional(),
}).refine(
  data =>
    new Set(data.columns).size === data.columns.length &&
    data.rowCount === data.rows.length &&
    (data.rows.length === 0 || data.columns.length > 0),
  { message: "Query result columns and rows are inconsistent" },
);

const QueryErrorResponseSchema = z.object({ error: z.string().min(1) });
function parseCSV(rawText: string): Array<ParsedRow> {
  // Strip UTF-8 BOM (\uFEFF) if present so Excel-exported files parse correctly.
  const text = rawText.startsWith("\uFEFF") ? rawText.slice(1) : rawText;
  const records: Array<Array<string>> = [];
  let fields: Array<string> = [];
  let current = "";
  let inQuotes = false;
  let afterQuote = false;
  let recordHasInput = false;
  let lineNumber = 1;
  let quoteStartLine = 1;

  const pushField = () => {
    fields.push(current.trim());
    current = "";
    afterQuote = false;
  };
  const pushRecord = () => {
    pushField();
    if (recordHasInput || fields.length > 1) records.push(fields);
    fields = [];
    recordHasInput = false;
  };
  const advanceLineBreak = (index: number, appendToField: boolean): number => {
    const isCrLf = text[index] === "\r" && text[index + 1] === "\n";
    if (appendToField) current += isCrLf ? "\r\n" : text[index]!;
    lineNumber++;
    return isCrLf ? index + 1 : index;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else if (ch === "\r" || ch === "\n") {
        i = advanceLineBreak(i, true);
      } else {
        current += ch;
      }
      continue;
    }

    if (afterQuote) {
      if (ch === ",") {
        pushField();
        recordHasInput = true;
      } else if (ch === "\r" || ch === "\n") {
        pushRecord();
        i = advanceLineBreak(i, false);
      } else if (ch !== " " && ch !== "\t") {
        throw new Error(
          `Malformed CSV on line ${lineNumber}: unexpected text after a closing quote. Put a comma or line break after the closing quote.`,
        );
      }
      continue;
    }

    if (ch === ",") {
      pushField();
      recordHasInput = true;
    } else if (ch === "\r" || ch === "\n") {
      pushRecord();
      i = advanceLineBreak(i, false);
    } else if (ch === '"') {
      if (current.trim().length > 0) {
        throw new Error(
          `Malformed CSV on line ${lineNumber}: unexpected quote inside an unquoted field. Wrap the whole field in double quotes and write embedded quotes as "".`,
        );
      }
      current = "";
      inQuotes = true;
      recordHasInput = true;
      quoteStartLine = lineNumber;
    } else {
      current += ch;
      if (!/\s/.test(ch)) recordHasInput = true;
    }
  }

  if (inQuotes) {
    throw new Error(
      `Malformed CSV: quoted field opened on line ${quoteStartLine} is not closed. Add a closing double quote.`,
    );
  }
  if (recordHasInput || fields.length > 0 || current.length > 0) pushRecord();
  if (records.length < 2) return [];

  const headers = records[0]!.map(h => h.trim().toLowerCase().replace(/['"]/g, ""));
  const vendorCol = findSpreadsheetColumn(headers, VENDOR_ALIASES);
  const catalogCol = findSpreadsheetColumn(headers, CATALOG_ALIASES);
  const descCol = findSpreadsheetColumn(headers, DESC_ALIASES);
  const binCol = findSpreadsheetColumn(headers, BIN_ALIASES);
  const primaryBinCol = findSpreadsheetColumn(headers, PRIMARY_BIN_ALIASES);
  const secondaryBinCol = findSpreadsheetColumn(headers, SECONDARY_BIN_ALIASES);
  const barcodeCol = findSpreadsheetColumn(headers, BARCODE_ALIASES);
  const opCol = findSpreadsheetColumn(headers, OP_ALIASES);
  const oqCol = findSpreadsheetColumn(headers, OQ_ALIASES);
  const parseInteger = (value: string, label: string, rowNumber: number) => {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed))) {
      throw new Error(`${label} must be a non-negative whole number (row ${rowNumber})`);
    }
    return Number(trimmed);
  };

  const rows: Array<ParsedRow> = [];
  for (let i = 1; i < records.length; i++) {
    const cells = records[i]!;
    const vendor = vendorCol >= 0 ? cells[vendorCol]?.trim() ?? "" : "";
    const catalog = catalogCol >= 0 ? cells[catalogCol]?.trim() ?? "" : "";
    if (!vendor && !catalog) continue;
    const primaryBin = primaryBinCol >= 0 ? cells[primaryBinCol]?.trim() ?? "" : "";
    const secondaryBin = secondaryBinCol >= 0 ? cells[secondaryBinCol]?.trim() ?? "" : "";
    const opValue = opCol >= 0 ? cells[opCol]?.trim() ?? "" : "";
    const oqValue = oqCol >= 0 ? cells[oqCol]?.trim() ?? "" : "";
    rows.push({
      vendor: vendor || "UNKNOWN",
      catalog: catalog || "UNKNOWN",
      description: descCol >= 0 ? cells[descCol]?.trim() ?? "" : "",
      binLocations: [...new Set([
        ...(binCol >= 0 ? parseBinCell(cells[binCol] ?? "") : []),
        ...parseBinCell(primaryBin),
        ...parseBinCell(secondaryBin),
      ])],
      barcodes: barcodeCol >= 0 ? (cells[barcodeCol] ?? "").trim().split(/[,;|]/).map(b => b.trim()).filter(b => b.length > 0) : [],
      descriptionProvided: descCol >= 0,
      binLocationsProvided: binCol >= 0 || primaryBinCol >= 0 || secondaryBinCol >= 0,
      primaryBinProvided: primaryBinCol >= 0,
      secondaryBinProvided: secondaryBinCol >= 0,
      barcodesProvided: barcodeCol >= 0,
      ...(opCol >= 0 ? { op: parseInteger(opValue, "OP", i + 1), opProvided: true, opValueProvided: Boolean(opValue) } : {}),
      ...(oqCol >= 0 ? { oq: parseInteger(oqValue, "OQ", i + 1), oqProvided: true, oqValueProvided: Boolean(oqValue) } : {}),
    });
  }
  return rows;
}

// ── Parse .xlsx/.xlsm via read-excel-file ─────────────────────────────────
async function parseXlsx(uri: string): Promise<Array<ParsedRow>> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error(`Failed to read file: ${response.status}`);
  const arrayBuffer = await response.arrayBuffer();

  // Try sheets 1-5, pick the one with the best Vendor/Catalog header match
  let bestRows: SheetData | null = null;
  let bestScore = -1;
  for (let sheetNum = 1; sheetNum <= 5; sheetNum++) {
    try {
      const rows = await readSheet(arrayBuffer, sheetNum);
      if (!rows || rows.length === 0) break;
      const hdrs = rows[0]!.map(h => String(h ?? "").trim().toLowerCase());
      let score = 0;
      if (VENDOR_ALIASES.some(a => hdrs.includes(a))) score += 2;
      if (CATALOG_ALIASES.some(a => hdrs.includes(a))) score += 2;
      if (score > bestScore) { bestScore = score; bestRows = rows; }
      if (bestScore >= 4) break;
    } catch {
      break;
    }
  }

  if (!bestRows || bestRows.length < 2) return [];
  return normalizeSpreadsheetRows(bestRows);
}

function normalizeImportIdentity(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

function getImportFileType(name: string): ImportFileType {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return ext === "ods" ? "ods" : ext === "xlsx" || ext === "xlsm" ? "xlsx" : "csv";
}

function mergeRowsInto(merged: Map<string, ParsedRow>, rows: Array<ParsedRow>): void {
  for (const row of rows) {
    const key = `${normalizeImportIdentity(row.vendor)}\u0000${normalizeImportIdentity(row.catalog)}`;
    merged.set(key, row);
  }
}

// ── Inventory row component ───────────────────────────────────────────────
function InventoryRow({
  item,
  colors,
  onEditBins,
}: {
  item: InventoryItem;
  colors: ReturnType<typeof useColors>;
  onEditBins?: (item: InventoryItem) => void;
}) {
  const isEnriched = !!item.enrichedAt;
  const hasBins = !!item.binLocations && item.binLocations.length > 0;
  return (
    <Pressable
      onPress={onEditBins ? () => onEditBins(item) : undefined}
      style={[rowStyles.row, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={rowStyles.left}>
        <Text style={[rowStyles.catalog, { color: colors.foreground }]}>{item.catalog}</Text>
        <Text style={[rowStyles.vendor, { color: colors.mutedForeground }]}>{item.vendor}</Text>
        {item.description ? (
          <Text style={[rowStyles.desc, { color: colors.mutedForeground }]} numberOfLines={1}>
            {item.description}
          </Text>
        ) : null}
      </View>
      <View style={rowStyles.right}>
        {hasBins ? (
          <Text style={[rowStyles.bin, { color: colors.primary }]}>
            {item.binLocations.join(", ")}
          </Text>
        ) : onEditBins ? (
          <Text style={[rowStyles.bin, { color: colors.mutedForeground, fontStyle: "italic" }]}>
            + add bin
          </Text>
        ) : null}
        <View style={[rowStyles.enrichBadge, { backgroundColor: isEnriched ? colors.success + "22" : colors.muted }]}>
          <Text style={[rowStyles.enrichText, { color: isEnriched ? colors.success : colors.mutedForeground }]}>
            {isEnriched ? "✓ AI" : "—"}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const rowStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 8,
  },
  left: { flex: 1 },
  right: { alignItems: "flex-end", gap: 4 },
  catalog: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  vendor: { fontSize: 11, fontFamily: "Inter_500Medium", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 2 },
  desc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  bin: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  enrichBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 4 },
  enrichText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
});

// ── Admin gate component ──────────────────────────────────────────────────
// Admin authority is role-based (Clerk). Non-admins simply see a restricted
// notice — there is no password to enter.
function AdminRestricted({ colors }: { colors: ReturnType<typeof useColors> }) {
  return (
    <ScrollView
      style={[gateStyles.scroll, { backgroundColor: colors.background }]}
      contentContainerStyle={gateStyles.container}
      showsVerticalScrollIndicator={false}
    >
      <View style={[gateStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[gateStyles.icon]}>🔒</Text>
        <Text style={[gateStyles.title, { color: colors.foreground }]}>Admin Access Required</Text>
        <Text style={[gateStyles.hint, { color: colors.mutedForeground }]}>
          Inventory tools are restricted to administrators. Ask an existing admin to grant your
          account admin access, then reopen this tab.
        </Text>
      </View>
    </ScrollView>
  );
}

const gateStyles = StyleSheet.create({
  scroll: { flex: 1 },
  container: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24, paddingBottom: 96 },
  card: { width: "100%", maxWidth: 380, borderRadius: 16, padding: 28, borderWidth: 1, alignItems: "center", gap: 14 },
  icon: { fontSize: 40 },
  title: { fontSize: 20, fontFamily: "Inter_700Bold", textAlign: "center" },
  hint: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
});

// ── ExpandDescResultCard ───────────────────────────────────────────────────
// Defined outside UploadScreen (which has "use no memo") so React.memo works.
// Typing in the text box only re-renders this card; the parent screen is
// not re-rendered on each keystroke, preventing ScrollView scroll-to-top
// and TextInput focus loss. Keep edits in the parent as they are typed so a
// workflow switch cannot lose the focused field before its blur event.
const ExpandDescResultCard = React.memo(function ExpandDescResultCard({
  result,
  onSave,
  onDiscard,
  onTextBlur,
  onRetry,
}: {
  result: ExpandDescResult;
  onSave: (id: number, text: string) => void;
  onDiscard: (id: number) => void;
  onTextBlur: (id: number, text: string) => void;
  onRetry: (id: number) => void;
}) {
  const colors = useColors();
  const [localText, setLocalText] = useState(result.editedText);
  const isAiError = result.savedStatus === "discarded" && !!result.error;
  const isFinalised = (result.savedStatus === "saved" || result.savedStatus === "discarded") && !isAiError;
  const cardBg =
    result.savedStatus === "saved"
      ? colors.success + "11"
      : isAiError || result.savedStatus === "error"
        ? colors.destructive + "0d"
        : result.savedStatus === "discarded"
          ? colors.muted
          : colors.background;
  const cardBorder =
    result.savedStatus === "saved"
      ? colors.success + "44"
      : isAiError || result.savedStatus === "error"
        ? colors.destructive + "55"
        : result.savedStatus === "discarded"
          ? colors.border
          : colors.primary + "33";
  return (
    <View style={{ borderRadius: 12, padding: 16, borderWidth: 1, gap: 12, marginBottom: 0, marginTop: 10, backgroundColor: cardBg, borderColor: cardBorder }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground }}>
          {result.partNumber}
        </Text>
        {result.confidence != null && (
          <View style={{
            borderRadius: 4,
            paddingHorizontal: 6,
            paddingVertical: 2,
            backgroundColor: result.confidence > 70 ? colors.success + "22" : "#f59e0b22",
          }}>
            <Text style={{
              fontSize: 10,
              fontFamily: "Inter_600SemiBold",
              color: result.confidence > 70 ? colors.success : "#d97706",
            }}>
              {result.confidence} % confidence
            </Text>
          </View>
        )}
      </View>
      <Text style={{ fontSize: 12, color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}>
        Original: {result.originalDescription}
      </Text>
      {result.error && !isAiError ? null : result.error ? (
        <Text style={{ fontSize: 12, color: colors.destructive, fontFamily: "Inter_400Regular" }}>
          ⚠ AI error — skipped
        </Text>
      ) : (
        <TextInput
          value={localText}
          onChangeText={text => {
            setLocalText(text);
            onTextBlur(result.id, text);
          }}
          onBlur={() => onTextBlur(result.id, localText)}
          multiline
          numberOfLines={2}
          maxLength={1000}
          editable={!isFinalised}
          style={{
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 8,
            fontSize: 13,
            fontFamily: "Inter_400Regular",
            minHeight: 60,
            textAlignVertical: "top",
            backgroundColor: isFinalised ? colors.muted : colors.background,
            borderColor: colors.border,
            color: result.savedStatus === "discarded" ? colors.mutedForeground : colors.foreground,
          }}
        />
      )}
      {isAiError ? (
        <Pressable
          onPress={() => onRetry(result.id)}
          disabled={result.savedStatus === "retrying"}
          style={{
            borderRadius: 8,
            paddingVertical: 8,
            alignItems: "center",
            backgroundColor: result.savedStatus === "retrying" ? colors.muted : colors.primary,
          }}
        >
          {result.savedStatus === "retrying" ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Text style={{ color: colors.primaryForeground, fontSize: 13, fontFamily: "Inter_700Bold" }}>Retry</Text>
          )}
        </Pressable>
      ) : !isFinalised ? (
        <View style={{ gap: 6 }}>
          {result.savedStatus === "error" ? (
            <Text style={{ fontSize: 12, fontFamily: "Inter_500Medium", color: colors.destructive }}>
              ⚠ Save failed — tap to retry
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              onPress={() => onSave(result.id, localText)}
              disabled={result.savedStatus === "saving" || !localText.trim()}
              style={{
                flex: 1,
                borderRadius: 8,
                paddingVertical: 8,
                alignItems: "center",
                backgroundColor: (result.savedStatus === "saving" || !localText.trim()) ? colors.muted : colors.primary,
              }}
            >
              {result.savedStatus === "saving" ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Text style={{ color: colors.primaryForeground, fontSize: 13, fontFamily: "Inter_700Bold" }}>
                  {result.savedStatus === "error" ? "Retry" : "Save"}
                </Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => onDiscard(result.id)}
              style={{ flex: 1, borderRadius: 8, paddingVertical: 8, alignItems: "center", backgroundColor: colors.muted }}
            >
              <Text style={{ color: colors.mutedForeground, fontSize: 13, fontFamily: "Inter_700Bold" }}>Discard</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={{ fontSize: 12, fontFamily: "Inter_600SemiBold", color: result.savedStatus === "saved" ? colors.success : colors.mutedForeground }}>
          {result.savedStatus === "saved"
            ? result.autoSaved && result.confidence != null
              ? `✓ Auto-saved (${result.confidence} %)`
              : "✓ Saved"
            : "— Discarded"}
        </Text>
      )}
    </View>
  );
});

// ── Main screen ───────────────────────────────────────────────────────────
export default function UploadScreen() {
  "use no memo";
  const isMountedRef = useRef(true);
  useTrackScreen("Upload");
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isLandscape = screenWidth > screenHeight;
  // Keep controls clear of the tab bar without wasting scarce short-landscape
  // vertical space.
  const bottomClearance = isLandscape ? 84 : 100;
  const isNarrow = screenWidth <= 320;
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const { adminAction } = useLocalSearchParams<{ adminAction?: string }>();
  const { userId: currentClerkUserId } = useAuth();
  const { isAdmin, logoutAdmin, adminToken, showToast } = useApp();
  const adminTokenRef = useRef(adminToken);
  useEffect(() => { adminTokenRef.current = adminToken; }, [adminToken]);
  const {
    status: apiStatus,
    checking: apiChecking,
    lastCheckedAt: apiLastCheckedAt,
    restarting: apiRestarting,
    restartState: apiRestartState,
    triggerRestart,
    dismissRestartNotice,
    checkStatus,
    bots: apiBots,
    probeSingleBot,
  } = useApiHealth();
  const [apiCheckAnim] = useState(() => new Animated.Value(1));
  const [manualBackupPressAnim] = useState(() => new Animated.Value(1));
  const [activeBadge, setActiveBadge] = useState<string | null>(null);
  const probingBotsRef = useRef<Set<string>>(new Set());
  const [probingBots, setProbingBots] = useState<Set<string>>(new Set());

  const reprobe = useCallback(async (botName: string) => {
    if (probingBotsRef.current.has(botName)) return;
    const requestToken = adminToken;
    probingBotsRef.current.add(botName);
    setProbingBots(new Set(probingBotsRef.current));
    try {
      await probeSingleBot(botName);
    } finally {
      probingBotsRef.current.delete(botName);
      if (isMountedRef.current && adminTokenRef.current === requestToken) {
        setProbingBots(new Set(probingBotsRef.current));
      }
    }
  }, [adminToken, probeSingleBot]);

  const [aiStatusBots, setAiStatusBots] = useState<Record<string, string>>({});
  const [aiStatus, setAiStatus] = useState<AiStatusPayload | null>(null);
  const [aiStatusLoading, setAiStatusLoading] = useState(false);
  const [aiStatusError, setAiStatusError] = useState<string | null>(null);
  const [aiStatusProbing, setAiStatusProbing] = useState(false);
  const [aiRoutesSaving, setAiRoutesSaving] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiStatusPayload["provider"]>("poe");
  const [aiProviderSaving, setAiProviderSaving] = useState(false);
  const [aiProviderSaveState, setAiProviderSaveState] = useState<"saved" | "runtime-only" | null>(null);
  const [aiProviderError, setAiProviderError] = useState<string | null>(null);
  const [aiControlAnnouncement, setAiControlAnnouncement] = useState<string | null>(null);
  const aiStatusGenerationRef = useRef(0);
  const aiStatusFetchControllerRef = useRef<AbortController | null>(null);
  const aiStatusProbeControllerRef = useRef<AbortController | null>(null);
  const aiRoutesGenerationRef = useRef(0);
  const aiRoutesControllerRef = useRef<AbortController | null>(null);
  const aiProviderGenerationRef = useRef(0);
  const aiProviderControllerRef = useRef<AbortController | null>(null);
  const cancelAiStatusRequests = useCallback(() => {
    aiStatusGenerationRef.current += 1;
    aiStatusFetchControllerRef.current?.abort();
    aiStatusFetchControllerRef.current = null;
    aiStatusProbeControllerRef.current?.abort();
    aiStatusProbeControllerRef.current = null;
  }, []);
  const cancelAiRoutes = useCallback(() => {
    aiRoutesGenerationRef.current += 1;
    aiRoutesControllerRef.current?.abort();
    aiRoutesControllerRef.current = null;
  }, []);
  const cancelAiProviderSave = useCallback(() => {
    aiProviderGenerationRef.current += 1;
    aiProviderControllerRef.current?.abort();
    aiProviderControllerRef.current = null;
  }, []);

  const loadAiStatus = useCallback(async () => {
    if (!adminToken || !API_BASE) return;
    cancelAiStatusRequests();
    const generation = aiStatusGenerationRef.current + 1;
    aiStatusGenerationRef.current = generation;
    const controller = new AbortController();
    aiStatusFetchControllerRef.current = controller;
    await Promise.resolve().then(async () => {
      const res = await fetch(`${API_BASE}/admin/ai-status`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AiStatusPayload;
      if (
        !isMountedRef.current ||
        generation !== aiStatusGenerationRef.current ||
        controller.signal.aborted
      ) return;
      if (!isAiStatusPayload(data)) {
        const partial = data as Partial<AiStatusPayload>;
        if (!partial.bots || typeof partial.bots !== "object" || Array.isArray(partial.bots)) {
          throw new Error("The API returned an incomplete AI status snapshot");
        }
        setAiStatusBots(partial.bots);
        setAiStatus(null);
        setAiControlAnnouncement("AI status loaded. Provider evidence is unknown.");
        return;
      }
      setAiStatusBots(data.bots ?? {});
      setAiStatus(data.registry ? data : null);
      if (data.provider === "poe" || data.provider === "openai") setAiProvider(data.provider);
      setAiControlAnnouncement(
        `AI status loaded. Configured registry version ${data.registry.version} is active.`,
      );
    }).catch((err: unknown) => {
      if (
        isMountedRef.current &&
        generation === aiStatusGenerationRef.current &&
        !controller.signal.aborted
      ) {
        const message = err instanceof Error ? err.message : "Failed to load AI status";
        setAiStatusError(message);
        setAiControlAnnouncement(`AI status request rejected: ${message}`);
      }
    }).finally(() => {
      if (aiStatusFetchControllerRef.current === controller) {
        aiStatusFetchControllerRef.current = null;
      }
      if (
        isMountedRef.current &&
        generation === aiStatusGenerationRef.current &&
        !controller.signal.aborted
      ) {
        setAiStatusLoading(false);
      }
    });
  }, [adminToken, cancelAiStatusRequests]);

  const saveAiProvider = useCallback(async (provider: AiStatusPayload["provider"]) => {
    if (!adminToken || !API_BASE || aiProviderSaving) return;
    cancelAiProviderSave();
    const requestToken = adminToken;
    const generation = aiProviderGenerationRef.current + 1;
    aiProviderGenerationRef.current = generation;
    const controller = new AbortController();
    aiProviderControllerRef.current = controller;
    setAiProviderSaving(true);
    setAiProviderError(null);
    setAiProviderSaveState(null);
    setAiControlAnnouncement("Saving AI provider selection.");
    try {
      const res = await fetch(`${API_BASE}/admin/ai-provider`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        provider?: AiStatusPayload["provider"];
        persisted?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      if (data.provider !== "poe" && data.provider !== "openai") {
        throw new Error("The API returned an invalid provider");
      }

      // The mutation response confirms the write, but the status endpoint is
      // the source of truth for what this admin session should display.
      const statusRes = await fetch(`${API_BASE}/admin/ai-status`, {
        headers: { Authorization: `Bearer ${requestToken}` },
        signal: controller.signal,
        cache: "no-store",
      });
      const statusData = await statusRes.json().catch(() => ({}));
      if (!statusRes.ok) {
        const statusError = statusData && typeof statusData === "object" && "error" in statusData
          ? String((statusData as { error?: unknown }).error)
          : `HTTP ${statusRes.status}`;
        throw new Error(`Provider changed, but active status could not be confirmed (${statusError})`);
      }
      if (!isAiStatusPayload(statusData)) {
        throw new Error("Provider changed, but the API returned an incomplete status snapshot");
      }
      if (statusData.provider !== data.provider) {
        throw new Error("Provider changed, but the active provider could not be confirmed");
      }
      if (
        !isMountedRef.current ||
        adminTokenRef.current !== requestToken ||
        generation !== aiProviderGenerationRef.current ||
        controller.signal.aborted
      ) return;

      setAiStatusBots(statusData.bots);
      setAiStatus(statusData);
      setAiProvider(statusData.provider);
      setAiProviderSaveState(data.persisted === true ? "saved" : "runtime-only");
      setAiControlAnnouncement(
        data.persisted === true
          ? `AI provider ${statusData.provider} saved.`
          : `AI provider ${statusData.provider} switched for this session; saving will need a retry.`,
      );
    } catch (err) {
      if (
        isMountedRef.current &&
        adminTokenRef.current === requestToken &&
        generation === aiProviderGenerationRef.current &&
        !controller.signal.aborted
      ) {
        const message = err instanceof Error ? err.message : "AI provider choice could not be saved";
        setAiProviderError(message);
        setAiControlAnnouncement(`AI provider selection rejected: ${message}`);
      }
    } finally {
      if (aiProviderControllerRef.current === controller) {
        aiProviderControllerRef.current = null;
      }
      if (
        isMountedRef.current &&
        adminTokenRef.current === requestToken &&
        generation === aiProviderGenerationRef.current &&
        !controller.signal.aborted
      ) {
        setAiProviderSaving(false);
      }
    }
  }, [adminToken, aiProviderSaving, cancelAiProviderSave]);

  const triggerAiProbe = useCallback(async () => {
    if (!adminToken || !API_BASE || aiStatusProbing) return;
    cancelAiStatusRequests();
    const generation = aiStatusGenerationRef.current + 1;
    aiStatusGenerationRef.current = generation;
    const controller = new AbortController();
    aiStatusProbeControllerRef.current = controller;
    setAiStatusLoading(false);
    setAiStatusProbing(true);
    setAiStatusError(null);
    setAiControlAnnouncement("Live-verifying active Poe route models.");
    try {
      const res = await fetch(`${API_BASE}/admin/ai-status/probe`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AiStatusPayload;
      if (
        !isMountedRef.current ||
        generation !== aiStatusGenerationRef.current ||
        controller.signal.aborted
      ) return;
      if (!isAiStatusPayload(data)) {
        const partial = data as Partial<AiStatusPayload>;
        if (!partial.bots || typeof partial.bots !== "object" || Array.isArray(partial.bots)) {
          throw new Error("The API returned an incomplete probe status snapshot");
        }
        setAiStatusBots(partial.bots);
        setAiStatus(null);
        setAiControlAnnouncement("Live model verification completed with incomplete status details.");
        return;
      }
      setAiStatusBots(data.bots ?? {});
      setAiStatus(data.registry ? data : null);
      if (data.provider === "poe" || data.provider === "openai") setAiProvider(data.provider);
      setAiControlAnnouncement(
        data.verification.lastOperation?.budgetLimited
          ? "Live model verification completed with budget-limited partial results."
          : "Live model verification completed.",
      );
    } catch (err) {
      if (
        isMountedRef.current &&
        generation === aiStatusGenerationRef.current &&
        !controller.signal.aborted
      ) {
        const message = err instanceof Error ? err.message : "Probe failed";
        setAiStatusError(message);
        setAiControlAnnouncement(`AI provider probe rejected: ${message}`);
      }
    } finally {
      if (aiStatusProbeControllerRef.current === controller) {
        aiStatusProbeControllerRef.current = null;
      }
      if (
        isMountedRef.current &&
        generation === aiStatusGenerationRef.current &&
        !controller.signal.aborted
      ) {
        setAiStatusProbing(false);
      }
    }
  }, [adminToken, aiStatusProbing, cancelAiStatusRequests]);

  const saveAiRoutes = useCallback(async (routes: Array<{ feature: string; fallbacks: Array<string> }>) => {
    if (!adminToken || !API_BASE || aiRoutesSaving) return;
    cancelAiRoutes();
    const requestToken = adminToken;
    const generation = aiRoutesGenerationRef.current + 1;
    aiRoutesGenerationRef.current = generation;
    const controller = new AbortController();
    aiRoutesControllerRef.current = controller;
    setAiRoutesSaving(true);
    setAiStatusError(null);
    setAiControlAnnouncement("Saving fallback route order.");
    try {
      const res = await fetch(`${API_BASE}/admin/ai-status/routes`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ routes: Object.fromEntries(routes.map((route) => [route.feature, route.fallbacks])) }),
        signal: controller.signal,
      });
      const data = (await res.json()) as AiStatusPayload & { error?: string };
      if (
        !isMountedRef.current ||
        adminTokenRef.current !== requestToken ||
        generation !== aiRoutesGenerationRef.current ||
        controller.signal.aborted
      ) return;
      if (!res.ok) throw new Error(getAiMutationError(data, res.status, "Fallback choices could not be saved"));
      if (!isAiStatusPayload(data)) {
        throw new Error("The API returned an incomplete fallback status snapshot");
      }
      setAiStatus(data.registry ? data : null);
      setAiStatusBots(data.bots ?? {});
      if (data.provider === "poe" || data.provider === "openai") setAiProvider(data.provider);
      setAiControlAnnouncement("Fallback route order saved.");
    } catch (err) {
      if (
        isMountedRef.current &&
        adminTokenRef.current === requestToken &&
        generation === aiRoutesGenerationRef.current &&
        !controller.signal.aborted
      ) {
        const message = err instanceof Error ? err.message : "Fallback choices could not be saved";
        setAiStatusError(message);
        setAiControlAnnouncement(
          `Fallback route save rejected: ${message}. The existing safe route order remains active.`,
        );
      }
    } finally {
      if (aiRoutesControllerRef.current === controller) {
        aiRoutesControllerRef.current = null;
      }
      if (
        isMountedRef.current &&
        adminTokenRef.current === requestToken &&
        generation === aiRoutesGenerationRef.current &&
        !controller.signal.aborted
      ) {
        setAiRoutesSaving(false);
      }
    }
  }, [adminToken, aiRoutesSaving, cancelAiRoutes]);

  const resetAiRoutes = useCallback(async () => {
    if (!adminToken || !API_BASE || aiRoutesSaving) return;
    cancelAiRoutes();
    const requestToken = adminToken;
    const generation = aiRoutesGenerationRef.current + 1;
    aiRoutesGenerationRef.current = generation;
    const controller = new AbortController();
    aiRoutesControllerRef.current = controller;
    setAiRoutesSaving(true);
    setAiStatusError(null);
    setAiControlAnnouncement("Resetting fallback route order.");
    try {
      const res = await fetch(`${API_BASE}/admin/ai-status/routes/reset`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
        signal: controller.signal,
      });
      const data = (await res.json()) as AiStatusPayload & { error?: string };
      if (
        !isMountedRef.current ||
        adminTokenRef.current !== requestToken ||
        generation !== aiRoutesGenerationRef.current ||
        controller.signal.aborted
      ) return;
      if (!res.ok) throw new Error(getAiMutationError(data, res.status, "Fallback choices could not be reset"));
      if (!isAiStatusPayload(data)) {
        throw new Error("The API returned an incomplete fallback status snapshot");
      }
      setAiStatus(data);
      setAiStatusBots(data.bots ?? {});
      setAiControlAnnouncement("Fallback route order reset.");
    } catch (err) {
      if (
        isMountedRef.current &&
        adminTokenRef.current === requestToken &&
        generation === aiRoutesGenerationRef.current &&
        !controller.signal.aborted
      ) {
        const message = err instanceof Error ? err.message : "Fallback choices could not be reset";
        setAiStatusError(message);
        setAiControlAnnouncement(
          `Fallback route reset rejected: ${message}. The existing safe route order remains active.`,
        );
      }
    } finally {
      if (aiRoutesControllerRef.current === controller) {
        aiRoutesControllerRef.current = null;
      }
      if (
        isMountedRef.current &&
        adminTokenRef.current === requestToken &&
        generation === aiRoutesGenerationRef.current &&
        !controller.signal.aborted
      ) {
        setAiRoutesSaving(false);
      }
    }
  }, [adminToken, aiRoutesSaving, cancelAiRoutes]);

  const [aiScopeToken, setAiScopeToken] = useState<string | null>(null);
  if (aiScopeToken !== adminToken) {
    setAiScopeToken(adminToken);
    setAiRoutesSaving(false);
    setAiProviderSaving(false);
    setAiProviderSaveState(null);
    setAiProviderError(null);
    setAiStatus(null);
    setAiStatusBots({});
    setAiStatusLoading(Boolean(adminToken));
    setAiStatusProbing(false);
    setAiStatusError(null);
    setAiControlAnnouncement(adminToken ? "Loading AI status." : "");
  }
  useEffect(() => {
    cancelAiStatusRequests();
    cancelAiRoutes();
    cancelAiProviderSave();
    if (adminToken) {
      void loadAiStatus();
    }
    return () => {
      cancelAiStatusRequests();
      cancelAiRoutes();
      cancelAiProviderSave();
    };
  }, [
    adminToken,
    cancelAiProviderSave,
    cancelAiRoutes,
    cancelAiStatusRequests,
    loadAiStatus,
  ]);

  const handleRestartPress = useCallback(() => {
    if (apiRestarting || apiChecking) return;
    Alert.alert(
      "Restart API server?",
      "The server will briefly go offline while it restarts.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Restart",
          style: "destructive",
          onPress: () => {
            void triggerRestart();
          },
        },
      ],
    );
  }, [apiChecking, apiRestarting, triggerRestart]);

  const handleCheckPress = useCallback(async () => {
    if (apiChecking || apiRestarting) return;
    const native = Platform.OS !== "web";
    Animated.sequence([
      Animated.timing(apiCheckAnim, { toValue: 0.82, duration: 100, useNativeDriver: native }),
      Animated.spring(apiCheckAnim, { toValue: 1, useNativeDriver: native, tension: 240, friction: 7 }),
    ]).start();
    await checkStatus();
  }, [apiCheckAnim, apiChecking, apiRestarting, checkStatus]);

  const [parsedRows, setParsedRows] = useState<Array<ParsedRow>>([]);
  const [rawCsv, setRawCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileType, setFileType] = useState<ImportFileType | null>(null);
  const [selectedImportFiles, setSelectedImportFiles] = useState<Array<SelectedImportFile>>([]);
  const [importMode, setImportMode] = useState<ImportMode>("full");
  const [selectedUpdateFields, setSelectedUpdateFields] = useState<Array<SelectiveUpdateField>>(["opoq"]);
  const [updateFieldMenuOpen, setUpdateFieldMenuOpen] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState<EnrichProgress | null>(null);
  const [activeSection, setActiveSectionState] = useState<AdminSection | null>(null);
  const [workflowTabs, setWorkflowTabs] = useState<Record<"enrichment" | "warehouse" | "people", AdminWorkflow>>({
    enrichment: "enrichment", warehouse: "inventory", people: "people",
  });
  const enrichmentVisible = activeSection === "enrichment" && workflowTabs.enrichment === "enrichment";
  const setupVisible = activeSection === "enrichment" && workflowTabs.enrichment === "setup";
  const inventoryVisible = activeSection === "warehouse" && workflowTabs.warehouse === "inventory";
  const scanningVisible = activeSection === "warehouse" && workflowTabs.warehouse === "scanning";
  const operationsVisible = activeSection === "people" && workflowTabs.people === "operations";
  const stackAdminHeader = activeSection !== null && screenWidth <= 600;
  const [activeSectionStorageReady, setActiveSectionStorageReady] = useState(false);
  const [activeSectionStorageError, setActiveSectionStorageError] = useState<"read" | "write" | null>(null);
  const [addpartScrollY, setAddpartScrollY] = useState(0);
  const warehouseListRef = useRef<FlatList<InventoryItem> | null>(null);
  const manualAddFormOffsetRef = useRef<number | null>(null);
  const manualAddFocusPendingRef = useRef(false);
  const [measureVisible, setMeasureVisible] = useState(false);
  const [measuredDims, setMeasuredDims] = useState<PartDimensions | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState<{
    inserted: number;
    updated: number;
    total: number;
    unknownSkipped?: number;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadPending, setUploadPending] = useState(false);
  const [inventoryPage, setInventoryPage] = useState(1);
  const [inventoryItems, setInventoryItems] = useState<Array<InventoryItem>>([]);
  const [binEditorItem, setBinEditorItem] = useState<InventoryItem | null>(null);
  const [shelfEntryOpen, setShelfEntryOpen] = useState(false);
  const [bulkShelfOpen, setBulkShelfOpen] = useState(false);

  // Bulk enrichment state
  const [bulkJobStatus, setBulkJobStatus] = useState<BulkJobStatus | null>(null);
  const [descriptionExpansionJobStatus, setDescriptionExpansionJobStatus] = useState<DescriptionExpansionJobStatus | null>(null);
  const [descriptionExpansionError, setDescriptionExpansionError] = useState<string | null>(null);
  const [descriptionExpansionPending, setDescriptionExpansionPending] = useState(false);
  const [descriptionExpansionStopPending, setDescriptionExpansionStopPending] = useState(false);
  const [enrichSummary, setEnrichSummary] = useState<EnrichSummary | null>(null);
  const [bulkEnrichError, setBulkEnrichError] = useState<string | null>(null);
  const [bulkEnrichPending, setBulkEnrichPending] = useState(false);
  const [bulkStopPending, setBulkStopPending] = useState(false);

  // Measurement enrichment state
  const [measureJobStatus, setMeasureJobStatus] = useState<MeasureJobStatus | null>(null);
  const [measureEnrichError, setMeasureEnrichError] = useState<string | null>(null);
  const [measureEnrichPending, setMeasureEnrichPending] = useState(false);

  // Expand-descriptions enrichment state
  const [expandDescResults, setExpandDescResults] = useState<Array<ExpandDescResult>>([]);
  const [expandDescProgress, setExpandDescProgress] = useState<{ done: number; total: number } | null>(null);
  const [expandDescModel, setExpandDescModel] = useState<string | null>(null);
  const [expandDescStreamDone, setExpandDescStreamDone] = useState(false);
  const [expandDescRunning, setExpandDescRunning] = useState(false);
  const [expandDescError, setExpandDescError] = useState<string | null>(null);
  const [expandDescRemaining, setExpandDescRemaining] = useState<number | null>(null);
  const [expandDescDraftSavedAt, setExpandDescDraftSavedAt] = useState<number | null>(null);

  // SQL query tab state
  const [queryText, setQueryText] = useState("SELECT * FROM inventory LIMIT 20");
  const [queryRunning, setQueryRunning] = useState(false);
  const [queryResult, setQueryResult] = useState<{ columns: Array<string>; rows: Array<Record<string, unknown>>; rowCount: number } | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [queryExportPending, setQueryExportPending] = useState<"csv" | "xlsx" | null>(null);
  const [queryHelpOpen, setQueryHelpOpen] = useState(false);
  const queryContainsWriteKeyword = /\b(DELETE|DROP|TRUNCATE|UPDATE|INSERT|ALTER|CREATE|GRANT|REVOKE)\b/i.test(queryText);

  // User management tab state
  const [usersData, setUsersData] = useState<Array<import("@/utils/adminUserActions").UserRow>>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [usersLastUpdatedAt, setUsersLastUpdatedAt] = useState<number | null>(null);
  const [usersFilter, setUsersFilter] = useState("");
  const [userActionPending, setUserActionPending] = useState<string | null>(null);
  const [userSectionsExpanded, setUserSectionsExpanded] = useState<Record<string, boolean>>({
    admins: true,
    users: true,
    requests: true,
  });
  const [manualBackupStatus, setManualBackupStatus] = useState<ManualInventoryBackupStatus | null>(null);
  const [manualBackupPending, setManualBackupPending] = useState(false);
  const [manualBackupConfirmVisible, setManualBackupConfirmVisible] = useState(false);
  const [manualBackupError, setManualBackupError] = useState<string | null>(null);
  const [manualBackupAnnouncement, setManualBackupAnnouncement] = useState<string | null>(null);
  const [manualBackupHistory, setManualBackupHistory] = useState<Array<ManualInventoryBackupHistoryEntry>>([]);
  const [manualBackupHistoryLoading, setManualBackupHistoryLoading] = useState(false);
  const [manualBackupHistoryLoadingMore, setManualBackupHistoryLoadingMore] = useState(false);
  const [manualBackupHistoryError, setManualBackupHistoryError] = useState<string | null>(null);
  const [manualBackupHistoryNextCursor, setManualBackupHistoryNextCursor] = useState<number | null>(null);

  // Bin diff / replace-warning state
  const [exportPending, setExportPending] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Floor plan upload state (admin-only)
  const [floorPlanFile, setFloorPlanFile] = useState<{
    name: string;
    uri: string;
    size?: number;
    mimeType?: string;
  } | null>(null);
  const [floorPlanUploading, setFloorPlanUploading] = useState(false);
  const floorPlanAbortRef = useRef<AbortController | null>(null);
  const floorPlanVersionRef = useRef(0);
  const floorPlanExpiredTokenRef = useRef<string | null>(null);
  const [floorPlanScope, setFloorPlanScope] = useState({ adminToken, isAdmin });
  if (floorPlanScope.adminToken !== adminToken || floorPlanScope.isAdmin !== isAdmin) {
    setFloorPlanScope({ adminToken, isAdmin });
    setFloorPlanUploading(false);
  }
  useEffect(() => {
    const version = floorPlanVersionRef;
    floorPlanVersionRef.current++;
    floorPlanAbortRef.current?.abort();
    return () => {
      version.current++;
      floorPlanAbortRef.current?.abort();
    };
  }, [adminToken, isAdmin]);
  const [floorPlanResult, setFloorPlanResult] = useState<{ success: boolean; message: string } | null>(null);

  const [binDiff, setBinDiff] = useState<BinDiffSummary | null>(null);
  const [binDiffPending, setBinDiffPending] = useState(false);
  const [binDiffFailed, setBinDiffFailed] = useState(false);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [skipBinRows, setSkipBinRows] = useState<Set<number>>(new Set());
  const [replaceListOpen, setReplaceListOpen] = useState(false);
  const [replaceListSearch, setReplaceListSearch] = useState("");
  const [selectedUnknownRows, setSelectedUnknownRows] = useState<Set<number>>(new Set());
  const [importDraftReadyUserId, setImportDraftReadyUserId] = useState<string | null>(null);
  const [restoredImportNeedsReview, setRestoredImportNeedsReview] = useState(false);
  const importDraftLoadGenerationRef = useRef(0);
  const restoredSkipBinRowsRef = useRef<Set<number> | null>(null);
  const restoredUnknownRowsRef = useRef<Set<number> | null>(null);

  const inventoryQuery = useListInventory({ page: inventoryPage, limit: 50 });
  const screenGenerationRef = useRef(0);
  const fileSelectionGenerationRef = useRef(0);
  const pasteDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSectionSelectionRef = useRef(false);
  const activeSectionPersistenceGenerationRef = useRef(0);
  const manualBackupSectionRef = useRef(activeSection);
  React.useLayoutEffect(() => { manualBackupSectionRef.current = activeSection; }, [activeSection]);
  const manualBackupFocusedRef = useRef(true);
  const manualBackupConfirmRef = useRef(false);
  const manualBackupPendingRef = useRef(false);

  const dismissManualBackupConfirm = useCallback(() => {
    manualBackupConfirmRef.current = false;
    setManualBackupConfirmVisible(false);
  }, []);
  const [confirmScope, setConfirmScope] = useState({ isAdmin, activeSection });
  if (confirmScope.isAdmin !== isAdmin || confirmScope.activeSection !== activeSection) {
    setConfirmScope({ isAdmin, activeSection });
    if (!isAdmin || activeSection !== "people") setManualBackupConfirmVisible(false);
  }
  useEffect(() => {
    if (!isAdmin || activeSection !== "people") manualBackupConfirmRef.current = false;
  }, [activeSection, isAdmin]);
  useFocusEffect(useCallback(() => {
    manualBackupFocusedRef.current = true;
    return () => {
      manualBackupFocusedRef.current = false;
      dismissManualBackupConfirm();
    };
  }, [dismissManualBackupConfirm]));

  // Build admin auth headers for protected API calls
  const adminHeaders = useMemo<Record<string, string>>(
    () => (adminToken ? { Authorization: `Bearer ${adminToken}` } : {} as Record<string, string>),
    [adminToken],
  );
  const importHeaders = adminHeaders;

  const [draftScopeUser, setDraftScopeUser] = useState<string | null | undefined>(undefined);
  if (draftScopeUser !== currentClerkUserId) {
    setDraftScopeUser(currentClerkUserId);
    setImportDraftReadyUserId(null);
    setParsedRows([]);
    setRawCsv(null);
    setFileName(null);
    setFileType(null);
    setSelectedImportFiles([]);
    setPasteText("");
    setImportMode("full");
    setSelectedUpdateFields(["opoq"]);
    setUpdateFieldMenuOpen(false);
    setSkipBinRows(new Set());
    setSelectedUnknownRows(new Set());
    setBinDiff(null);
    setUpdateFieldMenuOpen(false);
    setReplaceConfirmed(false);
    setRestoredImportNeedsReview(false);
  }
  useEffect(() => {
    const generation = ++importDraftLoadGenerationRef.current;
    restoredSkipBinRowsRef.current = null;
    restoredUnknownRowsRef.current = null;
    if (!currentClerkUserId) {
      return;
    }
    loadImportDraft(currentClerkUserId).then(draft => {
      if (!isMountedRef.current || generation !== importDraftLoadGenerationRef.current) return;
      if (draft) {
        setParsedRows(draft.parsedRows);
        setRawCsv(draft.rawCsv);
        setFileName(draft.fileName);
        setFileType(draft.fileType);
        setImportMode(draft.importMode);
        setSelectedUpdateFields(draft.selectedUpdateFields);
        setSkipBinRows(new Set(draft.skipBinRows));
        setSelectedUnknownRows(new Set(draft.selectedUnknownRows));
        restoredSkipBinRowsRef.current = new Set(draft.skipBinRows);
        restoredUnknownRowsRef.current = new Set(draft.selectedUnknownRows);
        setBinDiff(null);
        setReplaceConfirmed(false);
        setRestoredImportNeedsReview(true);
        setActiveSectionState("import");
      }
    }).catch(err => {
      if (generation === importDraftLoadGenerationRef.current) {
        reportStorageError("Could not restore prepared import", err);
      }
    }).finally(() => {
      if (isMountedRef.current && generation === importDraftLoadGenerationRef.current) {
        setImportDraftReadyUserId(currentClerkUserId);
      }
    });
  }, [currentClerkUserId]);

  useEffect(() => {
    if (!currentClerkUserId || importDraftReadyUserId !== currentClerkUserId) return;
    const operation = parsedRows.length > 0 && rawCsv
      ? saveImportDraft(currentClerkUserId, {
        parsedRows,
        rawCsv,
        fileName,
        fileType,
        importMode,
        selectedUpdateFields,
        skipBinRows: [...skipBinRows],
        selectedUnknownRows: [...selectedUnknownRows],
      })
      : clearImportDraft(currentClerkUserId);
    operation.catch(err => reportStorageError("Could not save prepared import", err));
  }, [
    currentClerkUserId,
    fileName,
    fileType,
    importDraftReadyUserId,
    importMode,
    selectedUpdateFields,
    parsedRows,
    rawCsv,
    selectedUnknownRows,
    skipBinRows,
  ]);

  const selectActiveSection = useCallback((section: AdminSection | null) => {
    activeSectionSelectionRef.current = true;
    manualBackupSectionRef.current = section;
    if (section !== "people") dismissManualBackupConfirm();
    setActiveSectionState(section);
  }, [dismissManualBackupConfirm]);

  useEffect(() => {
    const tabNavigation = navigation as unknown as {
      addListener: (event: "tabPress", listener: () => void) => () => void;
    };
    return tabNavigation.addListener("tabPress", () => {
      if (activeSection !== null) selectActiveSection(null);
    });
  }, [activeSection, navigation, selectActiveSection]);

  // Keep the section setter name stable for existing admin navigation contracts,
  // while routing every user selection through the persistence guard.
  const setActiveSection = useCallback((section: AdminSection | null) => {
    selectActiveSection(section);
  }, [selectActiveSection]);

  const ACTIVE_SECTION_KEY = "admin_activeSection";
  const restoreActiveSection = useCallback(async () => {
    await Promise.resolve().then(() => AsyncStorage.getItem(ACTIVE_SECTION_KEY)).then((val) => {
      if (!isMountedRef.current) return;
      if (
        !activeSectionSelectionRef.current &&
        (val === "import" || val === "enrichment" || val === "warehouse" || val === "people")
      ) {
        setActiveSectionState(val);
      }
    }).catch((err: unknown) => {
      if (isMountedRef.current) {
        reportStorageError("AsyncStorage read failed (ACTIVE_SECTION_KEY)", err);
        setActiveSectionStorageError("read");
      }
    }).finally(() => {
      if (isMountedRef.current) setActiveSectionStorageReady(true);
    });
  }, []);

  const persistActiveSection = useCallback(async (section: AdminSection | null) => {
    const generation = ++activeSectionPersistenceGenerationRef.current;
    await Promise.resolve().then(async () => {
      if (section === null) {
        await AsyncStorage.removeItem(ACTIVE_SECTION_KEY);
      } else {
        await AsyncStorage.setItem(ACTIVE_SECTION_KEY, section);
      }
      if (isMountedRef.current && generation === activeSectionPersistenceGenerationRef.current) {
        setActiveSectionStorageError(null);
      }
    }).catch((err: unknown) => {
      if (isMountedRef.current && generation === activeSectionPersistenceGenerationRef.current) {
        reportStorageError(
          `AsyncStorage ${section === null ? "remove" : "write"} failed (ACTIVE_SECTION_KEY)`,
          err,
        );
        setActiveSectionStorageError("write");
      }
    });
  }, []);

  useEffect(() => {
    void restoreActiveSection();
  }, [restoreActiveSection]);

  const [actionScope, setActionScope] = useState({ adminAction: undefined as typeof adminAction, isAdmin: false });
  if (actionScope.adminAction !== adminAction || actionScope.isAdmin !== isAdmin) {
    setActionScope({ adminAction, isAdmin });
    if (adminAction === "add-part" && isAdmin) {
      setActiveSectionState("warehouse");
      setWorkflowTabs(tabs => ({ ...tabs, warehouse: "inventory" }));
      setManualBackupConfirmVisible(false);
    }
  }
  useEffect(() => {
    if (adminAction !== "add-part" || !isAdmin) return;
    manualAddFocusPendingRef.current = true;
    activeSectionSelectionRef.current = true;
    manualBackupSectionRef.current = "warehouse";
    manualBackupConfirmRef.current = false;
    router.setParams({ adminAction: undefined });
  }, [adminAction, isAdmin, router, selectActiveSection]);

  useEffect(() => {
    if (activeSection !== "warehouse") {
      manualAddFormOffsetRef.current = null;
    }
  }, [activeSection]);

  useEffect(() => {
    if (activeSection !== "warehouse" || !manualAddFocusPendingRef.current) return;
    const offset = manualAddFormOffsetRef.current;
    if (offset === null) return;

    manualAddFocusPendingRef.current = false;
    requestAnimationFrame(() => {
      warehouseListRef.current?.scrollToOffset({ offset, animated: true });
    });
  }, [activeSection, adminAction]);

  useEffect(() => {
    if (!activeSectionStorageReady) return;
    void persistActiveSection(activeSection);
  }, [activeSection, activeSectionStorageReady, persistActiveSection]);

  const retryActiveSectionStorage = useCallback(() => {
    setActiveSectionStorageError(null);
    if (activeSectionStorageError === "read") {
      setActiveSectionStorageReady(false);
      void restoreActiveSection();
    } else {
      void persistActiveSection(activeSection);
    }
  }, [activeSection, activeSectionStorageError, persistActiveSection, restoreActiveSection]);


  const pageItems = inventoryQuery.data?.items;
  const [previousInventoryPage, setPreviousInventoryPage] = useState({ page: inventoryPage, items: undefined as typeof pageItems });
  if (previousInventoryPage.page !== inventoryPage || previousInventoryPage.items !== pageItems) {
    setPreviousInventoryPage({ page: inventoryPage, items: pageItems });
    if (pageItems) setInventoryItems(previous => {
      if (inventoryPage === 1) return pageItems;
      const existingIds = new Set(previous.map(item => item.id));
      return [...previous, ...pageItems.filter(item => !existingIds.has(item.id))];
    });
  }

  // SSE reader refs — cancelled on unmount to prevent setState on unmounted component
  const enrichReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const expandDescReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const enrichControllerRef = useRef<AbortController | null>(null);
  const expandDescControllerRef = useRef<AbortController | null>(null);
  // Abort flags — set true by the unmount cleanup so catch/finally blocks know
  // not to call setState after the component has been torn down.
  const enrichAbortedRef = useRef(false);
  const expandDescAbortedRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      screenGenerationRef.current += 1;
      fileSelectionGenerationRef.current += 1;
      enrichAbortedRef.current = true;
      enrichControllerRef.current?.abort();
      enrichReaderRef.current?.cancel().catch(() => {});
      expandDescAbortedRef.current = true;
      expandDescControllerRef.current?.abort();
      expandDescReaderRef.current?.cancel().catch(() => {});
      cancelAiStatusRequests();
      cancelAiRoutes();
      if (pasteDebounceRef.current) {
        clearTimeout(pasteDebounceRef.current);
        pasteDebounceRef.current = null;
      }
    };
  }, [cancelAiRoutes, cancelAiStatusRequests]);
  // Auto-fetch bin-diff preview whenever the raw CSV changes so admins
  // see a replace-warning before they can press Upload.
  // Uses POST /api/admin/upload/preview (raw CSV text) — the same endpoint
  // that the final upload will use, so the diff is always accurate.
  // Preview is a HARD precondition for upload — if it fails, upload is blocked
  // and the admin must retry (pick file again) or re-authenticate.
  // An AbortController cancels any in-flight request when rawCsv or token
  // change, preventing stale responses from overwriting state for a newer file.
  const updateFieldsSignature = selectedUpdateFields.slice().sort().join("|");
  const [previewScope, setPreviewScope] = useState({
    rawCsv: null as typeof rawCsv,
    rows: null as typeof parsedRows | null,
    adminToken: null as typeof adminToken,
    importMode,
    updateFieldsSignature,
  });
  if (previewScope.rawCsv !== rawCsv || previewScope.rows !== parsedRows ||
      previewScope.adminToken !== adminToken || previewScope.importMode !== importMode ||
      previewScope.updateFieldsSignature !== updateFieldsSignature) {
    setPreviewScope({ rawCsv, rows: parsedRows, adminToken, importMode, updateFieldsSignature });
    if (!rawCsv || parsedRows.length === 0) {
      setBinDiff(null);
      setBinDiffFailed(false);
      setBinDiffPending(false);
      setReplaceConfirmed(false);
      setSkipBinRows(new Set());
      setReplaceListOpen(false);
      setSelectedUnknownRows(new Set());
    } else if (adminToken) {
      setBinDiffPending(true);
      setBinDiffFailed(false);
      setBinDiff(null);
      setReplaceConfirmed(false);
    } else {
      setBinDiff(null);
      setBinDiffFailed(false);
      setBinDiffPending(false);
      setReplaceConfirmed(false);
    }
  }
  useEffect(() => {
    if (!rawCsv || parsedRows.length === 0) return;
    const requestToken = adminToken;
    if (!requestToken) return;
    const controller = new AbortController();
    previewAdminUpload(
      {
        csv: rawCsv,
        ...(importMode === "selective"
          ? { updateFields: updateFieldsSignature.split("|").filter(Boolean) as Array<SelectiveUpdateField> }
          : {}),
      },
      {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${requestToken}` },
      },
    )
      .then(result => {
        const binParsed = BinDiffSummarySchema.safeParse(result);
        if (!binParsed.success) { console.warn("[upload] bin-diff unexpected shape:", binParsed.error.message); setBinDiffFailed(true); setUploadError("Unexpected response from server — please try again."); return; }
        const data = binParsed.data as BinDiffSummary;
        setBinDiff(data);
        setBinDiffFailed(false);
        setReplaceConfirmed(false);
        const restoredSkipBinRows = restoredSkipBinRowsRef.current;
        restoredSkipBinRowsRef.current = null;
        setSkipBinRows(restoredSkipBinRows
          ? new Set([...restoredSkipBinRows].filter(index => data.rows[index]?.status === "replace"))
          : new Set());
        const restoredUnknownRows = restoredUnknownRowsRef.current;
        restoredUnknownRowsRef.current = null;
        setSelectedUnknownRows(restoredUnknownRows
          ? new Set([...restoredUnknownRows].filter(index =>
            data.rows[index]?.known === false && (parsedRows[index]?.binLocations.length ?? 0) > 0,
          ))
          : new Set());
        setReplaceListOpen(false);
        setUploadError(null);
      })
      .catch(err => {
        if (err instanceof Error && err.name === "AbortError") return;
        const failure = getApiFailure(err, "Could not preview this import.");
        if (failure.status === 401) {
          logoutAdmin();
          setUploadError("Admin session expired. Please unlock again.");
          setBinDiffFailed(true);
          return;
        }
        setBinDiff(null);
        setBinDiffFailed(true);
        setUploadError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBinDiffPending(false);
      });
    return () => {
      controller.abort();
    };
  }, [rawCsv, parsedRows, adminToken, logoutAdmin, importMode, updateFieldsSignature]);

  const bulkPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const measurePollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bulkPollInFlightRef = useRef(false);
  const measurePollInFlightRef = useRef(false);
  const bulkPollGenerationRef = useRef(0);
  const measurePollGenerationRef = useRef(0);
  const bulkPollControllerRef = useRef<AbortController | null>(null);
  const measurePollControllerRef = useRef<AbortController | null>(null);
  const descriptionExpansionPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const descriptionExpansionPollInFlightRef = useRef(false);
  const descriptionExpansionPollGenerationRef = useRef(0);
  const descriptionExpansionPollControllerRef = useRef<AbortController | null>(null);
  const manualBackupPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualBackupPollInFlightRef = useRef(false);
  const manualBackupPollGenerationRef = useRef(0);
  const manualBackupPollControllerRef = useRef<AbortController | null>(null);
  const manualBackupHistoryControllerRef = useRef<AbortController | null>(null);
  const manualBackupHistoryGenerationRef = useRef(0);
  const manualBackupHistoryInFlightRef = useRef(false);
  const manualBackupHistoryNextCursorRef = useRef<number | null>(null);
  const manualBackupPollCallbackRef = useRef<() => Promise<void>>(async () => {});
  const bulkPollCallbackRef = useRef<() => Promise<void>>(async () => {});
  const measurePollCallbackRef = useRef<() => Promise<void>>(async () => {});
  const descriptionPollCallbackRef = useRef<() => Promise<void>>(async () => {});

  const stopBulkPoll = useCallback(() => {
    if (bulkPollRef.current !== null) {
      clearTimeout(bulkPollRef.current);
      bulkPollRef.current = null;
    }
    bulkPollGenerationRef.current += 1;
    bulkPollControllerRef.current?.abort();
    bulkPollControllerRef.current = null;
  }, []);

  const stopMeasurePoll = useCallback(() => {
    if (measurePollRef.current !== null) {
      clearTimeout(measurePollRef.current);
      measurePollRef.current = null;
    }
    measurePollGenerationRef.current += 1;
    measurePollControllerRef.current?.abort();
    measurePollControllerRef.current = null;
  }, []);

  const stopDescriptionExpansionPoll = useCallback(() => {
    if (descriptionExpansionPollRef.current !== null) {
      clearTimeout(descriptionExpansionPollRef.current);
      descriptionExpansionPollRef.current = null;
    }
    descriptionExpansionPollGenerationRef.current += 1;
    descriptionExpansionPollControllerRef.current?.abort();
    descriptionExpansionPollControllerRef.current = null;
  }, []);

  const stopManualBackupPoll = useCallback(() => {
    if (manualBackupPollRef.current !== null) {
      clearTimeout(manualBackupPollRef.current);
      manualBackupPollRef.current = null;
    }
    manualBackupPollGenerationRef.current += 1;
    manualBackupPollControllerRef.current?.abort();
    manualBackupPollControllerRef.current = null;
    manualBackupPollInFlightRef.current = false;
  }, []);

  const fetchManualBackupHistory = useCallback(async (append = false) => {
    if (
      !isMountedRef.current ||
      !isAdmin ||
      activeSection !== "people" ||
      !adminTokenRef.current ||
      (append && manualBackupHistoryNextCursorRef.current === null)
    ) return;
    if (manualBackupHistoryInFlightRef.current) return;

    const generation = ++manualBackupHistoryGenerationRef.current;
    manualBackupHistoryControllerRef.current?.abort();
    const controller = new AbortController();
    manualBackupHistoryControllerRef.current = controller;
    manualBackupHistoryInFlightRef.current = true;
    await Promise.resolve().then(async () => {
      const beforeId = append ? manualBackupHistoryNextCursorRef.current : null;
      const query = beforeId === null
        ? "limit=50"
        : `limit=50&before_id=${beforeId}`;
      const response = await fetch(`${API_BASE}/admin/snapshots/history?${query}`, {
        headers: { Authorization: `Bearer ${adminTokenRef.current}` },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Could not load backup history (HTTP ${response.status}).`);
      const parsed = ManualInventoryBackupHistoryPageSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("The server returned an unexpected backup history.");
      if (
        !isMountedRef.current ||
        generation !== manualBackupHistoryGenerationRef.current ||
        controller.signal.aborted
      ) return;
      setManualBackupHistory(previous => append ? [...previous, ...parsed.data.rows] : parsed.data.rows);
      manualBackupHistoryNextCursorRef.current = parsed.data.nextCursor;
      setManualBackupHistoryNextCursor(parsed.data.nextCursor);
      setManualBackupHistoryError(null);
    }).catch((error: unknown) => {
      if (controller.signal.aborted || !isMountedRef.current || generation !== manualBackupHistoryGenerationRef.current) return;
      setManualBackupHistoryError(error instanceof Error ? error.message : "Could not load database backup history.");
    }).finally(() => {
      if (manualBackupHistoryControllerRef.current === controller) {
        manualBackupHistoryControllerRef.current = null;
        manualBackupHistoryInFlightRef.current = false;
        if (append) setManualBackupHistoryLoadingMore(false);
        else setManualBackupHistoryLoading(false);
      }
    });
  }, [activeSection, isAdmin]);

  const backupFinishedAt = manualBackupStatus?.finishedAt;
  const [historyScope, setHistoryScope] = useState({
    activeSection: null as typeof activeSection,
    adminToken: null as typeof adminToken,
    isAdmin: false,
    finishedAt: undefined as typeof backupFinishedAt,
  });
  if (historyScope.activeSection !== activeSection || historyScope.adminToken !== adminToken ||
      historyScope.isAdmin !== isAdmin || historyScope.finishedAt !== backupFinishedAt) {
    if (historyScope.activeSection !== activeSection || historyScope.adminToken !== adminToken || historyScope.isAdmin !== isAdmin) {
      setManualBackupHistory([]);
      setManualBackupHistoryNextCursor(null);
    }
    setHistoryScope({ activeSection, adminToken, isAdmin, finishedAt: backupFinishedAt });
    setManualBackupHistoryError(null);
    setManualBackupHistoryLoading(isAdmin && activeSection === "people" && Boolean(adminToken));
    setManualBackupHistoryLoadingMore(false);
  }
  const requestBackupHistory = (append = false) => {
    if (append) setManualBackupHistoryLoadingMore(true);
    else setManualBackupHistoryLoading(true);
    setManualBackupHistoryError(null);
    void fetchManualBackupHistory(append);
  };
  useEffect(() => {
    if (!isAdmin || activeSection !== "people" || !adminToken) {
      manualBackupHistoryControllerRef.current?.abort();
      manualBackupHistoryControllerRef.current = null;
      manualBackupHistoryGenerationRef.current += 1;
      manualBackupHistoryInFlightRef.current = false;
      manualBackupHistoryNextCursorRef.current = null;
      return;
    }
    void fetchManualBackupHistory();
    return () => {
      manualBackupHistoryControllerRef.current?.abort();
      manualBackupHistoryControllerRef.current = null;
      manualBackupHistoryGenerationRef.current += 1;
      manualBackupHistoryInFlightRef.current = false;
    };
  }, [activeSection, adminToken, fetchManualBackupHistory, isAdmin]);

  useEffect(() => {
    if (
      activeSection === "people" &&
      manualBackupStatus?.finishedAt &&
      manualBackupStatus.status !== "running"
    ) {
      void fetchManualBackupHistory();
    }
  }, [activeSection, fetchManualBackupHistory, manualBackupStatus?.finishedAt, manualBackupStatus?.status]);

  const pollManualBackupStatus = useCallback(async () => {
    if (
      !isMountedRef.current ||
      !isAdmin ||
      activeSection !== "people" ||
      AppState.currentState !== "active" ||
      manualBackupPollInFlightRef.current
    ) return;
    const generation = manualBackupPollGenerationRef.current;
    const controller = new AbortController();
    manualBackupPollControllerRef.current = controller;
    manualBackupPollInFlightRef.current = true;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let timedOut = false;
    try {
      const token = adminTokenRef.current;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const { res, raw } = await Promise.race([
        (async () => {
          const res = await fetch(`${API_BASE}/admin/snapshots/status`, {
            headers,
            signal: controller.signal,
            cache: "no-store",
          });
          return { res, raw: res.ok ? await res.json() : null };
        })(),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(new Error("Database backup status request timed out."));
          }, 10000);
        }),
      ]);
      if (!isMountedRef.current || generation !== manualBackupPollGenerationRef.current || controller.signal.aborted) return;
      if (res.status === 401) {
        stopManualBackupPoll();
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (!res.ok) {
        setManualBackupError(`Could not load database backup status (HTTP ${res.status}).`);
        return;
      }
      if (raw === null) {
        setManualBackupStatus(null);
        setManualBackupError(null);
        stopManualBackupPoll();
        return;
      }
      const parsed = ManualInventoryBackupStatusSchema.safeParse(raw);
      if (!parsed.success) {
        setManualBackupError("The server returned an unexpected database backup status.");
        return;
      }
      setManualBackupStatus(parsed.data);
      setManualBackupError(null);
      if (parsed.data.status === "running") {
        setManualBackupAnnouncement("Database backup is in progress.");
      } else {
        stopManualBackupPoll();
        setManualBackupAnnouncement(
          parsed.data.status === "completed"
            ? "Database backup completed."
            : "Database backup failed. Retry is available.",
        );
      }
    } catch (error) {
      if (isMountedRef.current && generation === manualBackupPollGenerationRef.current && timedOut) {
        setManualBackupError("Database backup status timed out. Retrying automatically; the backup may still be running.");
      } else if (isMountedRef.current && generation === manualBackupPollGenerationRef.current && !controller.signal.aborted) {
        console.error("[upload] pollManualBackupStatus", error);
        setManualBackupError("Could not load database backup status. Check your connection.");
      }
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      if (manualBackupPollControllerRef.current === controller) {
        manualBackupPollControllerRef.current = null;
        manualBackupPollInFlightRef.current = false;
      }
      if (
        isMountedRef.current &&
        isAdmin &&
        activeSection === "people" &&
        AppState.currentState === "active" &&
        generation === manualBackupPollGenerationRef.current &&
        manualBackupPollRef.current === null
      ) {
        manualBackupPollRef.current = setTimeout(() => {
          manualBackupPollRef.current = null;
          void manualBackupPollCallbackRef.current();
        }, 2000);
      }
    }
  }, [activeSection, isAdmin, logoutAdmin, stopManualBackupPoll]);
  React.useLayoutEffect(() => { manualBackupPollCallbackRef.current = pollManualBackupStatus; }, [pollManualBackupStatus]);

  const startManualBackupPoll = useCallback(() => {
    stopManualBackupPoll();
    manualBackupPollGenerationRef.current += 1;
    const generation = manualBackupPollGenerationRef.current;
    void Promise.resolve().then(() => {
      if (isMountedRef.current && generation === manualBackupPollGenerationRef.current) {
        return pollManualBackupStatus();
      }
    });
  }, [pollManualBackupStatus, stopManualBackupPoll]);

  const handleStartManualBackup = useCallback(async () => {
    if (!isAdmin || !adminTokenRef.current || manualBackupPendingRef.current || manualBackupStatus?.status === "running") return;
    manualBackupPendingRef.current = true;
    setManualBackupPending(true);
    setManualBackupError(null);
    try {
      const res = await fetch(`${API_BASE}/admin/snapshots`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminTokenRef.current}` },
      });
      if (res.status === 401) {
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = ManualInventoryBackupStatusSchema.safeParse(await res.json());
      if (!parsed.success) throw new Error("The server returned an unexpected database backup response.");
      setManualBackupStatus(parsed.data);
      setManualBackupAnnouncement(
        parsed.data.status === "running"
          ? "Database backup accepted and is now in progress."
          : parsed.data.status === "failed"
            ? "Database backup could not be started. Retry is available."
            : "Database backup completed.",
      );
      if (parsed.data.status === "running") startManualBackupPoll();
    } catch (error) {
      console.error("[upload] handleStartManualBackup", error);
      setManualBackupError("Could not start the database backup. Please try again.");
      setManualBackupAnnouncement("Database backup could not be started.");
    } finally {
      manualBackupPendingRef.current = false;
      setManualBackupPending(false);
    }
  }, [isAdmin, logoutAdmin, manualBackupStatus?.status, startManualBackupPoll]);

  const confirmManualBackup = useCallback(() => {
    if (!isAdmin || !adminTokenRef.current || !manualBackupFocusedRef.current ||
        manualBackupSectionRef.current !== "people" || manualBackupConfirmRef.current ||
        manualBackupPendingRef.current || manualBackupStatus?.status === "running") return;
    Animated.sequence([
      Animated.timing(manualBackupPressAnim, { toValue: 0.96, duration: 90, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(manualBackupPressAnim, { toValue: 1, duration: 130, useNativeDriver: Platform.OS !== "web" }),
    ]).start();
    manualBackupConfirmRef.current = true;
    setManualBackupConfirmVisible(true);
  }, [isAdmin, manualBackupPressAnim, manualBackupStatus?.status]);

  const acceptManualBackup = useCallback(() => {
    if (!manualBackupConfirmRef.current) return;
    dismissManualBackupConfirm();
    if (!manualBackupFocusedRef.current || manualBackupSectionRef.current !== "people") return;
    void handleStartManualBackup();
  }, [dismissManualBackupConfirm, handleStartManualBackup]);

  const fetchEnrichSummary = useCallback(async () => {
    try {
      const token = adminTokenRef.current;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}/inventory/enrich-summary`, { headers });
      if (res.status === 401) {
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (!res.ok) return;
      const parsed = EnrichSummarySchema.safeParse(await res.json());
      if (!parsed.success) { console.warn("[upload] fetchEnrichSummary unexpected shape:", parsed.error.message); return; }
      const data = parsed.data;
      setEnrichSummary(data);
    } catch (err) {
      console.error('[upload] fetchEnrichSummary', err);
    }
  }, [logoutAdmin]);

  const pollBulkStatus = useCallback(async () => {
    if (!isMountedRef.current || bulkPollInFlightRef.current) return;
    const generation = bulkPollGenerationRef.current;
    const controller = new AbortController();
    bulkPollControllerRef.current = controller;
    bulkPollInFlightRef.current = true;
    try {
      const token = adminTokenRef.current;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}/inventory/bulk-enrich/status`, { headers, signal: controller.signal });
      if (!isMountedRef.current || generation !== bulkPollGenerationRef.current || controller.signal.aborted) return;
      if (res.status === 401) {
        stopBulkPoll();
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (!res.ok) return;
      const parsed = BulkJobStatusSchema.safeParse(await res.json());
      if (!isMountedRef.current || generation !== bulkPollGenerationRef.current || controller.signal.aborted) return;
      if (!parsed.success) { console.warn("[upload] pollBulkStatus unexpected shape:", parsed.error.message); return; }
      const data = parsed.data;
      setBulkJobStatus(data);
      if (data.running) {
        void fetchEnrichSummary();
      } else {
        stopBulkPoll();
        void fetchEnrichSummary();
      }
    } catch (err) {
      if (!controller.signal.aborted) console.error('[upload] pollBulkStatus', err);
    } finally {
      bulkPollInFlightRef.current = false;
      if (bulkPollControllerRef.current === controller) bulkPollControllerRef.current = null;
      if (isMountedRef.current && generation === bulkPollGenerationRef.current && bulkPollRef.current === null) {
        bulkPollRef.current = setTimeout(() => {
          bulkPollRef.current = null;
          void bulkPollCallbackRef.current();
        }, 2000);
      }
    }
  }, [stopBulkPoll, fetchEnrichSummary, logoutAdmin]);
  React.useLayoutEffect(() => { bulkPollCallbackRef.current = pollBulkStatus; }, [pollBulkStatus]);

  const startBulkPoll = useCallback(() => {
    stopBulkPoll();
    bulkPollGenerationRef.current += 1;
    // Fire an immediate fetch so the UI responds before the first 2s tick
    void pollBulkStatus();
  }, [stopBulkPoll, pollBulkStatus]);

  const pollMeasureStatus = useCallback(async () => {
    if (!isMountedRef.current || measurePollInFlightRef.current) return;
    const generation = measurePollGenerationRef.current;
    const controller = new AbortController();
    measurePollControllerRef.current = controller;
    measurePollInFlightRef.current = true;
    try {
      const token = adminTokenRef.current;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}/inventory/enrich-measurements/status`, { headers, signal: controller.signal });
      if (!isMountedRef.current || generation !== measurePollGenerationRef.current || controller.signal.aborted) return;
      if (res.status === 401) {
        stopMeasurePoll();
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (!res.ok) return;
      const parsed = MeasureJobStatusSchema.safeParse(await res.json());
      if (!isMountedRef.current || generation !== measurePollGenerationRef.current || controller.signal.aborted) return;
      if (!parsed.success) { console.warn("[upload] pollMeasureStatus unexpected shape:", parsed.error.message); return; }
      const data = parsed.data;
      setMeasureJobStatus(data);
      if (data.running) {
        void fetchEnrichSummary();
      } else {
        stopMeasurePoll();
        void fetchEnrichSummary();
      }
    } catch (err) {
      if (!controller.signal.aborted) console.error('[upload] pollMeasureStatus', err);
    } finally {
      measurePollInFlightRef.current = false;
      if (measurePollControllerRef.current === controller) measurePollControllerRef.current = null;
      if (isMountedRef.current && generation === measurePollGenerationRef.current && measurePollRef.current === null) {
        measurePollRef.current = setTimeout(() => {
          measurePollRef.current = null;
          void measurePollCallbackRef.current();
        }, 2000);
      }
    }
  }, [stopMeasurePoll, fetchEnrichSummary, logoutAdmin]);
  React.useLayoutEffect(() => { measurePollCallbackRef.current = pollMeasureStatus; }, [pollMeasureStatus]);

  const startMeasurePoll = useCallback(() => {
    stopMeasurePoll();
    measurePollGenerationRef.current += 1;
    void pollMeasureStatus();
  }, [stopMeasurePoll, pollMeasureStatus]);

  const pollDescriptionExpansionStatus = useCallback(async () => {
    if (
      !isMountedRef.current ||
      !isAdmin ||
      descriptionExpansionPollInFlightRef.current
    ) return;
    const generation = descriptionExpansionPollGenerationRef.current;
    const controller = new AbortController();
    descriptionExpansionPollControllerRef.current = controller;
    descriptionExpansionPollInFlightRef.current = true;
    try {
      const token = adminTokenRef.current;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}/inventory/description-expansion/status`, {
        headers,
        signal: controller.signal,
      });
      if (!isMountedRef.current || generation !== descriptionExpansionPollGenerationRef.current || controller.signal.aborted) return;
      if (res.status === 401) {
        stopDescriptionExpansionPoll();
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (!res.ok) {
        setDescriptionExpansionError(`Could not load description expansion status (HTTP ${res.status}).`);
        return;
      }
      const parsed = DescriptionExpansionJobStatusSchema.safeParse(await res.json());
      if (!parsed.success) {
        console.warn("[upload] description expansion status unexpected shape:", parsed.error.message);
        setDescriptionExpansionError("The server returned an unexpected description expansion status.");
        return;
      }
      setDescriptionExpansionJobStatus(parsed.data);
      setDescriptionExpansionError(null);
      if (!parsed.data.running) stopDescriptionExpansionPoll();
    } catch (err) {
      if (!controller.signal.aborted) {
        console.error("[upload] pollDescriptionExpansionStatus", err);
        setDescriptionExpansionError("Could not load description expansion status. Check your connection.");
      }
    } finally {
      descriptionExpansionPollInFlightRef.current = false;
      if (descriptionExpansionPollControllerRef.current === controller) {
        descriptionExpansionPollControllerRef.current = null;
      }
      if (
        isMountedRef.current &&
        isAdmin &&
        generation === descriptionExpansionPollGenerationRef.current &&
        descriptionExpansionPollRef.current === null
      ) {
        descriptionExpansionPollRef.current = setTimeout(() => {
          descriptionExpansionPollRef.current = null;
          void descriptionPollCallbackRef.current();
        }, 2000);
      }
    }
  }, [isAdmin, logoutAdmin, stopDescriptionExpansionPoll]);
  React.useLayoutEffect(() => { descriptionPollCallbackRef.current = pollDescriptionExpansionStatus; }, [pollDescriptionExpansionStatus]);

  const startDescriptionExpansionPoll = useCallback(() => {
    stopDescriptionExpansionPoll();
    descriptionExpansionPollGenerationRef.current += 1;
    const generation = descriptionExpansionPollGenerationRef.current;
    void Promise.resolve().then(() => {
      if (isMountedRef.current && generation === descriptionExpansionPollGenerationRef.current) {
        return pollDescriptionExpansionStatus();
      }
    });
  }, [pollDescriptionExpansionStatus, stopDescriptionExpansionPoll]);

  const handleQueryExport = useCallback(async (format: "csv" | "xlsx") => {
    if (!adminToken || queryExportPending || !queryText.trim()) return;
    setQueryExportPending(format);
    try {
      const res = await fetch(`${API_BASE}/admin/query?format=${format}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ sql: queryText }),
      });
      if (res.status === 401) {
        logoutAdmin();
        return;
      }
      if (!res.ok) {
        setQueryError(`Export failed: HTTP ${res.status}`);
        return;
      }

      const blob = await res.blob();
      const filename = `query-results.${format}`;

      if (Platform.OS === "web") {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } else {
        const arrayBuffer = await blob.arrayBuffer();
        const file = new FsFile(FsPaths.cache, filename);
        await file.write(new Uint8Array(arrayBuffer));
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(file.uri, {
            mimeType: format === "csv"
              ? "text/csv"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            dialogTitle: `Export ${format.toUpperCase()}`,
          });
        }
      }
    } catch (err) {
      console.error('[upload] handleQueryExport', err);
      setQueryError('Export failed — check your connection and try again.');
    } finally {
      setQueryExportPending(null);
    }
  }, [adminToken, queryExportPending, queryText, logoutAdmin]);

  // On admin login, load coverage summary and check if jobs are already running.
  // On admin logout (isAdmin → false), stop any active polling immediately.
  const [pollUiScope, setPollUiScope] = useState({ isAdmin: false, activeSection: null as typeof activeSection });
  if (pollUiScope.isAdmin !== isAdmin || pollUiScope.activeSection !== activeSection) {
    if (isAdmin && !pollUiScope.isAdmin) {
      setUploadError(null);
      setBulkEnrichError(null);
      setMeasureEnrichError(null);
    }
    if (isAdmin && activeSection === "people") {
      setDescriptionExpansionError(null);
      setManualBackupError(null);
    }
    setPollUiScope({ isAdmin, activeSection });
  }
  useEffect(() => {
    if (!isAdmin) {
      stopBulkPoll();
      stopMeasurePoll();
      return;
    }
    const controller = new AbortController();
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      void fetchEnrichSummary();
      try {
        const token = adminTokenRef.current;
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const [bulkRes, measureRes] = await Promise.all([
          fetch(`${API_BASE}/inventory/bulk-enrich/status`, { headers, signal: controller.signal }),
          fetch(`${API_BASE}/inventory/enrich-measurements/status`, { headers, signal: controller.signal }),
        ]);
        if (controller.signal.aborted || !isMountedRef.current) return;
        if (bulkRes.status === 401 || measureRes.status === 401) {
          logoutAdmin();
          setUploadError("Admin session expired. Please unlock again.");
          return;
        }
        if (bulkRes.ok) {
          const bulkParsed = BulkJobStatusSchema.safeParse(await bulkRes.json());
          if (bulkParsed.success && !controller.signal.aborted) {
            setBulkJobStatus(bulkParsed.data);
            if (bulkParsed.data.running) startBulkPoll();
          }
        }
        if (measureRes.ok) {
          const measureParsed = MeasureJobStatusSchema.safeParse(await measureRes.json());
          if (measureParsed.success && !controller.signal.aborted) {
            setMeasureJobStatus(measureParsed.data);
            if (measureParsed.data.running) startMeasurePoll();
          }
        }
      } catch (err) {
        if (controller.signal.aborted || !isMountedRef.current) return;
        console.error('[upload] load initial job status', err);
        setUploadError("Could not load enrichment status. Check your connection.");
      }
    });
    return () => {
      controller.abort();
      stopBulkPoll();
      stopMeasurePoll();
    };
  }, [isAdmin, fetchEnrichSummary, startBulkPoll, stopBulkPoll, startMeasurePoll, stopMeasurePoll, logoutAdmin]);

  useEffect(() => {
    if (!isAdmin) {
      stopDescriptionExpansionPoll();
      return;
    }
    startDescriptionExpansionPoll();
    return () => {
      stopDescriptionExpansionPoll();
    };
  }, [
    isAdmin,
    startDescriptionExpansionPoll,
    stopDescriptionExpansionPoll,
  ]);

  useEffect(() => {
    if (!isAdmin || activeSection !== "people") {
      stopManualBackupPoll();
      return;
    }
    startManualBackupPoll();
    return () => {
      stopManualBackupPoll();
    };
  }, [activeSection, isAdmin, startManualBackupPoll, stopManualBackupPoll]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && isAdmin && activeSection === "people") {
        startManualBackupPoll();
      } else if (nextState !== "active") {
        stopManualBackupPoll();
      }
    });
    return () => subscription.remove();
  }, [activeSection, isAdmin, startManualBackupPoll, stopManualBackupPoll]);

  // Clean up polling on unmount
  useEffect(() => () => {
    stopBulkPoll();
    stopMeasurePoll();
    stopDescriptionExpansionPoll();
    stopManualBackupPoll();
    if (pasteDebounceRef.current) clearTimeout(pasteDebounceRef.current);
  }, [stopBulkPoll, stopMeasurePoll, stopDescriptionExpansionPoll, stopManualBackupPoll]);

  const handleStartBulkEnrich = async (force = false) => {
    setBulkEnrichError(null);
    setBulkEnrichPending(true);
    try {
      const res = await fetch(`${API_BASE}/inventory/bulk-enrich`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders },
        body: JSON.stringify({ force }),
      });
      if (res.status === 409) {
        const p409 = BulkJobWrapperSchema.safeParse(await res.json());
        if (p409.success) setBulkJobStatus(p409.data.job);
        startBulkPoll();
        return;
      }
      if (!res.ok) {
        const errParsed = ApiErrorSchema.safeParse(await res.json().catch(() => ({})));
        setBulkEnrichError(errParsed.success ? (errParsed.data.error ?? "Failed to start bulk enrichment") : "Failed to start bulk enrichment");
        return;
      }
      const pOk = BulkJobWrapperSchema.safeParse(await res.json());
      if (!pOk.success) { console.warn("[upload] bulk-enrich start unexpected shape:", pOk.error.message); setBulkEnrichError("Unexpected response from server — please try again."); return; }
      setBulkJobStatus(pOk.data.job);
      startBulkPoll();
    } catch {
      setBulkEnrichError("Failed to start bulk enrichment. Check your connection and try again.");
    } finally {
      setBulkEnrichPending(false);
    }
  };

  const handleStopBulkEnrich = async () => {
    setBulkStopPending(true);
    try {
      const res = await fetch(`${API_BASE}/inventory/bulk-enrich`, {
        method: "DELETE",
        headers: { ...adminHeaders },
      });
      if (res.ok) {
        const pStop = BulkJobWrapperSchema.safeParse(await res.json());
        if (pStop.success) setBulkJobStatus(pStop.data.job);
      }
    } catch {
      // silently ignore — polling will detect the stopped state shortly
    } finally {
      setBulkStopPending(false);
    }
  };

  const startDescriptionExpansion = async () => {
    setDescriptionExpansionError(null);
    setDescriptionExpansionPending(true);
    try {
      const res = await fetch(`${API_BASE}/inventory/description-expansion`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders },
        body: "{}",
      });
      if (res.status === 401) {
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (res.status === 409) {
        const parsed = DescriptionExpansionJobWrapperSchema.safeParse(await res.json());
        if (parsed.success) setDescriptionExpansionJobStatus(parsed.data.job);
        startDescriptionExpansionPoll();
        return;
      }
      if (!res.ok) {
        const error = ApiErrorSchema.safeParse(await res.json().catch(() => ({})));
        setDescriptionExpansionError(
          error.success
            ? (error.data.error ?? "Failed to start database description expansion.")
            : "Failed to start database description expansion.",
        );
        return;
      }
      const parsed = DescriptionExpansionJobWrapperSchema.safeParse(await res.json());
      if (!parsed.success) {
        console.warn("[upload] description expansion start unexpected shape:", parsed.error.message);
        setDescriptionExpansionError("The server returned an unexpected start response.");
        return;
      }
      setDescriptionExpansionJobStatus(parsed.data.job);
      startDescriptionExpansionPoll();
    } catch (err) {
      console.error("[upload] startDescriptionExpansion", err);
      setDescriptionExpansionError("Failed to start database description expansion. Check your connection and try again.");
    } finally {
      setDescriptionExpansionPending(false);
    }
  };

  const handleStartDescriptionExpansion = () => {
    if (descriptionExpansionPending || descriptionExpansionJobStatus?.running) return;
    Alert.alert(
      "Start database description expansion?",
      "This will process every inventory row with a missing expanded description. Existing descriptions are preserved, and only AI results with at least 70% confidence are saved.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Start expansion",
          style: "destructive",
          onPress: () => {
            void startDescriptionExpansion();
          },
        },
      ],
    );
  };

  const handleStopDescriptionExpansion = async () => {
    setDescriptionExpansionStopPending(true);
    try {
      const res = await fetch(`${API_BASE}/inventory/description-expansion`, {
        method: "DELETE",
        headers: adminHeaders,
      });
      if (res.status === 401) {
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
        return;
      }
      if (res.ok) {
        const parsed = DescriptionExpansionJobWrapperSchema.safeParse(await res.json());
        if (parsed.success) setDescriptionExpansionJobStatus(parsed.data.job);
      } else if (res.status !== 409) {
        setDescriptionExpansionError("Could not request a stop. The server will continue reporting the current status.");
      }
    } catch (err) {
      console.error("[upload] stopDescriptionExpansion", err);
      setDescriptionExpansionError("Could not request a stop. Check your connection and try again.");
    } finally {
      setDescriptionExpansionStopPending(false);
    }
  };

  const handleStartMeasureEnrich = async () => {
    setMeasureEnrichError(null);
    setMeasureEnrichPending(true);
    try {
      const res = await fetch(`${API_BASE}/inventory/enrich-measurements`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders },
      });
      if (res.status === 409) {
        const p409m = MeasureJobWrapperSchema.safeParse(await res.json());
        if (p409m.success) setMeasureJobStatus(p409m.data.job);
        startMeasurePoll();
        return;
      }
      if (!res.ok) {
        const errParsedM = ApiErrorSchema.safeParse(await res.json().catch(() => ({})));
        setMeasureEnrichError(errParsedM.success ? (errParsedM.data.error ?? "Failed to start measurement enrichment") : "Failed to start measurement enrichment");
        return;
      }
      const pOkM = MeasureJobWrapperSchema.safeParse(await res.json());
      if (!pOkM.success) { console.warn("[upload] measure-enrich start unexpected shape:", pOkM.error.message); setMeasureEnrichError("Unexpected response from server — please try again."); return; }
      setMeasureJobStatus(pOkM.data.job);
      startMeasurePoll();
    } catch {
      setMeasureEnrichError("Failed to start measurement enrichment. Check your connection and try again.");
    } finally {
      setMeasureEnrichPending(false);
    }
  };

  const handleStartExpandDescriptions = async (extraHeaders?: Record<string, string>) => {
    const generation = screenGenerationRef.current;
    expandDescControllerRef.current?.abort();
    const controller = new AbortController();
    expandDescControllerRef.current = controller;
    expandDescAbortedRef.current = false;
    AsyncStorage.removeItem(EXPAND_DESC_DRAFT_KEY).catch(() => {});
    setExpandDescDraftSavedAt(null);
    setExpandDescRunning(true);
    setExpandDescError(null);
    setExpandDescResults([]);
    setExpandDescProgress(null);
    setExpandDescModel(null);
    setExpandDescStreamDone(false);
    setExpandDescRemaining(null);

    try {
      const response = await fetch(`${API_BASE}/inventory/expand-descriptions`, {
        method: "POST",
        headers: { ...adminHeaders, ...extraHeaders },
        signal: controller.signal,
      });
      if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;

      if (!response.ok) {
        if (response.status === 401) {
          logoutAdmin();
          setUploadError("Admin session expired. Please unlock again.");
          return;
        }
        const errParsedED = ApiErrorSchema.safeParse(await response.json().catch(() => ({})));
        setExpandDescError(errParsedED.success ? (errParsedED.data.error ?? "Failed to start expansion") : "Failed to start expansion");
        return;
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        setExpandDescError("Export failed — no response body. Please try again.");
        return;
      }

      expandDescReaderRef.current = reader;
      let sseBuffer = "";
      let poeChainExhausted = false;

      const processLine = (line: string) => {
        if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;
        if (!line.startsWith("data: ")) return;
        try {
          const rawData: unknown = JSON.parse(line.slice(6));
          const parsedData = SseExpandDescDataSchema.safeParse(rawData);
          if (!parsedData.success) { console.warn("[upload] SSE expand-desc unexpected shape:", parsedData.error.message); return; }
          const data = parsedData.data;
          if (data.status === "poe_chain_exhausted") {
            poeChainExhausted = true;
            return;
          }
          if (data.model != null && data.id == null && !data.done) {
            setExpandDescModel(data.model);
            if (data.total != null) {
              setExpandDescProgress({ done: 0, total: data.total });
            }
          } else if (data.done) {
            setExpandDescStreamDone(true);
            setExpandDescRemaining(data.remaining ?? null);
            setExpandDescProgress({ done: data.processed ?? 0, total: data.total ?? 0 });
          } else if (data.id != null) {
            setExpandDescResults(prev => [...prev, {
              id: data.id!,
              partNumber: data.partNumber ?? "",
              originalDescription: data.originalDescription ?? "",
              expandedDescription: data.expandedDescription ?? null,
              editedText: data.expandedDescription ?? "",
              savedStatus: data.error ? "discarded" : data.autoSaved ? "saved" : "pending",
              error: data.error,
              confidence: data.confidence ?? null,
              autoSaved: data.autoSaved ?? false,
            }]);
            if (data.progress != null && data.total != null) {
              setExpandDescProgress({ done: data.progress, total: data.total });
            }
          }
        } catch (err) { console.warn('[expandDesc] SSE parse error', line, err); }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split("\n");
        sseBuffer = lines.pop() ?? "";
        for (const line of lines) processLine(line.trim());
      }
      if (sseBuffer.trim()) processLine(sseBuffer.trim());

      if (poeChainExhausted && !extraHeaders?.["x-use-openai-fallback"] &&
        isMountedRef.current && generation === screenGenerationRef.current) {
        Alert.alert(
          "AI Unavailable",
          "All AI bots are currently unavailable. Retry using OpenAI instead?",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Use OpenAI",
              onPress: () => handleStartExpandDescriptions({ "x-use-openai-fallback": "true" }),
            },
          ],
        );
      }

      expandDescReaderRef.current = null;
    } catch {
      if (!expandDescAbortedRef.current && isMountedRef.current && generation === screenGenerationRef.current) {
        setExpandDescError("Failed to expand descriptions. Check your connection and try again.");
      }
      expandDescReaderRef.current = null;
    } finally {
      if (!expandDescAbortedRef.current && isMountedRef.current && generation === screenGenerationRef.current) {
        setExpandDescRunning(false);
      }
    }
  };

  const handleSaveExpandResult = useCallback(async (id: number, text: string) => {
    setExpandDescResults(prev =>
      prev.map(r => r.id === id ? { ...r, savedStatus: "saving" } : r),
    );
    try {
      const res = await fetch(`${API_BASE}/inventory/${id}/expanded-description`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...adminHeaders },
        body: JSON.stringify({ expandedDescription: text.trim() || null }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setExpandDescResults(prev =>
        prev.map(r => r.id === id ? { ...r, savedStatus: "saved", editedText: text } : r),
      );
    } catch {
      setExpandDescResults(prev =>
        prev.map(r => r.id === id ? { ...r, savedStatus: "error" } : r),
      );
    }
  }, [adminHeaders]);

  const handleDiscardExpandResult = useCallback((id: number) => {
    setExpandDescResults(prev =>
      prev.map(r => r.id === id ? { ...r, savedStatus: "discarded" } : r),
    );
  }, []);

  const handleRetryExpandResult = useCallback(async (id: number) => {
    setExpandDescResults(prev =>
      prev.map(r => r.id === id ? { ...r, savedStatus: "retrying" as const } : r),
    );
    try {
      const res = await fetch(`${API_BASE}/inventory/${id}/expand-description`, {
        method: "POST",
        headers: { ...adminHeaders },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as Record<string, unknown>;
        const errMsg = typeof body["error"] === "string" ? body["error"] : `HTTP ${res.status}`;
        setExpandDescResults(prev =>
          prev.map(r => r.id === id ? { ...r, savedStatus: "discarded" as const, error: errMsg } : r),
        );
        return;
      }
      const data = await res.json() as {
        id: number;
        partNumber: string;
        originalDescription: string;
        expandedDescription: string;
      };
      setExpandDescResults(prev =>
        prev.map(r =>
          r.id === id
            ? {
                ...r,
                expandedDescription: data.expandedDescription,
                editedText: data.expandedDescription,
                savedStatus: "pending" as const,
                error: undefined,
              }
            : r,
        ),
      );
    } catch {
      setExpandDescResults(prev =>
        prev.map(r =>
          r.id === id
            ? { ...r, savedStatus: "discarded" as const, error: "Network error — retry failed" }
            : r,
        ),
      );
    }
  }, [adminHeaders]);

  const handleTextBlur = useCallback((id: number, text: string) => {
    setExpandDescResults(prev =>
      prev.map(r => r.id === id ? { ...r, editedText: text } : r),
    );
  }, []);

  const handleSaveAll = async () => {
    await runSaveAll(
      expandDescResults,
      expandDescRunning,
      (id, status) =>
        setExpandDescResults(prev =>
          prev.map(r => r.id === id ? { ...r, savedStatus: status } : r),
        ),
      API_BASE,
      adminHeaders,
    );
  };

  const handleDiscardAll = () => {
    setExpandDescResults(prev => applyDiscardAll(prev, expandDescRunning));
  };

  const handleClearExpandDescDraft = useCallback(() => {
    AsyncStorage.removeItem(EXPAND_DESC_DRAFT_KEY).catch(() => {});
    setExpandDescResults([]);
    setExpandDescStreamDone(false);
    setExpandDescModel(null);
    setExpandDescRemaining(null);
    setExpandDescDraftSavedAt(null);
  }, []);

  // Load draft on mount
  useEffect(() => {
    AsyncStorage.getItem(EXPAND_DESC_DRAFT_KEY).then(raw => {
      if (!raw) return;

      try {
        const draft: ExpandDescDraft = JSON.parse(raw);
        const pending = draft.results.filter(
          r => r.savedStatus === "pending" || r.savedStatus === "saving",
        ).map(r => r.savedStatus === "saving" ? { ...r, savedStatus: "pending" as const } : r);
        if (pending.length === 0) {
          AsyncStorage.removeItem(EXPAND_DESC_DRAFT_KEY).catch(() => {});
          return;
        }
        setExpandDescResults(pending);
        setExpandDescStreamDone(draft.streamDone);
        setExpandDescModel(draft.model);
        setExpandDescRemaining(draft.remaining);
        setExpandDescDraftSavedAt(draft.savedAt);
      } catch { /* ignore corrupt draft */ }
    }).catch(err => reportStorageError('AsyncStorage read failed (EXPAND_DESC_DRAFT_KEY)', err));
  }, []);

  const hasPendingExpansion = expandDescResults.some(r => r.savedStatus === "pending" || r.savedStatus === "saving");
  const [previousExpansionResults, setPreviousExpansionResults] = useState(expandDescResults);
  if (previousExpansionResults !== expandDescResults) {
    setPreviousExpansionResults(expandDescResults);
    if (!hasPendingExpansion) setExpandDescDraftSavedAt(null);
  }
  // Save draft whenever results change (auto-clear when all resolved)
  useEffect(() => {
    if (expandDescResults.length === 0) return;
    const hasPending = expandDescResults.some(
      r => r.savedStatus === "pending" || r.savedStatus === "saving",
    );
    if (!hasPending) {
      AsyncStorage.removeItem(EXPAND_DESC_DRAFT_KEY).catch(() => {});
      return;
    }
    const draft: ExpandDescDraft = {
      results: expandDescResults,
      streamDone: expandDescStreamDone,
      model: expandDescModel,
      remaining: expandDescRemaining,
      savedAt: Date.now(),
    };
    AsyncStorage.setItem(EXPAND_DESC_DRAFT_KEY, JSON.stringify(draft)).catch(() => {});
  }, [expandDescResults, expandDescStreamDone, expandDescModel, expandDescRemaining]);

  const handlePickFile = async () => {
    const selectionGeneration = fileSelectionGenerationRef.current + 1;
    fileSelectionGenerationRef.current = selectionGeneration;
    const isCurrentSelection = () =>
      isMountedRef.current && fileSelectionGenerationRef.current === selectionGeneration;

    setPasteText("");
    if (pasteDebounceRef.current) clearTimeout(pasteDebounceRef.current);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "text/csv",
          "text/comma-separated-values",
          "text/plain",
          "application/vnd.ms-excel",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.oasis.opendocument.spreadsheet",
          "application/octet-stream",
          "*/*",
        ],
        multiple: importMode === "selective",
        copyToCacheDirectory: true,
      });

      if (!isCurrentSelection()) return;
      if (result.canceled || !result.assets?.length) return;

      const assets = result.assets;
      // Clear any previous import before parsing the new selection. This
      // prevents an invalid or empty workbook from leaving stale rows eligible
      // for preview/upload.
      setFileName(null);
      setFileType(null);
      setParsedRows([]);
      setRawCsv(null);
      setSelectedImportFiles(assets.map(asset => ({
        name: asset.name,
        type: getImportFileType(asset.name),
        rowCount: 0,
        status: "parsing" as const,
      })));
      setUploadError(null);
      setUploadSuccess(null);
      setRestoredImportNeedsReview(false);
      restoredSkipBinRowsRef.current = null;
      restoredUnknownRowsRef.current = null;

      const mergedSelectiveRows = new Map<string, ParsedRow>();
      let singleFileRows: Array<ParsedRow> = [];
      const parsedFiles: Array<SelectedImportFile> = [];
      for (const [index, asset] of assets.entries()) {
        if (!isCurrentSelection()) return;
        const ext = asset.name.split(".").pop()?.toLowerCase() ?? "";
        let rows: Array<ParsedRow>;

        try {
          if (ext === "csv" || ext === "txt") {
            const response = await fetch(asset.uri);
            if (!response.ok) throw new Error(`Failed to read file: ${response.status}`);
            rows = parseCSV(await response.text());
          } else if (["xlsx", "xlsm"].includes(ext)) {
            rows = await parseXlsx(asset.uri);
          } else if (ext === "ods") {
            rows = await parseOds(asset.uri);
          } else {
            try {
              const response = await fetch(asset.uri);
              if (!response.ok) throw new Error(`Failed to read file: ${response.status}`);
              rows = parseCSV(await response.text());
            } catch {
              rows = await parseXlsx(asset.uri);
            }
          }
        } catch (err) {
          if (!isCurrentSelection()) return;
          const message = err instanceof Error && (err.message.includes("must be") || err.message.startsWith("Malformed CSV"))
            ? err.message
            : `Failed to read "${asset.name}". Please choose the files again.`;
          setSelectedImportFiles(assets.map((selectedAsset, selectedIndex) => ({
            name: selectedAsset.name,
            type: getImportFileType(selectedAsset.name),
            rowCount: parsedFiles[selectedIndex]?.rowCount ?? 0,
            status: selectedIndex === index ? "failed" : parsedFiles[selectedIndex] ? "ready" : "parsing",
          })));
          setUploadError(message);
          return;
        }

        if (!isCurrentSelection()) return;
        if (rows.length === 0) {
          setSelectedImportFiles(assets.map((selectedAsset, selectedIndex) => ({
            name: selectedAsset.name,
            type: getImportFileType(selectedAsset.name),
            rowCount: parsedFiles[selectedIndex]?.rowCount ?? 0,
            status: selectedIndex === index ? "failed" : parsedFiles[selectedIndex] ? "ready" : "parsing",
          })));
          setUploadError(`No data rows found in "${asset.name}". Ensure it has columns named: vendor, catalog (required), description, bin (optional).`);
          return;
        }
        if (importMode === "selective") {
          mergeRowsInto(mergedSelectiveRows, rows);
        } else {
          singleFileRows = rows;
        }
        const parsedType = getImportFileType(asset.name);
        parsedFiles.push({ name: asset.name, type: parsedType, rowCount: rows.length, status: "ready" });
        setSelectedImportFiles([
          ...parsedFiles,
          ...assets.slice(index + 1).map(selectedAsset => ({
            name: selectedAsset.name,
            type: getImportFileType(selectedAsset.name),
            rowCount: 0,
            status: "parsing" as const,
          })),
        ]);
      }

      if (!isCurrentSelection()) return;
      const rows = importMode === "selective" ? [...mergedSelectiveRows.values()] : singleFileRows;
      if (rows.length === 0) {
        setUploadError("No data rows found. Ensure your file has columns named: vendor, catalog (required), description, bin (optional).");
        return;
      }
      setUploadSuccess(null);
      if (importMode === "selective") {
        setSelectedImportFiles(parsedFiles);
      } else {
        setSelectedImportFiles([]);
        const firstFile = parsedFiles[0]!;
        setFileName(firstFile.name);
        setFileType(firstFile.type);
      }
      setRawCsv(serializeToCsv(rows, new Set(), { preserveSourceColumns: importMode === "selective" }));
      setParsedRows(rows);
    } catch (err) {
      if (!isCurrentSelection()) return;
      setUploadError(err instanceof Error && (err.message.includes("must be") || err.message.startsWith("Malformed CSV"))
        ? err.message
        : "Failed to read file. Please try again.");
    }
  };

  const handleImportModeChange = (mode: ImportMode) => {
    if (mode === importMode) return;
    fileSelectionGenerationRef.current += 1;
    if (pasteDebounceRef.current) {
      clearTimeout(pasteDebounceRef.current);
      pasteDebounceRef.current = null;
    }
    setImportMode(mode);
    setParsedRows([]);
    setRawCsv(null);
    setFileName(null);
    setFileType(null);
    setSelectedImportFiles([]);
    setPasteText("");
    setUploadError(null);
    setUploadSuccess(null);
    setUpdateFieldMenuOpen(false);
    setRestoredImportNeedsReview(false);
    restoredSkipBinRowsRef.current = null;
    restoredUnknownRowsRef.current = null;
  };

  const handlePasteChange = useCallback((text: string) => {
    fileSelectionGenerationRef.current += 1;
    setPasteText(text);
    setFileName(null);
    setFileType(null);
    setSelectedImportFiles([]);
    setParsedRows([]);
    setRawCsv(null);
    setRestoredImportNeedsReview(false);
    restoredSkipBinRowsRef.current = null;
    restoredUnknownRowsRef.current = null;
    if (pasteDebounceRef.current) clearTimeout(pasteDebounceRef.current);
    if (!text.trim()) {
      return;
    }
    pasteDebounceRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      try {
        const rows = parseCSV(text);
        if (rows.length === 0) {
          setUploadError("No data rows found. Ensure the text has columns: vendor, catalog (required), description, bin (optional).");
          return;
        }
        setUploadError(null);
        setUploadSuccess(null);
        setParsedRows(rows);
        setRawCsv(serializeToCsv(rows, new Set(), { preserveSourceColumns: importMode === "selective" }));
      } catch (err) {
        setParsedRows([]);
        setRawCsv(null);
        setUploadError(err instanceof Error && (err.message.includes("must be") || err.message.startsWith("Malformed CSV"))
          ? err.message
          : "Failed to parse pasted rows. Please check the spreadsheet values and try again.");
      }
    }, 400);
  }, [importMode]);

  const handleUpload = async () => {
    if (!parsedRows.length || !rawCsv) return;
    if (restoredImportNeedsReview) return;
    if (importMode === "selective" && selectedUpdateFields.length === 0) return;
    // Defensive guard: never commit an upload if the preview hasn't successfully
    // loaded. The UI already keeps the button disabled in this state, but this
    // guard adds a function-level safety net in case of unexpected state drift.
    if (binDiffPending || binDiffFailed || binDiff === null) return;
    if (binDiff.willBarcodeConflicts > 0) return;
    if (activeReplacementCount(binDiff.willReplaceBins, skipBinRows, binDiff.rows) > 0 && !replaceConfirmed) return;
    setUploadError(null);
    setUploadSuccess(null);
    setUploadPending(true);
    try {
      // Build the CSV to submit. For rows where the admin toggled "skip bin
      // update" we rebuild the CSV with those bin cells blanked so the server
      // preserves the existing assignment instead of overwriting it.
      // When no rows are skipped we send the original raw CSV unchanged.
      const csvToSubmit = skipBinRows.size > 0
        ? serializeToCsv(parsedRows, skipBinRows, { preserveSourceColumns: importMode === "selective" })
        : rawCsv;
      const addUnknown = importMode === "selective"
        ? [...selectedUnknownRows]
          .filter(index => binDiff.rows[index]?.known === false && (parsedRows[index]?.binLocations.length ?? 0) > 0)
          .map(index => ({ vendor: parsedRows[index]!.vendor, catalog: parsedRows[index]!.catalog }))
        : [];

      const uploadResponse = await applyAdminUpload(
        {
          csv: csvToSubmit,
          ...(importMode === "selective" ? { updateFields: selectedUpdateFields, addUnknown } : {}),
        },
        { headers: importHeaders },
      );
      if (!isMountedRef.current) return;

      const resultParsed = UploadResultSchema.safeParse(uploadResponse);
      if (!isMountedRef.current) return;
      if (!resultParsed.success) { console.warn("[upload] upload result unexpected shape:", resultParsed.error.message); setUploadError("Unexpected response from server — please try again."); return; }
      const result = resultParsed.data;
      setUploadSuccess({
        inserted: result.inserted,
        updated: result.updated,
        total: result.total,
        ...(result.unknownSkipped !== undefined ? { unknownSkipped: result.unknownSkipped } : {}),
      });
      setParsedRows([]);
      setRawCsv(null);
      setFileName(null);
      setFileType(null);
      setSelectedImportFiles([]);
      setPasteText("");
      if (currentClerkUserId) await clearImportDraft(currentClerkUserId);
      if (isMountedRef.current) await inventoryQuery.refetch();
    } catch (err) {
      if (!isMountedRef.current) return;
      const failure = getApiFailure(err, "Upload failed — could not save inventory items. Please try again.");
      if (failure.status === 401) {
        logoutAdmin();
        setUploadError("Admin session expired. Please unlock again.");
      } else {
        setUploadError(failure.message);
      }
    } finally {
      if (isMountedRef.current) setUploadPending(false);
    }
  };

  const handleEnrich = async (idsToEnrich?: Array<number>) => {
    const generation = screenGenerationRef.current;
    enrichControllerRef.current?.abort();
    const controller = new AbortController();
    enrichControllerRef.current = controller;
    enrichAbortedRef.current = false;
    setEnrichProgress({ progress: 0, total: 0 });
    try {
      const body = idsToEnrich?.length ? { ids: idsToEnrich } : {};
      const response = await fetch(`${API_BASE}/inventory/enrich`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...adminHeaders,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;

      if (!response.ok) {
        const errBodyParsed = ApiErrorSchema.safeParse(await response.json().catch(() => ({})));
        if (response.status === 401) {
          logoutAdmin();
          setUploadError("Admin session expired. Please unlock again.");
        } else {
          setUploadError(errBodyParsed.success ? (errBodyParsed.data.error ?? "AI enrichment failed — please check your connection and try again.") : "AI enrichment failed — please check your connection and try again.");
        }
        setEnrichProgress(null);
        return;
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        setUploadError("Enrichment failed — no response body. Please try again.");
        setEnrichProgress(null);
        return;
      }

      enrichReaderRef.current = reader;
      // Buffer partial lines across chunk boundaries so we never try to parse
      // an incomplete "data: ..." SSE line.
      let sseBuffer = "";
      const processLine = async (line: string) => {
        if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;
        if (!line.startsWith("data: ")) return;
        try {
          const data: EnrichProgress = JSON.parse(line.slice(6));
          if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;
          setEnrichProgress(data);
          if (data.done) await inventoryQuery.refetch();
        } catch (err) {
          console.error('[upload] processLine SSE', err);
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (!isMountedRef.current || generation !== screenGenerationRef.current || controller.signal.aborted) return;
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split("\n");
        // Keep the last (possibly incomplete) line in the buffer
        sseBuffer = lines.pop() ?? "";
        for (const line of lines) await processLine(line);
      }
      // Process any remaining buffered content when the stream closes
      if (sseBuffer.trim()) await processLine(sseBuffer);
      enrichReaderRef.current = null;
    } catch {
      if (!enrichAbortedRef.current && isMountedRef.current && generation === screenGenerationRef.current) {
        setUploadError("AI enrichment failed — please check your connection and try again.");
        setEnrichProgress(null);
      }
      enrichReaderRef.current = null;
    }
  };

  const handleExportCsv = async () => {
    setExportPending(true);
    setExportError(null);
    try {
      const allItems = await fetchInventoryForExport(API_BASE, adminHeaders);
      const csvContent = serializeInventoryToCsv(allItems);
      const exportFileName = `inventory-export-${new Date().toISOString().slice(0, 10)}.csv`;

      if (Platform.OS === "web") {
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = exportFileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } else {
        const file = new FsFile(FsPaths.cache, exportFileName);
        await file.write(csvContent);
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(file.uri, {
            mimeType: "text/csv",
            dialogTitle: "Export Inventory CSV",
            UTI: "public.comma-separated-values-text",
          });
        }
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExportPending(false);
    }
  };

  // ── Floor plan upload handlers ─────────────────────────────────────────────
  const handlePickFloorPlan = async () => {
    let result: DocumentPicker.DocumentPickerResult;
    try {
      result = await DocumentPicker.getDocumentAsync({
        type: ["image/svg+xml", "text/plain", "*/*"],
        copyToCacheDirectory: true,
      });
    } catch {
      setFloorPlanResult({ success: false, message: "Could not open the file picker. Please try again." });
      return;
    }
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const fileName = asset.name ?? "selected file";
    const allowedMimeTypes = new Set(["image/svg+xml", "text/plain"]);
    if (!/\.svg$/i.test(fileName) || Boolean(asset.mimeType && !allowedMimeTypes.has(asset.mimeType))) {
      setFloorPlanResult({
        success: false,
        message: "Choose an SVG file with an .svg extension (maximum 10 MB).",
      });
      return;
    }
    if (asset.size !== undefined && asset.size > FLOOR_PLAN_MAX_BYTES) {
      setFloorPlanResult({ success: false, message: "That SVG is too large. Choose a file smaller than 10 MB." });
      return;
    }
    setFloorPlanFile({
      name: fileName,
      uri: asset.uri,
      ...(asset.size !== undefined ? { size: asset.size } : {}),
      ...(asset.mimeType !== undefined ? { mimeType: asset.mimeType } : {}),
    });
    setFloorPlanResult(null);
  };

  const handleUploadFloorPlan = async () => {
    if (!floorPlanFile || !isAdmin || !adminTokenRef.current ||
        adminTokenRef.current === floorPlanExpiredTokenRef.current || floorPlanAbortRef.current) return;
    const token = adminTokenRef.current;
    const controller = new AbortController();
    floorPlanAbortRef.current = controller;
    const version = ++floorPlanVersionRef.current;
    const active = () => version === floorPlanVersionRef.current && !controller.signal.aborted && adminTokenRef.current === token && isAdmin;
    setFloorPlanUploading(true);
    setFloorPlanResult(null);
    try {
      let readTimer: ReturnType<typeof setTimeout> | undefined;
      const content = await Promise.race([
        (async () => {
          const response = await fetch(floorPlanFile.uri, { signal: controller.signal });
          if (!response.ok) throw new Error("file read failed");
          return response.text();
        })(),
        new Promise<never>((_, reject) => {
          readTimer = setTimeout(() => {
            controller.abort();
            reject(new Error("File read timed out"));
          }, DEFAULT_FETCH_TIMEOUT_MS);
        }),
      ]).finally(() => { if (readTimer) clearTimeout(readTimer); });
      if (!active()) return;
      const contentBytes = new TextEncoder().encode(content).byteLength;
      if (contentBytes > FLOOR_PLAN_MAX_BYTES) {
        setFloorPlanResult({ success: false, message: "That SVG is too large. Choose a file smaller than 10 MB." });
        return;
      }
      if (!/<svg(?:\s|>)/i.test(content) || !/<\/svg\s*>/i.test(content)) {
        setFloorPlanResult({ success: false, message: "The selected file does not contain a complete SVG document." });
        return;
      }
      const res = await fetchWithAuth(`${API_BASE}/admin/floor-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ svg: content }),
        signal: controller.signal,
      }, DEFAULT_FETCH_TIMEOUT_MS);
      if (res.status === 401) {
        floorPlanExpiredTokenRef.current = token;
        controller.abort();
        setFloorPlanUploading(false);
        setFloorPlanResult({ success: false, message: "Session expired. Please sign in again." });
        return;
      }
      if (!active()) return;
      if (!res.ok) {
        const fpParsed = ApiErrorSchema.safeParse(await res.json().catch(() => ({ error: "Upload failed" })));
        if (!active()) return;
        const fallback = res.status === 403
          ? "Admin access denied (HTTP 403)."
          : `Upload failed (HTTP ${res.status}). Try again.`;
        setFloorPlanResult({ success: false, message: fpParsed.success && fpParsed.data.error !== "Upload failed" ? fpParsed.data.error ?? fallback : fallback });
      } else {
        setFloorPlanResult({ success: true, message: "Floor plan uploaded — the app will use the new plan on next launch." });
        setFloorPlanFile(null);
      }
    } catch (err) {
      if (version === floorPlanVersionRef.current && adminTokenRef.current === token) setFloorPlanResult({ success: false, message: err instanceof Error && (err.name === "TimeoutError" || err.message === "File read timed out") ? "Upload timed out — try again." : "Network error — check connection and try again" });
    } finally {
      if (floorPlanAbortRef.current === controller) floorPlanAbortRef.current = null;
      if (version === floorPlanVersionRef.current) setFloorPlanUploading(false);
    }
  };

  const inventory = inventoryItems;
  const inventoryTotal = inventoryQuery.data?.total ?? inventoryItems.length;
  const hasLoadedInventory = inventoryItems.length > 0;
  const isInitialInventoryLoading = inventoryQuery.isLoading && !hasLoadedInventory;
  const isInitialInventoryError = inventoryQuery.isError && !hasLoadedInventory;
  const isLaterInventoryPage = inventoryPage > 1;
  const isLaterInventoryPageLoading =
    isLaterInventoryPage && hasLoadedInventory && inventoryQuery.isFetching;
  const isLaterInventoryPageError =
    isLaterInventoryPage && hasLoadedInventory && inventoryQuery.isError;
  const hasMoreInventory = inventoryPage * 50 < inventoryTotal;

  const recordUsersRefreshed = useCommittedCallback(() => {
    if (isMountedRef.current) setUsersLastUpdatedAt(Date.now());
  });
  const fetchUsers = async (): Promise<FetchAdminUsersResult> => {
    if (!adminToken) return { ok: false, error: "Admin session unavailable" };
    const result = await fetchAdminUsers({
      apiBase: API_BASE,
      adminToken,
      setUsersLoading,
      setUsersError,
      setUsersData,
    });
    if (!result) return { ok: true };
    if (result.ok) recordUsersRefreshed();
    return result;
  };

  const handleUserAction = async (
    clerkUserId: string,
    action: import("@/utils/adminUserActions").UserAction,
  ) => {
    if (!adminToken) return;
    await runUserAction(clerkUserId, action, {
      apiBase: API_BASE,
      adminToken,
      userActionPending,
      setUserActionPending,
      showToast,
      fetchUsers,
    });
  };

  const handleDeleteUser = (clerkUserId: string, email: string) => {
    if (!adminToken) return;
    Alert.alert(
      "Delete User",
      `Are you sure you want to delete ${email || clerkUserId}? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteAdminUser(clerkUserId, {
              apiBase: API_BASE,
              adminToken,
              setUserActionPending,
              showToast,
              showWarning: (message) =>
                Alert.alert("Partial Deletion", message),
              removeUser: (id) =>
                setUsersData((prev) => prev.filter((u) => u.clerkUserId !== id)),
            });
          },
        },
      ],
    );
  };

  const apiStateLabel = apiRestarting
    ? "restarting"
    : apiChecking
    ? "checking"
    : apiStatus === "ok"
    ? "healthy"
    : apiStatus === "degraded"
    ? "degraded"
    : apiStatus === "error"
    ? "offline"
    : "unavailable";
  const apiStateDescription = apiChecking
    ? "Checking the API now."
    : apiRestarting
    ? "The server is restarting. Do not send another restart request."
    : apiStatus === "ok"
    ? "The API is responding normally."
    : apiStatus === "degraded"
    ? "The API is responding, but one or more services are degraded."
    : apiStatus === "error"
    ? "The API did not respond successfully. It may be offline."
    : "No successful health check yet. Check again to confirm availability.";
  const restartNotice = getRestartNotice(apiRestartState);
  const canRetryRestart = restartNotice !== null && apiRestartState !== "recovered";
  const lastCheckedLabel = apiLastCheckedAt === null
    ? "No completed health check yet"
    : `Last checked ${new Date(apiLastCheckedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View
          testID="admin-header-row"
          style={[styles.headerRow, stackAdminHeader && styles.headerRowStacked]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {activeSection !== null ? (
              <Pressable
                onPress={() => selectActiveSection(null)}
                style={{ padding: 4 }}
                accessibilityRole="button"
                accessibilityLabel="Back to Admin Hub"
              >
                <Feather name="chevron-left" size={22} color={colors.foreground} />
              </Pressable>
            ) : null}
            <View>
              <Text style={[styles.headerTitle, { color: colors.foreground }]}>🛡 Admin</Text>
              <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
                {activeSection === "import" ? "Data Import"
                  : activeSection === "enrichment" ? "AI & Enrichment"
                  : activeSection === "warehouse" ? "Warehouse"
                  : activeSection === "people" ? "People & System"
                  : "Admin Hub"}
              </Text>
            </View>
          </View>
          {isAdmin ? (
            <View
              testID="admin-header-actions"
              style={[styles.headerActions, stackAdminHeader && styles.headerActionsStacked]}
            >
              <View
                testID="admin-status-column"
                style={[
                  styles.headerStatusColumn,
                  Platform.OS === "web" && styles.headerStatusColumnWeb,
                ]}
              >
                <Animated.View style={{ transform: [{ scale: apiCheckAnim }] }}>
                  <Pressable
                    onPress={handleCheckPress}
                    onLongPress={handleRestartPress}
                    disabled={apiChecking || apiRestarting}
                    accessibilityRole="button"
                    accessibilityLabel={`API status: ${apiStateLabel}. Tap to check now. Long press to restart the API.`}
                    style={[
                      styles.apiStatusPill,
                      {
                        backgroundColor:
                          apiRestarting || apiChecking
                            ? "#6b7280"
                            : apiStatus === "ok"
                            ? "#10b981"
                            : apiStatus === "degraded"
                            ? "#f59e0b"
                            : apiStatus === "error"
                            ? "#ef4444"
                            : "#6b7280",
                      },
                    ]}
                  >
                    <Text style={styles.apiStatusPillText}>
                      {apiRestarting
                        ? "⟳ Restarting…"
                        : apiChecking
                        ? "◌ API: checking"
                        : apiStatus === "ok"
                        ? "● API: healthy"
                        : apiStatus === "degraded"
                        ? "● API: degraded"
                        : apiStatus === "error"
                        ? "● API: offline"
                        : "● API: unavailable"}
                    </Text>
                  </Pressable>
                </Animated.View>
                <Pressable
                  onPress={handleRestartPress}
                  disabled={apiChecking || apiRestarting}
                  accessibilityRole="button"
                  accessibilityLabel="Restart API"
                  style={[styles.restartApiButton, {
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    opacity: apiChecking || apiRestarting ? 0.5 : 1,
                  }]}
                >
                  <Text style={[styles.restartApiButtonText, { color: colors.foreground }]}>Restart API</Text>
                </Pressable>
                {Object.keys(apiBots).length > 0 ? (
                  <View
                    testID="admin-provider-controls"
                    style={Platform.OS === "web" && styles.headerProvidersWeb}
                  >
                    <View testID="admin-provider-row" style={styles.botStatusRow}>
                      {Object.entries(apiBots).map(([name, botStatus]) => {
                        const dotColor =
                          botStatus === "ok"
                            ? "#10b981"
                            : botStatus === "timeout"
                            ? "#f59e0b"
                            : "#ef4444";
                        const isProbing = probingBots.has(name);
                        if (isNarrow) {
                          return (
                            <Pressable
                              key={name}
                              onPress={() => {
                                setActiveBadge(activeBadge === name ? null : name);
                                reprobe(name);
                              }}
                              style={[
                                styles.botStatusBadge,
                                { backgroundColor: isProbing ? "#6b7280" : dotColor },
                                activeBadge === name && styles.botStatusBadgeActive,
                              ]}
                              accessibilityLabel={`${name}: ${isProbing ? "probing" : botStatus}`}
                              accessibilityRole="button"
                            />
                          );
                        }
                        return (
                          <Pressable
                            key={name}
                            onPress={() => reprobe(name)}
                            style={[
                              styles.botStatusChip,
                              {
                                backgroundColor: dotColor + "20",
                                borderColor: dotColor,
                              },
                            ]}
                            accessibilityLabel={`${name}: ${isProbing ? "probing" : botStatus}. Tap to re-probe.`}
                            accessibilityRole="button"
                          >
                            {isProbing ? (
                              <ActivityIndicator size="small" color={dotColor} />
                            ) : (
                              <Text style={[styles.botStatusDot, { color: dotColor }]}>●</Text>
                            )}
                            <Text
                              style={[styles.botStatusText, { color: colors.foreground }]}
                              numberOfLines={1}
                            >
                              {name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    {isNarrow && activeBadge !== null && apiBots[activeBadge] !== undefined ? (
                      <View
                        style={[
                          styles.botStatusPopover,
                          { backgroundColor: colors.card, borderColor: colors.border },
                        ]}
                      >
                        <Text
                          style={[styles.botStatusPopoverName, { color: colors.foreground }]}
                          numberOfLines={2}
                        >
                          {activeBadge}
                        </Text>
                        <Text style={[styles.botStatusPopoverStatus, {
                          color:
                            apiBots[activeBadge] === "ok"
                              ? "#10b981"
                              : apiBots[activeBadge] === "timeout"
                              ? "#f59e0b"
                              : "#ef4444",
                        }]}>
                          {apiBots[activeBadge]}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </View>

      {isAdmin ? (
        <View
          style={[
            styles.apiHealthCard,
            {
              backgroundColor: apiStatus === "error" || apiRestartState === "recovery_failed"
                ? colors.destructive + "12"
                : apiStatus === "ok" && apiRestartState === "idle"
                ? colors.success + "12"
                : colors.card,
              borderColor: apiStatus === "error" || apiRestartState === "recovery_failed"
                ? colors.destructive + "55"
                : colors.border,
            },
          ]}
          accessibilityLiveRegion="polite"
        >
          <View style={styles.apiHealthCopy}>
            <Text style={[styles.apiHealthTitle, { color: colors.foreground }]}>
              {restartNotice?.title ?? `API status: ${apiStateLabel}`}
            </Text>
            <Text style={[styles.apiHealthDescription, { color: colors.mutedForeground }]}>
              {restartNotice?.message ?? apiStateDescription}
            </Text>
            <Text style={[styles.apiHealthMeta, { color: colors.mutedForeground }]}>
              {lastCheckedLabel}
            </Text>
          </View>
          <View style={styles.apiHealthActions}>
            <Pressable
              onPress={handleCheckPress}
              disabled={apiChecking || apiRestarting}
              accessibilityRole="button"
              accessibilityLabel="Check API status"
              style={[
                styles.apiHealthAction,
                { borderColor: colors.border, opacity: apiChecking || apiRestarting ? 0.5 : 1 },
              ]}
            >
              <Text style={[styles.apiHealthActionText, { color: colors.primary }]}>
                {apiChecking ? "Checking…" : "Check now"}
              </Text>
            </Pressable>
            {canRetryRestart ? (
              <Pressable
                onPress={handleRestartPress}
                disabled={apiChecking || apiRestarting}
                accessibilityRole="button"
                accessibilityLabel="Try restarting the API again"
                style={[
                  styles.apiHealthAction,
                  { borderColor: colors.primary, opacity: apiChecking || apiRestarting ? 0.5 : 1 },
                ]}
              >
                <Text style={[styles.apiHealthActionText, { color: colors.primary }]}>Try again</Text>
              </Pressable>
            ) : null}
            {restartNotice ? (
              <Pressable
                onPress={dismissRestartNotice}
                accessibilityRole="button"
                accessibilityLabel="Dismiss API restart message"
                style={styles.apiHealthDismiss}
              >
                <Text style={[styles.apiHealthDismissText, { color: colors.mutedForeground }]}>Dismiss</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Admin gate — inventory tools are restricted to admin-role users */}
      {!isAdmin ? (
        <AdminRestricted colors={colors} />
      ) : (
        <>
          {/* Inline error/success banners */}
          {uploadError ? (
            <View style={[styles.inlineBanner, styles.errorBanner, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "55" }]}>
              <Text style={[styles.inlineBannerText, { color: colors.destructive }]}>⚠ {uploadError}</Text>
              <Pressable onPress={() => setUploadError(null)} style={styles.bannerClose}>
                <Text style={{ color: colors.destructive, fontSize: 14 }}>✕</Text>
              </Pressable>
            </View>
          ) : null}
          {activeSectionStorageError ? (
            <View
              style={[
                styles.inlineBanner,
                styles.errorBanner,
                { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "55" },
              ]}
            >
              <Text style={[styles.inlineBannerText, { color: colors.destructive }]}>
                {activeSectionStorageError === "read"
                  ? "Could not restore your place — retry"
                  : "Could not save your place — retry"}
              </Text>
              <Pressable
                onPress={retryActiveSectionStorage}
                style={styles.bannerClose}
                accessibilityRole="button"
                accessibilityLabel="Retry saving your place"
              >
                <Text style={{ color: colors.destructive, fontSize: 14 }}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          {uploadSuccess ? (
            <View style={[styles.inlineBanner, styles.successBanner, { backgroundColor: "#10b98115", borderColor: "#10b98155" }]}>
              <Text style={[styles.inlineBannerText, { color: "#059669" }]}>
                {importMode === "selective"
                  ? `Selective update complete — ${uploadSuccess.updated} updated, ${uploadSuccess.inserted} added, ${uploadSuccess.unknownSkipped ?? 0} unknown skipped`
                  : `Upload complete — inserted ${uploadSuccess.inserted}, updated ${uploadSuccess.updated} (${uploadSuccess.total} total)`}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Pressable onPress={() => { setUploadSuccess(null); selectActiveSection("enrichment"); }}>
                  <Text style={{ color: "#059669", fontSize: 12, fontFamily: "Inter_600SemiBold" }}>View →</Text>
                </Pressable>
                <Pressable onPress={() => setUploadSuccess(null)} style={styles.bannerClose}>
                  <Text style={{ color: "#059669", fontSize: 14 }}>✕</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {activeSection && activeSection !== "import" ? (
            <AdminWorkflowTabs
              section={activeSection}
              selected={workflowTabs[activeSection]}
              onSelect={tab => {
                if (activeSection === "people" && tab !== "operations") dismissManualBackupConfirm();
                setWorkflowTabs(tabs => ({ ...tabs, [activeSection]: tab }));
                warehouseListRef.current?.scrollToOffset({ offset: 0, animated: false });
              }}
            />
          ) : null}
          {(bulkJobStatus?.running || measureJobStatus?.running || descriptionExpansionJobStatus?.running ||
            expandDescRunning || (enrichProgress && !enrichProgress.done) ||
            expandDescResults.some(result => result.savedStatus === "pending")) && !enrichmentVisible ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View enrichment activity and pending reviews"
              testID="admin-enrichment-activity"
              onPress={() => {
                setWorkflowTabs(tabs => ({ ...tabs, enrichment: "enrichment" }));
                selectActiveSection("enrichment");
              }}
              style={[styles.doneCard, { marginHorizontal: 16, minHeight: 44, backgroundColor: colors.card, borderColor: colors.primary, borderWidth: 1 }]}
            >
              <Text accessibilityLiveRegion="polite" style={{ color: colors.primary }}>
                {bulkJobStatus?.running || measureJobStatus?.running || descriptionExpansionJobStatus?.running || expandDescRunning || (enrichProgress && !enrichProgress.done)
                  ? "Enrichment is running. View activity"
                  : "Description results are waiting for review"}
              </Text>
            </Pressable>
          ) : null}
          {manualBackupStatus?.status === "running" && !operationsVisible ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View database backup activity"
              onPress={() => {
                setWorkflowTabs(tabs => ({ ...tabs, people: "operations" }));
                selectActiveSection("people");
              }}
              style={[styles.doneCard, { marginHorizontal: 16, minHeight: 44, backgroundColor: colors.card }]}
            >
              <Text style={{ color: colors.primary }}>Database backup is running. View activity</Text>
            </Pressable>
          ) : null}
          {/* ── Hub home & section views ─────────────────────────────── */}
          {activeSection === null ? (
            /* ── Hub home ──────────────────────────────────────────────── */
            <ScrollView
              style={styles.adminScroll}
              contentContainerStyle={{ padding: 16, paddingBottom: bottomClearance }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              {/* Health strip */}
              <View style={[hubStyles.healthStrip, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={hubStyles.healthItem}>
                  <View style={[hubStyles.statusDot, {
                    backgroundColor:
                      apiStatus === "ok" ? "#10b981" :
                      apiStatus === "degraded" ? "#f59e0b" :
                      apiStatus === "error" ? "#ef4444" :
                      colors.border,
                  }]} />
                  <Text style={[hubStyles.healthLabel, { color: colors.mutedForeground }]}>
                    {apiStatus === "ok" ? "API Online" : apiStatus === "degraded" ? "API Degraded" : apiStatus === "error" ? "API Offline" : "Checking…"}
                  </Text>
                </View>
                {enrichSummary && enrichSummary.total > 0 ? (
                  <View style={hubStyles.healthItem}>
                    <Text style={[hubStyles.healthValue, { color: colors.foreground }]}>
                      {Math.round((enrichSummary.enriched / enrichSummary.total) * 100)}%
                    </Text>
                    <Text style={[hubStyles.healthLabel, { color: colors.mutedForeground }]}>Enriched</Text>
                  </View>
                ) : null}
                <View style={hubStyles.healthItem}>
                  <Text style={[hubStyles.healthValue, { color: colors.foreground }]}>{inventoryTotal.toLocaleString()}</Text>
                  <Text style={[hubStyles.healthLabel, { color: colors.mutedForeground }]}>Items</Text>
                </View>
              </View>

              {/* 2×2 section card grid */}
              <View style={hubStyles.cardGrid}>
                <Pressable
                  onPress={() => selectActiveSection("import")}
                  style={({ pressed }) => [hubStyles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Open Data Import section"
                  accessibilityState={{ selected: activeSection === "import" }}
                >
                  <Text style={hubStyles.sectionCardIcon}>📥</Text>
                  <Text style={[hubStyles.sectionCardTitle, { color: colors.foreground }]}>Data Import</Text>
                  <Text style={[hubStyles.sectionCardSub, { color: colors.mutedForeground }]}>Spreadsheets, PDF catalogs, floor plan</Text>
                </Pressable>

                <Pressable
                  onPress={() => selectActiveSection("enrichment")}
                  style={({ pressed }) => [hubStyles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Open AI and Enrichment section"
                  accessibilityState={{ selected: activeSection === "enrichment" }}
                >
                  <Text style={hubStyles.sectionCardIcon}>🤖</Text>
                  <Text style={[hubStyles.sectionCardTitle, { color: colors.foreground }]}>AI & Enrichment</Text>
                  <Text style={[hubStyles.sectionCardSub, { color: colors.mutedForeground }]}>Keywords, descriptions, AI setup</Text>
                  {enrichSummary && enrichSummary.total > 0 ? (
                    <View style={[hubStyles.statBadge, { backgroundColor: colors.primary + "18" }]}>
                      <Text style={[hubStyles.statBadgeText, { color: colors.primary }]}>
                        {Math.round((enrichSummary.enriched / enrichSummary.total) * 100)}% enriched
                      </Text>
                    </View>
                  ) : null}
                </Pressable>

                <Pressable
                  onPress={() => selectActiveSection("warehouse")}
                  style={({ pressed }) => [hubStyles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Open Warehouse section"
                  accessibilityState={{ selected: activeSection === "warehouse" }}
                >
                  <Text style={hubStyles.sectionCardIcon}>📦</Text>
                  <Text style={[hubStyles.sectionCardTitle, { color: colors.foreground }]}>Warehouse</Text>
                  <Text style={[hubStyles.sectionCardSub, { color: colors.mutedForeground }]}>Add parts, scan barcodes, inventory</Text>
                  {inventoryTotal > 0 ? (
                    <View style={[hubStyles.statBadge, { backgroundColor: colors.muted }]}>
                      <Text style={[hubStyles.statBadgeText, { color: colors.mutedForeground }]}>
                        {inventoryTotal.toLocaleString()} items
                      </Text>
                    </View>
                  ) : null}
                </Pressable>

                <Pressable
                  onPress={() => { setActiveSection("people"); fetchUsers(); }}
                  style={({ pressed }) => [hubStyles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Open People and System section"
                  accessibilityState={{ selected: activeSection === "people" }}
                >
                  <Text style={hubStyles.sectionCardIcon}>👥</Text>
                  <Text style={[hubStyles.sectionCardTitle, { color: colors.foreground }]}>People & System</Text>
                  <Text style={[hubStyles.sectionCardSub, { color: colors.mutedForeground }]}>Users, inbox, analytics, logs</Text>
                </Pressable>
              </View>
            </ScrollView>
          ) : activeSection === "import" ? (
            <ScrollView
              style={styles.adminScroll}
              contentContainerStyle={{ padding: 16, paddingBottom: bottomClearance }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.foreground, marginBottom: 12 }]}>Catalog</Text>
              <CatalogPdfUpload
                adminToken={adminToken}
                onSessionExpired={() => setUploadError("Admin session expired. Please unlock again.")}
              />
              {/* File upload card */}
              <View style={[styles.uploadCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>📁 Import File</Text>
                <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                  Accepts: CSV, Excel (.xlsx/.xlsm), OpenDocument Spreadsheet (.ods){"\n"}
                  Required columns: vendor, catalog{"\n"}
                  Optional: description, bin location (including primary/secondary), barcodes, OP, OQ{"\n"}
                  Multiple bins per row: separate with ; or |{"\n"}
                  Multiple barcodes per row: separate with , ; or |
                </Text>
                <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
                  {([
                    ["full", "Full Catalog Import"],
                    ["selective", "Update Selected Columns"],
                  ] as const).map(([value, label]) => (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: importMode === value }}
                      onPress={() => {
                        handleImportModeChange(value);
                      }}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        paddingHorizontal: 8,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: importMode === value ? colors.primary : colors.border,
                        backgroundColor: importMode === value ? colors.primary + "18" : colors.muted,
                      }}
                    >
                      <Text style={{ color: importMode === value ? colors.primary : colors.mutedForeground, fontSize: 12, fontFamily: "Inter_600SemiBold", textAlign: "center" }}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {importMode === "selective" ? (
                  <View style={{ marginTop: 10 }}>
                    <Text style={[styles.cardHint, { color: colors.mutedForeground, marginBottom: 7 }]}>
                      Choose fields to update. OP/OQ is selected by default; Vendor and Catalog remain matching keys.
                    </Text>
                    <Pressable
                      testID="select-update-fields"
                      accessibilityRole="button"
                      accessibilityLabel="Choose columns to update"
                      accessibilityState={{ expanded: updateFieldMenuOpen }}
                      onPress={() => setUpdateFieldMenuOpen(open => !open)}
                      style={{
                        minHeight: 44,
                        paddingHorizontal: 12,
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 8,
                        backgroundColor: colors.muted,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <Text style={{ color: colors.foreground, fontSize: 13, fontFamily: "Inter_500Medium" }}>
                        {selectedUpdateFields.length
                          ? SELECTIVE_UPDATE_OPTIONS.filter(option => selectedUpdateFields.includes(option.value)).map(option => option.label).join(", ")
                          : "Choose at least one field"}
                      </Text>
                      <Feather name={updateFieldMenuOpen ? "chevron-up" : "chevron-down"} size={16} color={colors.mutedForeground} />
                    </Pressable>
                    {updateFieldMenuOpen ? (
                      <View style={{
                        marginTop: 4,
                        padding: 6,
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 8,
                        backgroundColor: colors.card,
                      }}>
                        {SELECTIVE_UPDATE_OPTIONS.map(option => {
                          const checked = selectedUpdateFields.includes(option.value);
                          return (
                            <Pressable
                              key={option.value}
                              testID={`update-field-${option.value}`}
                              accessibilityRole="checkbox"
                              accessibilityLabel={option.label}
                              accessibilityState={{ checked }}
                              onPress={() => {
                                setSelectedUpdateFields(current => checked
                                  ? current.filter(field => field !== option.value)
                                  : [...current, option.value]);
                                setReplaceConfirmed(false);
                                setUploadError(null);
                              }}
                              style={{ minHeight: 42, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8 }}
                            >
                              <View style={[
                                styles.checkbox,
                                {
                                  borderColor: checked ? colors.primary : colors.border,
                                  backgroundColor: checked ? colors.primary : "transparent",
                                },
                              ]}>
                                {checked ? <Text style={{ color: colors.primaryForeground, fontSize: 11 }}>✓</Text> : null}
                              </View>
                              <Text style={{ color: colors.foreground, fontSize: 13 }}>{option.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                <Pressable onPress={handlePickFile} style={[styles.pickBtn, { borderColor: colors.primary }]}>
                  <Text style={[styles.pickBtnText, { color: colors.primary }]}>
                    📂 Choose CSV, Excel, or ODS File{importMode === "selective" ? "s" : ""}
                  </Text>
                </Pressable>

                {importMode === "selective" && selectedImportFiles.length > 0 ? (
                  <View style={[styles.fileChip, { backgroundColor: colors.muted }]}>
                    {selectedImportFiles.map((file, index) => (
                      <Text key={`${index}-${file.name}`} style={[styles.fileChipText, { color: file.status === "failed" ? colors.destructive : colors.foreground }]}>
                        {file.status === "failed" ? "⚠️" : file.status === "parsing" ? "⏳" : file.type === "csv" ? "📄" : "📊"} {file.name}
                        {file.status === "ready" ? ` (${file.rowCount} rows)` : file.status === "parsing" ? " (reading…)" : " (failed)"}
                      </Text>
                    ))}
                    {parsedRows.length > 0 ? (
                      <Text style={[styles.fileChipText, { color: colors.foreground, marginTop: 4 }]}>
                        Combined rows: {parsedRows.length}
                      </Text>
                    ) : null}
                  </View>
                ) : fileName ? (
                  <View style={[styles.fileChip, { backgroundColor: colors.muted }]}>
                    <Text style={[styles.fileChipText, { color: colors.foreground }]}>
                      {fileType === "xlsx" || fileType === "ods" ? "📊" : "📄"} {fileName}
                    </Text>
                  </View>
                ) : null}

                {/* Paste input */}
                <View style={styles.pasteDivider}>
                  <View style={[styles.pasteDividerLine, { backgroundColor: colors.border }]} />
                  <Text style={[styles.pasteDividerLabel, { backgroundColor: colors.card, color: colors.mutedForeground }]}>or</Text>
                </View>
                <Text style={[styles.pasteLabel, { color: colors.mutedForeground }]}>
                  Paste rows from a spreadsheet
                </Text>
                <View style={styles.pasteInputWrapper}>
                  <KeyboardDoneInput
                    value={pasteText}
                    onChangeText={handlePasteChange}
                    placeholder={"Vendor,Catalog,Description,BinLocation\nEATON,BR120,1 Pole Breaker,A1"}
                    placeholderTextColor={colors.mutedForeground}
                    multiline
                    scrollEnabled
                    style={[styles.pasteInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                    autoCorrect={false}
                    autoCapitalize="none"
                    textAlignVertical="top"
                  />
                  {pasteText.length > 0 ? (
                    <Pressable
                      onPress={() => handlePasteChange("")}
                      style={[styles.pasteClearBtn, { backgroundColor: colors.mutedForeground + "33" }]}
                      hitSlop={8}
                    >
                      <Text style={[styles.pasteClearBtnText, { color: colors.mutedForeground }]}>✕</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {/* Preview */}
              {parsedRows.length > 0 ? (
                <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                    Preview ({parsedRows.length} rows)
                  </Text>
                  {importMode === "selective" ? (
                    <View style={[styles.diffCard, { backgroundColor: colors.muted, marginBottom: 10 }]}>
                      {binDiffPending ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={[styles.diffText, { color: colors.mutedForeground }]}>Classifying known parts and review rows…</Text>
                        </View>
                      ) : binDiff ? (
                        <>
                          <Text style={[styles.diffText, { color: colors.foreground }]}>
                            Known parts to update: {binDiff.rows.filter(row => row.known).length}
                          </Text>
                          <Text style={[styles.diffText, { color: colors.warning }]}>
                            Unknown rows: {binDiff.rows.filter(row => row.known === false).length} (never added unless selected)
                          </Text>
                          {parsedRows.map((row, index) => {
                            if (binDiff.rows[index]?.known !== false) return null;
                            const hasBin = row.binLocations.length > 0;
                            const checked = selectedUnknownRows.has(index);
                            return (
                              <Pressable
                                key={`${row.vendor}-${row.catalog}-${index}`}
                                testID={`unknown-update-row-${index}`}
                                disabled={!hasBin}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked, disabled: !hasBin }}
                                accessibilityLabel={`${row.vendor} ${row.catalog}${hasBin ? " · eligible to add" : " · no bin — review only"}`}
                                onPress={() => setSelectedUnknownRows(previous => {
                                  const next = new Set(previous);
                                  if (next.has(index)) next.delete(index); else next.add(index);
                                  return next;
                                })}
                                style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, opacity: hasBin ? 1 : 0.55 }}
                              >
                                <View style={[styles.checkbox, { borderColor: hasBin ? colors.warning : colors.border, backgroundColor: checked ? colors.warning : "transparent" }]}>
                                  {checked ? <Text style={{ color: colors.primaryForeground, fontSize: 11 }}>✓</Text> : null}
                                </View>
                                <Text style={[styles.diffText, { color: colors.foreground, flex: 1 }]}>
                                  {row.vendor} {row.catalog} · {row.description || row.binLocations.join(", ") || row.barcodes.join(", ")}
                                  {hasBin ? " · eligible to add" : " · no bin — review only"}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </>
                      ) : binDiffFailed ? (
                        <Text style={[styles.diffText, { color: colors.destructive }]}>{uploadError ?? "Could not preview selected-column updates. Re-select the file to retry."}</Text>
                      ) : null}
                    </View>
                  ) : null}

                  {(() => {
                    const hasBarcodes = parsedRows.some(r => r.barcodes.length > 0);
                    return (
                      <WebTableViewport>
                        <View style={[styles.previewHeaderRow, { backgroundColor: colors.muted }]}>
                          {["VENDOR", "CATALOG", "DESCRIPTION", "BIN"].map(h => (
                            <Text
                              key={h}
                              style={[styles.previewHeaderCell, { color: colors.mutedForeground, flex: h === "DESCRIPTION" ? 2 : 1 }]}
                            >
                              {h}
                            </Text>
                          ))}
                          {hasBarcodes ? (
                            <Text style={[styles.previewHeaderCell, { color: colors.mutedForeground, flex: 1 }]}>
                              BARCODES
                            </Text>
                          ) : null}
                          <Text style={[styles.previewHeaderCell, { color: colors.mutedForeground, width: 44, textAlign: "center" }]}>
                            SKIP
                          </Text>
                        </View>

                        {parsedRows.slice(0, 8).map((row, i) => {
                          const diffRow = binDiff?.rows[i];
                          const isReplace = diffRow?.status === "replace";
                          const isBarcodeReplace = diffRow?.barcodeStatus === "replace";
                          const isBarcodeConflict = diffRow?.barcodeStatus === "conflict";
                          const isSkipped = skipBinRows.has(i);
                          const rowBg = isBarcodeConflict
                            ? colors.destructive + "18"
                            : (isReplace && !isSkipped) || isBarcodeReplace
                              ? colors.warning + "18"
                              : undefined;
                          return (
                            <View key={i} style={[styles.previewRow, { borderBottomColor: colors.border, backgroundColor: rowBg }]}>
                              <Text style={[styles.previewCell, { color: colors.foreground, flex: 1 }]} numberOfLines={1}>
                                {row.vendor}
                              </Text>
                              <Text style={[styles.previewCell, { color: colors.primary, flex: 1 }]} numberOfLines={1}>
                                {row.catalog}
                              </Text>
                              <Text style={[styles.previewCell, { color: colors.mutedForeground, flex: 2 }]} numberOfLines={1}>
                                {row.description}
                              </Text>
                              <View style={{ flex: 1 }}>
                                {isReplace && !isSkipped ? (
                                  <>
                                    <Text style={[styles.previewCell, { color: colors.warning, textDecorationLine: "line-through", fontSize: 10 }]} numberOfLines={1}>
                                      {diffRow.existingBins.join(", ")}
                                    </Text>
                                    <Text style={[styles.previewCell, { color: colors.foreground }]} numberOfLines={1}>
                                      {row.binLocations.join(", ")}
                                    </Text>
                                  </>
                                ) : (
                                  <Text style={[styles.previewCell, { color: isSkipped ? colors.mutedForeground : colors.foreground }]} numberOfLines={1}>
                                    {isSkipped ? "(kept)" : row.binLocations.join(", ")}
                                  </Text>
                                )}
                              </View>
                              {hasBarcodes ? (
                                <View style={{ flex: 1 }}>
                                  {isBarcodeConflict ? (
                                    <>
                                      <Text style={[styles.previewCell, { color: colors.destructive, fontSize: 10, fontFamily: "Inter_600SemiBold" }]} numberOfLines={1}>
                                        ✕ conflict
                                      </Text>
                                      {diffRow?.conflictingItem ? (
                                        <Text style={[styles.previewCell, { color: colors.destructive, fontSize: 9, opacity: 0.8 }]} numberOfLines={1}>
                                          used by {diffRow.conflictingItem.vendor} {diffRow.conflictingItem.catalog}
                                        </Text>
                                      ) : null}
                                    </>
                                  ) : isBarcodeReplace && diffRow?.existingBarcodes && diffRow.existingBarcodes.length > 0 ? (
                                    <Text style={[styles.previewCell, { color: colors.warning, textDecorationLine: "line-through", fontSize: 10 }]} numberOfLines={1}>
                                      {diffRow.existingBarcodes.join(", ")}
                                    </Text>
                                  ) : null}
                                  <Text style={[styles.previewCell, { color: isBarcodeConflict ? colors.destructive : colors.mutedForeground, fontSize: 11 }]} numberOfLines={1}>
                                    {row.barcodes.join(", ")}
                                  </Text>
                                </View>
                              ) : null}
                              {isReplace ? (
                                <Pressable
                                  onPress={() => {
                                    setSkipBinRows(prev => toggleSkipRow(prev, i));
                                  }}
                                  style={[styles.skipToggle, { backgroundColor: isSkipped ? colors.success + "22" : colors.warning + "22", borderColor: isSkipped ? colors.success : colors.warning }]}
                                >
                                  <Text style={{ fontSize: 11, color: isSkipped ? colors.success : colors.warning, fontFamily: "Inter_600SemiBold" }}>
                                    {isSkipped ? "✓" : "⚠"}
                                  </Text>
                                </Pressable>
                              ) : (
                                <View style={{ width: 44 }} />
                              )}
                            </View>
                          );
                        })}
                      </WebTableViewport>
                    );
                  })()}

                  {parsedRows.length > 8 ? (
                    <Text style={[styles.moreRows, { color: colors.mutedForeground }]}>
                      +{parsedRows.length - 8} more rows
                    </Text>
                  ) : null}

                  {/* Bin diff summary / warning */}
                  {binDiffPending ? (
                    <View style={[styles.diffCard, { backgroundColor: colors.muted }]}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={[styles.diffText, { color: colors.mutedForeground, marginLeft: 8 }]}>Checking for bin conflicts…</Text>
                    </View>
                  ) : binDiff ? (
                    <>
                      {/* Summary chips */}
                      <View style={styles.diffSummaryRow}>
                        {binDiff.willReplaceBins > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.warning + "22", borderColor: colors.warning + "55" }]}>
                            <Text style={[styles.diffChipCount, { color: colors.warning }]}>{activeReplacementCount(binDiff.willReplaceBins, skipBinRows, binDiff.rows)}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.warning }]}>will replace bins</Text>
                          </View>
                        ) : null}
                        {binDiff.willAddBins > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.success + "15", borderColor: colors.success + "44" }]}>
                            <Text style={[styles.diffChipCount, { color: colors.success }]}>{binDiff.willAddBins}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.success }]}>will add bins</Text>
                          </View>
                        ) : null}
                        {binDiff.willPreserveBins > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.muted, borderColor: colors.border }]}>
                            <Text style={[styles.diffChipCount, { color: colors.mutedForeground }]}>{preservedBinCount(binDiff.willPreserveBins, skipBinRows, binDiff.rows)}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.mutedForeground }]}>bins preserved</Text>
                          </View>
                        ) : null}
                        {binDiff.willReplaceBarcodes > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.warning + "22", borderColor: colors.warning + "55" }]}>
                            <Text style={[styles.diffChipCount, { color: colors.warning }]}>{binDiff.willReplaceBarcodes}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.warning }]}>will replace barcodes</Text>
                          </View>
                        ) : null}
                        {binDiff.willAddBarcodes > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.success + "15", borderColor: colors.success + "44" }]}>
                            <Text style={[styles.diffChipCount, { color: colors.success }]}>{binDiff.willAddBarcodes}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.success }]}>will add barcodes</Text>
                          </View>
                        ) : null}
                        {binDiff.willPreserveBarcodes > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.muted, borderColor: colors.border }]}>
                            <Text style={[styles.diffChipCount, { color: colors.mutedForeground }]}>{binDiff.willPreserveBarcodes}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.mutedForeground }]}>barcodes preserved</Text>
                          </View>
                        ) : null}
                        {binDiff.willBarcodeConflicts > 0 ? (
                          <View style={[styles.diffChip, { backgroundColor: colors.destructive + "20", borderColor: colors.destructive + "55" }]}>
                            <Text style={[styles.diffChipCount, { color: colors.destructive }]}>{binDiff.willBarcodeConflicts}</Text>
                            <Text style={[styles.diffChipLabel, { color: colors.destructive }]}>barcode conflict{binDiff.willBarcodeConflicts !== 1 ? "s" : ""}</Text>
                          </View>
                        ) : null}
                      </View>

                      {/* Barcode conflict error — blocks upload until the CSV is fixed */}
                      {binDiff.willBarcodeConflicts > 0 ? (
                        <View style={[styles.replaceWarning, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "55" }]}>
                          <Text style={[styles.replaceWarningTitle, { color: colors.destructive }]}>
                            ✕ {binDiff.willBarcodeConflicts} row{binDiff.willBarcodeConflicts !== 1 ? "s have" : " has"} a barcode conflict
                          </Text>
                          <Text style={[styles.replaceWarningHint, { color: colors.mutedForeground }]}>
                            One or more barcodes in your CSV are already assigned to a different inventory item. Upload is blocked — fix the CSV by removing or correcting those barcodes, then re-upload.
                          </Text>
                          <View style={{ marginTop: 8 }}>
                            {binDiff.rows.map((diffRow, idx) => {
                              if (diffRow.barcodeStatus !== "conflict") return null;
                              return (
                                <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 4, gap: 6 }}>
                                  <Text style={{ color: colors.destructive, fontSize: 11, fontFamily: "Inter_600SemiBold", marginTop: 1 }}>✕</Text>
                                  <View style={{ flex: 1 }}>
                                    <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: "Inter_600SemiBold" }} numberOfLines={1}>
                                      {diffRow.vendor} {diffRow.catalog}
                                    </Text>
                                    {diffRow.conflictingItem ? (
                                      <Text style={{ color: colors.mutedForeground, fontSize: 11 }} numberOfLines={1}>
                                        barcode in use by {diffRow.conflictingItem.vendor} {diffRow.conflictingItem.catalog}
                                      </Text>
                                    ) : null}
                                  </View>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      ) : null}

                      {/* Replace warning with skip-all and confirmation */}
                      {binDiff.willReplaceBins > 0 ? (
                        <View style={[styles.replaceWarning, { backgroundColor: colors.warning + "18", borderColor: colors.warning + "55" }]}>
                          <Text style={[styles.replaceWarningTitle, { color: colors.warning }]}>
                            ⚠ {binDiff.willReplaceBins} row{binDiff.willReplaceBins !== 1 ? "s" : ""} will overwrite existing bin assignments
                          </Text>
                          <Text style={[styles.replaceWarningHint, { color: colors.mutedForeground }]}>
                            Expand the list below to review each replacement individually, or use the skip-all button to keep all existing bins.
                          </Text>

                          {/* Collapsible full replacement list */}
                          <Pressable
                            onPress={() => { setReplaceListOpen(v => !v); setReplaceListSearch(""); }}
                            style={[styles.reviewToggleBtn, { borderColor: colors.warning + "88", backgroundColor: colors.warning + "10" }]}
                          >
                            <Text style={[styles.reviewToggleBtnText, { color: colors.warning }]}>
                              {replaceListOpen ? "▲ Hide replacement list" : `▼ Review ${binDiff.willReplaceBins} replacement${binDiff.willReplaceBins !== 1 ? "s" : ""}`}
                            </Text>
                          </Pressable>

                          {replaceListOpen ? (
                            <ScrollView
                              style={[styles.replaceList, { borderColor: colors.warning + "44", backgroundColor: colors.warning + "08" }]}
                              nestedScrollEnabled
                            >
                              {binDiff.willReplaceBins > 20 ? (
                                <View style={{ paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 }}>
                                  <KeyboardDoneInput
                                    value={replaceListSearch}
                                    onChangeText={setReplaceListSearch}
                                    placeholder="Search by vendor or catalog…"
                                    placeholderTextColor={colors.mutedForeground}
                                    style={{
                                      backgroundColor: colors.background,
                                      borderColor: colors.warning + "66",
                                      borderWidth: 1,
                                      borderRadius: 6,
                                      paddingHorizontal: 10,
                                      paddingVertical: 6,
                                      fontSize: 13,
                                      color: colors.foreground,
                                      fontFamily: "Inter_400Regular",
                                    }}
                                    clearButtonMode="while-editing"
                                    autoCorrect={false}
                                    autoCapitalize="none"
                                  />
                                </View>
                              ) : null}
                              {binDiff.rows.map((diffRow, idx) => {
                                if (diffRow.status !== "replace") return null;
                                const query = replaceListSearch.trim().toLowerCase();
                                if (query && !diffRow.catalog.toLowerCase().includes(query) && !diffRow.vendor.toLowerCase().includes(query)) return null;
                                const parsedRow = parsedRows[idx];
                                const isSkipped = skipBinRows.has(idx);
                                return (
                                  <View key={idx} style={[styles.replaceListRow, { borderBottomColor: colors.warning + "33" }]}>
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                      <Text style={[styles.replaceListCatalog, { color: colors.foreground }]} numberOfLines={1}>
                                        {diffRow.catalog}
                                      </Text>
                                      <Text style={[styles.replaceListVendor, { color: colors.mutedForeground }]} numberOfLines={1}>
                                        {diffRow.vendor}
                                      </Text>
                                      {isSkipped ? (
                                        <Text style={[styles.replaceListBins, { color: colors.mutedForeground, fontStyle: "italic" }]} numberOfLines={1}>
                                          keeping: {diffRow.existingBins.join(", ")}
                                        </Text>
                                      ) : (
                                        <>
                                          <Text style={[styles.replaceListBins, { color: colors.warning, textDecorationLine: "line-through" }]} numberOfLines={1}>
                                            {diffRow.existingBins.join(", ")}
                                          </Text>
                                          <Text style={[styles.replaceListBins, { color: colors.foreground }]} numberOfLines={1}>
                                            {parsedRow?.binLocations.join(", ") ?? diffRow.incomingBins.join(", ")}
                                          </Text>
                                        </>
                                      )}
                                    </View>
                                    <Pressable
                                      onPress={() => {
                                        setSkipBinRows(prev => toggleSkipRow(prev, idx));
                                        setReplaceConfirmed(false);
                                      }}
                                      style={[styles.skipToggle, { backgroundColor: isSkipped ? colors.success + "22" : colors.warning + "22", borderColor: isSkipped ? colors.success : colors.warning }]}
                                    >
                                      <Text style={{ fontSize: 11, color: isSkipped ? colors.success : colors.warning, fontFamily: "Inter_600SemiBold" }}>
                                        {isSkipped ? "✓" : "⚠"}
                                      </Text>
                                    </Pressable>
                                  </View>
                                );
                              })}
                            </ScrollView>
                          ) : null}

                          <Pressable
                            onPress={() => {
                              const next = toggleSkipAll(binDiff.rows, skipBinRows);
                              const wasRestoreAll = next.size === 0;
                              setSkipBinRows(next);
                              if (!wasRestoreAll) setReplaceConfirmed(false);
                            }}
                            style={[styles.skipAllBtn, { borderColor: colors.warning }]}
                          >
                            <Text style={[styles.skipAllBtnText, { color: colors.warning }]}>
                              {binDiff.rows.filter((r, i) => r.status === "replace" && skipBinRows.has(i)).length === binDiff.willReplaceBins
                                ? "↩ Restore all bin replacements"
                                : "⏭ Skip all bin replacements (keep existing)"}
                            </Text>
                          </Pressable>

                          {/* Explicit confirmation checkbox */}
                          {activeReplacementCount(binDiff.willReplaceBins, skipBinRows, binDiff.rows) > 0 ? (
                            <Pressable
                              onPress={() => setReplaceConfirmed(v => !v)}
                              style={styles.confirmRow}
                            >
                              <View style={[styles.checkbox, { borderColor: replaceConfirmed ? colors.primary : colors.warning, backgroundColor: replaceConfirmed ? colors.primary : "transparent" }]}>
                                {replaceConfirmed ? <Text style={{ color: colors.primaryForeground, fontSize: 11, fontFamily: "Inter_700Bold" }}>✓</Text> : null}
                              </View>
                              <Text style={[styles.confirmLabel, { color: colors.foreground }]}>
                                I understand{" "}
                                {activeReplacementCount(binDiff.willReplaceBins, skipBinRows, binDiff.rows)}{" "}
                                existing bin assignment{activeReplacementCount(binDiff.willReplaceBins, skipBinRows, binDiff.rows) !== 1 ? "s" : ""} will be overwritten
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                    </>
                  ) : null}

                  {/* Preview failed — hard block with retry hint */}
                  {binDiffFailed ? (
                    <View style={[styles.diffCard, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "44", borderWidth: 1, marginTop: 10 }]}>
                      <Text style={[styles.diffText, { color: colors.destructive }]}>
                        ⚠ Could not check for bin conflicts. Upload is disabled until the check succeeds. Please re-select the file, re-paste, or re-authenticate and try again.
                      </Text>
                    </View>
                  ) : null}

                  {/* Upload button — gated on confirmation when replacements exist,
                      and blocked entirely until preview has been successfully loaded */}
                  {restoredImportNeedsReview ? (
                    <View style={[styles.diffCard, { backgroundColor: colors.primary + "12", borderColor: colors.primary + "44", borderWidth: 1, marginTop: 10 }]}>
                      <Text style={[styles.diffText, { color: colors.foreground }]}>
                        This prepared import was restored after restart. Review the fresh preview and restored choices before allowing upload.
                      </Text>
                      <Pressable
                        onPress={() => setRestoredImportNeedsReview(false)}
                        style={[styles.skipAllBtn, { borderColor: colors.primary, marginTop: 10 }]}
                      >
                        <Text style={[styles.skipAllBtnText, { color: colors.primary }]}>I reviewed the restored import</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {(() => {
                    const pendingReplacements = binDiff
                      ? activeReplacementCount(binDiff.willReplaceBins, skipBinRows, binDiff.rows)
                      : 0;
                    const needsConfirm = pendingReplacements > 0 && !replaceConfirmed;
                    const hasConflicts = binDiff ? binDiff.willBarcodeConflicts > 0 : false;
                    // Block upload if preview hasn't been fetched yet (pending or failed)
                    const previewRequired = binDiffPending || binDiffFailed || binDiff === null;
                    const noSelectedFields = importMode === "selective" && selectedUpdateFields.length === 0;
                    const isDisabled = uploadPending || restoredImportNeedsReview || previewRequired || needsConfirm || hasConflicts || noSelectedFields;
                    const btnLabel = binDiffPending
                      ? "Checking conflicts…"
                      : hasConflicts
                        ? `✕ Fix ${binDiff!.willBarcodeConflicts} barcode conflict${binDiff!.willBarcodeConflicts !== 1 ? "s" : ""} to upload`
                        : restoredImportNeedsReview
                          ? "Review restored import before upload"
                        : needsConfirm
                          ? "✓ Confirm replacement to upload"
                          : noSelectedFields
                            ? "Choose at least one field"
                            : importMode === "selective"
                              ? `Update selected columns (${binDiff?.rows.filter(row => row.known).length ?? 0} known)`
                              : `⬆️ Upload ${parsedRows.length} Items`;
                    return (
                      <Pressable
                        onPress={handleUpload}
                        disabled={isDisabled}
                        style={[styles.uploadBtn, { backgroundColor: hasConflicts ? colors.destructive + "22" : isDisabled ? colors.muted : colors.primary }]}
                      >
                        {uploadPending ? (
                          <ActivityIndicator color={colors.primaryForeground} />
                        ) : (
                          <Text style={[styles.uploadBtnText, { color: hasConflicts ? colors.destructive : isDisabled ? colors.mutedForeground : colors.primaryForeground }]}>
                            {btnLabel}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })()}
                </View>
              ) : null}

              {/* Floor Plan Upload — moved from AI & Enrichment */}
              <View style={[styles.uploadCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>🗺 Floor Plan</Text>
                <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                  Upload an updated warehouse floor plan (SVG). The app fetches the new plan on next launch — no app update required.
                </Text>
                <Pressable
                  accessibilityLabel="Choose SVG floor plan file"
                  accessibilityRole="button"
                  onPress={handlePickFloorPlan}
                  style={[styles.pickBtn, { borderColor: colors.primary }]}
                >
                  <Text style={[styles.pickBtnText, { color: colors.primary }]}>
                    {floorPlanFile ? `📄 ${floorPlanFile.name}` : "Choose SVG File"}
                  </Text>
                </Pressable>
                {floorPlanFile ? (
                  <Pressable
                    accessibilityLabel="Upload selected floor plan"
                    accessibilityRole="button"
                    accessibilityState={{ busy: floorPlanUploading }}
                    onPress={handleUploadFloorPlan}
                    disabled={floorPlanUploading}
                    style={[
                      styles.pickBtn,
                      { backgroundColor: floorPlanUploading ? colors.muted : colors.primary, borderColor: "transparent" },
                    ]}
                  >
                    {floorPlanUploading ? (
                      <ActivityIndicator size="small" color={colors.primaryForeground} />
                    ) : (
                      <Text style={[styles.pickBtnText, { color: colors.primaryForeground }]}>Upload Floor Plan</Text>
                    )}
                  </Pressable>
                ) : null}
                {floorPlanResult ? (
                  <View style={[styles.uploadCard, {
                    backgroundColor: floorPlanResult.success ? "#10b98115" : colors.destructive + "15",
                    borderColor: floorPlanResult.success ? "#10b98155" : colors.destructive + "55",
                    marginBottom: 0,
                  }]}>
                    <Text style={{ color: floorPlanResult.success ? "#059669" : colors.destructive, fontSize: 13, fontFamily: "Inter_500Medium" }}>
                      {floorPlanResult.success ? "✓ " : "⚠ "}{floorPlanResult.message}
                    </Text>
                  </View>
                ) : null}
              </View>

            </ScrollView>
          ) : (
            <FlatList
              ref={warehouseListRef}
              data={inventoryVisible ? inventory : []}
              keyExtractor={item => String(item.id)}
              renderItem={({ item }) => (
                <InventoryRow item={item} colors={colors} onEditBins={setBinEditorItem} />
              )}
              contentContainerStyle={{ paddingBottom: bottomClearance }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              scrollEventThrottle={100}
              onScroll={(e) => setAddpartScrollY(e.nativeEvent.contentOffset.y)}
              ListHeaderComponent={
                <View style={{ padding: 16 }}>
              {/* AI & Enrichment section. State and polling belong to the screen,
                  not the selected workflow. Use an element header to avoid remounts. */}
              {enrichmentVisible ? <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Enrich All"
                      onPress={() => handleEnrich()}
                      style={[styles.enrichSmallBtn, { backgroundColor: colors.primary, marginBottom: 12 }]}
                    >
                      <Text style={[styles.enrichSmallText, { color: colors.primaryForeground }]}>🤖 Enrich All</Text>
                    </Pressable>
                    {/* Bulk Enrichment Coverage */}
                    <View style={[styles.enrichCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.cardTitle, { color: colors.foreground }]}>📊 Enrichment Coverage</Text>
                      <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                        AI generates searchable keywords for each part and saves them to the database permanently.
                      </Text>

                      {enrichSummary ? (
                        <>
                          <View style={styles.enrichStats}>
                            <View style={[styles.statChip, { backgroundColor: colors.success + "11" }]}>
                              <Text style={[styles.statValue, { color: colors.success }]}>
                                {enrichSummary.enriched.toLocaleString()}
                              </Text>
                              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Enriched</Text>
                            </View>
                            <View style={[styles.statChip, { backgroundColor: colors.warning + "11" }]}>
                              <Text style={[styles.statValue, { color: colors.warning }]}>
                                {enrichSummary.unenriched.toLocaleString()}
                              </Text>
                              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Pending</Text>
                            </View>
                            <View style={[styles.statChip, { backgroundColor: colors.muted }]}>
                              <Text style={[styles.statValue, { color: colors.foreground }]}>
                                {enrichSummary.total > 0
                                  ? `${Math.round((enrichSummary.enriched / enrichSummary.total) * 100)}%`
                                  : "—"}
                              </Text>
                              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Coverage</Text>
                            </View>
                          </View>
                          {enrichSummary.total > 0 ? (
                            <View style={[styles.progressBar, { backgroundColor: colors.muted }]}>
                              <View
                                style={[styles.progressFill, { backgroundColor: colors.success, width: `${Math.round((enrichSummary.enriched / enrichSummary.total) * 100)}%` }]}
                              />
                            </View>
                          ) : null}
                        </>
                      ) : (
                        <ActivityIndicator size="small" color={colors.primary} />
                      )}
                      {bulkEnrichPending && !bulkJobStatus?.running ? (
                        <View style={[styles.aiWorkingBanner, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "40" }]}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={[styles.aiWorkingText, { color: colors.primary }]}>
                            Starting AI enrichment…
                          </Text>
                        </View>
                      ) : null}
                      {bulkJobStatus?.running ? (
                        <View style={[styles.aiWorkingBanner, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "40", flexDirection: "column", alignItems: "stretch" }]}>
                          <View style={[styles.bulkStatusRow]}>
                            <ActivityIndicator size="small" color={colors.primary} />
                            <Text style={[styles.aiWorkingText, { color: colors.primary, marginLeft: 8, flex: 1 }]}>
                              {bulkJobStatus.status === "stopping" || bulkJobStatus.stopRequested
                                ? "Stop requested — finishing current batch…"
                                : "AI enrichment is running…"}
                            </Text>
                            <Pressable
                              onPress={handleStopBulkEnrich}
                              disabled={bulkStopPending || bulkJobStatus.status === "stopping" || bulkJobStatus.stopRequested}
                              style={[styles.stopBtn, { borderColor: (bulkStopPending || bulkJobStatus.status === "stopping" || bulkJobStatus.stopRequested) ? colors.border : colors.destructive }]}
                            >
                              {bulkStopPending ? (
                                <ActivityIndicator size="small" color={colors.destructive} />
                              ) : (
                                <Text style={[styles.stopBtnText, { color: bulkJobStatus.status === "stopping" || bulkJobStatus.stopRequested ? colors.mutedForeground : colors.destructive }]}>
                                  {bulkJobStatus.status === "stopping" || bulkJobStatus.stopRequested ? "Stopping…" : "Stop"}
                                </Text>
                              )}
                            </Pressable>
                          </View>
                          {bulkJobStatus.total != null && bulkJobStatus.total > 0 ? (
                            <>
                              <View style={[styles.progressBar, { backgroundColor: colors.muted }]}>
                                <View style={[styles.progressFill, { backgroundColor: colors.primary, width: `${Math.round((bulkJobStatus.processed / bulkJobStatus.total) * 100)}%` }]} />
                              </View>
                              <Text style={[styles.progressText, { color: colors.mutedForeground, fontSize: 12 }]}>
                                {bulkJobStatus.processed.toLocaleString()} / {bulkJobStatus.total.toLocaleString()} processed
                                {bulkJobStatus.errors > 0 ? ` · ${bulkJobStatus.errors} errors` : ""}
                              </Text>
                            </>
                          ) : null}
                          {bulkJobStatus.model ? (
                            <Text style={[styles.progressText, { color: colors.mutedForeground, fontSize: 12 }]}>
                              Model: {bulkJobStatus.model}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                      {bulkJobStatus && !bulkJobStatus.running && bulkJobStatus.finishedAt ? (
                        <View
                          style={[
                            styles.doneCard,
                            {
                              backgroundColor:
                                bulkJobStatus.status === "completed"
                                  ? colors.success + "11"
                                  : bulkJobStatus.status === "cancelled"
                                    ? colors.warning + "11"
                                    : colors.destructive + "11",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.doneText,
                              {
                                color:
                                  bulkJobStatus.status === "completed"
                                    ? colors.success
                                    : bulkJobStatus.status === "cancelled"
                                      ? colors.warning
                                      : colors.destructive,
                              },
                            ]}
                          >
                            {bulkJobStatus.status === "completed"
                              ? "✓ Completed"
                              : bulkJobStatus.status === "cancelled"
                                ? "⏹ Cancelled"
                                : "⚠ Failed"}
                            {`: ${bulkJobStatus.processed.toLocaleString()} processed`}
                            {bulkJobStatus.errors > 0 ? `, ${bulkJobStatus.errors} errors` : ""}
                          </Text>
                        </View>
                      ) : null}
                      {bulkEnrichError ? (
                        <View style={[styles.doneCard, { backgroundColor: colors.destructive + "11" }]}>
                          <Text style={[styles.doneText, { color: colors.destructive }]}>
                            ⚠ {bulkEnrichError}
                          </Text>
                        </View>
                      ) : null}
                      {bulkJobStatus?.lastError && !bulkEnrichError ? (
                        <View style={[styles.doneCard, { backgroundColor: colors.destructive + "11" }]}>
                          <Text style={[styles.doneText, { color: colors.destructive }]}>
                            ⚠ {bulkJobStatus.lastError}
                          </Text>
                        </View>
                      ) : null}
                      <Pressable
                        onPress={() => handleStartBulkEnrich(false)}
                        disabled={bulkJobStatus?.running || bulkEnrichPending}
                        style={[styles.enrichBtn, { backgroundColor: (bulkJobStatus?.running || bulkEnrichPending) ? colors.muted : colors.primary }]}
                      >
                        {bulkEnrichPending && !bulkJobStatus?.force ? (
                          <ActivityIndicator color={colors.primaryForeground} />
                        ) : (
                          <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                            {bulkJobStatus?.running && !bulkJobStatus.force ? "⏳ Enrichment Running…" : "🚀 Start Bulk Enrichment"}
                          </Text>
                        )}
                      </Pressable>
                      <Pressable
                        onPress={() => handleStartBulkEnrich(true)}
                        disabled={bulkJobStatus?.running || bulkEnrichPending}
                        style={[styles.enrichBtn, { marginTop: 8, backgroundColor: (bulkJobStatus?.running || bulkEnrichPending) ? colors.muted : colors.warning }]}
                      >
                        {bulkEnrichPending && bulkJobStatus?.force ? (
                          <ActivityIndicator color={colors.primaryForeground} />
                        ) : (
                          <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                            {bulkJobStatus?.running && bulkJobStatus.force ? "⏳ Re-enriching All…" : "🔄 Re-enrich All (force)"}
                          </Text>
                        )}
                      </Pressable>
                    </View>

                    {/* Measurement Enrichment */}
                    <View style={[styles.enrichCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.cardTitle, { color: colors.foreground }]}>📐 Measurement Enrichment</Text>
                      <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                        Converts measurement terms (e.g. 1/2" → 0.5in, 12mm) into searchable keywords for every part.
                      </Text>
                      {measureJobStatus?.running ? (
                        <View style={styles.progressContainer}>
                          <View style={styles.bulkStatusRow}>
                            <ActivityIndicator size="small" color={colors.primary} />
                            <Text style={[styles.progressText, { color: colors.foreground, marginLeft: 8 }]}>
                              Measurement enrichment running…
                            </Text>
                          </View>
                          {measureJobStatus.total != null && measureJobStatus.total > 0 ? (
                            <>
                              <View style={[styles.progressBar, { backgroundColor: colors.muted }]}>
                                <View style={[styles.progressFill, { backgroundColor: colors.primary, width: `${Math.round((measureJobStatus.processed / measureJobStatus.total) * 100)}%` }]} />
                              </View>
                              <Text style={[styles.progressText, { color: colors.mutedForeground, fontSize: 12 }]}>
                                {measureJobStatus.processed.toLocaleString()} / {measureJobStatus.total.toLocaleString()} processed
                                {measureJobStatus.updated > 0 ? ` · ${measureJobStatus.updated} updated` : ""}
                              </Text>
                            </>
                          ) : null}
                        </View>
                      ) : null}
                      {measureJobStatus && !measureJobStatus.running && measureJobStatus.finishedAt ? (
                        <View style={[styles.doneCard, { backgroundColor: colors.success + "11" }]}>
                          <Text style={[styles.doneText, { color: colors.success }]}>
                            ✓ Last run: {measureJobStatus.processed.toLocaleString()} processed
                            {measureJobStatus.updated > 0 ? `, ${measureJobStatus.updated} updated` : ""}
                          </Text>
                        </View>
                      ) : null}
                      {(measureJobStatus?.lastError || measureEnrichError) ? (
                        <View style={[styles.doneCard, { backgroundColor: colors.destructive + "11" }]}>
                          <Text style={[styles.doneText, { color: colors.destructive }]}>
                            ⚠ {measureEnrichError ?? measureJobStatus?.lastError}
                          </Text>
                        </View>
                      ) : null}
                      <Pressable
                        onPress={handleStartMeasureEnrich}
                        disabled={measureJobStatus?.running || measureEnrichPending}
                        style={[styles.enrichBtn, { backgroundColor: (measureJobStatus?.running || measureEnrichPending) ? colors.muted : colors.primary }]}
                      >
                        {measureEnrichPending ? (
                          <ActivityIndicator color={colors.primaryForeground} />
                        ) : (
                          <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                            {measureJobStatus?.running ? "⏳ Running…" : "📐 Run Measurement Enrichment"}
                          </Text>
                        )}
                      </Pressable>
                    </View>

                    {/* Quick Enrich */}
                    <View style={[styles.enrichCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.cardTitle, { color: colors.foreground }]}>🤖 Quick Enrich</Text>
                      <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                        Enrich a small batch immediately with live progress. Useful for newly imported items.
                      </Text>
                      {enrichProgress && !enrichProgress.done ? (
                        <View style={styles.progressContainer}>
                          <View style={[styles.progressBar, { backgroundColor: colors.muted }]}>
                            <View
                              style={[styles.progressFill, { backgroundColor: colors.primary, width: enrichProgress.total > 0 ? `${Math.round((enrichProgress.progress / enrichProgress.total) * 100)}%` : "0%" }]}
                            />
                          </View>
                          <Text style={[styles.progressText, { color: colors.foreground }]}>
                            {enrichProgress.progress} / {enrichProgress.total} items
                            {enrichProgress.batchSize ? ` (batch of ${enrichProgress.batchSize})` : ""}
                          </Text>
                          {enrichProgress.etaSeconds != null && enrichProgress.etaSeconds > 0 ? (
                            <Text style={[styles.progressText, { color: colors.mutedForeground, fontSize: 12 }]}>
                              ETA: ~{enrichProgress.etaSeconds < 60 ? `${enrichProgress.etaSeconds}s` : `${Math.ceil(enrichProgress.etaSeconds / 60)}m`}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                      {enrichProgress?.done ? (
                        <View style={[styles.doneCard, { backgroundColor: colors.success + "11" }]}>
                          <Text style={[styles.doneText, { color: colors.success }]}>
                            ✓ Done! {enrichProgress.progress} items processed.
                          </Text>
                        </View>
                      ) : null}
                      <Pressable
                        onPress={() => handleEnrich()}
                        disabled={!!enrichProgress && !enrichProgress.done}
                        style={[styles.enrichBtn, { backgroundColor: (enrichProgress && !enrichProgress.done) ? colors.muted : colors.primary }]}
                      >
                        <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                          {enrichProgress && !enrichProgress.done ? "Enriching…" : "🤖 Quick Enrich Pending"}
                        </Text>
                      </Pressable>
                    </View>

                    {/* Expand Descriptions */}
                    <View style={[styles.enrichCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.cardTitle, { color: colors.foreground }]}>🔤 Expand Descriptions</Text>
                      <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                        AI expands up to 50 abbreviated part descriptions at a time into plain English. Results above 70% confidence are saved automatically; results at 70% or below stay pending so you can save or discard them.
                      </Text>

                      {/* "AI is working" banner — initial connecting phase */}
                      {expandDescRunning && !expandDescProgress ? (
                        <View style={[styles.aiWorkingBanner, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "40" }]}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.aiWorkingText, { color: colors.primary }]}>
                              AI is analyzing descriptions…
                            </Text>
                            {expandDescModel ? (
                              <Text style={[styles.aiWorkingSubtext, { color: colors.primary }]}>
                                Model: {expandDescModel}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                      ) : null}

                      {/* Progress bar while streaming */}
                      {expandDescRunning && expandDescProgress ? (
                        <View style={[styles.aiWorkingBanner, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "40" }]}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <View style={{ flex: 1, gap: 6 }}>
                            <Text style={[styles.aiWorkingText, { color: colors.primary }]}>
                              AI is working — {expandDescProgress.done} / {expandDescProgress.total} expanded
                            </Text>
                            <View style={[styles.progressBar, { backgroundColor: colors.primary + "30" }]}>
                              <View
                                style={[styles.progressFill, {
                                  backgroundColor: colors.primary,
                                  width: expandDescProgress.total > 0 ? `${Math.round((expandDescProgress.done / expandDescProgress.total) * 100)}%` : "0%",
                                }]}
                              />
                            </View>
                            {expandDescModel ? (
                              <Text style={[styles.aiWorkingSubtext, { color: colors.primary }]}>
                                Model: {expandDescModel}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                      ) : null}

                      {/* Error state */}
                      {expandDescError ? (
                        <View style={[styles.doneCard, { backgroundColor: colors.destructive + "18" }]}>
                          <Text style={[styles.doneText, { color: colors.destructive }]}>{expandDescError}</Text>
                        </View>
                      ) : null}

                      {/* Done summary */}
                      {expandDescStreamDone && !expandDescRunning ? (() => {
                        const savedCount = expandDescResults.filter(r => r.savedStatus === "saved").length;
                        const discardedCount = expandDescResults.filter(r => r.savedStatus === "discarded").length;
                        const pendingCount = expandDescResults.filter(r => r.savedStatus === "pending").length;
                        return (
                          <View style={[styles.doneCard, { backgroundColor: colors.success + "11" }]}>
                            <Text style={[styles.doneText, { color: colors.success }]}>
                              ✓ Batch complete — {savedCount} saved, {discardedCount} discarded
                              {pendingCount > 0 ? `, ${pendingCount} pending review` : ""}
                              {expandDescRemaining != null ? `. ${expandDescRemaining} parts still need expansion.` : "."}
                            </Text>
                          </View>
                        );
                      })() : null}

                      {/* Draft restored banner */}
                      {expandDescDraftSavedAt !== null && !expandDescRunning && expandDescResults.some(r => r.savedStatus === "pending") ? (
                        <View style={[styles.draftBanner, { backgroundColor: colors.warning + "18", borderColor: colors.warning + "44" }]}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.draftBannerTitle, { color: colors.warning }]}>
                              📋 Resumed from last session
                            </Text>
                            <Text style={[styles.draftBannerSub, { color: colors.warning }]}>
                              {expandDescResults.filter(r => r.savedStatus === "pending").length} results waiting for review
                            </Text>
                          </View>
                          <Pressable
                            onPress={handleClearExpandDescDraft}
                            style={[styles.draftClearBtn, { borderColor: colors.warning + "66" }]}
                          >
                            <Text style={[styles.draftClearBtnText, { color: colors.warning }]}>Clear</Text>
                          </Pressable>
                        </View>
                      ) : null}

                      {/* Bulk actions */}
                      {expandDescResults.some(r => r.savedStatus === "pending" && !r.error) ? (
                        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                          <Pressable
                            onPress={handleSaveAll}
                            disabled={expandDescRunning || expandDescResults.some(r => r.savedStatus === "saving")}
                            style={[
                              styles.enrichBtn,
                              {
                                flex: 1,
                                paddingVertical: 10,
                                backgroundColor:
                                  expandDescRunning || expandDescResults.some(r => r.savedStatus === "saving")
                                    ? colors.muted
                                    : colors.primary,
                              },
                            ]}
                          >
                            <Text style={[styles.enrichBtnText, {
                              color: expandDescRunning || expandDescResults.some(r => r.savedStatus === "saving")
                                ? colors.mutedForeground
                                : colors.primaryForeground,
                              fontSize: 14,
                            }]}>
                              Save All
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={handleDiscardAll}
                            disabled={expandDescRunning}
                            style={[
                              styles.enrichBtn,
                              {
                                flex: 1,
                                paddingVertical: 10,
                                backgroundColor: expandDescRunning ? colors.muted : colors.muted,
                                borderWidth: 1,
                                borderColor: colors.border,
                              },
                            ]}
                          >
                            <Text style={[styles.enrichBtnText, {
                              color: expandDescRunning ? colors.mutedForeground : colors.foreground,
                              fontSize: 14,
                            }]}>
                              Discard All
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}

                      {/* Per-result cards */}
                      <FlatList
                        data={expandDescResults}
                        keyExtractor={r => String(r.id)}
                        scrollEnabled={false}
                        renderItem={({ item }) => (
                          <ExpandDescResultCard
                            result={item}
                            onSave={handleSaveExpandResult}
                            onDiscard={handleDiscardExpandResult}
                            onTextBlur={handleTextBlur}
                            onRetry={handleRetryExpandResult}
                          />
                        )}
                      />

                      <Pressable
                        onPress={() => handleStartExpandDescriptions()}
                        disabled={expandDescRunning}
                        style={[styles.enrichBtn, { backgroundColor: expandDescRunning ? colors.muted : colors.primary, marginTop: 10 }]}
                      >
                        {expandDescRunning ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <ActivityIndicator size="small" color={colors.primaryForeground} />
                            <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>Expanding…</Text>
                          </View>
                        ) : (
                          <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                            {expandDescStreamDone ? "🔤 Run Again (next 50)" : "🔤 Expand Descriptions"}
                          </Text>
                        )}
                      </Pressable>
                    </View>

              </> : null}
              {/* AI Status card — moved from Data Import */}
              {setupVisible && isAdmin && adminToken ? (
              <View style={[styles.uploadCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {aiControlAnnouncement ? (
                  <Text
                    testID="admin-ai-control-announcement"
                    accessibilityLiveRegion="polite"
                    style={styles.srOnly}
                  >
                    {aiControlAnnouncement}
                  </Text>
                ) : null}
                <View style={styles.aiStatusHeader}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>🤖 AI Status</Text>
                  <View style={styles.aiStatusActions}>
                    <Pressable
                      onPress={aiStatusProbing ? undefined : triggerAiProbe}
                      disabled={aiStatusProbing}
                      style={[styles.aiProbeBtn, { borderColor: aiStatusProbing ? colors.border : colors.primary }]}
                    >
                      {aiStatusProbing ? <ActivityIndicator size="small" color={colors.primary} /> : (
                        <Text style={[styles.aiProbeBtnText, { color: colors.primary }]}>Verify active models</Text>
                      )}
                    </Pressable>
                  </View>
                </View>
                {aiStatusLoading && Object.keys(aiStatusBots).length === 0 ? (
                  <ActivityIndicator size="small" color={colors.primary} style={{ alignSelf: "flex-start" }} />
                ) : Object.keys(aiStatusBots).length === 0 ? (
                  <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                     The configured registry controls which models may be routed. Use "Verify active models" for an explicit bounded check.
                  </Text>
                ) : (
                  <View style={styles.aiStatusBotList}>
                    {Object.entries(aiStatusBots).map(([name, botStatus]) => {
                      const dotColor =
                        botStatus === "ok" ? "#10b981" :
                        botStatus === "timeout" ? "#f59e0b" :
                        "#ef4444";
                      return (
                        <View key={name} style={[styles.aiStatusBotRow, { borderBottomColor: colors.border }]}>
                          <Text style={[styles.aiStatusBotName, { color: colors.foreground }]} numberOfLines={1}>
                             {name}
                             {aiStatus?.verification.models[name]?.verifiedAt
                               ? ` · verified ${new Date(aiStatus.verification.models[name].verifiedAt!).toLocaleString()}`
                               : " · not live-verified"}
                          </Text>
                          <View style={[styles.aiStatusBadge, { backgroundColor: dotColor + "20", borderColor: dotColor }]}>
                            <Text style={[styles.aiStatusBadgeDot, { color: dotColor }]}>●</Text>
                            <Text style={[styles.aiStatusBadgeText, { color: dotColor }]}>{botStatus}</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
                {aiStatusError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[styles.aiStatusError, { color: colors.destructive }]}
                  >
                    ⚠ {aiStatusError}
                  </Text>
                ) : null}
                {aiStatus ? (
                  <>
                    <Text style={[styles.aiStatusMeta, { color: colors.mutedForeground }]}>
                       Active provider: <Text style={{ color: colors.foreground }}>{aiProvider}</Text>
                       {"  "}Registry: <Text style={{ color: "#10b981" }}>
                        {aiStatus.registry.version}
                      </Text>
                    </Text>
                    <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                      {aiStatus.verification.lastOperation
                        ? `Live verification: ${aiStatus.verification.lastOperation.completed}/${aiStatus.verification.lastOperation.requested} completed${aiStatus.verification.lastOperation.budgetLimited ? " (budget limited)" : ""}.`
                        : "Live verification: not run since this API process started."}
                    </Text>
                    <View style={[styles.aiProviderControl, { borderColor: colors.border }]}>
                      <Text style={[styles.aiStatusSectionTitle, { color: colors.foreground }]}>Provider choice</Text>
                      <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                        Changes the runtime provider and saves the choice for future API restarts.
                      </Text>
                      <View style={styles.aiProviderButtons}>
                        {(["poe", "openai"] as const).map((provider) => {
                          const selected = aiProvider === provider;
                          return (
                            <Pressable
                              key={provider}
                              onPress={() => void saveAiProvider(provider)}
                              disabled={aiProviderSaving}
                              accessibilityLabel={`Use ${provider === "poe" ? "Poe" : "OpenAI"} AI provider`}
                              style={[
                                styles.aiProviderButton,
                                {
                                  backgroundColor: selected ? colors.primary : colors.card,
                                  borderColor: selected ? colors.primary : colors.border,
                                  opacity: aiProviderSaving ? 0.6 : 1,
                                },
                              ]}
                            >
                              <Text style={[styles.aiProviderButtonText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                                {provider === "poe" ? "Poe" : "OpenAI"}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {aiProviderSaveState === "saved" ? (
                        <Text style={[styles.aiProviderSuccess, { color: colors.success }]}>
                          Provider choice saved and will survive an API restart.
                        </Text>
                      ) : aiProviderSaveState === "runtime-only" ? (
                        <View style={[styles.aiProviderWarning, { backgroundColor: colors.muted, borderColor: colors.warning }]}>
                          <Text style={[styles.aiProviderWarningText, { color: colors.foreground }]}>
                            Provider switched for this session, but could not be saved. It may revert after the API restarts.
                          </Text>
                          <Pressable
                            onPress={() => void saveAiProvider(aiProvider)}
                            disabled={aiProviderSaving}
                            accessibilityLabel="Retry saving AI provider"
                            style={[styles.aiProviderRetry, { borderColor: colors.warning }]}
                          >
                            <Text style={[styles.aiProviderRetryText, { color: colors.foreground }]}>
                              {aiProviderSaving ? "Retrying…" : "Retry save"}
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                      {aiProviderError ? (
                        <Text style={[styles.aiStatusError, { color: colors.destructive }]}>
                          ⚠ {aiProviderError}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.aiStatusSectionTitle, { color: colors.foreground }]}>Safe Poe fallbacks</Text>
                    <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                      Primaries are code-owned. Only models in the configured registry with the required capabilities can be selected as fallbacks.
                    </Text>
                    {aiStatus.routes.map((route) => {
                      const eligible = aiStatus.registry.models.filter((model) => {
                        if (route.feature !== "enrich" && model.capabilities.vision !== true) return false;
                        if (model.capabilities.text !== true || model.capabilities.structuredOutput !== true) return false;
                        return !route.fallbacks.includes(model.name) && model.name !== route.primary;
                      });
                      const update = (fallbacks: Array<string>) => {
                        void saveAiRoutes(aiStatus.routes.map((item) => (
                          item.feature === route.feature ? { feature: item.feature, fallbacks } : { feature: item.feature, fallbacks: item.fallbacks }
                        )));
                      };
                      return (
                        <View key={route.feature} style={[styles.aiRouteRow, { borderTopColor: colors.border }]}>
                          <View style={styles.aiRouteHeading}>
                            <Text style={[styles.aiRouteFeature, { color: colors.foreground }]}>{route.feature}</Text>
                            <Text style={[styles.aiStatusMeta, { color: colors.mutedForeground }]}>Primary: {route.primary}</Text>
                          </View>
                          {route.fallbacks.length === 0 ? (
                            <Text style={[styles.aiStatusMeta, { color: colors.mutedForeground }]}>No configured fallbacks</Text>
                          ) : route.fallbacks.map((model, index) => (
                            <View key={model} style={styles.aiFallbackRow}>
                              <Text style={[styles.aiFallbackText, { color: colors.foreground }]}>{index + 1}. {model}</Text>
                              <View style={styles.aiFallbackActions}>
                                <Pressable
                                  disabled={index === 0 || aiRoutesSaving}
                                  accessibilityLabel={`Move ${model} fallback up`}
                                  onPress={() => {
                                  const next = [...route.fallbacks];
                                  const current = next[index];
                                  const previous = next[index - 1];
                                  if (!current || !previous) return;
                                  next[index - 1] = current;
                                  next[index] = previous;
                                  update(next);
                                }}
                                ><Text style={[styles.aiRouteAction, { color: index === 0 ? colors.muted : colors.primary }]}>↑</Text></Pressable>
                                <Pressable
                                  disabled={index === route.fallbacks.length - 1 || aiRoutesSaving}
                                  accessibilityLabel={`Move ${model} fallback down`}
                                  onPress={() => {
                                  const next = [...route.fallbacks];
                                  const current = next[index];
                                  const following = next[index + 1];
                                  if (!current || !following) return;
                                  next[index] = following;
                                  next[index + 1] = current;
                                  update(next);
                                }}
                                ><Text style={[styles.aiRouteAction, { color: index === route.fallbacks.length - 1 ? colors.muted : colors.primary }]}>↓</Text></Pressable>
                                <Pressable
                                  disabled={aiRoutesSaving}
                                  accessibilityLabel={`Remove ${model} fallback`}
                                  onPress={() => update(route.fallbacks.filter((item) => item !== model))}
                                >
                                  <Text style={[styles.aiRouteAction, { color: colors.destructive }]}>×</Text>
                                </Pressable>
                              </View>
                            </View>
                          ))}
                          {eligible[0] ? (
                            <Pressable
                              disabled={aiRoutesSaving}
                              accessibilityLabel={`Add ${eligible[0]!.name} fallback`}
                              onPress={() => update([...route.fallbacks, eligible[0]!.name])}
                            >
                              <Text style={[styles.aiAddFallback, { color: colors.primary }]}>+ Add {eligible[0]!.name}</Text>
                            </Pressable>
                          ) : null}
                        </View>
                      );
                    })}
                    <View style={styles.aiRouteFooter}>
                      <Text style={[styles.aiStatusMeta, { color: colors.mutedForeground }]}>
                        Reference assistant: Gemini (read-only)
                      </Text>
                      <Pressable
                        disabled={aiRoutesSaving}
                        accessibilityLabel="Reset fallbacks"
                        onPress={resetAiRoutes}
                      >
                        <Text style={[styles.aiAddFallback, { color: colors.primary }]}>
                          {aiRoutesSaving ? "Saving…" : "Reset fallbacks"}
                        </Text>
                      </Pressable>
                    </View>
                  </>
                ) : null}
              </View>
              ) : null}

                    {/* Warehouse section */}
                    <View>
                      {scanningVisible ? <>
                      {/* Shelf Catalog Entry */}
                      <Pressable
                        onPress={() => setShelfEntryOpen(true)}
                        style={[styles.shelfEntryBanner, { backgroundColor: colors.primary + "12", borderColor: colors.primary + "55" }]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.shelfEntryTitle, { color: colors.primary }]}>📦 Shelf Catalog Entry</Text>
                          <Text style={[styles.shelfEntryHint, { color: colors.mutedForeground }]}>
                            Rapid per-shelf mode — set prefix once, auto-increment position, optional photo per item.
                          </Text>
                        </View>
                        <Feather name="chevron-right" size={20} color={colors.primary} />
                      </Pressable>
                      {/* Bulk Assign by Shelf */}
                      <Pressable
                        onPress={() => setBulkShelfOpen(true)}
                        style={[styles.shelfEntryBanner, { backgroundColor: colors.success + "12", borderColor: colors.success + "55", marginTop: 10 }]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.shelfEntryTitle, { color: colors.success }]}>🔖 Bulk Assign by Shelf</Text>
                          <Text style={[styles.shelfEntryHint, { color: colors.mutedForeground }]}>
                            Load all items on a shelf, then scan barcodes to assign them one at a time.
                          </Text>
                        </View>
                        <Feather name="chevron-right" size={20} color={colors.success} />
                      </Pressable>
                      </> : null}
                      {/* Measure Part */}
                      {inventoryVisible && isAdmin && adminToken ? (
                        <Pressable
                          onPress={() => setMeasureVisible(true)}
                          style={[styles.shelfEntryBanner, { backgroundColor: colors.foreground + "0D", borderColor: colors.foreground + "33", marginTop: 10 }]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.shelfEntryTitle, { color: colors.foreground }]}>📐 Measure Part</Text>
                            <Text style={[styles.shelfEntryHint, { color: colors.mutedForeground }]}>
                              Use AI photo estimation to capture part dimensions.
                            </Text>
                          </View>
                          <Feather name="maximize" size={20} color={colors.foreground} />
                        </Pressable>
                      ) : null}
                    </View>
                    {/* ── Scan to Assign Barcode section heading ── */}
                    {scanningVisible ? <>
                    <View style={{ paddingHorizontal: 16, paddingTop: 20, paddingBottom: 4 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                        <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground, textTransform: "uppercase", letterSpacing: 0.8 }}>
                          Scan to Assign Barcode
                        </Text>
                        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                      </View>
                      <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center" }}>
                        Scan a barcode and assign it to any catalog item, or enter shelf mode to assign barcodes to all items on a shelf.
                      </Text>
                    </View>
                    <BarcodeAddPart scrollY={addpartScrollY} />
                    </> : null}
                    {inventoryVisible ? <>
                    <View
                      onLayout={(event) => {
                        const offset = event.nativeEvent.layout.y;
                        manualAddFormOffsetRef.current = offset;
                        if (!manualAddFocusPendingRef.current) return;
                        manualAddFocusPendingRef.current = false;
                        requestAnimationFrame(() => {
                          warehouseListRef.current?.scrollToOffset({ offset, animated: true });
                        });
                      }}
                    >
                      <AddPartForm
                        adminToken={adminToken}
                        onSuccess={(item) => {
                          inventoryQuery.refetch();
                          setMeasuredDims(null);
                          searchRefreshEvent.emit(item);
                        }}
                        initialDimensions={measuredDims}
                      />
                    </View>
                    <View style={{ padding: 16 }}>
                    {/* Inventory header */}
                      {isInitialInventoryLoading ? (
                        <View style={styles.loadingContainer}>
                          <ActivityIndicator size="large" color={colors.primary} />
                          <Text accessibilityLiveRegion="polite" style={[styles.loadingText, { color: colors.mutedForeground }]}>
                            Loading inventory…
                          </Text>
                        </View>
                      ) : isInitialInventoryError ? (
                        <View
                          accessibilityLiveRegion="assertive"
                          style={[styles.inventoryErrorBox, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "55" }]}
                        >
                          <Text style={[styles.inventoryErrorTitle, { color: colors.destructive }]}>Inventory unavailable</Text>
                          <Text style={[styles.inventoryErrorText, { color: colors.mutedForeground }]}>
                            We could not load inventory items. Your read-only tools are still safe to use.
                          </Text>
                          <Pressable
                            accessibilityLabel="Retry inventory"
                            accessibilityRole="button"
                            onPress={() => void inventoryQuery.refetch()}
                            style={[styles.retryInventoryBtn, { borderColor: colors.destructive }]}
                          >
                            <Text style={[styles.retryInventoryText, { color: colors.destructive }]}>Retry</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <>
                          <View style={styles.inventoryHeader}>
                            <Text style={[styles.inventoryCount, { color: colors.foreground }]}>
                              {inventoryTotal} items total
                            </Text>
                            <View style={styles.inventoryHeaderActions}>
                              <Pressable
                                onPress={handleExportCsv}
                                disabled={exportPending}
                                style={[styles.exportCsvBtn, { borderColor: colors.border, backgroundColor: colors.card, opacity: exportPending ? 0.6 : 1 }]}
                              >
                                {exportPending ? (
                                  <ActivityIndicator size="small" color={colors.primary} />
                                ) : (
                                  <Text style={[styles.exportCsvText, { color: colors.primary }]}>⬇ Export CSV</Text>
                                )}
                              </Pressable>
                            </View>
                          </View>
                          {isLaterInventoryPageLoading ? (
                            <Text
                              accessibilityLiveRegion="polite"
                              style={[styles.inventoryPageStatus, { color: colors.mutedForeground }]}
                            >
                              Loading inventory page {inventoryPage}…
                            </Text>
                          ) : null}
                          {isLaterInventoryPageError ? (
                            <View
                              accessibilityLiveRegion="assertive"
                              style={[styles.inventoryErrorBox, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "55" }]}
                            >
                              <Text style={[styles.inventoryErrorTitle, { color: colors.destructive }]}>
                                Inventory page {inventoryPage} unavailable
                              </Text>
                              <Text style={[styles.inventoryErrorText, { color: colors.mutedForeground }]}>
                                The {inventoryItems.length} items already loaded are still visible. Retry page {inventoryPage} to continue.
                              </Text>
                              <Pressable
                                accessibilityLabel={`Retry inventory page ${inventoryPage}`}
                                accessibilityRole="button"
                                onPress={() => void inventoryQuery.refetch()}
                                style={[styles.retryInventoryBtn, { borderColor: colors.destructive }]}
                              >
                                <Text style={[styles.retryInventoryText, { color: colors.destructive }]}>
                                  Retry page {inventoryPage}
                                </Text>
                              </Pressable>
                            </View>
                          ) : null}
                        </>
                      )}
                      {exportError ? (
                        <View style={[styles.exportErrorBanner, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "55" }]}>
                          <Text style={[styles.exportErrorText, { color: colors.destructive }]}>⚠ Export failed: {exportError}</Text>
                          <Pressable onPress={() => setExportError(null)}>
                            <Text style={{ color: colors.destructive, fontSize: 14 }}>✕</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                    </> : null}
                    {/* SQL Query — People & System operations */}
                    {operationsVisible ? (
                    <View style={{ padding: 16, paddingTop: 0 }}>
                      <View style={[styles.queryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                        <Text style={[styles.cardTitle, { color: colors.foreground }]}>🔍 SQL Query</Text>
                        <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                          Run a read-only SELECT against the live database. INSERT, UPDATE, DELETE, and DDL are blocked. Results capped at 500 rows.
                        </Text>
                        <Pressable
                           accessibilityLabel={queryHelpOpen ? "Hide query examples" : "Show query examples and table reference"}
                           accessibilityRole="button"
                          onPress={() => setQueryHelpOpen(v => !v)}
                          style={[styles.queryHelpToggle, { borderColor: colors.border }]}
                        >
                          <Text style={[styles.queryHelpToggleText, { color: colors.primary }]}>
                            {queryHelpOpen ? "▲ Hide examples" : "▼ Examples & table reference"}
                          </Text>
                        </Pressable>
                        {queryHelpOpen && (
                          <View style={[styles.queryHelpPanel, { backgroundColor: colors.muted, borderColor: colors.border }]}>
                            <Text style={[styles.queryHelpHeading, { color: colors.foreground }]}>Key tables</Text>
                            {[
                              ["inventory", "vendor, catalog, description, bin_locations[], barcodes[], ai_keywords[], enriched_at, dimensions (jsonb), created_at"],
                              ["warehouse_zone", "aisle_id, section_num, is_inventory, svg_x, svg_y, svg_width, svg_height"],
                              ["catalog_pdf_job", "vendor, filename, status, matched_parts, total_pages, processed_pages, started_at, finished_at"],
                            ].map(([table, cols]) => (
                              <View key={table} style={styles.queryHelpTableRow}>
                                <Text style={[styles.queryHelpTableName, { color: colors.foreground }]}>{table}</Text>
                                <Text style={[styles.queryHelpTableCols, { color: colors.mutedForeground }]}>{cols}</Text>
                              </View>
                            ))}
                            <Text style={[styles.queryHelpHeading, { color: colors.foreground, marginTop: 12 }]}>Tap an example to load it</Text>
                            {(() => {
                              const groups = Array.from(new Set(SQL_EXAMPLES.map(e => e.group)));
                              return groups.map(group => (
                                <View key={group}>
                                  <Text style={[styles.queryHelpGroupLabel, { color: colors.mutedForeground }]}>{group}</Text>
                                  {SQL_EXAMPLES.filter(e => e.group === group).map(ex => (
                                    <Pressable
                                      key={ex.label}
                                      onPress={() => {
                                        setQueryText(ex.sql);
                                        setQueryError(null);
                                        setQueryResult(null);
                                        setQueryHelpOpen(false);
                                      }}
                                      style={({ pressed }) => [
                                        styles.queryHelpExample,
                                        { backgroundColor: pressed ? colors.primary + "18" : colors.card, borderColor: colors.border },
                                      ]}
                                    >
                                      <Text style={[styles.queryHelpExampleLabel, { color: colors.foreground }]}>{ex.label}</Text>
                                      <Text style={[styles.queryHelpExampleSql, { color: colors.mutedForeground }]} numberOfLines={2}>{ex.sql}</Text>
                                    </Pressable>
                                  ))}
                                </View>
                              ));
                            })()}
                          </View>
                        )}
                        <KeyboardDoneInput
                          value={queryText}
                          onChangeText={text => {
                            setQueryText(text);
                            setQueryError(null);
                            setQueryResult(null);
                          }}
                          multiline
                          scrollEnabled
                          autoCorrect={false}
                          autoCapitalize="none"
                          spellCheck={false}
                          placeholder="SELECT * FROM inventory LIMIT 20"
                          placeholderTextColor={colors.mutedForeground}
                          style={[styles.queryInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                          textAlignVertical="top"
                        />
                         {queryContainsWriteKeyword ? (
                          <View style={[styles.queryWriteWarning, { backgroundColor: "#f59e0b18", borderColor: "#f59e0b44" }]}>
                            <Text style={[styles.queryWriteWarningText, { color: "#b45309" }]}>
                               ⚠ Write operations are blocked. Use a read-only SELECT query to run this tool.
                            </Text>
                          </View>
                        ) : null}
                        <Pressable
                          onPress={async () => {
                             if (!adminToken || queryRunning || queryContainsWriteKeyword) return;
                            setQueryRunning(true);
                            setQueryError(null);
                            setQueryResult(null);
                            try {
                              const res = await fetch(`${API_BASE}/admin/query`, {
                                method: "POST",
                                headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
                                body: JSON.stringify({ sql: queryText }),
                              });
                              if (res.status === 401) {
                                logoutAdmin();
                                setQueryError("Admin session expired. Please unlock again.");
                                return;
                              }
                               const body: unknown = await res.json();
                               if (!res.ok) {
                                 const errorParsed = QueryErrorResponseSchema.safeParse(body);
                                 setQueryError(errorParsed.success ? errorParsed.data.error : `Query failed: HTTP ${res.status}`);
                                return;
                              }
                               const qParsed = QueryResultSchema.safeParse(body);
                               if (!qParsed.success) {
                                 console.warn("[upload] query result unexpected shape:", qParsed.error.message);
                                 setQueryError("Results could not be displayed. Retry the query.");
                                 return;
                               }
                               const data = qParsed.data;
                               setQueryResult({
                                 columns: data.columns,
                                 rows: data.rows,
                                 rowCount: data.rowCount,
                               });
                            } catch {
                              setQueryError("Network error — could not reach the server.");
                            } finally {
                              setQueryRunning(false);
                            }
                          }}
                           accessibilityLabel="Run read-only query"
                           accessibilityRole="button"
                           accessibilityState={{ busy: queryRunning, disabled: queryRunning || !queryText.trim() || queryContainsWriteKeyword }}
                           disabled={queryRunning || !queryText.trim() || queryContainsWriteKeyword}
                           style={[styles.queryRunBtn, { backgroundColor: (queryRunning || !queryText.trim() || queryContainsWriteKeyword) ? colors.muted : colors.primary }]}
                        >
                          {queryRunning ? (
                            <ActivityIndicator color={colors.primaryForeground} />
                          ) : (
                            <Text style={[styles.queryRunBtnText, { color: colors.primaryForeground }]}>▶ Run</Text>
                          )}
                        </Pressable>
                        {queryError ? (
                          <View style={[styles.queryErrorBox, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "55" }]}>
                            <Text style={[styles.queryErrorText, { color: colors.destructive }]}>⚠ {queryError}</Text>
                          </View>
                        ) : null}
                        {queryResult && !queryError ? (
                          queryResult.rowCount === 0 ? (
                            <View style={[styles.queryEmptyBox, { backgroundColor: colors.muted }]}>
                              <Text style={[styles.queryEmptyText, { color: colors.mutedForeground }]}>No rows returned</Text>
                            </View>
                          ) : (
                            <View style={styles.queryResultsWrapper}>
                              <Text style={[styles.queryRowCount, { color: colors.mutedForeground }]}>
                                 {queryResult.rowCount} row{queryResult.rowCount !== 1 ? "s" : ""} returned
                              </Text>
                               {queryResult.rows.length > QUERY_DISPLAY_ROW_LIMIT ? (
                                 <Text style={[styles.queryLimitNote, { color: colors.mutedForeground }]}>
                                   Showing the first {QUERY_DISPLAY_ROW_LIMIT} rows for responsiveness. Exports include all {queryResult.rows.length} rows returned by the server.
                                 </Text>
                               ) : null}
                              <ScrollView horizontal showsHorizontalScrollIndicator>
                                <View>
                                  <View style={[styles.queryHeaderRow, { backgroundColor: colors.muted }]}>
                                    {queryResult.columns.map(col => (
                                      <Text key={col} style={[styles.queryHeaderCell, { color: colors.foreground, minWidth: 110 }]} numberOfLines={1}>
                                        {col}
                                      </Text>
                                    ))}
                                  </View>
                                   {queryResult.rows.slice(0, QUERY_DISPLAY_ROW_LIMIT).map((row, ri) => (
                                    <View
                                      key={ri}
                                      style={[
                                        styles.queryDataRow,
                                        { backgroundColor: ri % 2 === 0 ? colors.background : colors.muted + "66", borderBottomColor: colors.border },
                                      ]}
                                    >
                                      {queryResult.columns.map(col => {
                                        const val = row[col];
                                         const { display, full } = formatQueryValue(val);
                                        return (
                                           <Text
                                             key={col}
                                             accessibilityLabel={`${col}: ${full}`}
                                             selectable
                                             style={[styles.queryDataCell, { color: colors.foreground, minWidth: 110 }]}
                                             numberOfLines={3}
                                             ellipsizeMode="tail"
                                           >
                                            {display}
                                          </Text>
                                        );
                                      })}
                                    </View>
                                  ))}
                                </View>
                              </ScrollView>
                              <View style={styles.queryExportRow}>
                                <Pressable
                                   accessibilityLabel="Download query results as CSV"
                                   accessibilityRole="button"
                                   accessibilityState={{ busy: queryExportPending === "csv", disabled: queryExportPending !== null }}
                                  onPress={() => handleQueryExport("csv")}
                                  disabled={queryExportPending !== null}
                                  style={[styles.queryExportBtn, { borderColor: colors.border, backgroundColor: queryExportPending === "csv" ? colors.muted : colors.card }]}
                                >
                                  {queryExportPending === "csv" ? (
                                    <ActivityIndicator size="small" color={colors.primary} />
                                  ) : (
                                    <Text style={[styles.queryExportBtnText, { color: colors.primary }]}>↓ Download CSV</Text>
                                  )}
                                </Pressable>
                                <Pressable
                                   accessibilityLabel="Download query results as Excel"
                                   accessibilityRole="button"
                                   accessibilityState={{ busy: queryExportPending === "xlsx", disabled: queryExportPending !== null }}
                                  onPress={() => handleQueryExport("xlsx")}
                                  disabled={queryExportPending !== null}
                                  style={[styles.queryExportBtn, { borderColor: colors.border, backgroundColor: queryExportPending === "xlsx" ? colors.muted : colors.card }]}
                                >
                                  {queryExportPending === "xlsx" ? (
                                    <ActivityIndicator size="small" color={colors.primary} />
                                  ) : (
                                    <Text style={[styles.queryExportBtnText, { color: colors.primary }]}>↓ Download Excel</Text>
                                  )}
                                </Pressable>
                              </View>
                            </View>
                          )
                        ) : null}
                      </View>
                    </View>
                    ) : null}
            {/* ── People & System section ─────────────────────────────── */}
            {activeSection === "people" ? <>
              {/* Navigation rows */}
              <View style={[styles.queryCard, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 14 }]}>
                <Text style={[styles.cardTitle, { color: colors.foreground, marginBottom: 8 }]}>🔗 Navigation</Text>
                {workflowTabs.people === "analytics" ? <Pressable
                  onPress={() => router.push("/admin")}
                  accessibilityRole="button"
                  accessibilityLabel="Open Admin Dashboard"
                  style={[hubStyles.navRow, { borderColor: colors.border }]}
                >
                  <Text style={[hubStyles.navRowText, { color: colors.foreground }]}>🏠 Admin Dashboard</Text>
                  <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
                </Pressable> : null}
                {workflowTabs.people === "people" ? <Pressable
                  onPress={() => router.push("/admin-inbox")}
                  accessibilityRole="button"
                  accessibilityLabel="Open Admin Inbox"
                  style={[hubStyles.navRow, { borderColor: colors.border }]}
                >
                  <Text style={[hubStyles.navRowText, { color: colors.foreground }]}>📬 Inbox</Text>
                  <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
                </Pressable> : null}
                {operationsVisible ? <>
                <Pressable
                  onPress={() => router.push("/ai-log")}
                  accessibilityRole="button"
                  accessibilityLabel="Open AI Log"
                  style={[hubStyles.navRow, { borderColor: colors.border }]}
                >
                  <Text style={[hubStyles.navRowText, { color: colors.foreground }]}>🤖 AI Log</Text>
                  <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
                </Pressable>
                <Pressable
                  onPress={() => router.push("/admin-audit-log")}
                  accessibilityRole="button"
                  accessibilityLabel="Open Admin Audit Log"
                  style={[hubStyles.navRow, { borderColor: colors.border, borderBottomWidth: 0 }]}
                >
                  <Text style={[hubStyles.navRowText, { color: colors.foreground }]}>🔍 Audit Log</Text>
                  <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
                </Pressable>
                </> : null}
              </View>
              </> : null}
              {operationsVisible ? <>
              {/* ── Database Backup ─── */}
              <View
                style={[
                  styles.queryCard,
                  { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 14 },
                ]}
              >
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>🗄 Database Backup</Text>
                <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                  Create a full inventory snapshot in private backup storage. The API server continues the backup if you leave or close the app.
                </Text>
                <Text
                  accessibilityLiveRegion="polite"
                  style={styles.srOnly}
                >
                  {manualBackupAnnouncement ?? ""}
                </Text>
                {manualBackupError ? (
                  <View
                    accessibilityRole="alert"
                    style={[styles.doneCard, { backgroundColor: colors.destructive + "11", marginTop: 10 }]}
                  >
                    <Text style={[styles.doneText, { color: colors.destructive }]}>⚠ {manualBackupError}</Text>
                  </View>
                ) : null}
                {manualBackupStatus?.status === "running" ? (
                  <View
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.aiWorkingBanner,
                      { backgroundColor: colors.primary + "18", borderColor: colors.primary + "40", marginTop: 10 },
                    ]}
                  >
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.aiWorkingText, { color: colors.primary, flex: 1 }]}>
                      Backup in progress
                    </Text>
                  </View>
                ) : null}
                {manualBackupStatus?.status === "completed" && manualBackupStatus.finishedAt ? (
                  <View
                    accessibilityLiveRegion="polite"
                    style={[styles.doneCard, { backgroundColor: colors.success + "11", marginTop: 10 }]}
                  >
                    <Text style={[styles.doneText, { color: colors.success }]}>
                      ✓ Completed {formatManualBackupDate(manualBackupStatus.finishedAt)}
                    </Text>
                    <Text style={[styles.doneText, { color: colors.success, marginTop: 4 }]}>
                      {manualBackupStatus.rowCount?.toLocaleString() ?? "0"} rows backed up
                    </Text>
                  </View>
                ) : null}
                {manualBackupStatus?.persistence === "unavailable" && manualBackupStatus.warning ? (
                  <View
                    accessibilityRole="alert"
                    style={[styles.doneCard, { backgroundColor: colors.destructive + "11", marginTop: 10 }]}
                  >
                    <Text style={[styles.doneText, { color: colors.destructive }]}>
                      ⚠ Status saving unavailable
                    </Text>
                    <Text style={[styles.doneText, { color: colors.destructive, marginTop: 4 }]}>
                      {manualBackupStatus.warning}
                    </Text>
                  </View>
                ) : null}
                {manualBackupStatus?.status === "failed" ? (
                  <View
                    accessibilityRole="alert"
                    style={[styles.doneCard, { backgroundColor: colors.destructive + "11", marginTop: 10 }]}
                  >
                    <Text style={[styles.doneText, { color: colors.destructive }]}>
                      ⚠ Backup failed — retry is available.
                    </Text>
                    {manualBackupStatus.error ? (
                      <Text style={[styles.doneText, { color: colors.destructive, marginTop: 4 }]}>
                        {manualBackupStatus.error}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <Animated.View style={{ transform: [{ scale: manualBackupPressAnim }] }}>
                  <Pressable
                  onPress={confirmManualBackup}
                  disabled={manualBackupPending || manualBackupStatus?.status === "running"}
                  accessibilityRole="button"
                  accessibilityLabel={
                    manualBackupStatus?.status === "running"
                      ? "Database backup in progress"
                      : manualBackupStatus?.status === "failed"
                        ? "Retry database backup"
                        : "Start database backup"
                  }
                  accessibilityState={{
                    disabled: manualBackupPending || manualBackupStatus?.status === "running",
                    busy: manualBackupPending,
                  }}
                  style={[
                    styles.enrichBtn,
                    {
                      backgroundColor:
                        manualBackupPending || manualBackupStatus?.status === "running"
                          ? colors.muted
                          : colors.primary,
                      marginTop: 12,
                    },
                  ]}
                >
                  {manualBackupPending ? (
                    <ActivityIndicator color={colors.primaryForeground} />
                  ) : (
                    <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                      {manualBackupStatus?.status === "running"
                        ? "⏳ Backup Running…"
                        : manualBackupStatus?.status === "failed"
                          ? "Retry Database Backup"
                          : "Start Database Backup"}
                    </Text>
                  )}
                  </Pressable>
                </Animated.View>
              </View>
              {/* ── Database Backup History ─── */}
              <View
                style={[
                  styles.queryCard,
                  { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 14 },
                ]}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>Backup History</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Refresh database backup history"
                    accessibilityState={{ busy: manualBackupHistoryLoading }}
                    disabled={manualBackupHistoryLoading}
                    onPress={() => requestBackupHistory()}
                    style={[styles.queryExportBtn, { borderColor: colors.border }]}
                  >
                    {manualBackupHistoryLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Text style={[styles.queryExportBtnText, { color: colors.primary }]}>Refresh</Text>
                    )}
                  </Pressable>
                </View>
                <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                  Manual backup attempts recorded by approved administrators. Private storage paths and database settings are never shown.
                </Text>
                {manualBackupHistoryError ? (
                  <View accessibilityRole="alert" style={[styles.doneCard, { backgroundColor: colors.destructive + "11", marginTop: 10 }]}>
                    <Text style={[styles.doneText, { color: colors.destructive }]}>⚠ {manualBackupHistoryError}</Text>
                  </View>
                ) : null}
                {manualBackupHistoryLoading && manualBackupHistory.length === 0 ? (
                  <View style={{ alignItems: "center", paddingVertical: 18 }}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.cardHint, { color: colors.mutedForeground, marginTop: 8 }]}>Loading backup history…</Text>
                  </View>
                ) : manualBackupHistory.length === 0 ? (
                  <Text style={[styles.cardHint, { color: colors.mutedForeground, marginTop: 12 }]}>
                    No manual backups have been recorded yet.
                  </Text>
                ) : (
                  <View style={{ gap: 8, marginTop: 12 }}>
                    {manualBackupHistory.map((entry) => {
                      const completed = entry.outcome === "completed";
                      return (
                        <View
                          key={entry.id}
                          style={{
                            borderWidth: 1,
                            borderColor: colors.border,
                            borderRadius: 10,
                            padding: 10,
                            backgroundColor: colors.background,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                            <Text style={{ color: completed ? colors.success : colors.destructive, fontFamily: "Inter_600SemiBold" }}>
                              {completed ? "Completed" : "Failed"}
                            </Text>
                            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
                              {formatManualBackupDate(entry.createdAt)}
                            </Text>
                          </View>
                          <Text style={[styles.cardHint, { color: colors.foreground, marginTop: 6 }]}>
                            {entry.rowCount === null ? "Row count unavailable" : `${entry.rowCount.toLocaleString()} rows`}
                          </Text>
                          <Text
                            style={[styles.cardHint, { color: colors.mutedForeground, marginTop: 3 }]}
                            numberOfLines={1}
                            accessibilityLabel={`Snapshot ID ${entry.snapshotId}`}
                          >
                            Snapshot {entry.snapshotId}
                          </Text>
                          <Text
                            style={[styles.cardHint, { color: colors.mutedForeground, marginTop: 3 }]}
                            numberOfLines={1}
                            accessibilityLabel={`Started by administrator ${entry.adminClerkUserId}`}
                          >
                            Started by {entry.adminClerkUserId}
                          </Text>
                        </View>
                      );
                    })}
                    {manualBackupHistoryNextCursor !== null ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Load more database backup history"
                        accessibilityState={{ busy: manualBackupHistoryLoadingMore }}
                        disabled={manualBackupHistoryLoadingMore}
                        onPress={() => requestBackupHistory(true)}
                        style={[styles.loadMoreBtn, { borderColor: colors.border }]}
                      >
                        {manualBackupHistoryLoadingMore ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <Text style={[styles.loadMoreText, { color: colors.primary }]}>Load More</Text>
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
              </> : null}
              {enrichmentVisible ? <>
              {/* ── Database Description Expansion ─── */}
              <View style={[styles.queryCard, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 14 }]}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>📝 Database Description Expansion</Text>
                  {descriptionExpansionJobStatus?.running ? (
                    <View style={{ backgroundColor: colors.primary + "18", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 }}>
                      <Text style={{ color: colors.primary, fontSize: 11, fontFamily: "Inter_600SemiBold" }}>
                        {descriptionExpansionJobStatus.status === "stopping" || descriptionExpansionJobStatus.stopRequested
                          ? "Stopping"
                          : "Running"}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                  Processes only inventory rows missing an expanded description. Existing descriptions are never overwritten, and only AI results with 70% confidence or higher are saved. Lower-confidence results are discarded and never enter manual review.
                </Text>
                {descriptionExpansionError ? (
                  <View accessibilityRole="alert" style={[styles.doneCard, { backgroundColor: colors.destructive + "11", marginTop: 10 }]}>
                    <Text style={[styles.doneText, { color: colors.destructive }]}>⚠ {descriptionExpansionError}</Text>
                  </View>
                ) : null}
                {descriptionExpansionJobStatus ? (
                  <>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                      {[
                        ["Total", descriptionExpansionJobStatus.total ?? "—"],
                        ["Processed", descriptionExpansionJobStatus.processed],
                        ["Saved", descriptionExpansionJobStatus.saved],
                        ["Discarded", descriptionExpansionJobStatus.discarded],
                        ["Failed", descriptionExpansionJobStatus.errors],
                        ["Remaining", descriptionExpansionJobStatus.remaining ?? "—"],
                      ].map(([label, value]) => (
                        <View key={String(label)} style={[styles.statChip, { backgroundColor: colors.muted, minWidth: 86, flexGrow: 1 }]}>
                          <Text style={[styles.statValue, { color: colors.foreground }]}>{typeof value === "number" ? value.toLocaleString() : value}</Text>
                          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
                        </View>
                      ))}
                    </View>
                    {descriptionExpansionJobStatus.total != null && descriptionExpansionJobStatus.total > 0 ? (
                      <View style={[styles.progressBar, { backgroundColor: colors.muted, marginTop: 10 }]}>
                        <View
                          style={[
                            styles.progressFill,
                            {
                              backgroundColor: colors.success,
                              width: `${Math.min(100, Math.round((descriptionExpansionJobStatus.processed / descriptionExpansionJobStatus.total) * 100))}%`,
                            },
                          ]}
                        />
                      </View>
                    ) : null}
                    {descriptionExpansionJobStatus.running ? (
                      <View style={[styles.aiWorkingBanner, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "40", marginTop: 10 }]}>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={[styles.aiWorkingText, { color: colors.primary, flex: 1 }]}>
                          {descriptionExpansionJobStatus.status === "stopping" || descriptionExpansionJobStatus.stopRequested
                            ? "Stop requested — finishing the current batch…"
                            : "Expanding missing descriptions…"}
                        </Text>
                        <Pressable
                          onPress={handleStopDescriptionExpansion}
                          disabled={descriptionExpansionStopPending || descriptionExpansionJobStatus.status === "stopping" || descriptionExpansionJobStatus.stopRequested}
                          accessibilityRole="button"
                          accessibilityLabel="Stop database description expansion"
                          style={[styles.stopBtn, { borderColor: descriptionExpansionStopPending ? colors.border : colors.destructive }]}
                        >
                          {descriptionExpansionStopPending ? (
                            <ActivityIndicator size="small" color={colors.destructive} />
                          ) : (
                            <Text style={[styles.stopBtnText, { color: colors.destructive }]}>Stop</Text>
                          )}
                        </Pressable>
                      </View>
                    ) : descriptionExpansionJobStatus.finishedAt ? (
                      <View
                        style={[
                          styles.doneCard,
                          {
                            backgroundColor:
                              descriptionExpansionJobStatus.status === "completed"
                                ? colors.success + "11"
                                : descriptionExpansionJobStatus.status === "cancelled"
                                  ? colors.warning + "11"
                                  : colors.destructive + "11",
                            marginTop: 10,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.doneText,
                            {
                              color:
                                descriptionExpansionJobStatus.status === "completed"
                                  ? colors.success
                                  : descriptionExpansionJobStatus.status === "cancelled"
                                    ? colors.warning
                                    : colors.destructive,
                            },
                          ]}
                        >
                          {descriptionExpansionJobStatus.status === "completed"
                            ? "✓ Completed"
                            : descriptionExpansionJobStatus.status === "cancelled"
                              ? "⏹ Cancelled"
                              : "⚠ Failed"}
                          {` — ${descriptionExpansionJobStatus.processed.toLocaleString()} processed`}
                        </Text>
                        {descriptionExpansionJobStatus.lastError ? (
                          <Text style={[styles.doneText, { color: colors.destructive, marginTop: 4 }]}>
                            {descriptionExpansionJobStatus.lastError}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                ) : null}
                <Pressable
                  onPress={handleStartDescriptionExpansion}
                  disabled={descriptionExpansionPending || descriptionExpansionJobStatus?.running}
                  accessibilityRole="button"
                  accessibilityLabel="Start database description expansion"
                  style={[
                    styles.enrichBtn,
                    {
                      backgroundColor: descriptionExpansionPending || descriptionExpansionJobStatus?.running ? colors.muted : colors.primary,
                      marginTop: 12,
                    },
                  ]}
                >
                  {descriptionExpansionPending ? (
                    <ActivityIndicator color={colors.primaryForeground} />
                  ) : (
                    <Text style={[styles.enrichBtnText, { color: colors.primaryForeground }]}>
                      {descriptionExpansionJobStatus?.running ? "⏳ Expansion Running…" : "🚀 Start Database Expansion"}
                    </Text>
                  )}
                </Pressable>
              </View>
              </> : null}
              {activeSection === "people" && workflowTabs.people === "people" ? <>
              {/* ── User Management ─── */}
              <View style={[styles.queryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>👥 User Management</Text>
                  <Pressable
                    onPress={fetchUsers}
                    disabled={usersLoading}
                    accessibilityRole="button"
                    accessibilityLabel={usersError && usersData.length > 0 ? "Retry loading users" : "Refresh users"}
                    style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
                  >
                    <Text style={{ fontSize: 12, color: colors.primary, fontFamily: "Inter_600SemiBold" }}>
                      {usersLoading ? "Loading…" : usersError && usersData.length > 0 ? "Retry" : "Refresh"}
                    </Text>
                  </Pressable>
                </View>
                <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                  Approve, ban, and manage admin access for users who have signed up via the app.
                </Text>
                <TextInput
                  value={usersFilter}
                  onChangeText={setUsersFilter}
                  placeholder="Filter by email or user ID"
                  placeholderTextColor={colors.mutedForeground}
                  accessibilityLabel="Filter people by email or user ID"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 8,
                    color: colors.foreground,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    marginTop: 10,
                    fontSize: 13,
                  }}
                />
                {usersError && usersData.length > 0 ? (
                  <View
                    accessibilityRole="alert"
                    style={{ backgroundColor: colors.destructive + "15", borderRadius: 8, padding: 12, marginTop: 8 }}
                  >
                    <Text style={{ color: colors.destructive, fontFamily: "Inter_400Regular", fontSize: 13 }}>
                      ⚠ Refresh failed — showing the last known list from{" "}
                      {usersLastUpdatedAt ? new Date(usersLastUpdatedAt).toLocaleTimeString() : "an earlier refresh"}.{" "}
                      {usersError}
                    </Text>
                    <Pressable
                      onPress={fetchUsers}
                      disabled={usersLoading}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading the last known user list"
                      style={{ alignSelf: "flex-start", marginTop: 8, paddingVertical: 4 }}
                    >
                      <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
                        Retry
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
                {usersError && usersData.length === 0 ? (
                  <View
                    accessibilityRole="alert"
                    style={{ backgroundColor: colors.destructive + "15", borderRadius: 8, padding: 12, marginTop: 8 }}
                  >
                    <Text style={{ color: colors.destructive, fontFamily: "Inter_400Regular", fontSize: 13 }}>
                      ⚠ Unable to load users. {usersError}
                    </Text>
                    <Pressable
                      onPress={fetchUsers}
                      disabled={usersLoading}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading users"
                      style={{ alignSelf: "flex-start", marginTop: 8, paddingVertical: 4 }}
                    >
                      <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
                        Retry
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
                {usersLoading && usersData.length === 0 ? (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 24 }} />
                ) : (() => {
                  if (usersData.length === 0) {
                    return (
                      <Text style={{ color: colors.mutedForeground, fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 16, textAlign: "center" }}>
                        {usersLastUpdatedAt ? "No users found." : "No users yet. Tap Refresh to load."}
                      </Text>
                    );
                  }
                  const normalizedFilter = usersFilter.trim().toLowerCase();
                  const visibleUsers = usersData.filter((user) => {
                    if (!normalizedFilter) return true;
                    return [
                      user.email,
                      user.clerkUserId,
                      user.status,
                      user.role ?? "user",
                    ].some((value) => value.toLowerCase().includes(normalizedFilter));
                  });
                  const adminUsers = visibleUsers.filter((u) => u.role === "admin");
                  const regularUsers = visibleUsers.filter((u) => u.role !== "admin" && u.status !== "pending");
                  const requestUsers = visibleUsers.filter((u) => u.status === "pending");
                  if (visibleUsers.length === 0) {
                    return (
                      <Text style={{ color: colors.mutedForeground, fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 16, textAlign: "center" }}>
                        No users match “{usersFilter.trim()}”.
                      </Text>
                    );
                  }

                  const renderUserCard = (user: import("@/utils/adminUserActions").UserRow) => {
                    const isSelf = user.clerkUserId === currentClerkUserId;
                    const statusColor =
                      user.status === "approved" ? "#10b981" :
                      user.status === "banned"   ? colors.destructive :
                      colors.mutedForeground;
                    const isAdminRole = user.role === "admin";
                    const roleColor = isAdminRole ? colors.primary : colors.mutedForeground;
                    const roleLabel = isAdminRole ? "Admin" : "Member";
                    const isPending = userActionPending === user.clerkUserId;
                    return (
                      <View
                        key={user.clerkUserId}
                        style={{
                          marginTop: 8,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: isSelf ? colors.primary + "55" : colors.border,
                          padding: 12,
                          gap: 6,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text
                          accessibilityLabel={`User email ${user.email || "not provided"}`}
                          numberOfLines={1}
                          ellipsizeMode="middle"
                          style={{ fontFamily: "Inter_600SemiBold", fontSize: 14, color: colors.foreground, flex: 1 }}
                        >
                            {user.email || "(no email)"}
                          </Text>
                          {isSelf ? (
                            <View style={{ backgroundColor: colors.primary + "22", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: colors.primary + "44" }}>
                              <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: colors.primary }}>You</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text
                          accessibilityLabel={`User ID ${user.clerkUserId}`}
                          numberOfLines={1}
                          ellipsizeMode="middle"
                          style={{ fontSize: 11, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}
                        >
                          ID: {user.clerkUserId}
                        </Text>
                        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                          <View style={{ backgroundColor: roleColor + "22", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, borderWidth: 1, borderColor: roleColor + "44" }}>
                            <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: roleColor }}>{roleLabel}</Text>
                          </View>
                          <View style={{ backgroundColor: statusColor + "22", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, borderWidth: 1, borderColor: statusColor + "44" }}>
                            <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: statusColor, textTransform: "capitalize" }}>
                              {user.status}
                            </Text>
                          </View>
                        </View>
                        {isSelf ? (
                          <View style={{ backgroundColor: colors.primary + "11", borderRadius: 6, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: colors.primary + "33", marginTop: 4 }}>
                            <Text style={{ fontSize: 12, fontFamily: "Inter_500Medium", color: colors.primary }}>
                              ⚠ Cannot act on your own account.
                            </Text>
                          </View>
                        ) : (
                          <>
                            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                              {user.status !== "approved" ? (
                                <Pressable
                                  onPress={() => handleUserAction(user.clerkUserId, "approve")}
                                  disabled={!!userActionPending}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Approve ${user.email || user.clerkUserId}`}
                                  style={{
                                    flex: 1, borderRadius: 6, paddingVertical: 8, alignItems: "center",
                                    backgroundColor: "#10b98115", borderWidth: 1, borderColor: "#10b98144",
                                    opacity: userActionPending ? 0.6 : 1,
                                  }}
                                >
                                  {isPending ? (
                                    <ActivityIndicator size="small" color="#10b981" />
                                  ) : (
                                    <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: "#10b981" }}>✓ Approve</Text>
                                  )}
                                </Pressable>
                              ) : null}
                              {user.status !== "banned" ? (
                                <Pressable
                                  onPress={() => handleUserAction(user.clerkUserId, "ban")}
                                  disabled={!!userActionPending}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Ban ${user.email || user.clerkUserId}`}
                                  style={{
                                    flex: 1, borderRadius: 6, paddingVertical: 8, alignItems: "center",
                                    backgroundColor: colors.destructive + "15", borderWidth: 1, borderColor: colors.destructive + "44",
                                    opacity: userActionPending ? 0.6 : 1,
                                  }}
                                >
                                  {isPending ? (
                                    <ActivityIndicator size="small" color={colors.destructive} />
                                  ) : (
                                    <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: colors.destructive }}>✕ Ban</Text>
                                  )}
                                </Pressable>
                              ) : null}
                              <Pressable
                                onPress={() => handleDeleteUser(user.clerkUserId, user.email)}
                                disabled={!!userActionPending}
                                accessibilityRole="button"
                                accessibilityLabel={`Delete ${user.email || user.clerkUserId}`}
                                style={{
                                  flex: 1, borderRadius: 6, paddingVertical: 8, alignItems: "center",
                                  backgroundColor: colors.destructive + "15", borderWidth: 1, borderColor: colors.destructive + "44",
                                  opacity: userActionPending ? 0.6 : 1,
                                }}
                              >
                                {isPending ? (
                                  <ActivityIndicator size="small" color={colors.destructive} />
                                ) : (
                                  <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: colors.destructive }}>🗑 Delete</Text>
                                )}
                              </Pressable>
                            </View>
                            <UserAdminButtonRow
                              user={user}
                              userActionPending={userActionPending}
                              onPromote={() => handleUserAction(user.clerkUserId, "promote")}
                              onDemote={() => handleUserAction(user.clerkUserId, "demote")}
                            />
                          </>
                        )}
                      </View>
                    );
                  };

                  const renderSection = (key: string, title: string, items: Array<import("@/utils/adminUserActions").UserRow>) => {
                    if (items.length === 0) return null;
                    const expanded = userSectionsExpanded[key] !== false;
                    return (
                      <View key={key} style={{ marginTop: 12 }}>
                        <Pressable
                          onPress={() =>
                            setUserSectionsExpanded((prev) => ({ ...prev, [key]: !expanded }))
                          }
                          accessibilityRole="button"
                          accessibilityState={{ expanded }}
                          accessibilityLabel={`${title} users, ${expanded ? "expanded" : "collapsed"}`}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingVertical: 8,
                            paddingHorizontal: 4,
                            borderBottomWidth: 1,
                            borderBottomColor: colors.border,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: colors.foreground }}>{title}</Text>
                            <View style={{ backgroundColor: colors.muted, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 }}>
                              <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground }}>{items.length}</Text>
                            </View>
                          </View>
                          <Text style={{ fontSize: 14, color: colors.mutedForeground }}>{expanded ? "▾" : "▸"}</Text>
                        </Pressable>
                        {expanded ? items.map(renderUserCard) : null}
                      </View>
                    );
                  };

                  return (
                    <>
                      {renderSection("admins", "Admins", adminUsers)}
                      {renderSection("users", "Users", regularUsers)}
                      {renderSection("requests", "Requests", requestUsers)}
                    </>
                  );
                })()}
              </View>
              </> : null}
                </View>
              }
              ListEmptyComponent={inventoryVisible && !inventoryQuery.isLoading && !inventoryQuery.isError ? (
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyEmoji}>📦</Text>
                  <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.emptyTitle, { color: colors.foreground }]}>No Inventory</Text>
                  <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>
                    Upload a CSV or Excel file to add inventory items.
                  </Text>
                  <Pressable accessibilityLabel="Go to Import" accessibilityRole="button"
                    onPress={() => selectActiveSection("import")}
                    style={[styles.goUploadBtn, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.goUploadText, { color: colors.primaryForeground }]}>Go to Import</Text>
                  </Pressable>
                </View>
              ) : undefined}
              ListFooterComponent={inventoryVisible ? (
                hasMoreInventory ? (
                  <Pressable
                    accessibilityLabel={`Load next inventory page, page ${inventoryPage + 1}`}
                    accessibilityRole="button"
                    accessibilityState={{ busy: inventoryQuery.isFetching }}
                    disabled={inventoryQuery.isFetching}
                    onPress={() => setInventoryPage(p => p + 1)}
                    style={[styles.loadMoreBtn, { borderColor: colors.border }]}>
                    <Text style={[styles.loadMoreText, { color: colors.primary }]}>
                      {inventoryQuery.isFetching ? "Loading…" : "Load More"}
                    </Text>
                  </Pressable>
                ) : inventory.length > 0 && !isLaterInventoryPageError && !isLaterInventoryPageLoading ? (
                  <Text accessibilityLiveRegion="polite" style={[styles.inventoryPageStatus, { color: colors.mutedForeground }]}>
                    All inventory items loaded.
                  </Text>
                ) : undefined
              ) : undefined}
            />
          )}
        </>
      )}

      <ConfirmDialog
        visible={isAdmin && operationsVisible && manualBackupConfirmVisible}
        title="Start Database Backup?"
        message="This creates a full inventory snapshot in private backup storage. The server will continue the backup if you leave or close the app."
        confirmLabel="Start Backup"
        onConfirm={acceptManualBackup}
        onCancel={dismissManualBackupConfirm}
      />
      <ReferenceModal />

      <BinEditor
        item={binEditorItem}
        onClose={() => setBinEditorItem(null)}
        // BinEditor already invalidates the listInventory query by URL prefix,
        // so we don't need to do anything else to refresh the visible rows.
      />

      <ShelfCatalogEntry
        visible={shelfEntryOpen}
        adminToken={adminToken}
        onClose={() => { setShelfEntryOpen(false); inventoryQuery.refetch(); }}
      />

      <ErrorBoundary>
        <BulkShelfAssign
          visible={bulkShelfOpen}
          onClose={() => setBulkShelfOpen(false)}
        />
      </ErrorBoundary>

      {isAdmin && adminToken ? (
        <MeasurePartScreen
          visible={measureVisible}
          onClose={() => setMeasureVisible(false)}
          onConfirm={(dims: PartDimensions) => {
            setMeasureVisible(false);
            setMeasuredDims(dims);
          }}
          adminToken={adminToken}
        />
      ) : null}
    </SafeAreaView>
  );
}

const hubStyles = StyleSheet.create({
  healthStrip: { flexDirection: "row", borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 16, justifyContent: "space-around" },
  healthItem: { alignItems: "center", gap: 4 },
  statusDot: { width: 12, height: 12, borderRadius: 6 },
  healthLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },
  healthValue: { fontSize: 18, fontFamily: "Inter_700Bold" },
  cardGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  sectionCard: { width: "47%", borderRadius: 14, borderWidth: 1, padding: 16, gap: 4 },
  sectionCardIcon: { fontSize: 28 },
  sectionCardTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold", marginTop: 4 },
  sectionCardSub: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 16 },
  statBadge: { alignSelf: "flex-start", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, marginTop: 6 },
  statBadgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  navRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navRowText: { fontSize: 14, fontFamily: "Inter_500Medium" },
});

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  adminScroll: { flex: 1, minHeight: 0 },
  header: { paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerRowStacked: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  headerTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  headerSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  lockBtn: { ...secondaryBtnBase, paddingHorizontal: 12, paddingVertical: 7 },
  lockBtnText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, maxWidth: "58%" },
  headerActionsStacked: { width: "100%", maxWidth: "100%", justifyContent: "flex-end" },
  headerStatusColumn: { alignItems: "flex-end", gap: 4 },
  // Bound max-content width on web so the existing provider row can wrap.
  headerStatusColumnWeb: { flexShrink: 1, minWidth: 0, maxWidth: "100%" },
  headerProvidersWeb: { alignSelf: "stretch", minWidth: 0, maxWidth: "100%" },
  apiStatusPill: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5 },
  apiStatusPillText: { fontSize: 12, fontFamily: "Inter_600SemiBold", color: "#ffffff" },
  restartApiButton: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  restartApiButtonText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  apiHealthCard: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 10, padding: 12, marginHorizontal: 16, marginTop: 12 },
  apiHealthCopy: { flex: 1, gap: 2, minWidth: 0 },
  apiHealthTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  apiHealthDescription: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  apiHealthMeta: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2 },
  apiHealthActions: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" },
  apiHealthAction: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 6 },
  apiHealthActionText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  apiHealthDismiss: { paddingHorizontal: 4, paddingVertical: 6 },
  apiHealthDismissText: { fontSize: 11, fontFamily: "Inter_500Medium" },
  botStatusRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, justifyContent: "flex-end" },
  botStatusChip: { flexDirection: "row", alignItems: "center", borderRadius: 10, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, gap: 3 },
  botStatusDot: { fontSize: 8 },
  botStatusText: { fontSize: 10, fontFamily: "Inter_500Medium", maxWidth: 100 },
  botStatusBadge: { width: 12, height: 12, borderRadius: 6 },
  botStatusBadgeActive: { width: 14, height: 14, borderRadius: 7, opacity: 0.85 },
  botStatusPopover: { marginTop: 4, padding: 8, borderRadius: 8, borderWidth: 1, alignSelf: "flex-end", maxWidth: 180, gap: 2 },
  botStatusPopoverName: { fontSize: 11, fontFamily: "Inter_500Medium", flexShrink: 1 },
  botStatusPopoverStatus: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  tabBar: { flexDirection: "row", borderBottomWidth: 1 },
  tabItem: { flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2 },
  tabLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  uploadCard: { borderRadius: 12, padding: 16, borderWidth: 1, marginBottom: 14, gap: 10 },
  cardTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  cardHint: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  pickBtn: { borderWidth: 2, borderRadius: 8, paddingVertical: 13, alignItems: "center" },
  pickBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  fileChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, alignSelf: "flex-start" },
  fileChipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  previewCard: { borderRadius: 12, padding: 14, borderWidth: 1, marginBottom: 14 },
  previewHeaderRow: { flexDirection: "row", paddingHorizontal: 6, paddingVertical: 6, borderRadius: 4, marginBottom: 2, marginTop: 8 },
  previewHeaderCell: { fontSize: 10, fontFamily: "Inter_600SemiBold", letterSpacing: 0.5 },
  previewRow: { flexDirection: "row", paddingHorizontal: 6, paddingVertical: 7, borderBottomWidth: 1, alignItems: "center" },
  previewCell: { fontSize: 12, fontFamily: "Inter_400Regular", paddingRight: 4 },
  moreRows: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 8 },
  skipToggle: { width: 34, height: 28, borderRadius: 6, borderWidth: 1, alignItems: "center", justifyContent: "center", marginLeft: 5 },
  diffCard: { flexDirection: "row", alignItems: "center", padding: 10, borderRadius: 8, marginTop: 10 },
  diffText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  diffSummaryRow: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
  diffChip: { flex: 1, minWidth: 90, alignItems: "center", paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, gap: 2 },
  diffChipCount: { fontSize: 20, fontFamily: "Inter_700Bold" },
  diffChipLabel: { fontSize: 11, fontFamily: "Inter_500Medium", textAlign: "center" },
  replaceWarning: { marginTop: 12, padding: 14, borderRadius: 10, borderWidth: 1, gap: 8 },
  replaceWarningTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  replaceWarningHint: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  reviewToggleBtn: { borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, alignItems: "center" },
  reviewToggleBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  replaceList: { borderWidth: 1, borderRadius: 8, maxHeight: 280 },
  replaceListRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, gap: 10 },
  replaceListCatalog: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  replaceListVendor: { fontSize: 11, fontFamily: "Inter_500Medium", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 1 },
  replaceListBins: { fontSize: 11, fontFamily: "SpaceMono_400Regular", marginTop: 2 },
  skipAllBtn: { borderWidth: 1, borderRadius: 8, paddingVertical: 9, alignItems: "center" },
  skipAllBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  confirmRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 4 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  confirmLabel: { fontSize: 13, fontFamily: "Inter_500Medium", flex: 1, lineHeight: 18 },
  uploadBtn: { marginTop: 12, borderRadius: 8, paddingVertical: 13, alignItems: "center" },
  uploadBtnText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  enrichCard: { borderRadius: 12, padding: 16, borderWidth: 1, gap: 12, marginBottom: 14 },
  draftBanner: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, marginTop: 10 },
  draftBannerTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  draftBannerSub: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2, opacity: 0.85 },
  draftClearBtn: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  draftClearBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  aiWorkingBanner: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 10, borderWidth: 1 },
  aiWorkingText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  aiWorkingSubtext: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2, opacity: 0.8 },
  progressContainer: { gap: 8 },
  bulkStatusRow: { flexDirection: "row", alignItems: "center" },
  stopBtn: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5, marginLeft: 8 },
  stopBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  progressBar: { height: 8, borderRadius: 4, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  progressText: { fontSize: 13, fontFamily: "Inter_500Medium", textAlign: "center" },
  doneCard: { padding: 12, borderRadius: 8 },
  doneText: { fontSize: 14, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  enrichStats: { flexDirection: "row", gap: 10 },
  statChip: { flex: 1, alignItems: "center", padding: 12, borderRadius: 8 },
  statValue: { fontSize: 22, fontFamily: "Inter_700Bold" },
  statLabel: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  enrichBtn: { borderRadius: 8, paddingVertical: 13, alignItems: "center" },
  enrichBtnText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  loadingContainer: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loadingText: { fontSize: 14, fontFamily: "Inter_400Regular" },
  emptyContainer: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyEmoji: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 20, fontFamily: "Inter_700Bold", marginBottom: 8 },
  emptyHint: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20, marginBottom: 20 },
  goUploadBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  goUploadText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  inventoryHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  inventoryCount: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  inventoryHeaderActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  inventoryErrorBox: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 6, marginBottom: 10 },
  inventoryErrorTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  inventoryErrorText: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  retryInventoryBtn: { alignSelf: "flex-start", borderWidth: 1, borderRadius: 7, paddingHorizontal: 12, paddingVertical: 7, marginTop: 2 },
  retryInventoryText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  inventoryPageStatus: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 8, textAlign: "center" },
  exportCsvBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, minWidth: 36, alignItems: "center", justifyContent: "center" },
  exportCsvText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  exportErrorBanner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, marginBottom: 10 },
  exportErrorText: { fontSize: 12, fontFamily: "Inter_500Medium", flex: 1, lineHeight: 17 },
  enrichSmallBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  enrichSmallText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  loadMoreBtn: { ...secondaryBtnBase, padding: 12, alignItems: "center", marginTop: 8 },
  loadMoreText: { fontSize: 14, fontFamily: "Inter_500Medium" },
  pasteDivider: { alignItems: "center", position: "relative", height: 22, justifyContent: "center", marginTop: 4 },
  pasteDividerLine: { position: "absolute", left: 0, right: 0, height: 1 },
  pasteDividerLabel: { paddingHorizontal: 10, fontSize: 12, fontFamily: "Inter_400Regular" },
  pasteLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  pasteInputWrapper: { position: "relative" },
  pasteInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 12, fontFamily: "SpaceMono_400Regular", height: 148, lineHeight: 18 },
  pasteClearBtn: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  pasteClearBtnText: { fontSize: 11, fontFamily: "Inter_600SemiBold", lineHeight: 14 },
  inlineBanner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1 },
  errorBanner: {},
  successBanner: {},
  inlineBannerText: { fontSize: 13, fontFamily: "Inter_500Medium", flex: 1, lineHeight: 18 },
  bannerClose: { paddingLeft: 10 },
  queryCard: { borderRadius: 12, padding: 16, borderWidth: 1, gap: 12 },
  queryHelpToggle: { borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, alignItems: "center" },
  queryHelpToggleText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  queryHelpPanel: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 6 },
  queryHelpHeading: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.4, textTransform: "uppercase", marginBottom: 2 },
  queryHelpTableRow: { gap: 1, marginBottom: 6 },
  queryHelpTableName: { fontSize: 12, fontFamily: "SpaceMono_400Regular" },
  queryHelpTableCols: { fontSize: 11, fontFamily: "Inter_400Regular", lineHeight: 16 },
  queryHelpGroupLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.3, textTransform: "uppercase", marginTop: 6, marginBottom: 3 },
  queryHelpExample: { borderWidth: 1, borderRadius: 6, padding: 10, marginBottom: 4 },
  queryHelpExampleLabel: { fontSize: 13, fontFamily: "Inter_500Medium", marginBottom: 3 },
  queryHelpExampleSql: { fontSize: 11, fontFamily: "SpaceMono_400Regular", lineHeight: 16 },
  queryInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, fontFamily: "SpaceMono_400Regular", height: 160, lineHeight: 20 },
  queryRunBtn: { borderRadius: 8, paddingVertical: 13, alignItems: "center" },
  queryRunBtnText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  queryErrorBox: { borderWidth: 1, borderRadius: 8, padding: 12 },
  queryErrorText: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  queryWriteWarning: { borderWidth: 1, borderRadius: 8, padding: 12, marginBottom: 8 },
  queryWriteWarningText: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  queryEmptyBox: { borderRadius: 8, padding: 14, alignItems: "center" },
  queryEmptyText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  queryResultsWrapper: { gap: 8 },
  queryRowCount: { fontSize: 12, fontFamily: "Inter_500Medium" },
  queryLimitNote: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  queryHeaderRow: { flexDirection: "row", paddingHorizontal: 8, paddingVertical: 8, borderRadius: 4 },
  queryHeaderCell: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.3, paddingRight: 12 },
  queryDataRow: { flexDirection: "row", paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1 },
  queryDataCell: { fontSize: 12, fontFamily: "Inter_400Regular", paddingRight: 12 },
  queryExportRow: { flexDirection: "row", gap: 8, paddingTop: 4 },
  queryExportBtn: { flex: 1, borderWidth: 1, borderRadius: 8, paddingVertical: 10, alignItems: "center", justifyContent: "center", minHeight: 40 },
  queryExportBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  aiStatusHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  aiStatusActions: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  srOnly: { position: "absolute", width: 1, height: 1, opacity: 0 },
  aiProbeBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, minWidth: 44, alignItems: "center" },
  aiProbeBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  aiStatusError: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  aiStatusBotList: { gap: 0 },
  aiStatusBotRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  aiStatusBotName: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium", marginRight: 10 },
  aiStatusBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  aiStatusBadgeDot: { fontSize: 8 },
  aiStatusBadgeText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  aiStatusMeta: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  aiStatusSectionTitle: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 6 },
  aiProviderControl: { borderWidth: 1, borderRadius: 8, padding: 12, marginTop: 10, gap: 6 },
  aiProviderButtons: { flexDirection: "row", gap: 8, marginTop: 2 },
  aiProviderButton: { flex: 1, borderWidth: 1, borderRadius: 7, paddingVertical: 8, alignItems: "center" },
  aiProviderButtonText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  aiProviderSuccess: { fontSize: 12, fontFamily: "Inter_500Medium", lineHeight: 17 },
  aiProviderWarning: { borderWidth: 1, borderRadius: 7, padding: 9, gap: 8, marginTop: 2 },
  aiProviderWarningText: { fontSize: 12, fontFamily: "Inter_500Medium", lineHeight: 17 },
  aiProviderRetry: { alignSelf: "flex-start", borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
  aiProviderRetryText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  aiRouteRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9, marginTop: 5, gap: 5 },
  aiRouteHeading: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
  aiRouteFeature: { fontSize: 13, fontFamily: "Inter_700Bold", textTransform: "capitalize" },
  aiFallbackRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 26 },
  aiFallbackText: { flex: 1, fontSize: 12, fontFamily: "Inter_500Medium" },
  aiFallbackActions: { flexDirection: "row", gap: 10 },
  aiRouteAction: { fontSize: 17, fontFamily: "Inter_700Bold", minWidth: 16, textAlign: "center" },
  aiAddFallback: { fontSize: 12, fontFamily: "Inter_600SemiBold", paddingVertical: 3 },
  aiRouteFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  shelfEntryBanner: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    margin: 16,
    marginBottom: 0,
    gap: 10,
  },
  shelfEntryTitle: { fontSize: 15, fontFamily: "Inter_700Bold", marginBottom: 2 },
  shelfEntryHint: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
});

function formatQueryValue(value: unknown): { display: string; full: string } {
  if (value === null || value === undefined) return { display: "—", full: "No value" };
  if (typeof value === "string") {
    return {
      display: value.length > 500 ? `${value.slice(0, 499)}…` : value,
      full: value,
    };
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    const full = String(value);
    return { display: full, full };
  }

  let full: string;
  try {
    full = JSON.stringify(value) ?? String(value);
  } catch {
    full = String(value);
  }
  return {
    display: full.length > 500 ? `${full.slice(0, 499)}…` : full,
    full,
  };
}

function formatManualBackupDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "at an unknown time";
  const localDate = date.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const localTime = date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${localDate} at ${localTime}`;
}

const FLOOR_PLAN_MAX_BYTES = 10 * 1024 * 1024;

const QUERY_DISPLAY_ROW_LIMIT = 100;
