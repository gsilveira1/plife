import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalLifeDb } from './db.ts';
import { discard, enqueue, flush, pendingCount, startOutboxTriggers } from './outbox.ts';
import {
  HttpError,
  NetworkError,
  type HttpClient,
  type HttpMethod,
  type RequestOptions,
} from '../services/http.ts';

let db: PersonalLifeDb;
let counter = 0;

type FakeRequest = (
  method: HttpMethod,
  path: string,
  options?: RequestOptions<unknown>,
) => Promise<unknown>;

function makeHttp(request: FakeRequest): HttpClient {
  return {
    request,
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as HttpClient;
}

function problem(status: number, code?: string): HttpError {
  return new HttpError({ type: 'about:blank', title: 'x', status, code });
}

beforeEach(async () => {
  counter += 1;
  db = new PersonalLifeDb(`test-${counter}`);
  await db.open();
});

describe('enqueue()', () => {
  it('stores the entry with a UUID and an idempotency key equal to the id by default', async () => {
    const entry = await enqueue(
      { method: 'POST', path: '/v1/link/sessions', body: { a: 1 } },
      () => db,
    );
    expect(entry.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(entry.idempotencyKey).toBe(entry.id);
    expect(entry.attempts).toBe(0);
    expect(await pendingCount(() => db)).toBe(1);
  });
});

describe('flush()', () => {
  it('sends the entries in creation order and removes them', async () => {
    await enqueue({ method: 'POST', path: '/first', id: 'a' }, () => db);
    await db.outbox.update('a', { createdAt: 1 });
    await enqueue({ method: 'POST', path: '/second', id: 'b' }, () => db);
    await db.outbox.update('b', { createdAt: 2 });
    const calls: string[] = [];
    const http = makeHttp(async (_m, path) => {
      calls.push(path);
      return {};
    });
    const result = await flush({ db: () => db, http });
    expect(result).toEqual({ status: 'done', sent: 2 });
    expect(calls).toEqual(['/first', '/second']);
    expect(await pendingCount(() => db)).toBe(0);
  });

  it('passes the idempotency key to the http client', async () => {
    await enqueue({ method: 'POST', path: '/x', idempotencyKey: 'key-00000001' }, () => db);
    const request = vi.fn(async () => ({}));
    await flush({ db: () => db, http: makeHttp(request) });
    expect(request).toHaveBeenCalledWith(
      'POST',
      '/x',
      expect.objectContaining({ idempotencyKey: 'key-00000001' }),
    );
  });

  it('stops on a network error and keeps the entries', async () => {
    await enqueue({ method: 'POST', path: '/a' }, () => db);
    await enqueue({ method: 'POST', path: '/b' }, () => db);
    const http = makeHttp(async () => {
      throw new NetworkError(new TypeError('offline'));
    });
    const result = await flush({ db: () => db, http });
    expect(result).toEqual({ status: 'offline', sent: 0, pending: 2 });
    expect(await pendingCount(() => db)).toBe(2);
  });

  it('counts an attempt and stops on a retryable HTTP error', async () => {
    await enqueue({ method: 'POST', path: '/a', id: 'a' }, () => db);
    const http = makeHttp(async () => {
      throw problem(503, 'INTERNAL');
    });
    const result = await flush({ db: () => db, http });
    expect(result).toMatchObject({ status: 'retry-later', entryId: 'a', pending: 1 });
    expect((await db.outbox.get('a'))?.attempts).toBe(1);
  });

  it('blocks on a non-retryable error, keeps the entry, and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await enqueue({ method: 'POST', path: '/a', id: 'a' }, () => db);
    await db.outbox.update('a', { createdAt: 1 });
    await enqueue({ method: 'POST', path: '/b', id: 'b' }, () => db);
    await db.outbox.update('b', { createdAt: 2 });
    const http = makeHttp(async () => {
      throw problem(409, 'SHEET_NOT_ACTIVE');
    });
    const result = await flush({ db: () => db, http });
    expect(result).toMatchObject({
      status: 'blocked',
      entryId: 'a',
      code: 'SHEET_NOT_ACTIVE',
      pending: 2,
    });
    expect((await db.outbox.get('a'))?.lastError).toBeTruthy();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    await discard('a', () => db);
    expect(await pendingCount(() => db)).toBe(1);
  });

  it('treats IDEMPOTENCY_KEY_REUSED as already sent', async () => {
    await enqueue({ method: 'POST', path: '/a' }, () => db);
    const http = makeHttp(async () => {
      throw problem(409, 'IDEMPOTENCY_KEY_REUSED');
    });
    expect(await flush({ db: () => db, http })).toEqual({ status: 'done', sent: 1 });
    expect(await pendingCount(() => db)).toBe(0);
  });

  it('returns idle when the outbox is empty', async () => {
    expect(await flush({ db: () => db, http: makeHttp(vi.fn()) })).toEqual({
      status: 'idle',
      sent: 0,
    });
  });

  it('shares one run between concurrent calls', async () => {
    await enqueue({ method: 'POST', path: '/a' }, () => db);
    const request = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return {};
    });
    const http = makeHttp(request);
    const [r1, r2] = await Promise.all([
      flush({ db: () => db, http }),
      flush({ db: () => db, http }),
    ]);
    expect(r1).toBe(r2);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('startOutboxTriggers()', () => {
  it('flushes on boot, on online, on visible, and on a service worker message', () => {
    const flushFn = vi.fn(async () => undefined);
    const listeners = new Map<string, (e: Event) => void>();
    const swContainer = {
      addEventListener: (type: string, fn: (e: Event) => void) => listeners.set(`sw:${type}`, fn),
      removeEventListener: vi.fn(),
    } as unknown as ServiceWorkerContainer;
    const stop = startOutboxTriggers({ flush: flushFn, swContainer });
    expect(flushFn).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('online'));
    expect(flushFn).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(flushFn).toHaveBeenCalledTimes(3);
    listeners.get('sw:message')?.(new MessageEvent('message', { data: { type: 'outbox-sync' } }));
    expect(flushFn).toHaveBeenCalledTimes(4);
    stop();
    window.dispatchEvent(new Event('online'));
    expect(flushFn).toHaveBeenCalledTimes(4);
  });
});
