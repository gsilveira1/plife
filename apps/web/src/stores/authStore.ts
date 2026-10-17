/**
 * Trainer and admin session. The access token lives only in memory (section 7.5); the refresh token
 * is an httpOnly cookie that the browser sends on `POST /v1/auth/refresh`.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { hasPermission, type Permission } from '@personallife/authz';
import { LoginResponse, TokenResponse, type AuthUser } from '@personallife/contracts';
import { isHttpError, isNetworkError } from '../services/http.ts';
import type { StorePorts } from './ports.ts';

export type AuthStatus = 'unknown' | 'anonymous' | 'authenticated';

export interface AuthState {
  status: AuthStatus;
  accessToken: string | null;
  expiresAt: number | null;
  user: AuthUser | null;
  permissions: string[];
  /** Short-lived token returned by login when MFA is required. */
  mfaToken: string | null;
}

export interface AuthMutators {
  setSession: (token: string, expiresIn: number, user: AuthUser) => void;
  clearSession: () => void;
  setMfaToken: (token: string | null) => void;
}

export interface AuthSelectors {
  can: (permission: Permission) => boolean;
  isPlatformMember: () => boolean;
}

export interface AuthActions {
  /** Returns `'ok'` when the session is open or `'mfa'` when the MFA step is pending. Throws on failure. */
  login: (email: string, password: string) => Promise<'ok' | 'mfa'>;
  verifyMfa: (code: string) => Promise<void>;
  /** Silent refresh through the cookie. Returns the new token, or null when there is no session. */
  refresh: () => Promise<string | null>;
  /** On boot: tries one silent refresh, then resolves the status. */
  boot: () => Promise<void>;
  logout: () => Promise<void>;
}

export type AuthStore = AuthState & AuthMutators & AuthSelectors & AuthActions;

const initial: AuthState = {
  status: 'unknown',
  accessToken: null,
  expiresAt: null,
  user: null,
  permissions: [],
  mfaToken: null,
};

export function createAuthStore(
  ports: StorePorts,
  now: () => number = () => Date.now(),
): UseBoundStore<StoreApi<AuthStore>> {
  let refreshInFlight: Promise<string | null> | null = null;

  return create<AuthStore>()((set, get) => ({
    ...initial,

    setSession: (token, expiresIn, user) =>
      set({
        status: 'authenticated',
        accessToken: token,
        expiresAt: now() + expiresIn * 1000,
        user,
        permissions: user.permissions,
        mfaToken: null,
      }),
    clearSession: () => set({ ...initial, status: 'anonymous' }),
    setMfaToken: (mfaToken) => set({ mfaToken }),

    can: (permission) => hasPermission(get().permissions, permission),
    isPlatformMember: () =>
      get().user?.memberships.some((m) => m.roleScope === 'PLATFORM') ?? false,

    login: async (email, password) => {
      const result = await ports
        .http()
        .post('/v1/auth/login', { email, password }, { anonymous: true, schema: LoginResponse });
      if (result.mfaRequired) {
        set({ mfaToken: result.mfaToken });
        return 'mfa';
      }
      get().setSession(result.accessToken, result.expiresIn, result.user);
      ports.telemetry().trackEvent('auth.login');
      return 'ok';
    },

    verifyMfa: async (code) => {
      const mfaToken = get().mfaToken;
      if (!mfaToken) throw new Error('MFA token is missing');
      const result = await ports
        .http()
        .post(
          '/v1/auth/mfa/verify',
          { mfaToken, code },
          { anonymous: true, schema: TokenResponse },
        );
      get().setSession(result.accessToken, result.expiresIn, result.user);
      ports.telemetry().trackEvent('auth.login', { component: 'mfa' });
    },

    refresh: () => {
      if (refreshInFlight) return refreshInFlight;
      refreshInFlight = (async () => {
        try {
          const result = await ports
            .http()
            .post('/v1/auth/refresh', undefined, { anonymous: true, schema: TokenResponse });
          get().setSession(result.accessToken, result.expiresIn, result.user);
          return result.accessToken;
        } catch (error) {
          if (isHttpError(error) && (error.status === 401 || error.status === 403)) {
            get().clearSession();
            return null;
          }
          if (isNetworkError(error)) {
            // Offline: keep the current state. The next request tries again.
            console.warn('[auth] refresh skipped: network unavailable');
            if (get().status === 'unknown') set({ status: 'anonymous' });
            return get().accessToken;
          }
          ports.telemetry().trackError(error, { component: 'auth.refresh' });
          get().clearSession();
          return null;
        } finally {
          refreshInFlight = null;
        }
      })();
      return refreshInFlight;
    },

    boot: async () => {
      if (get().status !== 'unknown') return;
      await get().refresh();
      if (get().status === 'unknown') set({ status: 'anonymous' });
    },

    logout: async () => {
      try {
        await ports.http().post('/v1/auth/logout');
      } catch (error) {
        // The local session ends in any case; the server side is best effort but must be visible.
        console.warn('[auth] logout request failed', error);
        ports.telemetry().trackError(error, { component: 'auth.logout' });
      } finally {
        get().clearSession();
      }
    },
  }));
}
