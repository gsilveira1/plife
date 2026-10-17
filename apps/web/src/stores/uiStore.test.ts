import { describe, expect, it, vi } from 'vitest';
import { applyThemeToDocument, createUiStore, THEME_STORAGE_KEY } from './uiStore.ts';

describe('uiStore', () => {
  it('pushes and dismisses toasts', () => {
    const store = createUiStore(undefined);
    const id = store.getState().pushToast('Olá', 'success');
    expect(store.getState().toasts).toHaveLength(1);
    expect(store.getState().toasts[0]).toMatchObject({
      id,
      kind: 'success',
      message: 'Olá',
      durationMs: 4000,
    });
    store.getState().dismissToast(id);
    expect(store.getState().toasts).toHaveLength(0);
  });

  it('keeps error toasts until the user closes them, also with an explicit duration', () => {
    const store = createUiStore(undefined);
    store.getState().pushToast('x', 'error');
    store.getState().pushToast('y', 'error', 3000);
    expect(store.getState().toasts.map((toast) => toast.durationMs)).toEqual([0, 0]);
  });

  it('opens and closes a modal by id', () => {
    const store = createUiStore(undefined);
    store.getState().openModal('discard');
    expect(store.getState().modalId).toBe('discard');
    store.getState().closeModal();
    expect(store.getState().modalId).toBeNull();
  });

  it('stores the theme and applies it to the document', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    const store = createUiStore(storage);
    expect(store.getState().theme).toBe('system');
    store.getState().setTheme('dark');
    expect(map.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(createUiStore(storage).getState().theme).toBe('dark');
  });

  it('changes the theme-color meta tag with the theme', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.dataset.light = 'hsl(168 70% 26%)';
    meta.dataset.dark = 'hsl(220 18% 9%)';
    meta.content = meta.dataset.light;
    document.head.append(meta);
    try {
      applyThemeToDocument('dark');
      expect(meta.content).toBe('hsl(220 18% 9%)');
      applyThemeToDocument('light');
      expect(meta.content).toBe('hsl(168 70% 26%)');
    } finally {
      meta.remove();
    }
  });

  it('resolves the system theme with matchMedia', () => {
    applyThemeToDocument('system');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('holds the update callback and runs it on apply', async () => {
    const store = createUiStore(undefined);
    const apply = vi.fn(async () => undefined);
    store.getState().setUpdateAvailable(apply);
    expect(store.getState().updateAvailable).toBe(true);
    await store.getState().applyUpdate();
    expect(apply).toHaveBeenCalled();
    store.getState().dismissUpdate();
    expect(store.getState().updateAvailable).toBe(false);
  });

  it('reports a failed update with a toast and a log', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = createUiStore(undefined);
    store.getState().setUpdateAvailable(async () => {
      throw new Error('sw');
    });
    await store.getState().applyUpdate();
    expect(store.getState().toasts).toHaveLength(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
