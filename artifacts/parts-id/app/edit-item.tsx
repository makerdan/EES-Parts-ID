import { Feather } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import type { InventoryItem, InventoryListResponse, SearchInventoryResponse } from "@workspace/api-client-react";
import {
  getListInventoryQueryKey,
  updateItemBarcodes,
  updateItemBins,
  updateItemKeywords,
  useUpdateItemBarcodes,
  useUpdateItemBins,
  useUpdateItemKeywords,
} from "@workspace/api-client-react";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as FileSystem from "expo-file-system/legacy";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { KeyboardDoneInput } from "@/components/KeyboardDoneInput";
import type { PartDimensions } from "@/components/MeasurePartScreen";
import { MeasurePartScreen } from "@/components/MeasurePartScreen";
import { PartPhotoPicker } from "@/components/PartPhotoPicker";
import { useApp } from "@/contexts/AppContext";
import { useColors } from "@/hooks/useColors";
import { shouldRedirectNonAdmin } from "@/utils/adminGuard";
import { API_BASE } from "@/utils/apiBase";
import {
  DIMENSION_INPUT_ERROR,
  dimensionInputsChanged,
  parseDimensionText,
  validateDimensionInputs,
} from "@/utils/dimensionValidation";
import {
  evictDeletedItemFromAllCaches,
  invalidateAllCachesAfterSave,
  invalidateListCache,
  INVENTORY_REFRESH_WARNING,
} from "@/utils/editItemCache";
import {
  applySuccessfulInventoryFields,
  inventorySaveErrorMessage,
  type InventorySaveOp,
  isAbortError,
  resolveInventorySaveResults,
  runInventoryWrite,
} from "@/utils/inventoryWrite";
import { formatOpOq } from "@/utils/opOqFormatting";
import {
  coordinateSharedPartSave,
  type SharedPartSaveCacheContext,
} from "@/utils/sharedPartSaveCoordinator";
import { useTrackScreen } from "@/utils/useTrackScreen";

function fmtDim(v: number | null | undefined): string {
  if (v == null) return "";
  return String(v);
}

function parseDimField(s: string): number | null {
  const result = parseDimensionText(s);
  return result.valid ? result.value : null;
}

export default function EditItemScreen() {
  "use no memo";
  useTrackScreen("Edit Item");
  const colors = useColors();
  const router = useRouter();
  const { adminToken, isAdmin, isLoading } = useApp();
  const { item: itemParam, section: sectionParam } = useLocalSearchParams<{ item: string; section?: string }>();
  const queryClient = useQueryClient();
  const writeControllersRef = useRef(new Set<AbortController>());
  const mountedRef = useRef(true);
  const saveInFlightRef = useRef(false);
  const saveDraftLockedRef = useRef(false);
  const [saveDraftLocked, setSaveDraftLocked] = useState(false);
  const updateSaveDraftLock = (locked: boolean) => {
    saveDraftLockedRef.current = locked;
    setSaveDraftLocked(locked);
  };
  const sizeSaveInFlightRef = useRef(false);
  const expandedDescSaveInFlightRef = useRef(false);
  const fetchWrite = useCallback(
    (url: string, init: RequestInit) =>
      runInventoryWrite(writeControllersRef.current, signal => fetch(url, { ...init, signal })),
    [],
  );
  const updateBinsMutation = useUpdateItemBins({
    mutation: {
      mutationFn: ({ id, data }) =>
        runInventoryWrite(writeControllersRef.current, signal => updateItemBins(id, data, { signal })),
    },
  });
  const updateBarcodesMutation = useUpdateItemBarcodes({
    mutation: {
      mutationFn: ({ id, data }) =>
        runInventoryWrite(writeControllersRef.current, signal => updateItemBarcodes(id, data, { signal })),
    },
  });
  const updateKeywordsMutation = useUpdateItemKeywords({
    mutation: {
      mutationFn: ({ id, data }) =>
        runInventoryWrite(writeControllersRef.current, signal => updateItemKeywords(id, data, { signal })),
    },
  });
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const sectionYRef = useRef<Record<string, number>>({});
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const controllers = writeControllersRef.current;
    return () => {
      mountedRef.current = false;
      // Save Details owns a coordinated batch whose settlement reconciles the
      // shared caches. Let that batch finish if navigation recreates the editor;
      // cancelling it here would make a server-committed write look uncertain
      // to Search. Other editor writes remain scoped to this screen.
      if (!saveInFlightRef.current) {
        for (const controller of controllers) controller.abort();
        controllers.clear();
      }
      sizeSaveInFlightRef.current = false;
      expandedDescSaveInFlightRef.current = false;
      if (navTimerRef.current !== null) clearTimeout(navTimerRef.current);
    };
  }, []);

  // Track the current edits for both explicit buttons and native removal.
  const hasChangesRef = useRef(false);
  // Set to true for exits that have already been confirmed or completed by the
  // screen so the navigation listener cannot intercept them a second time.
  const discardConfirmedRef = useRef(false);
  const pendingExitRef = useRef<(() => void) | null>(null);
  const [discardDialogVisible, setDiscardDialogVisible] = useState(false);
  const [exitConfirmed, setExitConfirmed] = useState(false);
  const disablePreventionRef = useRef<(() => void) | null>(null);
  const confirmExit = useCallback(() => {
    discardConfirmedRef.current = true;
    setExitConfirmed(true);
    disablePreventionRef.current?.();
  }, []);
  const routerRef = useRef(router);
  React.useLayoutEffect(() => { routerRef.current = router; }, [router]);

  const requestExit = useCallback((exit: () => void = () => routerRef.current.back()) => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    if (discardConfirmedRef.current || !hasChangesRef.current) {
      exit();
      return;
    }
    pendingExitRef.current = exit;
    setDiscardDialogVisible(true);
  }, []);
  const handleExitPress = useCallback(() => {
    if (saveDraftLockedRef.current) return;
    requestExit();
  }, [requestExit]);

  const keepEditing = useCallback(() => {
    pendingExitRef.current = null;
    setDiscardDialogVisible(false);
  }, []);

  const discardChanges = useCallback(() => {
    const exit = pendingExitRef.current;
    pendingExitRef.current = null;
    setDiscardDialogVisible(false);
    if (!exit) return;
    confirmExit();
    exit();
  }, [confirmExit]);


  const item: InventoryItem | null = (() => {
    try { return itemParam ? (JSON.parse(itemParam) as InventoryItem) : null; }
    catch { return null; }
  })();

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  // Admin guard — redirect non-admins after storage has finished loading.
  // Suppressed during an active or recently-failed save so the user can read
  // the error banner and decide to cancel before being kicked to tabs.
  useEffect(() => {
    if (saveStatus === "saving" || saveStatus === "error") return;
    if (shouldRedirectNonAdmin(isLoading, isAdmin)) {
      discardConfirmedRef.current = true;
      disablePreventionRef.current?.();
      router.replace("/(tabs)");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isAdmin, saveStatus]);

  const [description, setDescription] = useState(item?.description ?? "");
  // The screen renders once before the serialized route item is available.
  // This loading-only zero is not a compatibility fallback for an incomplete
  // InventoryItem response; loaded responses always provide both fields.
  const [op, setOp] = useState(String(item?.orderPurchase ?? 0));
  const [oq, setOq] = useState(String(item?.orderQuantity ?? 0));
  const [focusedOpoqField, setFocusedOpoqField] = useState<"OP" | "OQ" | null>(null);
  const liveTotalOpOq = (() => {
    const parsedOp = Number(op.trim() || "0");
    const parsedOq = Number(oq.trim() || "0");
    return [parsedOp, parsedOq].every((value) => Number.isSafeInteger(value) && value >= 0)
      ? parsedOp + parsedOq
      : 0;
  })();
  const [size, setSize] = useState(item?.size ?? "");
  const [savedSize, setSavedSize] = useState((item?.size ?? "").trim());
  const [sizeSaving, setSizeSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [expandedDescription, setExpandedDescription] = useState(item?.expandedDescription ?? "");
  const [savedExpandedDesc, setSavedExpandedDesc] = useState<string>(item?.expandedDescription ?? "");
  const [expandedDescSaving, setExpandedDescSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [expandedDescError, setExpandedDescError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [bins, setBins] = useState<Array<string>>(item?.binLocations ?? []);
  const [newBin, setNewBin] = useState("");
  const [barcodes, setBarcodes] = useState<Array<string>>(item?.barcodes ?? []);
  const [newBarcode, setNewBarcode] = useState("");
  const [keywords, setKeywords] = useState<Array<string>>(item?.aiKeywords ?? []);
  const [newKeyword, setNewKeyword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteErrorMsg, setDeleteErrorMsg] = useState<string | null>(null);
  const [fieldSaveErrors, setFieldSaveErrors] = useState<{
    description?: string;
    bins?: string;
    barcodes?: string;
    keywords?: string;
    dimensions?: string;
    opoq?: string;
    photo?: string;
    photo2?: string;
    photo3?: string;
    photo4?: string;
    photo5?: string;
  }>({});
  const [committedFields, setCommittedFields] = useState<Set<string>>(new Set());
  const [scannerOpen, setScannerOpen] = useState(false);
  const [measureOpen, setMeasureOpen] = useState(false);
  // Scroll to a specific section when navigated here with a section param
  useEffect(() => {
    if (!sectionParam) return;
    const timer = setTimeout(() => {
      const y = sectionYRef.current[sectionParam];
      if (y != null) scrollViewRef.current?.scrollTo({ y, animated: true });
    }, 350);
    return () => clearTimeout(timer);
  }, [sectionParam]);

  // Dimensions state
  const existingDims = item?.dimensions;
  const [dimLength, setDimLength] = useState(fmtDim(existingDims?.length));
  const [dimWidth, setDimWidth] = useState(fmtDim(existingDims?.width));
  const [dimHeight, setDimHeight] = useState(fmtDim(existingDims?.height));
  const [dimDiameter, setDimDiameter] = useState(fmtDim(existingDims?.diameter));
  const dimensionValidation = validateDimensionInputs({
    length: dimLength,
    width: dimWidth,
    height: dimHeight,
    diameter: dimDiameter,
  });

  const [photoUri1, setPhotoUri1] = useState<string | null>(item?.imageUrl ?? null);
  const [photoUri2, setPhotoUri2] = useState<string | null>(item?.imageUrl2 ?? null);
  const [photoUri3, setPhotoUri3] = useState<string | null>(item?.imageUrl3 ?? null);
  const [photoUri4, setPhotoUri4] = useState<string | null>(item?.imageUrl4 ?? null);
  const [photoUri5, setPhotoUri5] = useState<string | null>(item?.imageUrl5 ?? null);

  const [permission, requestPermission] = useCameraPermissions();
  const scannerLockRef = useRef(false);
  const itemRef = useRef(item);
  const [baselineItem, setBaselineItem] = useState(item);

  const openScanner = useCallback(async () => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) return;
    }
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    scannerLockRef.current = false;
    setScannerOpen(true);
  }, [permission, requestPermission, setScannerOpen]);

  const handleBarcodeScanned = useCallback(({ data }: { data: string }) => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    if (scannerLockRef.current) return;
    scannerLockRef.current = true;
    setScannerOpen(false);
    const trimmed = data.trim();
    if (trimmed && !barcodes.includes(trimmed)) {
      setBarcodes(prev => [...prev, trimmed]);
      setSaveStatus("idle");
    }
  }, [barcodes, setScannerOpen, setBarcodes, setSaveStatus]);

  const handleMeasureConfirm = useCallback((dims: PartDimensions) => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    setMeasureOpen(false);
    setDimLength(fmtDim(dims.length));
    setDimWidth(fmtDim(dims.width));
    setDimHeight(fmtDim(dims.height));
    setDimDiameter(fmtDim(dims.diameter));
    setSaveStatus("idle");
  }, [setMeasureOpen, setDimLength, setDimWidth, setDimHeight, setSaveStatus]);

  const addBin = () => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    const t = newBin.trim();
    if (!t) { setNewBin(""); return; }
    if (bins.some(b => b.toLowerCase() === t.toLowerCase())) { setNewBin(""); return; }
    setBins([...bins, t]);
    setNewBin("");
    setSaveStatus("idle");
  };

  const addBarcode = () => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    const t = newBarcode.trim();
    if (!t || barcodes.includes(t)) { setNewBarcode(""); return; }
    setBarcodes([...barcodes, t]);
    setNewBarcode("");
    setSaveStatus("idle");
  };

  const addKeyword = () => {
    if (saveDraftLockedRef.current || saveInFlightRef.current) return;
    const t = newKeyword.trim().toLowerCase();
    if (!t || keywords.includes(t)) { setNewKeyword(""); return; }
    setKeywords([...keywords, t]);
    setNewKeyword("");
    setSaveStatus("idle");
  };

  const handleSaveSize = async () => {
    const current = itemRef.current;
    if (!current || !adminToken || saveInFlightRef.current || saveDraftLockedRef.current) return;
    if (sizeSaveInFlightRef.current) return;
    if (size.length > 100) {
      setSizeError("Size must be 100 characters or fewer.");
      return;
    }
    const submittedSize = size.trim() || null;
    sizeSaveInFlightRef.current = true;
    setSizeSaving("saving");
    setSizeError(null);
    setRefreshWarning(null);
    try {
      const res = await fetchWrite(`${API_BASE}/inventory/${current.id}/size`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ size: submittedSize }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const listKeyPrefixSize = getListInventoryQueryKey()[0];
      const newSizeVal = submittedSize;
      const patchSize = (i: InventoryItem): InventoryItem =>
        i.id === current.id ? { ...i, ...(({ size: newSizeVal } as unknown) as Partial<InventoryItem>) } : i;
      queryClient.setQueriesData<InventoryListResponse>(
        { predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === listKeyPrefixSize },
        (old) => old ? { ...old, items: old.items.map(patchSize) } : old,
      );
      queryClient.setQueriesData<SearchInventoryResponse>(
        { predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "searchInventory" },
        (old) => {
          if (!old) return old;
          const patchResult = (r: SearchInventoryResponse["results"][number]) =>
            r.item.id === current.id ? { ...r, item: patchSize(r.item) } : r;
          return {
            ...old,
            results: old.results.map(patchResult),
            // exactOptionalPropertyTypes: only include the optional key when present
            ...(old.sizeUnknownResults !== undefined ? { sizeUnknownResults: old.sizeUnknownResults.map(patchResult) } : {}),
          };
        },
      );
      const updatedItem = { ...(itemRef.current ?? current), size: newSizeVal };
      itemRef.current = updatedItem;
      setBaselineItem(updatedItem);
      setSavedSize(newSizeVal ?? "");
      const cacheResult = await invalidateAllCachesAfterSave({
        queryClient,
        asyncStorage: AsyncStorage,
        itemId: current.id,
        updatedItem,
      });
      if (cacheResult && !cacheResult.ok) setRefreshWarning(INVENTORY_REFRESH_WARNING);
      setSizeSaving("saved");
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) return;
      setSizeError(inventorySaveErrorMessage(err, "Could not save size. Check connection and retry."));
      setSizeSaving("error");
    } finally {
      sizeSaveInFlightRef.current = false;
    }
  };

  const handleSaveExpandedDesc = async () => {
    const current = itemRef.current;
    if (!current || !adminToken || saveInFlightRef.current || saveDraftLockedRef.current) return;
    if (expandedDescSaveInFlightRef.current) return;
    const submittedText = expandedDescription.trim() || null;
    expandedDescSaveInFlightRef.current = true;
    setExpandedDescSaving("saving");
    setExpandedDescError(null);
    setRefreshWarning(null);
    try {
      const res = await fetchWrite(`${API_BASE}/inventory/${current.id}/expanded-description`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ expandedDescription: submittedText }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const savedText = submittedText;
      const updatedItem = { ...(itemRef.current ?? current), expandedDescription: savedText };
      itemRef.current = updatedItem;
      setBaselineItem(updatedItem);
      setSavedExpandedDesc(savedText ?? "");
      const cacheResult = await invalidateAllCachesAfterSave({
        queryClient,
        asyncStorage: AsyncStorage,
        itemId: current.id,
        updatedItem,
      });
      if (cacheResult && !cacheResult.ok) setRefreshWarning(INVENTORY_REFRESH_WARNING);
      setExpandedDescSaving("saved");
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) return;
      setExpandedDescError(inventorySaveErrorMessage(err, "Could not save expanded description. Check connection and retry."));
      setExpandedDescSaving("error");
    } finally {
      expandedDescSaveInFlightRef.current = false;
    }
  };

  const handleClearExpandedDesc = async () => {
    const current = itemRef.current;
    if (!current || !adminToken || saveInFlightRef.current || saveDraftLockedRef.current) return;
    if (expandedDescSaveInFlightRef.current) return;
    expandedDescSaveInFlightRef.current = true;
    setExpandedDescription("");
    setExpandedDescSaving("saving");
    setExpandedDescError(null);
    setRefreshWarning(null);
    try {
      const res = await fetchWrite(`${API_BASE}/inventory/${current.id}/expanded-description`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ expandedDescription: null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const updatedItem = { ...(itemRef.current ?? current), expandedDescription: null };
      itemRef.current = updatedItem;
      setBaselineItem(updatedItem);
      setSavedExpandedDesc("");
      const cacheResult = await invalidateAllCachesAfterSave({
        queryClient,
        asyncStorage: AsyncStorage,
        itemId: current.id,
        updatedItem,
      });
      if (cacheResult && !cacheResult.ok) setRefreshWarning(INVENTORY_REFRESH_WARNING);
      setExpandedDescSaving("saved");
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) return;
      setExpandedDescError(inventorySaveErrorMessage(err, "Could not clear expanded description. Check connection and retry."));
      setExpandedDescSaving("error");
    } finally {
      expandedDescSaveInFlightRef.current = false;
    }
  };

  const handleDeleteItem = useCallback(() => {
    if (saveInFlightRef.current || saveDraftLockedRef.current) return;
    const current = itemRef.current;
    setDeleteErrorMsg(null);
    if (!current || !adminToken) {
      setDeleteErrorMsg("Admin session expired. Re-unlock and try again.");
      return;
    }
    Alert.alert(
      "Delete Part",
      `Permanently delete "${current.catalog}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            if (saveInFlightRef.current || saveDraftLockedRef.current) return;
            setDeleting(true);
            try {
              const res = await fetchWrite(`${API_BASE}/inventory/${current.id}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${adminToken}` },
              });
              if (!res.ok) {
                const data = await res.json().catch(() => ({})) as { error?: string };
                setDeleteErrorMsg(data.error ?? `Could not delete part (HTTP ${res.status}).`);
                setDeleting(false);
                return;
              }
              // Synchronously remove the item from all in-memory caches so
              // BrowseByAisle / aisle-shelf views don't show it on the next
              // render, then trigger a background refetch to confirm removal.
              await evictDeletedItemFromAllCaches({
                queryClient,
                asyncStorage: AsyncStorage,
                itemId: current.id,
              });
              confirmExit();
              router.back();
            } catch {
              setDeleteErrorMsg("Could not delete the part. Check your connection and try again.");
              setDeleting(false);
            }
          },
        },
      ],
    );
  }, [adminToken, queryClient, router, fetchWrite, confirmExit, setDeleteErrorMsg, setDeleting]);

  const _saveInventoryLegacy = async () => {
    if (!dimensionValidation.valid) {
      setSaveStatus("error");
      return;
    }
    const current = itemRef.current;
    if (!current || !adminToken) {
      setErrorMsg("Admin session expired. Tap Cancel, re-unlock as admin, then try again.");
      setSaveStatus("error");
      return;
    }
    const originalDescription = current.description ?? "";
    setSaveStatus("saving");
    setErrorMsg(null);
    setFieldSaveErrors({});
    setRefreshWarning(null);

    const listKeyPrefix = getListInventoryQueryKey()[0];
    const inventorySnapshot = queryClient.getQueriesData<InventoryListResponse>(
      { predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === listKeyPrefix },
    );
    const searchSnapshot = queryClient.getQueriesData<SearchInventoryResponse>(
      { predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "searchInventory" },
    );

    // Auto-add any pending barcode text before saving
    const pendingBarcode = newBarcode.trim();
    const finalBarcodes =
      pendingBarcode && !barcodes.includes(pendingBarcode)
        ? [...barcodes, pendingBarcode]
        : barcodes;
    if (finalBarcodes !== barcodes) {
      setBarcodes(finalBarcodes);
      setNewBarcode("");
    }

    // Auto-add any pending bin text before saving
    const pendingBin = newBin.trim();
    const finalBins =
      pendingBin && !bins.some((b) => b.toLowerCase() === pendingBin.toLowerCase())
        ? [...bins, pendingBin]
        : bins;
    if (finalBins !== bins) {
      setBins(finalBins);
      setNewBin("");
    }

    // Auto-add any pending keyword text before saving
    const pendingKeyword = newKeyword.trim().toLowerCase();
    const finalKeywords =
      pendingKeyword && !keywords.includes(pendingKeyword)
        ? [...keywords, pendingKeyword]
        : keywords;
    if (finalKeywords !== keywords) {
      setKeywords(finalKeywords);
      setNewKeyword("");
    }

    // Build current dimensions object for comparison.
    // Use itemRef.current?.dimensions (not the render-time `existingDims` closure)
    // so a mid-edit item refresh doesn't produce a stale baseline.
    const newDims: PartDimensions = {
      length: parseDimField(dimLength),
      width: parseDimField(dimWidth),
      height: parseDimField(dimHeight),
      diameter: parseDimField(dimDiameter),
    };
    const oldDims = itemRef.current?.dimensions ?? {};
    const dimsChanged =
      newDims.length !== (oldDims.length ?? null) ||
      newDims.width !== (oldDims.width ?? null) ||
      newDims.height !== (oldDims.height ?? null) ||
      newDims.diameter !== (oldDims.diameter ?? null);
      const parsedOp = Number(op.trim() || "0");
      const parsedOq = Number(oq.trim() || "0");
      if (![parsedOp, parsedOq].every((value) => Number.isSafeInteger(value) && value >= 0)) {
        setFieldSaveErrors({ opoq: "OP and OQ must be non-negative whole numbers." });
        setSaveStatus("error");
        return;
      }

    try {
      const ops: Array<InventorySaveOp> = [];

      // ?? "" handles newly-added items where description is null — null becomes ""
      // so a first-time description edit is correctly detected as a change.
      if (description.trim() !== (current.description ?? "").trim()) {
        ops.push({
          field: "description",
          restoreFn: () => setDescription(originalDescription),
          promise: fetchWrite(`${API_BASE}/inventory/${current.id}/description`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ description: description.trim() }),
          }).then(async (res) => {
            if (!res.ok) {
              const d = await res.json().catch(() => ({})) as { error?: string };
              throw new Error(d.error ?? `HTTP ${res.status}`);
            }
          }),
        });
      }

      if (JSON.stringify(finalBins) !== JSON.stringify(current.binLocations ?? [])) {
        ops.push({
          field: "bins",
          restoreFn: () => setBins(current.binLocations ?? []),
          promise: updateBinsMutation.mutateAsync({ id: current.id, data: { binLocations: finalBins } }),
        });
      }

      if (JSON.stringify(finalBarcodes) !== JSON.stringify(current.barcodes ?? [])) {
        ops.push({
          field: "barcodes",
          restoreFn: () => setBarcodes(current.barcodes ?? []),
          promise: updateBarcodesMutation.mutateAsync({ id: current.id, data: { barcodes: finalBarcodes } }),
        });
      }

      if (JSON.stringify(finalKeywords) !== JSON.stringify(current.aiKeywords ?? [])) {
        ops.push({
          field: "keywords",
          restoreFn: () => setKeywords(current.aiKeywords ?? []),
          promise: updateKeywordsMutation.mutateAsync({ id: current.id, data: { keywords: finalKeywords } }),
        });
      }

      if (parsedOp !== current.orderPurchase || parsedOq !== current.orderQuantity) {
        ops.push({
          field: "opoq",
          restoreFn: () => {
            setOp(String(current.orderPurchase));
            setOq(String(current.orderQuantity));
          },
          promise: fetchWrite(`${API_BASE}/inventory/${current.id}/order`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ orderPurchase: parsedOp, orderQuantity: parsedOq }),
          }).then(async (res) => {
            if (!res.ok) {
              const d = await res.json().catch(() => ({})) as { error?: string };
              throw new Error(d.error ?? `HTTP ${res.status}`);
            }
          }),
        });
      }

      if (dimsChanged) {
        ops.push({
          field: "dimensions",
          // Keep the attempted values in the fields when this write fails so
          // the administrator can retry without re-entering every dimension.
          restoreFn: () => undefined,
          promise: fetchWrite(`${API_BASE}/inventory/${current.id}/dimensions`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify(newDims),
          }).then(async (res) => {
            if (!res.ok) {
              const d = await res.json().catch(() => ({})) as { error?: string };
              throw new Error(d.error ?? `HTTP ${res.status}`);
            }
          }),
        });
      }

      let capturedImageUrl: string | null | undefined = undefined;
      let capturedImageUrl2: string | null | undefined = undefined;

      const originalImageUrl = current.imageUrl ?? null;
      const originalImageUrl2 = current.imageUrl2 ?? null;

      if (photoUri1 !== originalImageUrl) {
        if (photoUri1) {
          const slot1Uri = photoUri1;
          const prevPhotoUri1 = originalImageUrl;
          ops.push({
            field: "photo",
            restoreFn: () => setPhotoUri1(prevPhotoUri1),
            promise: (async () => {
              const base64 = await FileSystem.readAsStringAsync(slot1Uri, { encoding: "base64" });
              const res = await fetchWrite(`${API_BASE}/inventory/${current.id}/photo`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({ imageBase64: base64, mimeType: "image/jpeg", slot: 1 }),
              });
              if (!res.ok) {
                const d = await res.json().catch(() => ({})) as { error?: string };
                throw new Error(d.error ?? `HTTP ${res.status}`);
              }
              const d = await res.json() as { imageUrl?: string | null };
              capturedImageUrl = d.imageUrl ?? null;
            })(),
          });
        } else {
          const prevPhotoUri1 = originalImageUrl;
          ops.push({
            field: "photo",
            restoreFn: () => setPhotoUri1(prevPhotoUri1),
            promise: fetchWrite(`${API_BASE}/inventory/${current.id}/photo`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
              body: JSON.stringify({ remove: true, slot: 1 }),
            }).then(async (res) => {
              if (!res.ok) {
                const d = await res.json().catch(() => ({})) as { error?: string };
                throw new Error(d.error ?? `HTTP ${res.status}`);
              }
              capturedImageUrl = null;
            }),
          });
        }
      }

      if (photoUri2 !== originalImageUrl2) {
        if (photoUri2) {
          const slot2Uri = photoUri2;
          const prevPhotoUri2 = originalImageUrl2;
          ops.push({
            field: "photo2",
            restoreFn: () => setPhotoUri2(prevPhotoUri2),
            promise: (async () => {
              const base64 = await FileSystem.readAsStringAsync(slot2Uri, { encoding: "base64" });
              const res = await fetchWrite(`${API_BASE}/inventory/${current.id}/photo`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({ imageBase64: base64, mimeType: "image/jpeg", slot: 2 }),
              });
              if (!res.ok) {
                const d = await res.json().catch(() => ({})) as { error?: string };
                throw new Error(d.error ?? `HTTP ${res.status}`);
              }
              const d = await res.json() as { imageUrl2?: string | null };
              capturedImageUrl2 = d.imageUrl2 ?? null;
            })(),
          });
        } else {
          const prevPhotoUri2 = originalImageUrl2;
          ops.push({
            field: "photo2",
            restoreFn: () => setPhotoUri2(prevPhotoUri2),
            promise: fetchWrite(`${API_BASE}/inventory/${current.id}/photo`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
              body: JSON.stringify({ remove: true, slot: 2 }),
            }).then(async (res) => {
              if (!res.ok) {
                const d = await res.json().catch(() => ({})) as { error?: string };
                throw new Error(d.error ?? `HTTP ${res.status}`);
              }
              capturedImageUrl2 = null;
            }),
          });
        }
      }

      if (ops.length > 0) {
        const settled = await Promise.allSettled(ops.map(o => o.promise));
        if (!mountedRef.current) return;

        const resolution = resolveInventorySaveResults(ops, settled);
        const { fieldErrors: newFieldErrors, succeededFields } = resolution;

        if (resolution.anyFailed) {

          // Restore the full cache snapshot first, then re-apply patches for
          // fields that succeeded so they remain visible to the user.
          for (const [key, data] of inventorySnapshot) {
            queryClient.setQueryData(key, data);
          }
          for (const [key, data] of searchSnapshot) {
            queryClient.setQueryData(key, data);
          }

          if (succeededFields.size > 0) {
            const partialUpdatedItem = applySuccessfulInventoryFields(current, succeededFields, {
              description: { description: description.trim() },
              keywords: { aiKeywords: finalKeywords },
              bins: { binLocations: finalBins },
              barcodes: { barcodes: finalBarcodes },
              dimensions: { dimensions: newDims },
              opoq: { orderPurchase: parsedOp, orderQuantity: parsedOq, totalOpOq: parsedOp + parsedOq },
              ...(capturedImageUrl !== undefined ? { photo: { imageUrl: capturedImageUrl, thumbnailUrl: null } } : {}),
              ...(capturedImageUrl2 !== undefined ? { photo2: { imageUrl2: capturedImageUrl2, thumbnailUrl2: null } } : {}),
            });
            if (succeededFields.has("photo") && capturedImageUrl !== undefined) setPhotoUri1(capturedImageUrl);
            if (succeededFields.has("photo2") && capturedImageUrl2 !== undefined) setPhotoUri2(capturedImageUrl2);
            itemRef.current = partialUpdatedItem;
            setBaselineItem(partialUpdatedItem);
            const cacheResult = await invalidateAllCachesAfterSave({
              queryClient,
              asyncStorage: AsyncStorage,
              itemId: current.id,
              updatedItem: partialUpdatedItem,
              savedOrderValuesChanged: succeededFields.has("opoq"),
            });
            if (cacheResult && !cacheResult.ok) setRefreshWarning(INVENTORY_REFRESH_WARNING);
          }

          setFieldSaveErrors(newFieldErrors);
          setCommittedFields(prev => {
            const next = new Set(prev);
            succeededFields.forEach(f => next.add(f));
            return next;
          });

          setErrorMsg(resolution.message);
          setSaveStatus("error");
          return;
        }

        // All fields saved — patch cache and navigate away.
        if (capturedImageUrl !== undefined) setPhotoUri1(capturedImageUrl);
        if (capturedImageUrl2 !== undefined) setPhotoUri2(capturedImageUrl2);

        const updatedItem: InventoryItem = {
          ...current,
          description: description.trim(),
          aiKeywords: finalKeywords,
          binLocations: finalBins,
          barcodes: finalBarcodes,
          ...(dimsChanged ? { dimensions: newDims } : {}),
          orderPurchase: parsedOp,
          orderQuantity: parsedOq,
          totalOpOq: parsedOp + parsedOq,
          ...(capturedImageUrl !== undefined ? { imageUrl: capturedImageUrl, thumbnailUrl: null } : {}),
          ...(capturedImageUrl2 !== undefined ? { imageUrl2: capturedImageUrl2, thumbnailUrl2: null } : {}),
        };
        itemRef.current = updatedItem;
        setBaselineItem(updatedItem);
        const cacheResult = await invalidateAllCachesAfterSave({
          queryClient,
          asyncStorage: AsyncStorage,
          itemId: current.id,
          updatedItem,
          savedOrderValuesChanged:
            parsedOp !== current.orderPurchase || parsedOq !== current.orderQuantity,
        });
        if (cacheResult && !cacheResult.ok) setRefreshWarning(INVENTORY_REFRESH_WARNING);
      }

      setSaveStatus("saved");
      confirmExit();
      navTimerRef.current = setTimeout(() => router.back(), 500);
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) return;
      setErrorMsg(inventorySaveErrorMessage(err, "Could not save changes. Check connection and try again."));
      setSaveStatus("error");

      for (const [key, data] of inventorySnapshot) {
        queryClient.setQueryData(key, data);
      }
      for (const [key, data] of searchSnapshot) {
        queryClient.setQueryData(key, data);
      }
      await Promise.all([
        invalidateListCache({ queryClient }).catch(() => undefined),
        queryClient.invalidateQueries({ queryKey: ["searchInventory"] }).catch(() => undefined),
      ]);
    }
  };

  const saveInventory = async () => {
    const current = itemRef.current;
    if (!current || !adminToken) {
      setErrorMsg("Admin session expired. Tap Cancel, re-unlock as admin, then try again.");
      setSaveStatus("error");
      updateSaveDraftLock(false);
      return;
    }
    if (!dimensionValidation.valid) {
      setErrorMsg(null);
      setFieldSaveErrors({});
      setSaveStatus("error");
      updateSaveDraftLock(false);
      return;
    }
    updateSaveDraftLock(true);
    setSaveStatus("saving");
    setErrorMsg(null);
    setFieldSaveErrors({});
    setRefreshWarning(null);
    setScannerOpen(false);
    setMeasureOpen(false);

    const writeJson = async (url: string, body: unknown): Promise<unknown> => {
      const response = await fetchWrite(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error ?? `HTTP ${response.status}`);
      }
      return response.json().catch(() => undefined);
    };
    const writePhoto = async (slot: 1 | 2 | 3 | 4 | 5, action: { kind: "upload"; source: string } | { kind: "remove" }) => {
      if (action.kind === "upload") {
        const base64 = await FileSystem.readAsStringAsync(action.source, { encoding: "base64" });
        return writeJson(`${API_BASE}/inventory/${current.id}/photo`, {
          imageBase64: base64,
          mimeType: "image/jpeg",
          slot,
        });
      }
      return writeJson(`${API_BASE}/inventory/${current.id}/photo`, { remove: true, slot });
    };

    try {
      const result = await coordinateSharedPartSave({
        current,
        draft: {
          description,
          bins,
          pendingBin: newBin,
          barcodes,
          pendingBarcode: newBarcode,
          keywords,
          pendingKeyword: newKeyword,
          op,
          oq,
          dimensions: { length: dimLength, width: dimWidth, height: dimHeight, diameter: dimDiameter },
          ...(photoUri1 !== (current.imageUrl ?? null)
            ? { photo: photoUri1 ? { kind: "upload" as const, source: photoUri1 } : { kind: "remove" as const } }
            : {}),
          ...(photoUri2 !== (current.imageUrl2 ?? null)
            ? { photo2: photoUri2 ? { kind: "upload" as const, source: photoUri2 } : { kind: "remove" as const } }
            : {}),
          ...(photoUri3 !== (current.imageUrl3 ?? null)
            ? { photo3: photoUri3 ? { kind: "upload" as const, source: photoUri3 } : { kind: "remove" as const } }
            : {}),
          ...(photoUri4 !== (current.imageUrl4 ?? null)
            ? { photo4: photoUri4 ? { kind: "upload" as const, source: photoUri4 } : { kind: "remove" as const } }
            : {}),
          ...(photoUri5 !== (current.imageUrl5 ?? null)
            ? { photo5: photoUri5 ? { kind: "upload" as const, source: photoUri5 } : { kind: "remove" as const } }
            : {}),
        },
        capabilities: { barcodes: true, photo: true, photo2: true, photo3: true, photo4: true, photo5: true },
        writers: {
          description: value => writeJson(`${API_BASE}/inventory/${current.id}/description`, { description: value }),
          bins: value => updateBinsMutation.mutateAsync({ id: current.id, data: { binLocations: [...value] } }),
          barcodes: value => updateBarcodesMutation.mutateAsync({ id: current.id, data: { barcodes: [...value] } }),
          keywords: value => updateKeywordsMutation.mutateAsync({ id: current.id, data: { keywords: [...value] } }),
          opoq: value => writeJson(`${API_BASE}/inventory/${current.id}/order`, value),
          dimensions: value => writeJson(`${API_BASE}/inventory/${current.id}/dimensions`, value),
          photo: action => writePhoto(1, action),
          photo2: action => writePhoto(2, action),
          photo3: action => writePhoto(3, action),
          photo4: action => writePhoto(4, action),
          photo5: action => writePhoto(5, action),
        },
        cache: {
          queryClient: queryClient as unknown as SharedPartSaveCacheContext["queryClient"],
          asyncStorage: AsyncStorage,
        },
      });
      // The coordinator reconciles server outcomes into shared caches even if
      // this editor was unmounted while requests were pending. Do not let this
      // stale instance publish UI state into a newly-created editor.
      if (!mountedRef.current) return;
      if (result.operations.length === 0 && result.fieldErrors.opoq) {
        setFieldSaveErrors(result.fieldErrors);
        setErrorMsg(result.message);
        setSaveStatus("error");
        updateSaveDraftLock(false);
        return;
      }
      if (result.operations.length > 0) {
        await invalidateListCache({ queryClient }).catch(() => undefined);
      }

      setBins(result.normalized.bins);
      if (result.normalized.barcodes) setBarcodes(result.normalized.barcodes);
      setKeywords(result.normalized.keywords);
      setNewBin("");
      setNewBarcode("");
      setNewKeyword("");
      if (result.succeededFields.has("photo") && "imageUrl" in result.committedItem) {
        setPhotoUri1(result.committedItem.imageUrl ?? null);
      }
      if (result.succeededFields.has("photo2") && "imageUrl2" in result.committedItem) {
        setPhotoUri2(result.committedItem.imageUrl2 ?? null);
      }
      if (result.succeededFields.has("photo3") && "imageUrl3" in result.committedItem) {
        setPhotoUri3(result.committedItem.imageUrl3 ?? null);
      }
      if (result.succeededFields.has("photo4") && "imageUrl4" in result.committedItem) {
        setPhotoUri4(result.committedItem.imageUrl4 ?? null);
      }
      if (result.succeededFields.has("photo5") && "imageUrl5" in result.committedItem) {
        setPhotoUri5(result.committedItem.imageUrl5 ?? null);
      }
      if (result.succeededFields.size > 0) {
        itemRef.current = result.committedItem;
        setBaselineItem(result.committedItem);
      }
      setCommittedFields(prev => new Set([...prev, ...result.succeededFields]));
      setFieldSaveErrors(result.fieldErrors);
      if (result.cacheWarning) setRefreshWarning(INVENTORY_REFRESH_WARNING);

      if (result.anyFailed) {
        setErrorMsg(result.message);
        setSaveStatus("error");
        updateSaveDraftLock(false);
        return;
      }
      if (result.operations.length === 0) {
        setSaveStatus("idle");
        updateSaveDraftLock(false);
        return;
      }
      setSaveStatus("saved");
      if (result.cacheReconciled && !result.cacheWarning) {
        confirmExit();
        navTimerRef.current = setTimeout(() => router.back(), 500);
      } else {
        updateSaveDraftLock(false);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (isAbortError(error)) {
        updateSaveDraftLock(false);
        setSaveStatus("error");
        return;
      }
      setErrorMsg(inventorySaveErrorMessage(error, "Could not save changes. Check connection and try again."));
      setSaveStatus("error");
      updateSaveDraftLock(false);
    }
  };

  const handleSave = async () => {
    if (saveInFlightRef.current) return;
    if (sizeSaveInFlightRef.current || expandedDescSaveInFlightRef.current || saveDraftLockedRef.current) return;
    saveInFlightRef.current = true;
    updateSaveDraftLock(true);
    try {
      await saveInventory();
    } finally {
      saveInFlightRef.current = false;
    }
  };
  const retryFieldSave = () => { void handleSave(); };
  const retryExpandedDescription = () => {
    if (!expandedDescription.trim() && itemRef.current?.expandedDescription) {
      void handleClearExpandedDesc();
    } else {
      void handleSaveExpandedDesc();
    }
  };

  const isSaving = saveStatus === "saving";
  const isSaved = saveStatus === "saved";

  const hasChanges = !!baselineItem && (
    description.trim() !== (baselineItem.description ?? "").trim() ||
    expandedDescription.trim() !== savedExpandedDesc ||
    JSON.stringify(bins) !== JSON.stringify(baselineItem.binLocations ?? []) ||
    JSON.stringify(barcodes) !== JSON.stringify(baselineItem.barcodes ?? []) ||
    JSON.stringify(keywords) !== JSON.stringify(baselineItem.aiKeywords ?? []) ||
    Number(op.trim() || "0") !== baselineItem.orderPurchase ||
    Number(oq.trim() || "0") !== baselineItem.orderQuantity ||
    size.trim() !== savedSize ||
    dimensionInputsChanged(dimensionValidation, baselineItem.dimensions) ||
    photoUri1 !== (baselineItem.imageUrl ?? null) ||
    photoUri2 !== (baselineItem.imageUrl2 ?? null) ||
    photoUri3 !== (baselineItem.imageUrl3 ?? null) ||
    photoUri4 !== (baselineItem.imageUrl4 ?? null) ||
    photoUri5 !== (baselineItem.imageUrl5 ?? null));

  const disablePrevention = usePreventRemove(
    hasChanges && !exitConfirmed,
    ({ repeat }) => requestExit(repeat),
  );
  React.useLayoutEffect(() => {
    hasChangesRef.current = hasChanges;
    disablePreventionRef.current = disablePrevention;
  }, [hasChanges, disablePrevention]);

  if (!item) {
    return (
      <SafeAreaView style={[s.safe, { backgroundColor: colors.background }]}>
        <View style={s.center}>
          <Text style={[s.errorText, { color: colors.destructive }]}>Item not found.</Text>
          <Pressable onPress={() => router.back()} style={[s.backBtn, { backgroundColor: colors.primary }]}>
            <Text style={[s.backBtnText, { color: colors.primaryForeground }]}>Go Back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const statusColor =
    isSaving ? colors.warning
    : isSaved ? colors.success
    : saveStatus === "error" ? colors.destructive
    : "transparent";
  const statusLabel =
    isSaving ? "Saving…" : isSaved ? "✓ Saved" : saveStatus === "error" ? "Save failed" : "";

  return (
    <SafeAreaView style={[s.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        {/* Header */}
        <View style={[s.header, { borderBottomColor: colors.border }]}>
          <Pressable onPress={handleExitPress} style={s.headerBack} accessibilityLabel="Back">
            <Text style={[s.headerBackText, { color: colors.primary }]}>← Back</Text>
          </Pressable>
          <View style={s.headerCenter}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={[s.headerTitle, { color: colors.foreground }]}>Edit Part</Text>
              {saveStatus !== "idle" ? (
                <View style={[s.statusBadge, { backgroundColor: statusColor + "22" }]}>
                  {isSaving ? <ActivityIndicator size="small" color={statusColor} style={{ marginRight: 4 }} /> : null}
                  <Text style={[s.statusText, { color: statusColor }]}>{statusLabel}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[s.headerSub, { color: colors.mutedForeground }]} numberOfLines={1}>
              {item.vendor} · {item.catalog}
            </Text>
          </View>
          <View style={{ minWidth: 60 }} />
        </View>

        <ScrollView
          ref={scrollViewRef}
          style={{ flex: 1 }}
           contentContainerStyle={[s.scroll, { flexGrow: 1 }]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Photos */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>PHOTOS</Text>
            {(["photo", "photo2", "photo3", "photo4", "photo5"] as const).some(field => committedFields.has(field)) ? (
              <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
            ) : null}
          </View>
          <View style={s.photoSlots}>
            <PartPhotoPicker
              slot={1}
              label="Photo"
              value={photoUri1}
              disabled={saveDraftLocked}
              onChange={(uri) => { if (saveDraftLockedRef.current) return; setPhotoUri1(uri); setSaveStatus("idle"); }}
            />
            {fieldSaveErrors.photo ? (
              <View style={s.fieldErrorRow}>
                <Text style={[s.fieldHint, { color: colors.destructive }]}>{fieldSaveErrors.photo}</Text>
                <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving photo">
                  <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            <PartPhotoPicker
              slot={2}
              label="Detail 1"
              value={photoUri2}
              disabled={saveDraftLocked}
              onChange={(uri) => { if (saveDraftLockedRef.current) return; setPhotoUri2(uri); setSaveStatus("idle"); }}
            />
            {fieldSaveErrors.photo2 ? (
              <View style={s.fieldErrorRow}>
                <Text style={[s.fieldHint, { color: colors.destructive }]}>{fieldSaveErrors.photo2}</Text>
                <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving second photo">
                  <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            <PartPhotoPicker
              slot={3}
              label="Detail 2"
              value={photoUri3}
              disabled={saveDraftLocked}
              onChange={(uri) => { if (saveDraftLockedRef.current) return; setPhotoUri3(uri); setSaveStatus("idle"); }}
            />
            {fieldSaveErrors.photo3 ? (
              <View style={s.fieldErrorRow}>
                <Text style={[s.fieldHint, { color: colors.destructive }]}>{fieldSaveErrors.photo3}</Text>
                <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving third photo">
                  <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            <PartPhotoPicker
              slot={4}
              label="Box / Label 1"
              value={photoUri4}
              disabled={saveDraftLocked}
              onChange={(uri) => { if (saveDraftLockedRef.current) return; setPhotoUri4(uri); setSaveStatus("idle"); }}
            />
            {fieldSaveErrors.photo4 ? (
              <View style={s.fieldErrorRow}>
                <Text style={[s.fieldHint, { color: colors.destructive }]}>{fieldSaveErrors.photo4}</Text>
                <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving fourth photo">
                  <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            <PartPhotoPicker
              slot={5}
              label="Box / Label 2"
              value={photoUri5}
              disabled={saveDraftLocked}
              onChange={(uri) => { if (saveDraftLockedRef.current) return; setPhotoUri5(uri); setSaveStatus("idle"); }}
            />
            {fieldSaveErrors.photo5 ? (
              <View style={s.fieldErrorRow}>
                <Text style={[s.fieldHint, { color: colors.destructive }]}>{fieldSaveErrors.photo5}</Text>
                <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving fifth photo">
                  <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            {[photoUri1, photoUri2, photoUri3, photoUri4, photoUri5].every(Boolean) ? (
              <Text accessibilityRole="text" style={[s.fieldHint, { color: colors.mutedForeground }]}>
                All five photo slots are in use. Remove a photo to add a different one.
              </Text>
            ) : null}
          </View>

          {/* Description */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 24 }}>
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>DESCRIPTION</Text>
            {committedFields.has("description") ? (
              <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
            ) : null}
          </View>
          <KeyboardDoneInput
            value={description}
            editable={!saveDraftLocked}
            onChangeText={(v) => { if (saveDraftLockedRef.current) return; setDescription(v); setSaveStatus("idle"); }}
            placeholder="Brief description of the part…"
            placeholderTextColor={colors.mutedForeground}
            multiline
            numberOfLines={3}
            style={[s.descInput, { backgroundColor: colors.muted, borderColor: fieldSaveErrors.description ? colors.destructive : colors.border, color: colors.foreground }]}
            autoCorrect
            autoCapitalize="sentences"
          />
          {fieldSaveErrors.description ? (
            <View style={s.fieldErrorRow}>
              <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{fieldSaveErrors.description}</Text>
              <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving description">
                <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Inventory controls */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 24 }}>
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>INVENTORY CONTROLS</Text>
            {committedFields.has("opoq") ? (
              <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
            ) : null}
          </View>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>
            OP and OQ are non-negative whole numbers.
          </Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
            {([
              ["OP", op, setOp],
              ["OQ", oq, setOq],
            ] as const).map(([label, value, setter]) => (
              <View key={label} style={{ flex: 1 }}>
                <Text style={[s.dimLabel, { color: colors.mutedForeground }]}>{label}</Text>
                <KeyboardDoneInput
                  value={focusedOpoqField === label ? value : formatOpOq(value)}
                  editable={!saveDraftLocked}
                  onChangeText={(v) => { if (saveDraftLockedRef.current) return; setter(v.replace(/,/g, "")); setSaveStatus("idle"); }}
                  onFocus={() => setFocusedOpoqField(label)}
                  onBlur={() => setFocusedOpoqField((current) => current === label ? null : current)}
                  placeholder="0"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  style={[s.dimInput, { backgroundColor: colors.muted, borderColor: fieldSaveErrors.opoq ? colors.destructive : colors.border, color: colors.foreground }]}
                />
              </View>
            ))}
            <View
              style={[
                s.dimField,
                {
                  flex: 1,
                  justifyContent: "flex-end",
                  paddingBottom: 8,
                },
              ]}
              accessible
              accessibilityLabel={`Total OP/OQ ${formatOpOq(liveTotalOpOq)}`}
            >
              <Text style={[s.dimLabel, { color: colors.mutedForeground }]}>Total OP/OQ</Text>
              <Text style={[s.readOnlyValue, { color: colors.foreground }]}>{formatOpOq(liveTotalOpOq)}</Text>
            </View>
          </View>
          {fieldSaveErrors.opoq ? (
            <View style={s.fieldErrorRow}>
              <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{fieldSaveErrors.opoq}</Text>
              <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving OP and OQ">
                <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Size */}
          <Text style={[s.sectionLabel, { color: colors.mutedForeground, marginTop: 24 }]}>SIZE</Text>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>
            Human-readable size label (e.g. 1/2", 3/4", 4" × 2"). Max 100 chars.
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 }}>
            <KeyboardDoneInput
              value={size}
              editable={!saveDraftLocked}
              onChangeText={(v) => { if (saveDraftLockedRef.current) return; setSize(v); if (sizeSaving !== "idle") setSizeSaving("idle"); setSizeError(null); }}
              placeholder='e.g. 1/2"'
              placeholderTextColor={colors.mutedForeground}
              maxLength={100}
              style={[
                s.descInput,
                { flex: 1, backgroundColor: colors.muted, borderColor: sizeSaving === "error" ? colors.destructive : colors.border, color: colors.foreground },
              ]}
              autoCorrect={false}
              autoCapitalize="none"
            />
            <Pressable
              onPress={handleSaveSize}
              disabled={saveDraftLocked || sizeSaving === "saving" || size.trim() === savedSize || size.length > 100}
              style={[
                s.saveBtn,
                {
                  marginTop: 0,
                  backgroundColor:
                    (saveDraftLocked || sizeSaving === "saving" || size.trim() === savedSize || size.length > 100)
                      ? colors.muted
                      : colors.primary,
                },
              ]}
            >
              <Text style={[s.saveBtnText, { color: (sizeSaving === "saving" || size.trim() === savedSize || size.length > 100) ? colors.mutedForeground : colors.primaryForeground }]}>
                Save
              </Text>
            </Pressable>
          </View>
          {sizeSaving === "error" && sizeError ? (
            <View style={s.fieldErrorRow}>
              <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{sizeError}</Text>
              <Pressable onPress={handleSaveSize} disabled={saveDraftLocked} accessibilityRole="button" accessibilityLabel="Retry saving size">
                <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          {sizeSaving === "saved" ? (
            <Text style={{ color: colors.success, fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 4 }}>✓ Saved</Text>
          ) : sizeSaving === "saving" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
              <ActivityIndicator size="small" color={colors.mutedForeground} />
              <Text style={{ color: colors.mutedForeground, fontSize: 12, fontFamily: "Inter_500Medium" }}>Saving…</Text>
            </View>
          ) : null}

          {/* Expanded Description */}
          <Text style={[s.sectionLabel, { color: colors.mutedForeground, marginTop: 24 }]}>EXPANDED DESCRIPTION</Text>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>
            AI-expanded plain-English version. Edit, then tap Save. Tap the trash icon to clear.
          </Text>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, marginTop: 4 }}>
            <KeyboardDoneInput
              value={expandedDescription}
              editable={!saveDraftLocked}
              onChangeText={(v) => { if (saveDraftLockedRef.current) return; setExpandedDescription(v); if (expandedDescSaving !== "idle") setExpandedDescSaving("idle"); }}
              placeholder="No expanded description yet…"
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={3}
              maxLength={1000}
              style={[
                s.descInput,
                { flex: 1, backgroundColor: colors.muted, borderColor: expandedDescSaving === "error" ? colors.destructive : colors.border, color: colors.foreground },
              ]}
              autoCorrect
              autoCapitalize="sentences"
            />
            <Pressable
              onPress={handleClearExpandedDesc}
              disabled={saveDraftLocked || expandedDescSaving === "saving" || (!expandedDescription && !item?.expandedDescription)}
              style={{
                padding: 10,
                borderRadius: 6,
                backgroundColor: colors.muted,
                borderWidth: 1,
                borderColor: colors.border,
                marginTop: 2,
                opacity: (saveDraftLocked || expandedDescSaving === "saving" || (!expandedDescription && !item?.expandedDescription)) ? 0.4 : 1,
              }}
              accessibilityLabel="Clear expanded description"
            >
              <Feather name="trash-2" size={16} color={colors.destructive} />
            </Pressable>
          </View>
          {expandedDescSaving === "error" && expandedDescError ? (
            <View style={s.fieldErrorRow}>
              <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{expandedDescError}</Text>
              <Pressable onPress={retryExpandedDescription} disabled={saveDraftLocked} accessibilityRole="button" accessibilityLabel="Retry saving expanded description">
                <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          {expandedDescSaving === "saved" ? (
            <Text style={{ color: colors.success, fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 4 }}>✓ Saved</Text>
          ) : expandedDescSaving === "saving" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
              <ActivityIndicator size="small" color={colors.mutedForeground} />
              <Text style={{ color: colors.mutedForeground, fontSize: 12, fontFamily: "Inter_500Medium" }}>Saving…</Text>
            </View>
          ) : null}
          <Pressable
            onPress={handleSaveExpandedDesc}
            disabled={saveDraftLocked || expandedDescSaving === "saving" || expandedDescription.trim() === (item?.expandedDescription ?? "")}
            style={[
              s.saveBtn,
              {
                marginTop: 8, marginBottom: 4,
                backgroundColor:
                  (saveDraftLocked || expandedDescSaving === "saving" || expandedDescription.trim() === (item?.expandedDescription ?? ""))
                    ? colors.muted
                    : colors.primary,
              },
            ]}
          >
            <Text
              style={[
                s.saveBtnText,
                {
                  color:
                    (saveDraftLocked || expandedDescSaving === "saving" || expandedDescription.trim() === (item?.expandedDescription ?? ""))
                      ? colors.mutedForeground
                      : colors.primaryForeground,
                },
              ]}
            >
              Save Expanded Description
            </Text>
          </Pressable>

          {/* Bins */}
          <View onLayout={(e) => { sectionYRef.current.bins = e.nativeEvent.layout.y; }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 24 }}>
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>
              BIN LOCATIONS ({bins.length})
            </Text>
            {committedFields.has("bins") ? (
              <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
            ) : null}
          </View>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>Tap a bin to remove it.</Text>
          <View style={s.chipRow}>
            {bins.map((b) => (
              <Pressable
                key={b}
                onPress={() => { if (saveDraftLockedRef.current) return; setBins(bins.filter(x => x !== b)); setSaveStatus("idle"); }}
                disabled={saveDraftLocked}
                style={[s.chip, { backgroundColor: colors.accent, borderColor: colors.primary + "44" }]}
              >
                <Text style={[s.chipText, { color: colors.foreground, fontFamily: "Inter_600SemiBold" }]}>{b}</Text>
                <Text style={[s.chipRemove, { color: colors.mutedForeground }]}>✕</Text>
              </Pressable>
            ))}
          </View>
          {bins.length === 0 ? (
            <Text style={[s.emptyHint, { color: colors.mutedForeground }]}>No bins assigned.</Text>
          ) : null}
          <View style={[s.addRow, { marginTop: 10 }]}>
            <KeyboardDoneInput
              value={newBin}
              editable={!saveDraftLocked}
              onChangeText={(value) => { if (!saveDraftLockedRef.current) setNewBin(value); }}
              placeholder="e.g. A1-04"
              placeholderTextColor={colors.mutedForeground}
              style={[s.addInput, { flex: 1, backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
              onSubmitEditing={addBin}
              returnKeyType="done"
              autoCorrect={false}
              autoCapitalize="characters"
            />
            <Pressable
              onPress={addBin}
              disabled={saveDraftLocked || !newBin.trim()}
              style={[s.addBtn, { backgroundColor: newBin.trim() ? colors.primary : colors.muted }]}
            >
              <Text style={[s.addBtnText, { color: newBin.trim() ? colors.primaryForeground : colors.mutedForeground }]}>
                + Add
              </Text>
            </Pressable>
          </View>
          {fieldSaveErrors.bins ? (
            <View style={s.fieldErrorRow}>
              <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{fieldSaveErrors.bins}</Text>
              <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving bins">
                <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          </View>

          {/* Barcodes */}
          <View onLayout={(e) => { sectionYRef.current.barcodes = e.nativeEvent.layout.y; }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 24 }}>
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>
              BARCODES ({barcodes.length})
            </Text>
            {committedFields.has("barcodes") ? (
              <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
            ) : null}
          </View>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>Tap a barcode to remove it.</Text>
          <View style={s.chipRow}>
            {barcodes.map((bc) => (
              <Pressable
                key={bc}
                onPress={() => { if (saveDraftLockedRef.current) return; setBarcodes(barcodes.filter(x => x !== bc)); setSaveStatus("idle"); }}
                disabled={saveDraftLocked}
                style={[s.chip, { backgroundColor: colors.accent, borderColor: colors.primary + "44" }]}
              >
                <Text style={[s.chipText, { color: colors.foreground }]}>{bc}</Text>
                <Text style={[s.chipRemove, { color: colors.mutedForeground }]}>✕</Text>
              </Pressable>
            ))}
          </View>
          {barcodes.length === 0 ? (
            <Text style={[s.emptyHint, { color: colors.mutedForeground }]}>No barcodes assigned.</Text>
          ) : null}
          <View style={[s.addRow, { marginTop: 10 }]}>
            <KeyboardDoneInput
              value={newBarcode}
              editable={!saveDraftLocked}
              onChangeText={(v) => { if (saveDraftLockedRef.current) return; setNewBarcode(v); setSaveStatus("idle"); }}
              placeholder="Type barcode…"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              style={[s.addInput, { flex: 1, backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
              onSubmitEditing={addBarcode}
              returnKeyType="done"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {Platform.OS !== "web" ? (
              <Pressable
                onPress={openScanner}
                disabled={saveDraftLocked}
                style={[s.scanBtn, { backgroundColor: colors.muted, borderColor: colors.border }]}
                accessibilityLabel="Scan barcode with camera"
              >
                <Feather name="camera" size={18} color={colors.foreground} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={addBarcode}
              disabled={saveDraftLocked || !newBarcode.trim()}
              style={[s.addBtn, { backgroundColor: newBarcode.trim() ? colors.primary : colors.muted }]}
            >
              <Text style={[s.addBtnText, { color: newBarcode.trim() ? colors.primaryForeground : colors.mutedForeground }]}>
                + Add
              </Text>
            </Pressable>
          </View>
          {fieldSaveErrors.barcodes ? (
            <View style={s.fieldErrorRow}>
              <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{fieldSaveErrors.barcodes}</Text>
              <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving barcodes">
                <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          </View>

          {/* Dimensions */}
          <View style={[s.dimHeader, { marginTop: 24 }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>DIMENSIONS (mm)</Text>
              {committedFields.has("dimensions") ? (
                <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
              ) : null}
            </View>
            <Pressable
              onPress={() => { if (!saveDraftLockedRef.current) setMeasureOpen(true); }}
              disabled={saveDraftLocked}
              style={[s.measureBtn, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "55" }]}
              accessibilityLabel="Estimate dimensions from photo"
            >
              <Feather name="maximize" size={13} color={colors.primary} />
              <Text style={[s.measureBtnText, { color: colors.primary }]}>Estimate</Text>
            </Pressable>
          </View>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>
            {"Tap Estimate to measure from a photo, or enter values manually. Leave blank if unknown."}
          </Text>
          <View style={s.dimGrid}>
            <View style={s.dimField}>
              <Text style={[s.dimLabel, { color: colors.mutedForeground }]}>Length</Text>
              <KeyboardDoneInput
                accessibilityLabel="Length"
                value={dimLength}
                editable={!saveDraftLocked}
                onChangeText={v => {
                  if (saveDraftLockedRef.current) return;
                  setDimLength(v);
                  setSaveStatus("idle");
                  setFieldSaveErrors(prev => {
                    const { dimensions: _dimensions, ...rest } = prev;
                    return rest;
                  });
                }}
                placeholder="–"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                style={[s.dimInput, { backgroundColor: colors.muted, borderColor: fieldSaveErrors.dimensions || (!dimensionValidation.valid && dimensionValidation.invalidFields.includes("length")) ? colors.destructive : colors.border, color: colors.foreground }]}
              />
            </View>
            <View style={s.dimField}>
              <Text style={[s.dimLabel, { color: colors.mutedForeground }]}>Width</Text>
              <KeyboardDoneInput
                accessibilityLabel="Width"
                value={dimWidth}
                editable={!saveDraftLocked}
                onChangeText={v => {
                  if (saveDraftLockedRef.current) return;
                  setDimWidth(v);
                  setSaveStatus("idle");
                  setFieldSaveErrors(prev => {
                    const { dimensions: _dimensions, ...rest } = prev;
                    return rest;
                  });
                }}
                placeholder="–"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                style={[s.dimInput, { backgroundColor: colors.muted, borderColor: fieldSaveErrors.dimensions || (!dimensionValidation.valid && dimensionValidation.invalidFields.includes("width")) ? colors.destructive : colors.border, color: colors.foreground }]}
              />
            </View>
            <View style={s.dimField}>
              <Text style={[s.dimLabel, { color: colors.mutedForeground }]}>Height</Text>
              <KeyboardDoneInput
                accessibilityLabel="Height"
                value={dimHeight}
                editable={!saveDraftLocked}
                onChangeText={v => {
                  if (saveDraftLockedRef.current) return;
                  setDimHeight(v);
                  setSaveStatus("idle");
                  setFieldSaveErrors(prev => {
                    const { dimensions: _dimensions, ...rest } = prev;
                    return rest;
                  });
                }}
                placeholder="–"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                style={[s.dimInput, { backgroundColor: colors.muted, borderColor: fieldSaveErrors.dimensions || (!dimensionValidation.valid && dimensionValidation.invalidFields.includes("height")) ? colors.destructive : colors.border, color: colors.foreground }]}
              />
            </View>
            <View style={s.dimField}>
              <Text style={[s.dimLabel, { color: colors.mutedForeground }]}>Diameter</Text>
              <KeyboardDoneInput
                accessibilityLabel="Diameter"
                value={dimDiameter}
                editable={!saveDraftLocked}
                onChangeText={v => {
                  if (saveDraftLockedRef.current) return;
                  setDimDiameter(v);
                  setSaveStatus("idle");
                  setFieldSaveErrors(prev => {
                    const { dimensions: _dimensions, ...rest } = prev;
                    return rest;
                  });
                }}
                placeholder="–"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                style={[s.dimInput, { backgroundColor: colors.muted, borderColor: fieldSaveErrors.dimensions || (!dimensionValidation.valid && dimensionValidation.invalidFields.includes("diameter")) ? colors.destructive : colors.border, color: colors.foreground }]}
              />
            </View>
          </View>
          {fieldSaveErrors.dimensions || !dimensionValidation.valid ? (
            <View style={s.fieldErrorRow}>
              <Text accessibilityRole="alert" style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>
                {dimensionValidation.valid ? fieldSaveErrors.dimensions : DIMENSION_INPUT_ERROR}
              </Text>
              {fieldSaveErrors.dimensions && dimensionValidation.valid ? (
                <Pressable onPress={retryFieldSave} accessibilityRole="button" accessibilityLabel="Retry saving dimensions">
                  <Text style={[s.retryText, { color: colors.destructive }]}>Retry</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {(dimLength || dimWidth || dimHeight || dimDiameter) ? (
            <Text style={[s.dimSummary, { color: colors.primary }]}>
              {[
                dimLength && dimWidth && dimHeight && `${dimLength} × ${dimWidth} × ${dimHeight} mm`,
                dimDiameter && `⌀ ${dimDiameter} mm`,
              ].filter(Boolean).join("   ")}
            </Text>
          ) : null}

          {/* Keywords */}
          <View onLayout={(e) => { sectionYRef.current.keywords = e.nativeEvent.layout.y; }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 24 }}>
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>
              AI KEYWORDS ({keywords.length})
            </Text>
            {committedFields.has("keywords") ? (
              <Text style={{ color: colors.success, fontSize: 11, fontFamily: "Inter_500Medium" }}>✓ Saved</Text>
            ) : null}
          </View>
          <Text style={[s.fieldHint, { color: colors.mutedForeground }]}>Tap a keyword to remove it.</Text>
          <View style={s.chipRow}>
            {keywords.map((kw) => (
              <Pressable
                key={kw}
                onPress={() => { if (saveDraftLockedRef.current) return; setKeywords(keywords.filter(k => k !== kw)); setSaveStatus("idle"); }}
                disabled={saveDraftLocked}
                style={[s.chip, { backgroundColor: colors.accent, borderColor: colors.primary + "44" }]}
              >
                <Text style={[s.chipText, { color: colors.foreground }]}>{kw}</Text>
                <Text style={[s.chipRemove, { color: colors.mutedForeground }]}>✕</Text>
              </Pressable>
            ))}
          </View>
          {fieldSaveErrors.keywords ? (
            <Text style={[s.fieldHint, { color: colors.destructive, marginTop: 4 }]}>{fieldSaveErrors.keywords}</Text>
          ) : null}
          {keywords.length === 0 ? (
            <Text style={[s.emptyHint, { color: colors.mutedForeground }]}>No keywords yet. Add some below.</Text>
          ) : null}
          <View style={[s.addRow, { marginTop: 10 }]}>
            <KeyboardDoneInput
              value={newKeyword}
              editable={!saveDraftLocked}
              onChangeText={(value) => { if (!saveDraftLockedRef.current) setNewKeyword(value); }}
              placeholder="Type keyword and press Add…"
              placeholderTextColor={colors.mutedForeground}
              style={[s.addInput, { flex: 1, backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
              onSubmitEditing={addKeyword}
              returnKeyType="done"
              autoCorrect={false}
              autoCapitalize="none"
            />
            <Pressable
              onPress={addKeyword}
              disabled={saveDraftLocked || !newKeyword.trim()}
              style={[s.addBtn, { backgroundColor: newKeyword.trim() ? colors.primary : colors.muted }]}
            >
              <Text style={[s.addBtnText, { color: newKeyword.trim() ? colors.primaryForeground : colors.mutedForeground }]}>
                + Add
              </Text>
            </Pressable>
          </View>
          </View>

          {errorMsg ? (
            <View style={[s.errorBanner, { backgroundColor: colors.destructive + "14", borderColor: colors.destructive + "55" }]}>
              <Text style={[s.errorText, { color: colors.destructive }]}>{errorMsg}</Text>
            </View>
          ) : null}
          {refreshWarning ? (
            <View style={[s.errorBanner, { backgroundColor: colors.warning + "18", borderColor: colors.warning + "66" }]}>
              <Text style={[s.errorText, { color: colors.warning }]}>{refreshWarning}</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Footer */}
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
          <View style={s.footer}>
          {adminToken ? (
            <Pressable
              onPress={handleDeleteItem}
              disabled={saveDraftLocked || isSaving || deleting}
              style={[s.deleteBtn, { backgroundColor: colors.destructive + "18", borderColor: colors.destructive + "44", opacity: saveDraftLocked || isSaving || deleting ? 0.4 : 1 }]}
              accessibilityLabel="Delete this part"
            >
              {deleting
                ? <ActivityIndicator size="small" color={colors.destructive} />
                : <Feather name="trash-2" size={14} color={colors.destructive} />}
            </Pressable>
          ) : null}
          <Pressable
            onPress={handleExitPress}
            disabled={saveDraftLocked}
            style={[s.cancelBtn, { borderColor: colors.border, opacity: saveDraftLocked ? 0.45 : 1 }]}
            accessibilityLabel="Cancel"
          >
            <Text style={[s.cancelBtnText, { color: colors.foreground }]}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={handleSave}
            disabled={saveDraftLocked || isSaving || sizeSaving === "saving" || expandedDescSaving === "saving" || (!hasChanges && saveStatus !== "error")}
            style={[
              s.saveBtn,
              { backgroundColor: saveDraftLocked || isSaving || sizeSaving === "saving" || expandedDescSaving === "saving" || (!hasChanges && saveStatus !== "error") ? colors.muted : colors.primary },
            ]}
            accessibilityLabel="Save Details"
          >
            {isSaving ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text
                style={[
                  s.saveBtnText,
                  { color: saveDraftLocked || isSaving || sizeSaving === "saving" || expandedDescSaving === "saving" || (!hasChanges && saveStatus !== "error") ? colors.mutedForeground : colors.primaryForeground },
                ]}
              >
                Save Details
              </Text>
            )}
          </Pressable>
          </View>
          {deleteErrorMsg ? (
            <Text testID="delete-error-msg" style={[s.deleteErrorText, { color: colors.destructive }]}>{deleteErrorMsg}</Text>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={discardDialogVisible}
        title="Discard changes?"
        message="Your edits will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        destructive
        onConfirm={discardChanges}
        onCancel={keepEditing}
      />

      {/* Barcode scanner modal — native only */}
      {Platform.OS !== "web" ? (
        <Modal
          visible={scannerOpen && !saveDraftLocked}
          animationType="slide"
          onRequestClose={() => setScannerOpen(false)}
        >
          <View style={s.scanModal}>
            <CameraView
              style={StyleSheet.absoluteFill}
              onBarcodeScanned={handleBarcodeScanned}
              barcodeScannerSettings={{
                barcodeTypes: ["ean13", "ean8", "code128", "code39", "upc_a", "upc_e", "qr"],
              }}
            />
            {/* Viewfinder overlay */}
            <View style={s.scanOverlay}>
              <View style={s.scanHeader}>
                <Pressable onPress={() => setScannerOpen(false)} style={s.scanCloseBtn}>
                  <Feather name="x" size={20} color="#fff" />
                </Pressable>
                <Text style={s.scanTitle}>Scan Barcode</Text>
                <View style={{ width: 40 }} />
              </View>
              <View style={s.viewfinderWrapper}>
                <View style={s.viewfinder}>
                  <View style={[s.vfCorner, s.vfTL]} />
                  <View style={[s.vfCorner, s.vfTR]} />
                  <View style={[s.vfCorner, s.vfBL]} />
                  <View style={[s.vfCorner, s.vfBR]} />
                </View>
              </View>
              <Text style={s.scanHint}>Point at a barcode to add it automatically</Text>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Measure modal — AI Vision estimate */}
      {Platform.OS === "ios" ? (
        <MeasurePartScreen
          visible={measureOpen}
          onClose={() => setMeasureOpen(false)}
          onConfirm={handleMeasureConfirm}
          {...(existingDims !== undefined ? { initialDims: existingDims } : {})}
          adminToken={adminToken ?? ""}
        />
      ) : null}

    </SafeAreaView>
  );
}

const CORNER = 20;
const CORNER_W = 3;

const s = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 8,
  },
  headerBack: { minWidth: 60 },
  headerBackText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 17, fontFamily: "Inter_700Bold" },
  headerSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 3,
  },
  statusText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  scroll: { padding: 16, paddingBottom: 32 },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  fieldHint: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic", marginBottom: 10, lineHeight: 16 },
  fieldErrorRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  retryText: { fontSize: 12, fontFamily: "Inter_700Bold", textDecorationLine: "underline" },
  descInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    minHeight: 80,
    textAlignVertical: "top",
    lineHeight: 20,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    gap: 6,
  },
  chipText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  chipRemove: { fontSize: 11 },
  emptyHint: { fontSize: 13, fontFamily: "Inter_400Regular", fontStyle: "italic" },
  addRow: { flexDirection: "row", gap: 8 },
  addInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  scanBtn: {
    width: 44,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, justifyContent: "center" },
  addBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  // Dimensions
  dimHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  measureBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  measureBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  dimGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  dimField: { width: "47%" },
  dimLabel: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  dimInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  readOnlyValue: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  dimSummary: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginTop: 8,
    textAlign: "center",
    letterSpacing: 0.3,
  },
  errorBanner: { marginTop: 16, borderRadius: 8, borderWidth: 1, padding: 12 },
  errorText: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  footer: { flexDirection: "row", padding: 16, gap: 10 },
  deleteErrorText: { fontSize: 12, fontFamily: "Inter_500Medium", textAlign: "center", paddingHorizontal: 16, paddingBottom: 10 },
  deleteBtn: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 8, paddingVertical: 14, paddingHorizontal: 12 },
  cancelBtn: { flex: 1, borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: "center" },
  cancelBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  saveBtn: { flex: 2, borderRadius: 8, paddingVertical: 14, alignItems: "center" },
  saveBtnText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  backBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  backBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  // Scanner modal
  scanModal: { flex: 1, backgroundColor: "#000" },
  scanOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "space-between",
    paddingBottom: 48,
  },
  scanHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 16,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  scanCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  scanTitle: { color: "#fff", fontSize: 17, fontFamily: "Inter_600SemiBold" },
  viewfinderWrapper: { flex: 1, alignItems: "center", justifyContent: "center" },
  viewfinder: { width: 260, height: 160, position: "relative" },
  vfCorner: {
    position: "absolute",
    width: CORNER,
    height: CORNER,
    borderColor: "#fff",
  },
  vfTL: { top: 0, left: 0, borderTopWidth: CORNER_W, borderLeftWidth: CORNER_W },
  vfTR: { top: 0, right: 0, borderTopWidth: CORNER_W, borderRightWidth: CORNER_W },
  vfBL: { bottom: 0, left: 0, borderBottomWidth: CORNER_W, borderLeftWidth: CORNER_W },
  vfBR: { bottom: 0, right: 0, borderBottomWidth: CORNER_W, borderRightWidth: CORNER_W },
  scanHint: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 32,
  },
  photoSlots: { gap: 16, marginBottom: 8 },
});
