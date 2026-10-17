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
import { noopTelemetry } from '../services/telemetry.ts';

let db: PersonalLifeDb;
const OWNER = 'link-token-a';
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
      { method: 'POST', path: '/v1/link/sessions', body: { a: 1 }, owner: OWNER },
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
    await enqueue({ method: 'POST', path: '/first', owner: OWNER, id: 'a' }, () => db);
    await db.outbox.update('a', { createdAt: 1 });
    await enqueue({ method: 'POST', path: '/second', owner: OWNER, id: 'b' }, () => db);
    await db.outbox.update('b', { createdAt: 2 });
    const calls: string[] = [];
    const http = makeHttp(async (_m, path) => {
      calls.push(path);
      return {};
    });
    const result = await flush({ db: () => db, owner: OWNER, http });
    expect(result).toEqual({ status: 'done', sent: 2 });
    expect(calls).toEqual(['/first', '/second']);
    expect(await pendingCount(() => db)).toBe(0);
  });

  it('passes the idempotency key to the http client', async () => {
    await enqueue(
      { method: 'POST', path: '/x', owner: OWNER, idempotencyKey: 'key-00000001' },
      () => db,
    );
    const request = vi.fn(async () => ({}));
    await flush({ db: () => db, owner: OWNER, http: makeHttp(request) });
    expect(request).toHaveBeenCalledWith(
      'POST',
      '/x',
      expect.objectContaining({ idempotencyKey: 'key-00000001' }),
    );
  });

  it('stops on a network error and keeps the entries', async () => {
    await enqueue({ method: 'POST', path: '/a', owner: OWNER }, () => db);
    await enqueue({ method: 'POST', path: '/b', owner: OWNER }, () => db);
    const http = makeHttp(async () => {
      throw new NetworkError(new TypeError('offline'));
    });
    const result = await flush({ db: () => db, owner: OWNER, http });
    expect(result).toEqual({ status: 'offline', sent: 0, pending: 2 });
    expect(await pendingCount(() => db)).toBe(2);
  });

  it('counts an attempt and stops on a retryable HTTP error', async () => {
    await enqueue({ method: 'POST', path: '/a', owner: OWNER, id: 'a' }, () => db);
    const http = makeHttp(async () => {
      throw problem(503, 'INTERNAL');
    });
    const result = await flush({ db: () => db, owner: OWNER, http });
    expect(result).toMatchObject({ status: 'retry-later', entryId: 'a', pending: 1 });
    expect((await db.outbox.get('a'))?.attempts).toBe(1);
  });

  it('blocks on a non-retryable error, keeps the entry, and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await enqueue({ method: 'POST', path: '/a', owner: OWNER, id: 'a' }, () => db);
    await db.outbox.update('a', { createdAt: 1 });
    await enqueue({ method: 'POST', path: '/b', owner: OWNER, id: 'b' }, () => db);
    await db.outbox.update('b', { createdAt: 2 });
    const http = makeHttp(async () => {
      throw problem(409, 'SHEET_NOT_ACTIVE');
    });
    const result = await flush({ db: () => db, owner: OWNER, http });
    expect(result).toMatchObject({
      status: 'blocked',
      entryId: 'a',
      code: 'SHEET_NOT_ACTIVE',
      pending: 2,
    });
    expect((await db.outbox.get('a'))?.lastError).toBeTruthy();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    await discard('a', { db: () => db, owner: OWNER });
    expect(await pendingCount(() => db)).toBe(1);
  });

  it('removes the entry on a 422 IDEMPOTENCY_KEY_REUSED (a retry can never succeed)', async () => {
    await enqueue({ method: 'POST', path: '/a', owner: OWNER }, () => db);
    const http = makeHttp(async () => {
      throw problem(422, 'IDEMPOTENCY_KEY_REUSED');
    });
    expect(await flush({ db: () => db, owner: OWNER, http })).toEqual({ status: 'done', sent: 1 });
    expect(await pendingCount(() => db)).toBe(0);
  });

  it('returns idle when the outbox is empty', async () => {
    expect(await flush({ db: () => db, owner: OWNER, http: makeHttp(vi.fn()) })).toEqual({
      status: 'idle',
      sent: 0,
    });
  });

  it('shares one run between concurrent calls', async () => {
    await enqueue({ method: 'POST', path: '/a', owner: OWNER }, () => db);
    const request = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return {};
    });
    const http = makeHttp(request);
    const [r1, r2] = await Promise.all([
      flush({ db: () => db, owner: OWNER, http }),
      flush({ db: () => db, owner: OWNER, http }),
    ]);
    expect(r1).toBe(r2);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('shared tablet: entries are bound to the link session that made them (A2)', () => {
  const A = 'link-token-a';
  const B = 'link-token-b';

  async function seedClientA(): Promise<void> {
    // Client A logs two sets offline on the tablet of the gym.
    await enqueue(
      { method: 'POST', path: '/v1/link/sessions/s-a/sets', owner: A, id: 'a1' },
      () => db,
    );
    await db.outbox.update('a1', { createdAt: 1 });
    await enqueue(
      { method: 'POST', path: '/v1/link/sessions/s-a/sets', owner: A, id: 'a2' },
      () => db,
    );
    await db.outbox.update('a2', { createdAt: 2 });
  }

  it('rejects a link entry without an owner session', async () => {
    await expect(enqueue({ method: 'POST', path: '/x' }, () => db)).rejects.toThrow(/owner/);
  });

  it('stores the owner session with the entry', async () => {
    const entry = await enqueue({ method: 'POST', path: '/x', owner: A }, () => db);
    expect((await db.outbox.get(entry.id))?.owner).toBe(A);
  });

  it('client B never sends the entries of client A', async () => {
    await seedClientA();
    await enqueue({ method: 'POST', path: '/v1/link/sessions/s-b', owner: B, id: 'b1' }, () => db);
    await db.outbox.update('b1', { createdAt: 3 });
    const calls: string[] = [];
    const http = makeHttp(async (_m, path) => {
      calls.push(path);
      return {};
    });
    const result = await flush({ db: () => db, owner: B, scope: 'link', http });
    expect(result).toEqual({ status: 'done', sent: 1 });
    expect(calls).toEqual(['/v1/link/sessions/s-b']);
    expect((await db.outbox.toArray()).map((e) => e.id).sort()).toEqual(['a1', 'a2']);
    expect(await pendingCount(() => db, 'link', B)).toBe(0);
    expect(await pendingCount(() => db, 'link', A)).toBe(2);
  });

  it('a flush without a current session sends nothing', async () => {
    await seedClientA();
    const request = vi.fn(async () => ({}));
    const result = await flush({
      db: () => db,
      owner: null,
      scope: 'link',
      http: makeHttp(request),
    });
    expect(result).toEqual({ status: 'idle', sent: 0 });
    expect(request).not.toHaveBeenCalled();
  });

  it('a blocked entry of client A does not block the entries of client B', async () => {
    await seedClientA();
    await enqueue({ method: 'POST', path: '/v1/link/sessions/s-b', owner: B, id: 'b1' }, () => db);
    await db.outbox.update('b1', { createdAt: 3 });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Session A: the server rejects the first entry.
    const blocked = await flush({
      db: () => db,
      owner: A,
      scope: 'link',
      http: makeHttp(async () => {
        throw problem(409, 'SESSION_FINISHED');
      }),
    });
    expect(blocked).toMatchObject({ status: 'blocked', entryId: 'a1', pending: 2 });
    // Session B on the same device: its entry goes out.
    const sent: string[] = [];
    const result = await flush({
      db: () => db,
      owner: B,
      scope: 'link',
      http: makeHttp(async (_m, path) => {
        sent.push(path);
        return {};
      }),
    });
    expect(result).toEqual({ status: 'done', sent: 1 });
    expect(sent).toEqual(['/v1/link/sessions/s-b']);
    error.mockRestore();
  });

  it('client B cannot discard an entry of client A', async () => {
    await seedClientA();
    await expect(discard('a1', { db: () => db, owner: B })).rejects.toThrow(/another session/);
    expect(await db.outbox.get('a1')).toBeDefined();
    await discard('a1', { db: () => db, owner: A });
    expect(await db.outbox.get('a1')).toBeUndefined();
  });

  it('entries of client A go out when client A opens the link again', async () => {
    await seedClientA();
    const sent: string[] = [];
    const http = makeHttp(async (_m, path) => {
      sent.push(path);
      return {};
    });
    await flush({ db: () => db, owner: B, scope: 'link', http });
    expect(sent).toEqual([]);
    expect(await flush({ db: () => db, owner: A, scope: 'link', http })).toEqual({
      status: 'done',
      sent: 2,
    });
  });

  it('runs the flushes of two sessions separately', async () => {
    await seedClientA();
    await enqueue({ method: 'POST', path: '/b', owner: B, id: 'b1' }, () => db);
    const request = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return {};
    });
    const http = makeHttp(request);
    const [ra, rb] = await Promise.all([
      flush({ db: () => db, owner: A, scope: 'link', http }),
      flush({ db: () => db, owner: B, scope: 'link', http }),
    ]);
    expect(ra).toEqual({ status: 'done', sent: 2 });
    expect(rb).toEqual({ status: 'done', sent: 1 });
  });
});

describe('outbox telemetry (A11)', () => {
  function spyTelemetry() {
    const telemetry = noopTelemetry();
    const trackEvent = vi.spyOn(telemetry, 'trackEvent');
    const trackError = vi.spyOn(telemetry, 'trackError');
    return { telemetry, trackEvent, trackError };
  }
  const SET_PATH = '/v1/link/sessions/12345678-1234-4123-8123-123456789abc/sets';

  it('reports a blocked entry with ids, counts, and the error code only', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { telemetry, trackError } = spyTelemetry();
    await enqueue(
      {
        method: 'POST',
        path: SET_PATH,
        owner: OWNER,
        id: 'abcdef12-0000-4000-8000-000000000001',
        body: { reps: 10 },
      },
      () => db,
    );
    const result = await flush({
      db: () => db,
      owner: OWNER,
      telemetry,
      http: makeHttp(async () => {
        throw problem(409, 'SESSION_FINISHED');
      }),
    });
    expect(result.status).toBe('blocked');
    expect(trackError).toHaveBeenCalledWith(expect.any(HttpError), {
      component: 'outbox',
      'outbox.entry': 'abcdef12',
      'outbox.size': 1,
      'http.method': 'POST',
      'http.path': '/v1/link/sessions/:id/sets',
      'http.status': 409,
      'error.code': 'SESSION_FINISHED',
    });
    const event = telemetry.buffer.find((e) => e.name === 'error');
    expect(JSON.stringify(event)).not.toContain(OWNER);
    expect(JSON.stringify(event)).not.toContain('reps');
    error.mockRestore();
  });

  it('reports a retry and a removed entry with a reused key', async () => {
    const { telemetry, trackEvent } = spyTelemetry();
    await enqueue({ method: 'POST', path: '/a', owner: OWNER, id: 'r1' }, () => db);
    await flush({
      db: () => db,
      owner: OWNER,
      telemetry,
      http: makeHttp(async () => {
        throw problem(503, 'INTERNAL');
      }),
    });
    expect(trackEvent).toHaveBeenCalledWith(
      'outbox.retry-later',
      expect.objectContaining({ 'outbox.entry': 'r1', 'http.status': 503 }),
    );
    await flush({
      db: () => db,
      owner: OWNER,
      telemetry,
      http: makeHttp(async () => {
        throw problem(422, 'IDEMPOTENCY_KEY_REUSED');
      }),
    });
    expect(trackEvent).toHaveBeenCalledWith(
      'outbox.key-reused',
      expect.objectContaining({ 'outbox.entry': 'r1', 'error.code': 'IDEMPOTENCY_KEY_REUSED' }),
    );
  });

  it('reports a discard', async () => {
    const { telemetry, trackEvent } = spyTelemetry();
    await enqueue({ method: 'PATCH', path: '/a', owner: OWNER, id: 'd1' }, () => db);
    await discard('d1', { db: () => db, owner: OWNER, telemetry });
    expect(trackEvent).toHaveBeenCalledWith('outbox.discard', {
      'outbox.entry': 'd1',
      'http.method': 'PATCH',
      'http.path': '/a',
    });
  });

  it('reports old link entries that no session owns', async () => {
    const { telemetry, trackEvent } = spyTelemetry();
    await enqueue({ method: 'POST', path: '/a', owner: OWNER, id: 'o1' }, () => db);
    await db.outbox.update('o1', { owner: null });
    await flush({ db: () => db, owner: OWNER, telemetry, http: makeHttp(vi.fn()) });
    expect(trackEvent).toHaveBeenCalledWith('outbox.orphaned', { 'outbox.size': 1 });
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
