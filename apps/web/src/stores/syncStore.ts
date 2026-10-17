/**
 * Online/offline state, the size of the outbox, and the result of the last flush.
 * The container binds the outbox to the current link session (finding A2): a flush of the `link`
 * scope sends only the entries of that session, with an http client that sends its token.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { FlushResult, OutboxDeps } from '../offline/outbox.ts';
import type { HttpClient } from '../services/http.ts';
import type { Telemetry } from '../services/telemetry.ts';

export interface OutboxBinding {
  /** Key of the link session that owns the new entries and that may send them, or null. */
  owner: () => string | null;
  /** Http client that sends with the token of the link session `owner`. */
  httpFor: (owner: string) => HttpClient;
  telemetry: Telemetry;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncState {
  online: boolean;
  pendingCount: number;
  status: SyncStatus;
  lastResult: FlushResult | null;
  lastSyncAt: number | null;
  binding: OutboxBinding | null;
}

export interface SyncMutators {
  setOnline: (online: boolean) => void;
  setPendingCount: (count: number) => void;
  applyResult: (result: FlushResult) => void;
  bindOutbox: (binding: OutboxBinding) => void;
}

export interface SyncSelectors {
  /** Key of the link session that owns the outbox entries of this page, or null. */
  outboxOwner: () => string | null;
}

export interface SyncActions {
  /** Runs the outbox flush with the given ports and records the result. Never throws. */
  runFlush: (
    flush: (deps: OutboxDeps) => Promise<FlushResult>,
    deps: OutboxDeps,
  ) => Promise<FlushResult>;
}

export type SyncStore = SyncState & SyncMutators & SyncSelectors & SyncActions;

export function createSyncStore(
  now: () => number = () => Date.now(),
): UseBoundStore<StoreApi<SyncStore>> {
  return create<SyncStore>()((set, get) => ({
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pendingCount: 0,
    status: 'idle',
    lastResult: null,
    lastSyncAt: null,
    binding: null,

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
    bindOutbox: (binding) => set({ binding }),

    outboxOwner: () => get().binding?.owner() ?? null,

    runFlush: async (flush, deps) => {
      set({ status: 'syncing' });
      const binding = get().binding;
      try {
        let bound: OutboxDeps = deps;
        if (binding) {
          bound = { ...bound, telemetry: deps.telemetry ?? binding.telemetry };
          if (deps.scope === 'link' && deps.owner === undefined) {
            const owner = binding.owner();
            bound = { ...bound, owner, http: owner ? binding.httpFor(owner) : deps.http };
          }
        }
        const result = await flush({
          ...bound,
          onProgress: (pending) => set({ pendingCount: pending }),
        });
        get().applyResult(result);
        return result;
      } catch (error) {
        // An unexpected failure (for example IndexedDB unavailable) is reported, not hidden.
        if (binding) binding.telemetry.trackError(error, { component: 'sync.flush' });
        else console.error('[sync] flush failed', error);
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
