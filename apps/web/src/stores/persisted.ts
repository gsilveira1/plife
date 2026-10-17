import type { Mutate, StoreApi, UseBoundStore } from 'zustand';
import type { StateStorage } from 'zustand/middleware';

/** Zustand store with the `persist` API (`store.persist.hasHydrated()`). */
export type PersistedStore<T> = UseBoundStore<Mutate<StoreApi<T>, [['zustand/persist', unknown]]>>;

/** In-memory storage for tests and for environments without IndexedDB. */
export function memoryStorage(): StateStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}
