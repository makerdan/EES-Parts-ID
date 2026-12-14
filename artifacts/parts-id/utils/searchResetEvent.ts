import type { InventoryItem } from "@workspace/api-client-react";

type Listener = () => void;
type SearchRefreshListener = (item?: InventoryItem) => void;

const listeners = new Set<Listener>();
const searchRefreshListeners = new Set<SearchRefreshListener>();

export const searchResetEvent = {
  emit() {
    listeners.forEach(fn => fn());
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export const searchRefreshEvent = {
  emit(item?: InventoryItem) {
    searchRefreshListeners.forEach(fn => fn(item));
  },
  subscribe(fn: SearchRefreshListener): () => void {
    searchRefreshListeners.add(fn);
    return () => searchRefreshListeners.delete(fn);
  },
};
