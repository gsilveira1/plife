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
    store
      .getState()
      .setSession('tok', 900, {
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
