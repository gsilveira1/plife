import { describe, expect, it, vi } from 'vitest';
import { createDexieStorage, PersonalLifeDb } from '../offline/db.ts';
import { createAnamnesisDraftStore } from './anamnesisDraftStore.ts';
import { memoryStorage } from './persisted.ts';

describe('anamnesisDraftStore', () => {
  it('begin keeps the draft of the same link and version, and resets for another one', () => {
    const store = createAnamnesisDraftStore();
    store.getState().begin('tok', 1);
    store.getState().setAnswer('q1', true);
    store.getState().setSectionIndex(2);
    store.getState().begin('tok', 1);
    expect(store.getState().answers).toEqual({ q1: true });
    expect(store.getState().sectionIndex).toBe(2);
    store.getState().begin('tok', 2);
    expect(store.getState().answers).toEqual({});
    expect(store.getState().sectionIndex).toBe(0);
    store.getState().setAnswer('q1', 'x');
    store.getState().begin('other', 2);
    expect(store.getState().answers).toEqual({});
  });

  it('removes answers, reports a draft, and filters null values for the API', () => {
    const store = createAnamnesisDraftStore();
    store.getState().begin('tok', 1);
    expect(store.getState().hasDraftFor('tok', 1)).toBe(false);
    store.getState().setAnswer('a', 'sim');
    store.getState().setAnswer('b', null);
    store.getState().setAnswer('c', ['x']);
    expect(store.getState().hasDraftFor('tok', 1)).toBe(true);
    expect(store.getState().hasDraftFor('tok', 9)).toBe(false);
    expect(store.getState().filledAnswers()).toEqual({ a: 'sim', c: ['x'] });
    store.getState().removeAnswer('a');
    store.getState().removeAnswer('zzz');
    expect(store.getState().answers).toEqual({ b: null, c: ['x'] });
    store.getState().setReviewed(true);
    expect(store.getState().reviewed).toBe(true);
    store.getState().clear();
    expect(store.getState().linkToken).toBeNull();
    expect(store.getState().reviewed).toBe(false);
  });

  it('survives a reload: a new store over the same storage restores the answers and the section', async () => {
    const storage = memoryStorage();
    const first = createAnamnesisDraftStore(storage, 'test:draft');
    await vi.waitFor(() => expect(first.persist.hasHydrated()).toBe(true));
    first.getState().begin('tok', 3);
    first.getState().setAnswer('parq.heart', false);
    first.getState().setSectionIndex(1);
    await vi.waitFor(async () =>
      expect(await storage.getItem('test:draft')).toContain('"parq.heart"'),
    );
    const second = createAnamnesisDraftStore(storage, 'test:draft');
    await vi.waitFor(() => expect(second.persist.hasHydrated()).toBe(true));
    expect(second.getState().hasDraftFor('tok', 3)).toBe(true);
    expect(second.getState().answers).toEqual({ 'parq.heart': false });
    expect(second.getState().sectionIndex).toBe(1);
  });

  it('persists the draft in IndexedDB through the Dexie storage', async () => {
    const db = new PersonalLifeDb('persist-anamnesis-draft');
    const storage = createDexieStorage(() => db);
    const store = createAnamnesisDraftStore(storage, 'test:draft-idb');
    await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
    store.getState().begin('tok', 2);
    store.getState().setAnswer('q9', ['a', 'b']);
    await vi.waitFor(async () => expect(await storage.getItem('test:draft-idb')).toContain('"q9"'));
  });
});
