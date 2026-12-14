import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";

import { reportStorageError } from "@/utils/storageErrorReporter";

/**
 * Persists a boolean collapsed/expanded state in AsyncStorage.
 *
 * @param key           AsyncStorage key (use a namespaced string, e.g. "@partsid/my_section")
 * @param defaultValue  Initial value used on first launch (before AsyncStorage responds)
 * @returns [collapsed, toggleCollapsed, setCollapsed, isLoaded]
 *   - collapsed       current collapsed state
 *   - toggleCollapsed flip + persist the state
 *   - setCollapsed    set to a specific value + persist
 *   - isLoaded        true once the AsyncStorage read has resolved (even if no stored value existed).
 *                    Resets to false and re-reads if `key` changes.
 */
export function usePersistedCollapse(
  key: string,
  defaultValue: boolean = true,
): [boolean, () => void, (v: boolean) => void, boolean] {
  const [collapsed, setCollapsedState] = useState<boolean>(defaultValue);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [previousKey, setPreviousKey] = useState(key);
  if (previousKey !== key) {
    setPreviousKey(key);
    setLoadedKey(null);
  }

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key)
      .then(stored => {
        if (!active) return;
        if (stored !== null) {
          setCollapsedState(stored === "1");
        }
        setLoadedKey(key);
      })
      .catch(() => {
        if (active) setLoadedKey(key);
      });
    return () => { active = false; };
  }, [key]);

  const setCollapsed = useCallback(
    (v: boolean) => {
      setCollapsedState(v);
      AsyncStorage.setItem(key, v ? "1" : "0").catch(err => {
        reportStorageError("Could not save section collapse state", err);
      });
    },
    [key],
  );

  const toggleCollapsed = useCallback(() => {
    setCollapsedState(prev => {
      const next = !prev;
      AsyncStorage.setItem(key, next ? "1" : "0").catch(err => {
        reportStorageError("Could not save section collapse state", err);
      });
      return next;
    });
  }, [key]);

  return [collapsed, toggleCollapsed, setCollapsed, loadedKey === key];
}
