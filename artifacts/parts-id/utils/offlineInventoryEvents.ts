// Publish only after a successful commit. Shared by the native store and Map;
// no SQLite import here, so the web bundle remains native-module free.
const listeners = new Set<() => void>();

export function subscribeOfflineInventory(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyOfflineInventoryChanged(): void {
  for (const listener of listeners) listener();
}
