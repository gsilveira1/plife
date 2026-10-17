/**
 * Draft of the anamnesis answers (section 6.2), so the client does not lose answers on a reload.
 * Typed skeleton persisted in IndexedDB; wave 2 adds the form logic.
 */
import { create, type StoreApi } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { memoryStorage, type PersistedStore } from './persisted.ts';

export type AnswerValue = string | number | boolean | string[] | null;

export interface AnamnesisDraftState {
  /** Link token of the anamnesis the draft belongs to. */
  linkToken: string | null;
  templateVersion: number | null;
  answers: Record<string, AnswerValue>;
  updatedAt: number | null;
}

export interface AnamnesisDraftMutators {
  begin: (linkToken: string, templateVersion: number) => void;
  setAnswer: (questionId: string, value: AnswerValue) => void;
  clear: () => void;
}

export type AnamnesisDraftStore = AnamnesisDraftState & AnamnesisDraftMutators;

export const ANAMNESIS_DRAFT_STORAGE_KEY = 'personallife:anamnesis-draft';

const initial: AnamnesisDraftState = {
  linkToken: null,
  templateVersion: null,
  answers: {},
  updatedAt: null,
};

export function createAnamnesisDraftStore(
  storage: StateStorage = memoryStorage(),
  storageKey = ANAMNESIS_DRAFT_STORAGE_KEY,
): PersistedStore<AnamnesisDraftStore> {
  const creator = (set: StoreApi<AnamnesisDraftStore>['setState']): AnamnesisDraftStore => ({
    ...initial,
    begin: (linkToken, templateVersion) =>
      set((s) =>
        s.linkToken === linkToken && s.templateVersion === templateVersion
          ? {}
          : { linkToken, templateVersion, answers: {}, updatedAt: Date.now() },
      ),
    setAnswer: (questionId, value) =>
      set((s) => ({ answers: { ...s.answers, [questionId]: value }, updatedAt: Date.now() })),
    clear: () => set({ ...initial }),
  });
  return create<AnamnesisDraftStore>()(
    persist(creator, {
      name: storageKey,
      storage: createJSONStorage(() => storage),
      onRehydrateStorage: () => (_s, error) => {
        if (error) console.error('[anamnesisDraft] failed to read the persisted draft', error);
      },
    }),
  );
}
