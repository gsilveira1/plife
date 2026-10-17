/**
 * Session of the magic link (section 7.5 and 6.4). The session token and the client summary are
 * persisted in IndexedDB keyed by the link token, so the installed PWA keeps the 30-day session.
 */
import { create, type StoreApi } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { ClientModality, LinkType } from '@personallife/contracts/enums';
import { UnlockResponse, type LinkScope } from '@personallife/contracts/links';
import { LINK_SESSIONS_STORAGE_KEY } from '../offline/db.ts';
import { isHttpError } from '../services/http.ts';
import type { StorePorts } from './ports.ts';
import { memoryStorage, type PersistedStore } from './persisted.ts';

export interface LinkSession {
  sessionToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  linkType: LinkType;
  scopes: LinkScope[];
  client: { firstName: string; modality: ClientModality };
  trainerName: string;
  consentRequired: boolean;
}

export type LinkStatus = 'idle' | 'unlocking' | 'locked' | 'ready';

export interface LinkSessionState {
  /** Link token of the current page (from the URL). */
  token: string | null;
  sessions: Record<string, LinkSession>;
  /** Epoch milliseconds until which the PIN is locked, keyed by token (RN15). */
  lockedUntil: Record<string, number>;
  status: LinkStatus;
  /** Remaining attempts reported by the API, when known. */
  remainingAttempts: number | null;
}

export interface LinkSessionMutators {
  selectToken: (token: string) => void;
  setSession: (token: string, session: LinkSession) => void;
  clearSession: (token: string) => void;
  setLock: (token: string, until: number | null) => void;
  setConsentDone: (token: string) => void;
}

export interface LinkSessionSelectors {
  current: () => LinkSession | null;
  lockRemainingMs: () => number;
  hasScope: (scope: LinkScope) => boolean;
}

export interface LinkSessionActions {
  unlock: (pin: string) => Promise<void>;
  consent: (termsVersion: string) => Promise<void>;
  leave: () => void;
}

export type LinkSessionStore = LinkSessionState &
  LinkSessionMutators &
  LinkSessionSelectors &
  LinkSessionActions;

export { LINK_SESSIONS_STORAGE_KEY };
export const PIN_LOCK_MS = 15 * 60 * 1000;

const initial: LinkSessionState = {
  token: null,
  sessions: {},
  lockedUntil: {},
  status: 'idle',
  remainingAttempts: null,
};

export interface LinkSessionOptions {
  storage?: StateStorage;
  now?: () => number;
  storageKey?: string;
}

export function createLinkSessionStore(
  ports: StorePorts,
  options: LinkSessionOptions = {},
): PersistedStore<LinkSessionStore> {
  const now = options.now ?? (() => Date.now());
  const storage = options.storage ?? memoryStorage();

  const creator = (
    set: StoreApi<LinkSessionStore>['setState'],
    get: StoreApi<LinkSessionStore>['getState'],
  ): LinkSessionStore => ({
    ...initial,

    selectToken: (token) => {
      const session = get().sessions[token];
      const valid = session !== undefined && session.expiresAt > now();
      if (session && !valid) get().clearSession(token);
      const locked = (get().lockedUntil[token] ?? 0) > now();
      set({ token, status: valid ? 'ready' : locked ? 'locked' : 'idle' });
    },
    setSession: (token, session) =>
      set((s) => ({
        sessions: { ...s.sessions, [token]: session },
        status: 'ready',
        remainingAttempts: null,
      })),
    clearSession: (token) =>
      set((s) => {
        const sessions = { ...s.sessions };
        delete sessions[token];
        return { sessions, status: s.token === token ? 'idle' : s.status };
      }),
    setLock: (token, until) =>
      set((s) => {
        const lockedUntil = { ...s.lockedUntil };
        if (until === null) delete lockedUntil[token];
        else lockedUntil[token] = until;
        return { lockedUntil, status: until === null ? 'idle' : 'locked' };
      }),
    setConsentDone: (token) =>
      set((s) => {
        const session = s.sessions[token];
        if (!session) return {};
        return { sessions: { ...s.sessions, [token]: { ...session, consentRequired: false } } };
      }),

    current: () => {
      const { token, sessions } = get();
      if (!token) return null;
      const session = sessions[token];
      if (!session || session.expiresAt <= now()) return null;
      return session;
    },
    lockRemainingMs: () => {
      const { token, lockedUntil } = get();
      if (!token) return 0;
      return Math.max(0, (lockedUntil[token] ?? 0) - now());
    },
    hasScope: (scope) => get().current()?.scopes.includes(scope) ?? false,

    unlock: async (pin) => {
      const token = get().token;
      if (!token) throw new Error('No link token selected');
      set({ status: 'unlocking' });
      try {
        const result = await ports
          .http()
          .post('/v1/link/unlock', { token, pin }, { anonymous: true, schema: UnlockResponse });
        get().setSession(token, {
          sessionToken: result.sessionToken,
          expiresAt: Date.parse(result.expiresAt),
          linkType: result.linkType,
          scopes: result.scopes,
          client: result.client,
          trainerName: result.trainerName,
          consentRequired: result.consentRequired,
        });
        get().setLock(token, null);
        set({ status: 'ready' });
        ports.telemetry().trackEvent('link.unlock', { 'link.type': result.linkType });
      } catch (error) {
        if (isHttpError(error, 'PIN_LOCKED')) {
          const retryAfter = Number(
            (error.problem as { retryAfterSeconds?: unknown }).retryAfterSeconds,
          );
          get().setLock(
            token,
            now() +
              (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : PIN_LOCK_MS),
          );
        } else if (isHttpError(error, 'PIN_INVALID')) {
          const remaining = Number(
            (error.problem as { remainingAttempts?: unknown }).remainingAttempts,
          );
          set({ status: 'idle', remainingAttempts: Number.isFinite(remaining) ? remaining : null });
        } else {
          set({ status: 'idle' });
        }
        throw error;
      }
    },

    consent: async (termsVersion) => {
      const token = get().token;
      if (!token) throw new Error('No link token selected');
      await ports
        .http()
        .post('/v1/link/consent', { accepted: true, termsVersion, healthDataConsent: true });
      get().setConsentDone(token);
      ports.telemetry().trackEvent('link.consent');
    },

    leave: () => {
      const token = get().token;
      if (token) get().clearSession(token);
    },
  });

  return create<LinkSessionStore>()(
    persist(creator, {
      name: options.storageKey ?? LINK_SESSIONS_STORAGE_KEY,
      storage: createJSONStorage(() => storage),
      partialize: (s) =>
        ({ sessions: s.sessions, lockedUntil: s.lockedUntil }) as unknown as LinkSessionStore,
      onRehydrateStorage: () => (_state, error) => {
        if (error) console.error('[linkSession] failed to read the persisted session', error);
      },
    }),
  );
}
