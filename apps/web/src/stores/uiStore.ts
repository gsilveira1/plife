/**
 * UI state shared by the islands: toasts, the active modal, the theme, and the PWA update prompt.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';

export type ToastKind = 'info' | 'success' | 'error' | 'warning';

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
  /** Milliseconds. 0 keeps the toast until the user dismisses it. Error toasts always use 0 (WCAG 2.2.1). */
  durationMs: number;
}

export type Theme = 'light' | 'dark' | 'system';

export interface UiState {
  toasts: Toast[];
  modalId: string | null;
  theme: Theme;
  updateAvailable: boolean;
  offlineReady: boolean;
}

export interface UiActions {
  pushToast: (message: string, kind?: ToastKind, durationMs?: number) => string;
  dismissToast: (id: string) => void;
  openModal: (id: string) => void;
  closeModal: () => void;
  setTheme: (theme: Theme) => void;
  setUpdateAvailable: (apply: () => Promise<void>) => void;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  setOfflineReady: (ready: boolean) => void;
}

export type UiStore = UiState & UiActions;

export const THEME_STORAGE_KEY = 'personallife:theme';

let seq = 0;

export function applyThemeToDocument(
  theme: Theme,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc) return;
  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
  doc.documentElement.dataset.theme = resolved;
  // Base.astro puts the light and dark colors of the area on the meta tag.
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const color = meta?.dataset[resolved];
  if (meta && color) meta.content = color;
}

export function readStoredTheme(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined'
    ? localStorage
    : undefined,
): Theme {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  } catch (error) {
    console.warn('[ui] cannot read the stored theme', error);
    return 'system';
  }
}

export function createUiStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof localStorage !== 'undefined'
    ? localStorage
    : undefined,
): UseBoundStore<StoreApi<UiStore>> {
  let pendingUpdate: (() => Promise<void>) | null = null;

  return create<UiStore>()((set, get) => ({
    toasts: [],
    modalId: null,
    theme: readStoredTheme(storage),
    updateAvailable: false,
    offlineReady: false,

    pushToast: (message, kind = 'info', durationMs = 4000) => {
      seq += 1;
      const id = `toast-${seq}`;
      // An error must stay until the user closes it: the user can need more time to read it.
      const duration = kind === 'error' ? 0 : durationMs;
      set((s) => ({ toasts: [...s.toasts, { id, kind, message, durationMs: duration }] }));
      return id;
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    openModal: (modalId) => set({ modalId }),
    closeModal: () => set({ modalId: null }),
    setTheme: (theme) => {
      set({ theme });
      applyThemeToDocument(theme);
      try {
        storage?.setItem(THEME_STORAGE_KEY, theme);
      } catch (error) {
        console.warn('[ui] cannot store the theme', error);
      }
    },
    setUpdateAvailable: (apply) => {
      pendingUpdate = apply;
      set({ updateAvailable: true });
    },
    applyUpdate: async () => {
      const apply = pendingUpdate;
      if (!apply) return;
      try {
        await apply();
      } catch (error) {
        console.error('[pwa] update failed', error);
        get().pushToast('common.unknownError', 'error');
      }
    },
    dismissUpdate: () => set({ updateAvailable: false }),
    setOfflineReady: (offlineReady) => set({ offlineReady }),
  }));
}
