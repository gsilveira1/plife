import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@personallife/contracts';
import { HttpError, NetworkError, type HttpClient } from '../services/http.ts';
import { noopTelemetry } from '../services/telemetry.ts';
import { createAuthStore } from './authStore.ts';

const user: AuthUser = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [
    {
      tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
      tenantName: 'Ana',
      plan: 'FREE',
      roleKey: 'TRAINER',
      roleScope: 'TENANT',
    },
  ],
  permissions: ['client:read:tenant', 'sheet:write'],
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
};

let post: ReturnType<typeof vi.fn>;
let http: HttpClient;

function makeStore() {
  return createAuthStore({ http: () => http, telemetry: noopTelemetry }, () => 1_000_000);
}

beforeEach(() => {
  post = vi.fn();
  http = { post } as unknown as HttpClient;
});

describe('authStore', () => {
  it('starts unknown with no token', () => {
    const store = makeStore();
    expect(store.getState().status).toBe('unknown');
    expect(store.getState().accessToken).toBeNull();
  });

  it('login opens the session and keeps the token only in memory', async () => {
    post.mockResolvedValue({ mfaRequired: false, accessToken: 'tok', expiresIn: 900, user });
    const store = makeStore();
    await expect(store.getState().login('ana@example.com', 'secret-password')).resolves.toBe('ok');
    const state = store.getState();
    expect(state.status).toBe('authenticated');
    expect(state.accessToken).toBe('tok');
    expect(state.expiresAt).toBe(1_000_000 + 900_000);
    expect(state.user?.name).toBe('Ana');
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/login',
      { email: 'ana@example.com', password: 'secret-password' },
      expect.objectContaining({ anonymous: true }),
    );
    expect(localStorage.length).toBe(0);
  });

  it('login returns mfa and stores the mfa token when MFA is required', async () => {
    post.mockResolvedValue({ mfaRequired: true, mfaToken: 'mfa-1' });
    const store = makeStore();
    await expect(store.getState().login('a@b.co', 'x')).resolves.toBe('mfa');
    expect(store.getState().mfaToken).toBe('mfa-1');
    expect(store.getState().status).toBe('unknown');
  });

  it('verifyMfa opens the session with the stored mfa token', async () => {
    post.mockResolvedValue({ accessToken: 'tok2', expiresIn: 900, user });
    const store = makeStore();
    store.getState().setMfaToken('mfa-1');
    await store.getState().verifyMfa('123456');
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/mfa/verify',
      { mfaToken: 'mfa-1', code: '123456' },
      expect.anything(),
    );
    expect(store.getState().status).toBe('authenticated');
    expect(store.getState().mfaToken).toBeNull();
  });

  it('login returns mfa-setup and starts the setup when a platform user has no MFA (RN05)', async () => {
    const setup = { otpauthUrl: 'otpauth://totp/x?secret=ABC', secret: 'ABC' };
    post
      .mockRejectedValueOnce(
        new HttpError({
          type: 'about:blank',
          title: 'x',
          status: 403,
          code: 'MFA_REQUIRED',
          mfaToken: 'setup-1',
        }),
      )
      .mockResolvedValueOnce(setup);
    const store = makeStore();
    await expect(store.getState().login('a@b.co', 'x')).resolves.toBe('mfa-setup');
    // One setup call only: each call replaces the secret on the server.
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith(
      '/v1/auth/mfa/setup',
      undefined,
      expect.objectContaining({ anonymous: true, headers: { authorization: 'Bearer setup-1' } }),
    );
    expect(store.getState().mfaToken).toBe('setup-1');
    expect(store.getState().mfaSetup).toEqual(setup);
    expect(store.getState().status).toBe('unknown');
  });

  it('login propagates MFA_REQUIRED when the API sends no setup token', async () => {
    post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 403, code: 'MFA_REQUIRED' }),
    );
    const store = makeStore();
    await expect(store.getState().login('a@b.co', 'x')).rejects.toMatchObject({
      code: 'MFA_REQUIRED',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('enableMfa confirms the code with the setup token and opens the session', async () => {
    post.mockResolvedValue({ accessToken: 'tok3', expiresIn: 900, user });
    const store = makeStore();
    store.getState().setMfaToken('setup-1');
    await store.getState().enableMfa('654321');
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/mfa/enable',
      { code: '654321' },
      expect.objectContaining({ anonymous: true, headers: { authorization: 'Bearer setup-1' } }),
    );
    expect(store.getState().status).toBe('authenticated');
    expect(store.getState().mfaToken).toBeNull();
    expect(store.getState().mfaSetup).toBeNull();
  });

  it('setMfaToken(null) also drops the pending MFA setup', async () => {
    post
      .mockRejectedValueOnce(
        new HttpError({
          type: 'about:blank',
          title: 'x',
          status: 403,
          code: 'MFA_REQUIRED',
          mfaToken: 'setup-1',
        }),
      )
      .mockResolvedValueOnce({ otpauthUrl: 'otpauth://totp/x?secret=ABC', secret: 'ABC' });
    const store = makeStore();
    await store.getState().login('a@b.co', 'x');
    store.getState().setMfaToken(null);
    expect(store.getState().mfaSetup).toBeNull();
  });

  it('login propagates the API error', async () => {
    post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 401, code: 'CREDENTIALS_INVALID' }),
    );
    const store = makeStore();
    await expect(store.getState().login('a@b.co', 'x')).rejects.toMatchObject({
      code: 'CREDENTIALS_INVALID',
    });
    expect(store.getState().status).toBe('unknown');
  });

  it('can() uses the authz catalogue: tenant scope implies own scope', () => {
    const store = makeStore();
    store.getState().setSession('tok', 900, user);
    expect(store.getState().can('client:read:own')).toBe(true);
    expect(store.getState().can('sheet:write')).toBe(true);
    expect(store.getState().can('platform:audit:read')).toBe(false);
  });

  it('isPlatformMember() reads the membership scope', () => {
    const store = makeStore();
    store.getState().setSession('tok', 900, {
      ...user,
      memberships: [{ ...user.memberships[0]!, roleScope: 'PLATFORM', tenantId: null }],
    });
    expect(store.getState().isPlatformMember()).toBe(true);
  });

  it('boot refreshes silently through the cookie', async () => {
    post.mockResolvedValue({ accessToken: 'tok3', expiresIn: 900, user });
    const store = makeStore();
    await store.getState().boot();
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/refresh',
      undefined,
      expect.objectContaining({ anonymous: true }),
    );
    expect(store.getState().status).toBe('authenticated');
  });

  it('boot resolves to anonymous when the refresh is rejected', async () => {
    post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 401, code: 'UNAUTHENTICATED' }),
    );
    const store = makeStore();
    await store.getState().boot();
    expect(store.getState().status).toBe('anonymous');
  });

  it('refresh keeps the current token when offline', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = makeStore();
    store.getState().setSession('tok', 900, user);
    post.mockRejectedValue(new NetworkError(new TypeError('offline')));
    await expect(store.getState().refresh()).resolves.toBe('tok');
    expect(store.getState().status).toBe('authenticated');
    warn.mockRestore();
  });

  it('refresh shares one request between concurrent callers', async () => {
    post.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return { accessToken: 'tok4', expiresIn: 900, user };
    });
    const store = makeStore();
    await Promise.all([store.getState().refresh(), store.getState().refresh()]);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('logout clears the session even when the request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = makeStore();
    store.getState().setSession('tok', 900, user);
    post.mockRejectedValue(new NetworkError(new TypeError('offline')));
    await store.getState().logout();
    expect(store.getState().status).toBe('anonymous');
    expect(store.getState().accessToken).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });
});

describe('authStore impersonation (RN05)', () => {
  const info = {
    tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
    tenantName: 'Studio Demo',
    reason: 'Suporte ao chamado 123',
    expiresAt: new Date(1_000_000 + 30 * 60_000).toISOString(),
    auditId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
  };
  const admin: AuthUser = {
    ...user,
    memberships: [
      {
        tenantId: null,
        tenantName: null,
        plan: null,
        roleKey: 'PLATFORM_ADMIN',
        roleScope: 'PLATFORM',
      },
    ],
    permissions: ['platform:tenants:read'],
    tenantId: null,
  };

  function fakeSession() {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
  }

  function storeWith(session: ReturnType<typeof fakeSession>, get?: ReturnType<typeof vi.fn>) {
    http = { post, get: get ?? vi.fn() } as unknown as HttpClient;
    return createAuthStore(
      { http: () => http, telemetry: noopTelemetry },
      () => 1_000_000,
      session,
    );
  }

  it('enterImpersonation swaps the token, the tenant, and the permissions, and persists the access', () => {
    const session = fakeSession();
    const store = storeWith(session);
    store.getState().setSession('admin-tok', 900, admin);
    store.getState().enterImpersonation('imp-tok', info);
    const state = store.getState();
    expect(state.accessToken).toBe('imp-tok');
    expect(state.impersonation).toEqual(info);
    expect(state.user?.tenantId).toBe(info.tenantId);
    expect(state.can('client:read:tenant')).toBe(true);
    expect(state.can('platform:tenants:read')).toBe(false);
    expect(state.expiresAt).toBe(new Date(info.expiresAt).getTime());
    expect(JSON.parse(session.map.get('pl_impersonation')!)).toEqual({ token: 'imp-tok', info });
  });

  it('leaveImpersonation drops the access and restores the platform session', async () => {
    const session = fakeSession();
    const store = storeWith(session);
    store.getState().setSession('admin-tok', 900, admin);
    store.getState().enterImpersonation('imp-tok', info);
    post.mockResolvedValue({ accessToken: 'admin-tok-2', expiresIn: 900, user: admin });
    await store.getState().leaveImpersonation();
    expect(store.getState().impersonation).toBeNull();
    expect(store.getState().accessToken).toBe('admin-tok-2');
    expect(store.getState().can('platform:tenants:read')).toBe(true);
    expect(session.map.has('pl_impersonation')).toBe(false);
  });

  it('boot restores a persisted access through /v1/auth/me', async () => {
    const session = fakeSession();
    session.setItem('pl_impersonation', JSON.stringify({ token: 'imp-tok', info }));
    const get = vi.fn().mockResolvedValue({
      ...admin,
      tenantId: info.tenantId,
      permissions: ['client:read:tenant'],
    });
    const store = storeWith(session, get);
    await store.getState().boot();
    expect(get).toHaveBeenCalledWith(
      '/v1/auth/me',
      expect.objectContaining({ schema: expect.anything() }),
    );
    expect(store.getState().status).toBe('authenticated');
    expect(store.getState().accessToken).toBe('imp-tok');
    expect(store.getState().impersonation).toEqual(info);
    expect(store.getState().can('client:read:tenant')).toBe(true);
    expect(store.getState().can('tenant:read')).toBe(true);
    expect(store.getState().can('tenant:manage')).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('boot removes an expired persisted access and runs the normal refresh', async () => {
    const session = fakeSession();
    session.setItem(
      'pl_impersonation',
      JSON.stringify({
        token: 'imp-tok',
        info: { ...info, expiresAt: new Date(999_000).toISOString() },
      }),
    );
    post.mockRejectedValue(new HttpError({ type: 'about:blank', title: 'x', status: 401 }));
    const store = storeWith(session);
    await store.getState().boot();
    expect(session.map.has('pl_impersonation')).toBe(false);
    expect(store.getState().impersonation).toBeNull();
    expect(store.getState().status).toBe('anonymous');
  });

  it('boot falls back to the refresh when /v1/auth/me rejects the persisted token', async () => {
    const session = fakeSession();
    session.setItem('pl_impersonation', JSON.stringify({ token: 'imp-tok', info }));
    const get = vi
      .fn()
      .mockRejectedValue(new HttpError({ type: 'about:blank', title: 'x', status: 401 }));
    post.mockResolvedValue({ accessToken: 'admin-tok', expiresIn: 900, user: admin });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = storeWith(session, get);
    await store.getState().boot();
    expect(warn).toHaveBeenCalled();
    expect(session.map.has('pl_impersonation')).toBe(false);
    expect(store.getState().accessToken).toBe('admin-tok');
    expect(store.getState().impersonation).toBeNull();
    warn.mockRestore();
  });

  it('setSession ends the access (refresh or login replaces the token)', () => {
    const session = fakeSession();
    const store = storeWith(session);
    store.getState().setSession('admin-tok', 900, admin);
    store.getState().enterImpersonation('imp-tok', info);
    store.getState().setSession('admin-tok-2', 900, admin);
    expect(store.getState().impersonation).toBeNull();
    expect(session.map.has('pl_impersonation')).toBe(false);
  });
});
