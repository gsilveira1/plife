import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError, type HttpClient } from '../services/http.ts';
import { noopTelemetry } from '../services/telemetry.ts';
import { createLinkSessionStore, PIN_LOCK_MS } from './linkSessionStore.ts';

const TOKEN = 'a'.repeat(43);
const unlockResponse = {
  sessionToken: 'session-jwt',
  expiresAt: new Date(2_000_000_000).toISOString(),
  linkType: 'CLIENT',
  scopes: ['consent:accept', 'sheet:view', 'session:log', 'history:view', 'assessments:view'],
  client: { firstName: 'Bia', modality: 'CONSULTORIA' },
  consentRequired: true,
  trainerName: 'Ana',
};

let post: ReturnType<typeof vi.fn>;
let http: HttpClient;
let clock = 1_000_000;

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function makeStore(storage = memoryStorage()) {
  const store = createLinkSessionStore(
    { http: () => http, telemetry: noopTelemetry },
    { storage, now: () => clock },
  );
  return { store, storage };
}

beforeEach(() => {
  clock = 1_000_000;
  post = vi.fn();
  http = { post } as unknown as HttpClient;
});

describe('linkSessionStore', () => {
  it('selectToken starts idle without a session', () => {
    const { store } = makeStore();
    store.getState().selectToken(TOKEN);
    expect(store.getState().status).toBe('idle');
    expect(store.getState().current()).toBeNull();
  });

  it('unlock stores the session keyed by the token and persists it', async () => {
    post.mockResolvedValue(unlockResponse);
    const { store, storage } = makeStore();
    store.getState().selectToken(TOKEN);
    await store.getState().unlock('123456');
    expect(post).toHaveBeenCalledWith(
      '/v1/link/unlock',
      { token: TOKEN, pin: '123456' },
      expect.objectContaining({ anonymous: true }),
    );
    const current = store.getState().current();
    expect(current?.sessionToken).toBe('session-jwt');
    expect(current?.client.firstName).toBe('Bia');
    expect(store.getState().status).toBe('ready');
    expect(store.getState().hasScope('sheet:view')).toBe(true);
    await vi.waitFor(() =>
      expect(storage.map.get('personallife:link-sessions')).toContain('session-jwt'),
    );
  });

  it('rehydrates a persisted session for the same token', async () => {
    post.mockResolvedValue(unlockResponse);
    const first = makeStore();
    first.store.getState().selectToken(TOKEN);
    await first.store.getState().unlock('123456');
    await vi.waitFor(() => expect(first.storage.map.size).toBe(1));

    const second = makeStore(first.storage);
    await vi.waitFor(() => expect(second.store.persist.hasHydrated()).toBe(true));
    second.store.getState().selectToken(TOKEN);
    expect(second.store.getState().status).toBe('ready');
    expect(second.store.getState().current()?.trainerName).toBe('Ana');
  });

  it('treats an expired session as absent', () => {
    const { store } = makeStore();
    store
      .getState()
      .setSession(TOKEN, {
        ...unlockResponse,
        expiresAt: clock - 1,
        linkType: 'CLIENT',
        scopes: [],
        client: unlockResponse.client,
      } as never);
    store.getState().selectToken(TOKEN);
    expect(store.getState().current()).toBeNull();
    expect(store.getState().status).toBe('idle');
  });

  it('PIN_LOCKED sets the lock for 15 minutes by default and exposes the remaining time', async () => {
    post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 423, code: 'PIN_LOCKED' }),
    );
    const { store } = makeStore();
    store.getState().selectToken(TOKEN);
    await expect(store.getState().unlock('000000')).rejects.toMatchObject({ code: 'PIN_LOCKED' });
    expect(store.getState().status).toBe('locked');
    expect(store.getState().lockRemainingMs()).toBe(PIN_LOCK_MS);
    clock += PIN_LOCK_MS + 1;
    store.getState().selectToken(TOKEN);
    expect(store.getState().status).toBe('idle');
  });

  it('PIN_LOCKED uses retryAfterSeconds when the API gives it', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 423,
        code: 'PIN_LOCKED',
        retryAfterSeconds: 120,
      } as never),
    );
    const { store } = makeStore();
    store.getState().selectToken(TOKEN);
    await expect(store.getState().unlock('000000')).rejects.toBeTruthy();
    expect(store.getState().lockRemainingMs()).toBe(120_000);
  });

  it('PIN_INVALID keeps idle and records the remaining attempts', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 401,
        code: 'PIN_INVALID',
        remainingAttempts: 3,
      } as never),
    );
    const { store } = makeStore();
    store.getState().selectToken(TOKEN);
    await expect(store.getState().unlock('000000')).rejects.toBeTruthy();
    expect(store.getState().status).toBe('idle');
    expect(store.getState().remainingAttempts).toBe(3);
  });

  it('consent posts the acceptance and clears consentRequired', async () => {
    post.mockResolvedValueOnce(unlockResponse).mockResolvedValueOnce(undefined);
    const { store } = makeStore();
    store.getState().selectToken(TOKEN);
    await store.getState().unlock('123456');
    await store.getState().consent('2026-10');
    expect(post).toHaveBeenLastCalledWith('/v1/link/consent', {
      accepted: true,
      termsVersion: '2026-10',
      healthDataConsent: true,
    });
    expect(store.getState().current()?.consentRequired).toBe(false);
  });

  it('leave removes the session of the current token only', async () => {
    const { store } = makeStore();
    store.getState().setSession('other', { ...unlockResponse, expiresAt: clock + 1000 } as never);
    store.getState().selectToken(TOKEN);
    store.getState().setSession(TOKEN, { ...unlockResponse, expiresAt: clock + 1000 } as never);
    store.getState().leave();
    expect(store.getState().current()).toBeNull();
    expect(store.getState().sessions.other).toBeDefined();
  });
});
