import { useAuth } from "@clerk/expo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { FilterValues } from "@/components/FilterPanel";
import {
  createSavedFilterPreset,
  parseSavedFilters,
  type SavedFilterPreset,
  savedFiltersStorageKey,
  serializeSavedFilters,
} from "@/utils/savedFilters";
import { reportStorageError } from "@/utils/storageErrorReporter";

type SavedFiltersStatus = "idle" | "loading" | "ready" | "error";
interface SavedFiltersState {
  userId: string | null;
  status: SavedFiltersStatus;
  presets: Array<SavedFilterPreset>;
  error: string | null;
}
interface SavedFiltersIdentity {
  userId: string | null;
  generation: number;
}

const EMPTY_STATE: SavedFiltersState = {
  userId: null,
  status: "idle",
  presets: [],
  error: null,
};
const writeQueues = new Map<string, Promise<void>>();

function serializeForUser<T>(userId: string, operation: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  const tracked = next.then(() => {}, () => {});
  writeQueues.set(userId, tracked);
  void tracked.finally(() => {
    if (writeQueues.get(userId) === tracked) writeQueues.delete(userId);
  });
  return next;
}

export function useSavedFilters() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const activeUserId = isLoaded && isSignedIn ? userId ?? null : null;
  const [state, setState] = useState<SavedFiltersState>(EMPTY_STATE);
  const stateRef = useRef(state);
  const identityRef = useRef<SavedFiltersIdentity>({ userId: null, generation: 0 });
  const mountedRef = useRef(true);
  const publish = useCallback((next: SavedFiltersState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const isCurrent = useCallback((identity: SavedFiltersIdentity) =>
    mountedRef.current &&
    identity.userId !== null &&
    identityRef.current.userId === identity.userId &&
    identityRef.current.generation === identity.generation, []);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (identityRef.current.userId === activeUserId) return;
    const identity: SavedFiltersIdentity = {
      userId: activeUserId,
      generation: identityRef.current.generation + 1,
    };
    identityRef.current = identity;
    publish({
      userId: activeUserId,
      status: activeUserId ? "loading" : "idle",
      presets: [],
      error: null,
    });
    if (!activeUserId) return;

    void serializeForUser(activeUserId, async () => {
      const raw = await AsyncStorage.getItem(savedFiltersStorageKey(activeUserId));
      return parseSavedFilters(raw);
    }).then((presets) => {
      if (isCurrent(identity)) {
        publish({ userId: activeUserId, status: "ready", presets, error: null });
      }
    }).catch((error: unknown) => {
      reportStorageError("Could not load saved filters", error);
      if (isCurrent(identity)) {
        publish({
          userId: activeUserId,
          status: "error",
          presets: [],
          error: "Saved filters could not be loaded. Try again later.",
        });
      }
    });
  }, [activeUserId, isCurrent, publish]);

  const persist = useCallback(async (
    nextPresets: Array<SavedFilterPreset>,
    userIdToWrite: string,
    identity: SavedFiltersIdentity,
  ) => {
    if (!isCurrent(identity)) throw new Error("The signed-in account changed. Please try again.");
    await AsyncStorage.setItem(
      savedFiltersStorageKey(userIdToWrite),
      serializeSavedFilters(nextPresets),
    );
    if (isCurrent(identity)) {
      publish({ userId: userIdToWrite, status: "ready", presets: nextPresets, error: null });
    }
  }, [isCurrent, publish]);

  const save = useCallback(async (name: string, filters: FilterValues) => {
    const current = stateRef.current;
    const saveUserId = activeUserId;
    const identity = identityRef.current;
    if (!saveUserId || current.userId !== saveUserId || current.status !== "ready") {
      throw new Error("Saved filters are not ready yet. Please try again.");
    }
    try {
      await serializeForUser(saveUserId, async () => {
        if (!isCurrent(identity)) throw new Error("The signed-in account changed. Please try again.");
        const existing = stateRef.current.userId === saveUserId
          ? stateRef.current.presets
          : [];
        const preset = createSavedFilterPreset(name, filters);
        if (existing.some((item) => item.name.toLocaleLowerCase() === preset.name.toLocaleLowerCase())) {
          throw new Error("A saved filter already uses that name.");
        }
        await persist([preset, ...existing], saveUserId, identity);
      });
    } catch (error) {
      reportStorageError("Could not save filter set", error);
      if (isCurrent(identity)) {
        publish({ ...stateRef.current, error: error instanceof Error ? error.message : "Could not save filter set." });
      }
      throw error;
    }
  }, [activeUserId, isCurrent, persist, publish]);

  const remove = useCallback(async (presetId: string) => {
    const saveUserId = activeUserId;
    const identity = identityRef.current;
    const current = stateRef.current;
    if (!saveUserId || current.userId !== saveUserId || current.status !== "ready") {
      throw new Error("Saved filters are not ready yet. Please try again.");
    }
    try {
      await serializeForUser(saveUserId, async () => {
        if (!isCurrent(identity)) throw new Error("The signed-in account changed. Please try again.");
        const existing = stateRef.current.userId === saveUserId
          ? stateRef.current.presets
          : [];
        await persist(existing.filter((item) => item.id !== presetId), saveUserId, identity);
      });
    } catch (error) {
      reportStorageError("Could not delete saved filter", error);
      if (isCurrent(identity)) {
        publish({ ...stateRef.current, error: "Could not delete saved filter. Please try again." });
      }
      throw error;
    }
  }, [activeUserId, isCurrent, persist, publish]);

  const currentState = state.userId === activeUserId ? state : EMPTY_STATE;
  return {
    presets: currentState.presets,
    status: isLoaded ? currentState.status : "loading",
    error: currentState.error,
    isAvailable: Boolean(activeUserId),
    save,
    remove,
  };
}
