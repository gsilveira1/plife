/**
 * Online/offline state, the size of the outbox, and the result of the last flush.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { FlushResult, OutboxDeps } from '../offline/outbox.ts';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncState {
  online: boolean;
  pendingCount: number;
  status: SyncStatus;
  lastResult: FlushResult | null;
  lastSyncAt: number | null;
}

export interface SyncMutators {
  setOnline: (online: boolean) => void;
  setPendingCount: (count: number) => void;
  applyResult: (result: FlushResult) => void;
}

export interface SyncActions {
  /** Runs the outbox flush with the given ports and records the result. Never throws. */
  runFlush: (
    flush: (deps: OutboxDeps) => Promise<FlushResult>,
    deps: OutboxDeps,
  ) => Promise<FlushResult>;
}

export type SyncStore = SyncState & SyncMutators & SyncActions;

export function createSyncStore(
  now: () => number = () => Date.now(),
): UseBoundStore<StoreApi<SyncStore>> {
  return create<SyncStore>()((set, get) => ({
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pendingCount: 0,
    status: 'idle',
    lastResult: null,
    lastSyncAt: null,

    setOnline: (online) => set({ online, status: online ? get().status : 'offline' }),
    setPendingCount: (pendingCount) => set({ pendingCount }),
    applyResult: (result) => {
      const pending = 'pending' in result ? result.pending : 0;
      const status: SyncStatus =
        result.status === 'offline'
          ? 'offline'
          : result.status === 'blocked' || result.status === 'retry-later'
            ? 'error'
            : 'synced';
      set({ lastResult: result, pendingCount: pending, status, lastSyncAt: now() });
    },

    runFlush: async (flush, deps) => {
      set({ status: 'syncing' });
      try {
        const result = await flush({
          ...deps,
          onProgress: (pending) => set({ pendingCount: pending }),
        });
        get().applyResult(result);
        return result;
      } catch (error) {
        // An unexpected failure (for example IndexedDB unavailable) is reported, not hidden.
        console.error('[sync] flush failed', error);
        const result: FlushResult = {
          status: 'blocked',
          sent: 0,
          pending: get().pendingCount,
          entryId: '',
          code: 'INTERNAL',
          message: String(error),
        };
        get().applyResult(result);
        return result;
      }
    },
  }));
}

/** Binds the `online`/`offline` events of the window to the store. Returns the cleanup. */
export function bindOnlineEvents(
  store: UseBoundStore<StoreApi<SyncStore>>,
  target: Window = window,
): () => void {
  const on = () => store.getState().setOnline(true);
  const off = () => store.getState().setOnline(false);
  target.addEventListener('online', on);
  target.addEventListener('offline', off);
  return () => {
    target.removeEventListener('online', on);
    target.removeEventListener('offline', off);
  };
}
