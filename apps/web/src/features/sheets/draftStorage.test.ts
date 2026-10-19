import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersonalLifeDb } from '../../offline/db.ts';
import { emptyBuilder } from './builder.ts';
import { clearDraft, draftKey, loadDraft, saveDraft, useAutosaveDraft } from './draftStorage.ts';

let counter = 0;
const freshDb = () => {
  counter += 1;
  const db = new PersonalLifeDb(`test-drafts-${counter}`);
  return () => db;
};

afterEach(() => vi.useRealTimers());

describe('draft storage', () => {
  it('builds one key for each sheet or new sheet of a client', () => {
    expect(draftKey({ sheetId: 's1' })).toBe('personallife:sheet-draft:sheet:s1');
    expect(draftKey({ clientId: 'c1' })).toBe('personallife:sheet-draft:new:c1');
  });

  it('saves, loads, and clears a draft', async () => {
    const db = freshDb();
    const state = { ...emptyBuilder(), name: 'Rascunho' };
    expect(await loadDraft('k', db)).toBeNull();
    await saveDraft('k', { state, version: 2, updatedAt: 123 }, db);
    expect(await loadDraft('k', db)).toEqual({ state, version: 2, updatedAt: 123 });
    await clearDraft('k', db);
    expect(await loadDraft('k', db)).toBeNull();
  });

  it('ignores a cache row that is not a draft', async () => {
    const db = freshDb();
    await db().cache.put({ key: 'k', value: 'not a draft', updatedAt: 1 });
    expect(await loadDraft('k', db)).toBeNull();
  });

  it('useAutosaveDraft writes after the debounce, not on the first render', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const db = freshDb();
    const initial = emptyBuilder();
    const { rerender } = renderHook(
      ({ state }) => useAutosaveDraft('k', state, null, true, 100, db),
      { initialProps: { state: initial } },
    );
    await vi.advanceTimersByTimeAsync(200);
    expect(await loadDraft('k', db)).toBeNull();
    rerender({ state: { ...initial, name: 'Mudou' } });
    await vi.advanceTimersByTimeAsync(50);
    expect(await loadDraft('k', db)).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect((await loadDraft('k', db))?.state.name).toBe('Mudou');
  });

  it('useAutosaveDraft stays off when disabled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const db = freshDb();
    const initial = emptyBuilder();
    const { rerender } = renderHook(
      ({ state }) => useAutosaveDraft('k', state, null, false, 100, db),
      { initialProps: { state: initial } },
    );
    rerender({ state: { ...initial, name: 'Mudou' } });
    await vi.advanceTimersByTimeAsync(300);
    expect(await loadDraft('k', db)).toBeNull();
  });

  it('useAutosaveDraft.stopAndClear deletes the draft and blocks the pending timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const db = freshDb();
    const initial = emptyBuilder();
    const { rerender, result } = renderHook(
      ({ state }) => useAutosaveDraft('k', state, null, true, 100, db),
      { initialProps: { state: initial } },
    );
    rerender({ state: { ...initial, name: 'Primeiro' } });
    await vi.advanceTimersByTimeAsync(150);
    expect((await loadDraft('k', db))?.state.name).toBe('Primeiro');
    rerender({ state: { ...initial, name: 'Pendente' } });
    await result.current.stopAndClear();
    expect(await loadDraft('k', db)).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(await loadDraft('k', db)).toBeNull();
    // A later change also does not write: the builder is about to close.
    rerender({ state: { ...initial, name: 'Depois' } });
    await vi.advanceTimersByTimeAsync(300);
    expect(await loadDraft('k', db)).toBeNull();
  });

  it('useAutosaveDraft.stopAndClear waits for a write in progress before the delete', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const real = freshDb()();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const put = real.cache.put.bind(real.cache);
    // The first write stays in progress until the test releases it.
    const slowPut = (row: Parameters<typeof put>[0]) => gate.then(() => put(row));
    vi.spyOn(real.cache, 'put').mockImplementationOnce(slowPut as unknown as typeof put);
    const db = () => real;
    const initial = emptyBuilder();
    const { rerender, result } = renderHook(
      ({ state }) => useAutosaveDraft('k', state, null, true, 100, db),
      { initialProps: { state: initial } },
    );
    rerender({ state: { ...initial, name: 'Lento' } });
    await vi.advanceTimersByTimeAsync(150);
    const cleared = result.current.stopAndClear();
    release();
    await cleared;
    expect(await loadDraft('k', db)).toBeNull();
  });
});
