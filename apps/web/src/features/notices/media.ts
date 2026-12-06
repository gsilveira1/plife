/**
 * The phone layout of the notice panel: below the `md` breakpoint of the shell (48rem), the panel covers
 * the screen and is a modal dialog (AV-W1).
 */
import { useSyncExternalStore } from 'react';

export const PHONE_QUERY = '(max-width: 47.99rem)';

function phoneQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(PHONE_QUERY);
}

function subscribe(onChange: () => void): () => void {
  const query = phoneQuery();
  if (!query || typeof query.addEventListener !== 'function') return () => undefined;
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True when the viewport is narrower than the `md` breakpoint. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => phoneQuery()?.matches ?? false,
    () => false,
  );
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps the Tab focus inside `container`: Tab on the last item goes to the first item, and Shift+Tab on
 * the first item goes to the last item. Returns true when it moved the focus.
 */
export function trapTab(container: HTMLElement, event: { shiftKey: boolean }): boolean {
  const items = [...container.querySelectorAll<HTMLElement>(TABBABLE)];
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return false;
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && items.includes(active);
  if (event.shiftKey && (!inside || active === first)) {
    last.focus();
    return true;
  }
  if (!event.shiftKey && (!inside || active === last)) {
    first.focus();
    return true;
  }
  return false;
}
