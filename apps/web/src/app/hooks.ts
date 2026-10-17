import { useStore } from 'zustand';
import { getContainer } from '../services/container.ts';
import type { AuthStore } from '../stores/authStore.ts';
import type { LinkSessionStore } from '../stores/linkSessionStore.ts';
import type { SyncStore } from '../stores/syncStore.ts';
import type { UiStore } from '../stores/uiStore.ts';

export function useAuth<T = AuthStore>(
  selector: (s: AuthStore) => T = (s) => s as unknown as T,
): T {
  return useStore(getContainer().authStore, selector);
}

export function useLinkSession<T = LinkSessionStore>(
  selector: (s: LinkSessionStore) => T = (s) => s as unknown as T,
): T {
  return useStore(getContainer().linkSessionStore, selector);
}

export function useSync<T = SyncStore>(
  selector: (s: SyncStore) => T = (s) => s as unknown as T,
): T {
  return useStore(getContainer().syncStore, selector);
}

export function useUi<T = UiStore>(selector: (s: UiStore) => T = (s) => s as unknown as T): T {
  return useStore(getContainer().uiStore, selector);
}
