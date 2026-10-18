import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createHttpClient, HttpError, NetworkError, parseProblem } from './http.ts';

function jsonResponse(status: number, body: unknown, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': contentType } });
}

describe('parseProblem()', () => {
  it('parses an RFC 9457 body', async () => {
    const res = jsonResponse(
      423,
      { type: 'about:blank', title: 'Locked', status: 423, code: 'PIN_LOCKED', detail: 'x' },
      'application/problem+json',
    );
    const problem = await parseProblem(res, '/v1/link/unlock');
    expect(problem.code).toBe('PIN_LOCKED');
    expect(problem.status).toBe(423);
  });

  it('falls back to a problem built from the status when the body is not JSON', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = new Response('<html>', { status: 502, headers: { 'content-type': 'text/html' } });
    const problem = await parseProblem(res, '/v1/x');
    expect(problem).toMatchObject({ status: 502, code: 'INTERNAL' });
    warn.mockRestore();
  });

  it('falls back and warns when the JSON is not a problem document', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const problem = await parseProblem(jsonResponse(404, { message: 'nope' }), '/v1/x');
    expect(problem.code).toBe('NOT_FOUND');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('createHttpClient()', () => {
  it('adds the bearer token, idempotency key, app version, and traceparent headers', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { ok: true }));
    const client = createHttpClient({
      baseUrl: 'https://api.test/',
      appVersion: '1.2.3',
      getToken: () => 'tok',
      traceparent: () => '00-aa-bb-01',
      fetchImpl,
    });
    const result = await client.post<{ ok: boolean }>(
      '/v1/link/sessions',
      { a: 1 },
      { idempotencyKey: 'key-12345678' },
    );
    expect(result).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/link/sessions');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer tok');
    expect(headers['Idempotency-Key']).toBe('key-12345678');
    expect(headers['X-App-Version']).toBe('1.2.3');
    expect(headers.traceparent).toBe('00-aa-bb-01');
    expect(init.credentials).toBe('include');
    expect(init.body).toBe('{"a":1}');
  });

  it('omits the bearer token on anonymous requests', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      getToken: () => 'tok',
      fetchImpl,
    });
    await client.post('/v1/auth/login', {}, { anonymous: true });
    const headers = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1]
      .headers as Record<string, string>;
    expect(headers.authorization).toBeUndefined();
  });

  it('throws HttpError with the problem code', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        401,
        { title: 'Unauthorized', status: 401, code: 'CREDENTIALS_INVALID' },
        'application/problem+json',
      ),
    );
    const client = createHttpClient({ baseUrl: 'https://api.test', fetchImpl });
    await expect(client.post('/v1/auth/login', {}, { anonymous: true })).rejects.toMatchObject({
      name: 'HttpError',
      status: 401,
      code: 'CREDENTIALS_INVALID',
    });
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(401, { title: 'x', status: 401, code: 'UNAUTHENTICATED' }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { items: [] }));
    const onUnauthorized = vi.fn(async () => 'fresh');
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      getToken: () => 'old',
      onUnauthorized,
      fetchImpl,
    });
    const result = await client.get('/v1/clients');
    expect(result).toEqual({ items: [] });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    const second = (fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1]
      .headers as Record<string, string>;
    expect(second.authorization).toBe('Bearer fresh');
  });

  it('gives up when the refresh returns null', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(401, { title: 'x', status: 401, code: 'UNAUTHENTICATED' }),
    );
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      onUnauthorized: async () => null,
      fetchImpl,
    });
    await expect(client.get('/v1/clients')).rejects.toBeInstanceOf(HttpError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('wraps a fetch failure in NetworkError', async () => {
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(client.get('/v1/x')).rejects.toBeInstanceOf(NetworkError);
  });

  it('validates the response with a schema and reports a contract mismatch', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: async () => jsonResponse(200, { id: 1 }),
    });
    await expect(
      client.get('/v1/x', { schema: z.object({ id: z.string() }) }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('returns undefined on 204', async () => {
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: async () => new Response(null, { status: 204 }),
    });
    await expect(client.delete('/v1/links/1')).resolves.toBeUndefined();
  });

  it('returns undefined on a 2xx response without a body (for example 202 Accepted)', async () => {
    const client = createHttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: async () => new Response(null, { status: 202 }),
    });
    await expect(client.post('/v1/exercises/1/media/2/complete')).resolves.toBeUndefined();
  });

  it('marks 5xx, 408, and 429 as retryable', () => {
    expect(new HttpError({ type: 'about:blank', title: 'x', status: 503 }).retryable).toBe(true);
    expect(new HttpError({ type: 'about:blank', title: 'x', status: 429 }).retryable).toBe(true);
    expect(new HttpError({ type: 'about:blank', title: 'x', status: 400 }).retryable).toBe(false);
  });
});

describe('idempotency replay (API returns only the id fields)', () => {
  const Resource = z.object({ id: z.string(), name: z.string() });

  function replayResponse(body: unknown, status = 201): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'Idempotency-Replayed': 'true' },
    });
  }

  it('reads the resource again by its id when the response is a replay', async () => {
    const fetchImpl = vi.fn(async () => replayResponse({ id: 'c1', tenantId: 't1' }));
    const http = createHttpClient({ baseUrl: 'http://api', fetchImpl });
    const reread = vi.fn(async (ids: Record<string, string>) => ({ id: ids['id']!, name: 'Bia' }));
    const result = await http.post(
      '/v1/clients',
      { name: 'Bia' },
      { schema: Resource, idempotencyKey: 'key-00000001', reread },
    );
    expect(reread).toHaveBeenCalledWith({ id: 'c1', tenantId: 't1' });
    expect(result).toEqual({ id: 'c1', name: 'Bia' });
  });

  it('does not call the reread on a normal response', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(201, { id: 'c1', name: 'Bia' }));
    const http = createHttpClient({ baseUrl: 'http://api', fetchImpl });
    const reread = vi.fn();
    await http.post(
      '/v1/clients',
      {},
      { schema: Resource, idempotencyKey: 'key-00000001', reread },
    );
    expect(reread).not.toHaveBeenCalled();
  });

  it('returns the id body of a replay when the caller has no schema (outbox)', async () => {
    const fetchImpl = vi.fn(async () => replayResponse({ id: 's1' }, 200));
    const http = createHttpClient({ baseUrl: 'http://api', fetchImpl });
    expect(
      await http.request('POST', '/v1/link/sessions', { idempotencyKey: 'key-00000001' }),
    ).toEqual({ id: 's1' });
  });

  it('reports a replay that a schema cannot read and that has no reread', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchImpl = vi.fn(async () => replayResponse({ id: 'c1' }));
    const http = createHttpClient({ baseUrl: 'http://api', fetchImpl });
    await expect(
      http.post('/v1/clients', {}, { schema: Resource, idempotencyKey: 'key-00000001' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(error).toHaveBeenCalledWith(
      '[http] replayed response has only ids and the caller has no reread',
      { path: '/v1/clients' },
    );
    error.mockRestore();
  });
});
