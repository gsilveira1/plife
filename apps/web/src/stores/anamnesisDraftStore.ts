/**
 * Draft of the anamnesis answers (section 6.2), so the client does not lose answers on a reload or on
 * a connection loss. Persisted in IndexedDB, keyed by the link token; a draft of another link or of
 * another template version is discarded. The submission itself goes online only (RN19, single send).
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
  /** Index of the section the client is on, so a reload returns to the same place. */
  sectionIndex: number;
  /** True after the client opened the review step once. */
  reviewed: boolean;
  updatedAt: number | null;
}

export interface AnamnesisDraftMutators {
  /** Opens the draft of a link. A different link or template version starts an empty draft. */
  begin: (linkToken: string, templateVersion: number) => void;
  setAnswer: (questionId: string, value: AnswerValue) => void;
  removeAnswer: (questionId: string) => void;
  setSectionIndex: (index: number) => void;
  setReviewed: (reviewed: boolean) => void;
  clear: () => void;
}

export interface AnamnesisDraftSelectors {
  /** True when the persisted draft belongs to this link and has at least one answer. */
  hasDraftFor: (linkToken: string, templateVersion: number) => boolean;
  /** Answers without `null` values, in the shape the API accepts. */
  filledAnswers: () => Record<string, Exclude<AnswerValue, null>>;
}

export type AnamnesisDraftStore = AnamnesisDraftState &
  AnamnesisDraftMutators &
  AnamnesisDraftSelectors;

export const ANAMNESIS_DRAFT_STORAGE_KEY = 'personallife:anamnesis-draft';

const initial: AnamnesisDraftState = {
  linkToken: null,
  templateVersion: null,
  answers: {},
  sectionIndex: 0,
  reviewed: false,
  updatedAt: null,
};

export function createAnamnesisDraftStore(
  storage: StateStorage = memoryStorage(),
  storageKey = ANAMNESIS_DRAFT_STORAGE_KEY,
  now: () => number = () => Date.now(),
): PersistedStore<AnamnesisDraftStore> {
  const creator = (
    set: StoreApi<AnamnesisDraftStore>['setState'],
    get: StoreApi<AnamnesisDraftStore>['getState'],
  ): AnamnesisDraftStore => ({
    ...initial,
    begin: (linkToken, templateVersion) =>
      set((s) =>
        s.linkToken === linkToken && s.templateVersion === templateVersion
          ? {}
          : { ...initial, linkToken, templateVersion, updatedAt: now() },
      ),
    setAnswer: (questionId, value) =>
      set((s) => ({ answers: { ...s.answers, [questionId]: value }, updatedAt: now() })),
    removeAnswer: (questionId) =>
      set((s) => {
        if (!(questionId in s.answers)) return {};
        const answers = { ...s.answers };
        delete answers[questionId];
        return { answers, updatedAt: now() };
      }),
    setSectionIndex: (index) => set({ sectionIndex: Math.max(0, index) }),
    setReviewed: (reviewed) => set({ reviewed }),
    clear: () => set({ ...initial }),

    hasDraftFor: (linkToken, templateVersion) => {
      const s = get();
      return (
        s.linkToken === linkToken &&
        s.templateVersion === templateVersion &&
        Object.values(s.answers).some((value) => value !== null)
      );
    },
    filledAnswers: () => {
      const out: Record<string, Exclude<AnswerValue, null>> = {};
      for (const [id, value] of Object.entries(get().answers)) {
        if (value !== null) out[id] = value;
      }
      return out;
    },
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
