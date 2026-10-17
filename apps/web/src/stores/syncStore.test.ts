import { describe, expect, it, vi } from 'vitest';
import type { HttpClient } from '../services/http.ts';
import { noopTelemetry } from '../services/telemetry.ts';
import { bindOnlineEvents, createSyncStore } from './syncStore.ts';

const deps = { http: {} as HttpClient };

describe('syncStore', () => {
  it('records a successful flush', async () => {
    const store = createSyncStore(() => 42);
    const result = await store.getState().runFlush(async () => ({ status: 'done', sent: 2 }), deps);
    expect(result.status).toBe('done');
    expect(store.getState()).toMatchObject({ status: 'synced', pendingCount: 0, lastSyncAt: 42 });
  });

  it('marks offline and keeps the pending count', async () => {
    const store = createSyncStore();
    await store.getState().runFlush(async () => ({ status: 'offline', sent: 0, pending: 3 }), deps);
    expect(store.getState()).toMatchObject({ status: 'offline', pendingCount: 3 });
  });

  it('marks error on a blocked entry', async () => {
    const store = createSyncStore();
    await store.getState().runFlush(
      async () => ({
        status: 'blocked',
        sent: 0,
        pending: 1,
        entryId: 'a',
        code: 'SHEET_NOT_ACTIVE',
        message: 'x',
      }),
      deps,
    );
    expect(store.getState().status).toBe('error');
    expect(store.getState().lastResult).toMatchObject({ code: 'SHEET_NOT_ACTIVE' });
  });

  it('reports progress while the flush runs', async () => {
    const store = createSyncStore();
    await store.getState().runFlush(async (d) => {
      d.onProgress?.(5);
      expect(store.getState().pendingCount).toBe(5);
      expect(store.getState().status).toBe('syncing');
      return { status: 'done', sent: 1 };
    }, deps);
  });

  it('never throws when the flush itself fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = createSyncStore();
    const result = await store.getState().runFlush(async () => {
      throw new Error('idb');
    }, deps);
    expect(result.status).toBe('blocked');
    expect(store.getState().status).toBe('error');
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('sends link entries only for the current session, with the http client of that session (A2)', async () => {
    const store = createSyncStore();
    const httpA = { name: 'a' } as unknown as HttpClient;
    let owner: string | null = 'token-a';
    store.getState().bindOutbox({
      owner: () => owner,
      httpFor: (key) => (key === 'token-a' ? httpA : ({} as HttpClient)),
      telemetry: noopTelemetry(),
    });
    expect(store.getState().outboxOwner()).toBe('token-a');
    const flush = vi.fn(async () => ({ status: 'done', sent: 1 }) as const);
    await store.getState().runFlush(flush, { ...deps, scope: 'link' });
    expect(flush).toHaveBeenCalledWith(expect.objectContaining({ owner: 'token-a', http: httpA }));
    owner = null;
    await store.getState().runFlush(flush, { ...deps, scope: 'link' });
    expect(flush).toHaveBeenLastCalledWith(expect.objectContaining({ owner: null }));
  });

  it('sends an unexpected flush failure to telemetry (A11)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = createSyncStore();
    const telemetry = noopTelemetry();
    const trackError = vi.spyOn(telemetry, 'trackError');
    store
      .getState()
      .bindOutbox({ owner: () => null, httpFor: () => ({}) as HttpClient, telemetry });
    const failure = new Error('idb');
    const result = await store.getState().runFlush(async () => {
      throw failure;
    }, deps);
    expect(result).toMatchObject({ status: 'blocked', code: 'INTERNAL' });
    expect(trackError).toHaveBeenCalledWith(failure, { component: 'sync.flush' });
    error.mockRestore();
  });

  it('gives the telemetry of the binding to the flush (A11)', async () => {
    const store = createSyncStore();
    const telemetry = noopTelemetry();
    store
      .getState()
      .bindOutbox({ owner: () => null, httpFor: () => ({}) as HttpClient, telemetry });
    const flush = vi.fn(async () => ({ status: 'idle', sent: 0 }) as const);
    await store.getState().runFlush(flush, deps);
    expect(flush).toHaveBeenCalledWith(expect.objectContaining({ telemetry }));
  });

  it('binds the online and offline events', () => {
    const store = createSyncStore();
    const stop = bindOnlineEvents(store);
    window.dispatchEvent(new Event('offline'));
    expect(store.getState().online).toBe(false);
    expect(store.getState().status).toBe('offline');
    window.dispatchEvent(new Event('online'));
    expect(store.getState().online).toBe(true);
    stop();
  });
});
