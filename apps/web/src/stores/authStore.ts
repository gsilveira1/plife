/**
 * Trainer and admin session. The access token lives only in memory (section 7.5); the refresh token
 * is an httpOnly cookie that the browser sends on `POST /v1/auth/refresh`.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { hasPermission, permissionsOf, type Permission } from '@personallife/authz';
import { AuthUser, LoginResponse, MfaSetupResponse, TokenResponse } from '@personallife/contracts';
import { isHttpError, isNetworkError } from '../services/http.ts';
import type { StorePorts } from './ports.ts';

export type AuthStatus = 'unknown' | 'anonymous' | 'authenticated';

/** RN05: a platform user inside a tenant with a recorded reason. Ends at `expiresAt` or on `leaveImpersonation`. */
export interface ImpersonationInfo {
  tenantId: string;
  tenantName: string;
  reason: string;
  expiresAt: string;
  auditId: string;
}

/** Minimal storage port (`sessionStorage`): the access token of the impersonation survives the island change. */
export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const IMPERSONATION_KEY = 'pl_impersonation';

export interface AuthState {
  status: AuthStatus;
  accessToken: string | null;
  expiresAt: number | null;
  user: AuthUser | null;
  permissions: string[];
  /** Short-lived token returned by login when MFA is required (verify) or not set yet (setup). */
  mfaToken: string | null;
  /** The new TOTP secret while a platform user without MFA does the setup (RN05). Memory only. */
  mfaSetup: MfaSetupResponse | null;
  /** Set while a platform user works inside a tenant with a recorded reason (RN05). */
  impersonation: ImpersonationInfo | null;
}

export interface AuthMutators {
  setSession: (token: string, expiresIn: number, user: AuthUser) => void;
  clearSession: () => void;
  setMfaToken: (token: string | null) => void;
  /** Opens the tenant access with the token of `POST /v1/admin/tenants/:id/access`. */
  enterImpersonation: (token: string, info: ImpersonationInfo) => void;
}

export interface AuthSelectors {
  can: (permission: Permission) => boolean;
  isPlatformMember: () => boolean;
}

export interface AuthActions {
  /**
   * Returns `'ok'` when the session is open, `'mfa'` when the MFA code step is pending, or
   * `'mfa-setup'` when a platform user must enable MFA first (RN05). Throws on failure.
   */
  login: (email: string, password: string) => Promise<LoginOutcome>;
  verifyMfa: (code: string) => Promise<void>;
  /** Confirms the first TOTP code of the setup, enables MFA, and opens the session. */
  enableMfa: (code: string) => Promise<void>;
  /** Silent refresh through the cookie. Returns the new token, or null when there is no session. */
  refresh: () => Promise<string | null>;
  /** On boot: tries one silent refresh, then resolves the status. */
  boot: () => Promise<void>;
  logout: () => Promise<void>;
  /** Ends the tenant access and restores the platform session through the refresh cookie. */
  leaveImpersonation: () => Promise<void>;
}

export type LoginOutcome = 'ok' | 'mfa' | 'mfa-setup';

export type AuthStore = AuthState & AuthMutators & AuthSelectors & AuthActions;

const initial: AuthState = {
  status: 'unknown',
  accessToken: null,
  expiresAt: null,
  user: null,
  permissions: [],
  mfaToken: null,
  mfaSetup: null,
  impersonation: null,
};

function defaultSession(): SessionStorageLike | undefined {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
  } catch (error) {
    console.warn('[auth] sessionStorage is not available', error);
    return undefined;
  }
}

interface PersistedImpersonation {
  token: string;
  info: ImpersonationInfo;
}

function readPersisted(session: SessionStorageLike | undefined): PersistedImpersonation | null {
  if (!session) return null;
  try {
    const raw = session.getItem(IMPERSONATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedImpersonation>;
    if (typeof parsed.token !== 'string' || !parsed.info || typeof parsed.info !== 'object')
      return null;
    return { token: parsed.token, info: parsed.info };
  } catch (error) {
    console.warn('[auth] persisted impersonation could not be read', error);
    return null;
  }
}

function writePersisted(session: SessionStorageLike | undefined, value: PersistedImpersonation) {
  try {
    session?.setItem(IMPERSONATION_KEY, JSON.stringify(value));
  } catch (error) {
    console.warn('[auth] impersonation could not be persisted', error);
  }
}

function removePersisted(session: SessionStorageLike | undefined) {
  try {
    session?.removeItem(IMPERSONATION_KEY);
  } catch (error) {
    console.warn('[auth] impersonation could not be removed', error);
  }
}

/** The setup token of `403 MFA_REQUIRED` (a platform user without MFA, RN05), or null for any other error. */
function mfaSetupTokenOf(error: unknown): string | null {
  if (!isHttpError(error, 'MFA_REQUIRED') || error.status !== 403) return null;
  const token = error.problem['mfaToken'];
  return typeof token === 'string' && token !== '' ? token : null;
}

/** The setup token goes in the Authorization header (`mfa/setup` and `mfa/enable`). */
function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export function createAuthStore(
  ports: StorePorts,
  now: () => number = () => Date.now(),
  session: SessionStorageLike | undefined = defaultSession(),
): UseBoundStore<StoreApi<AuthStore>> {
  let refreshInFlight: Promise<string | null> | null = null;

  return create<AuthStore>()((set, get) => ({
    ...initial,

    setSession: (token, expiresIn, user) => {
      removePersisted(session);
      set({
        status: 'authenticated',
        accessToken: token,
        expiresAt: now() + expiresIn * 1000,
        user,
        permissions: user.permissions,
        mfaToken: null,
        mfaSetup: null,
        impersonation: null,
      });
    },
    clearSession: () => {
      removePersisted(session);
      set({ ...initial, status: 'anonymous' });
    },
    setMfaToken: (mfaToken) => set(mfaToken ? { mfaToken } : { mfaToken: null, mfaSetup: null }),
    enterImpersonation: (token, info) => {
      const user = get().user;
      writePersisted(session, { token, info });
      set({
        status: 'authenticated',
        accessToken: token,
        expiresAt: new Date(info.expiresAt).getTime(),
        user: user ? { ...user, tenantId: info.tenantId } : user,
        permissions: permissionsOf(['TENANT_OWNER']),
        impersonation: info,
      });
      ports.telemetry().trackEvent('admin.impersonation.enter');
    },

    can: (permission) => hasPermission(get().permissions, permission),
    isPlatformMember: () =>
      get().user?.memberships.some((m) => m.roleScope === 'PLATFORM') ?? false,

    login: async (email, password) => {
      let result: LoginResponse;
      try {
        result = await ports
          .http()
          .post('/v1/auth/login', { email, password }, { anonymous: true, schema: LoginResponse });
      } catch (error) {
        const setupToken = mfaSetupTokenOf(error);
        if (!setupToken) throw error;
        // One setup call for each login: each call replaces the secret on the server.
        const setup = await ports.http().post('/v1/auth/mfa/setup', undefined, {
          anonymous: true,
          headers: bearer(setupToken),
          schema: MfaSetupResponse,
        });
        set({ mfaToken: setupToken, mfaSetup: setup });
        return 'mfa-setup';
      }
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

    enableMfa: async (code) => {
      const mfaToken = get().mfaToken;
      if (!mfaToken) throw new Error('MFA token is missing');
      const result = await ports
        .http()
        .post(
          '/v1/auth/mfa/enable',
          { code },
          { anonymous: true, headers: bearer(mfaToken), schema: TokenResponse },
        );
      get().setSession(result.accessToken, result.expiresIn, result.user);
      ports.telemetry().trackEvent('auth.login', { component: 'mfa_setup' });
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
      const persisted = readPersisted(session);
      if (persisted) {
        if (new Date(persisted.info.expiresAt).getTime() <= now()) {
          removePersisted(session);
        } else {
          set({
            accessToken: persisted.token,
            expiresAt: new Date(persisted.info.expiresAt).getTime(),
            impersonation: persisted.info,
          });
          try {
            const user = await ports.http().get('/v1/auth/me', { schema: AuthUser });
            set({
              status: 'authenticated',
              user: { ...user, tenantId: persisted.info.tenantId },
              permissions: permissionsOf(['TENANT_OWNER']),
              mfaToken: null,
            });
            return;
          } catch (error) {
            console.warn('[auth] impersonation could not be restored', error);
            removePersisted(session);
            set({ accessToken: null, expiresAt: null, impersonation: null });
          }
        }
      }
      await get().refresh();
      if (get().status === 'unknown') set({ status: 'anonymous' });
    },

    leaveImpersonation: async () => {
      removePersisted(session);
      set({ impersonation: null, accessToken: null, expiresAt: null });
      ports.telemetry().trackEvent('admin.impersonation.leave');
      await get().refresh();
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
