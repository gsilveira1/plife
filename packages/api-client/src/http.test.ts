import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, ContractError, createHttpClient, NetworkError } from './http.js';

type FetchFn = typeof globalThis.fetch;

function jsonResponse(body: unknown, status = 200, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': contentType } });
}

function client(fetchImpl: FetchFn, extra: Partial<Parameters<typeof createHttpClient>[0]> = {}) {
  return createHttpClient({
    baseUrl: 'https://api.example.test/',
    getAccessToken: () => 'tok',
    onUnauthorized: vi.fn(),
    fetch: fetchImpl,
    ...extra,
  });
}

const Item = z.object({ id: z.string() });

describe('createHttpClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends JSON with the bearer token and validates the response', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 'a' }, 201));
    const http = client(fetchMock);
    const result = await http.request('POST', '/v1/clients', { body: { name: 'x' }, schema: Item });
    expect(result).toEqual({ id: 'a' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.test/v1/clients');
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer tok');
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('accept')).toBe('application/json, application/problem+json');
    expect(init?.body).toBe(JSON.stringify({ name: 'x' }));
    expect(init?.credentials).toBe('include');
  });

  it('omits the authorization header without a token and sends no body on GET', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 'a' }));
    const http = client(fetchMock, { getAccessToken: () => null });
    await http.request('GET', '/v1/clients/a', { schema: Item });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(init?.body).toBeUndefined();
  });

  it('encodes the query and skips undefined values', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 'a' }));
    const http = client(fetchMock);
    await http.request('GET', '/v1/clients', {
      query: { q: 'ana maria', limit: 20, status: undefined, includeInactive: false },
      schema: Item,
    });
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://api.example.test/v1/clients?q=ana+maria&limit=20&includeInactive=false',
    );
  });

  it('adds the Idempotency-Key header when given', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 'a' }));
    const http = client(fetchMock);
    await http.request('POST', '/v1/link/sessions', {
      body: {},
      idempotencyKey: 'key-12345678',
      schema: Item,
    });
    const headers = new Headers(fetchMock.mock.calls[0]![1]?.headers);
    expect(headers.get('idempotency-key')).toBe('key-12345678');
  });

  it('adds the extra headers of the caller (app version, traceparent)', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 'a' }));
    const http = client(fetchMock, {
      headers: () => ({ 'X-App-Version': '1.2.3', traceparent: '00-abc-def-01' }),
    });
    await http.request('GET', '/v1/clients/a', { schema: Item });
    const headers = new Headers(fetchMock.mock.calls[0]![1]?.headers);
    expect(headers.get('x-app-version')).toBe('1.2.3');
    expect(headers.get('traceparent')).toBe('00-abc-def-01');
  });

  it('returns undefined for a 204 without a schema', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response(null, { status: 204 }));
    const http = client(fetchMock);
    await expect(http.request('DELETE', '/v1/links/a')).resolves.toBeUndefined();
  });

  it('parses RFC 9457 Problem Details into an ApiError', async () => {
    const problem = {
      type: 'https://personallife.app/errors/plan-limit',
      title: 'Limite do plano',
      status: 409,
      detail: 'Plano FREE permite 5 clientes ativos',
      code: 'PLAN_LIMIT_REACHED',
      errors: [{ path: 'status', message: 'limit' }],
      traceId: 'abc123',
    };
    const fetchMock = vi.fn<FetchFn>(async () =>
      jsonResponse(problem, 409, 'application/problem+json'),
    );
    const http = client(fetchMock);
    const error = await http
      .request('POST', '/v1/clients', { body: {}, schema: Item })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(409);
    expect(apiError.code).toBe('PLAN_LIMIT_REACHED');
    expect(apiError.errors).toEqual([{ path: 'status', message: 'limit' }]);
    expect(apiError.traceId).toBe('abc123');
    expect(apiError.title).toBe('Limite do plano');
    expect(apiError.detail).toBe('Plano FREE permite 5 clientes ativos');
    expect(apiError.message).toContain('409');
    expect(apiError.problem.type).toBe('https://personallife.app/errors/plan-limit');
  });

  it('builds an ApiError from a non-JSON error body', async () => {
    const fetchMock = vi.fn<FetchFn>(
      async () =>
        new Response('<html>Bad Gateway</html>', {
          status: 502,
          statusText: 'Bad Gateway',
          headers: { 'content-type': 'text/html' },
        }),
    );
    const http = client(fetchMock);
    const error = await http
      .request('GET', '/v1/clients', { schema: Item })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).code).toBeUndefined();
    expect((error as ApiError).title).toBe('Bad Gateway');
  });

  it('calls onUnauthorized on 401 and still throws', async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi.fn<FetchFn>(async () =>
      jsonResponse(
        { title: 'Unauthorized', status: 401, code: 'UNAUTHENTICATED' },
        401,
        'application/problem+json',
      ),
    );
    const http = client(fetchMock, { onUnauthorized });
    await expect(http.request('GET', '/v1/clients', { schema: Item })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized.mock.calls[0]![0]).toBeInstanceOf(ApiError);
  });

  it('throws a ContractError when the response does not match the schema', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 42 }));
    const http = client(fetchMock);
    const error = await http
      .request('GET', '/v1/clients/a', { schema: Item })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    expect((error as ContractError).issues[0]!.path).toEqual(['id']);
    expect((error as ContractError).message).toContain('GET /v1/clients/a');
  });

  it('throws a ContractError when a JSON body is expected but missing', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response(null, { status: 204 }));
    const http = client(fetchMock);
    await expect(http.request('GET', '/v1/clients/a', { schema: Item })).rejects.toBeInstanceOf(
      ContractError,
    );
  });

  it('wraps a network failure as NetworkError with the offline flag', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetchMock = vi.fn<FetchFn>(async () => {
      throw new TypeError('Failed to fetch');
    });
    const http = client(fetchMock);
    const error = await http
      .request('POST', '/v1/clients', { body: {}, schema: Item })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect((error as NetworkError).offline).toBe(true);
    expect((error as NetworkError).cause).toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports offline = false when the browser says it is online', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchMock = vi.fn<FetchFn>(async () => {
      throw new TypeError('Failed to fetch');
    });
    const http = client(fetchMock);
    const error = await http
      .request('POST', '/v1/clients', { body: {}, schema: Item })
      .catch((e: unknown) => e);
    expect((error as NetworkError).offline).toBe(false);
  });

  it('retries an idempotent GET once on network failure', async () => {
    const fetchMock = vi
      .fn<FetchFn>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ id: 'a' }));
    const http = client(fetchMock);
    await expect(http.request('GET', '/v1/clients/a', { schema: Item })).resolves.toEqual({
      id: 'a',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after the second network failure of a GET', async () => {
    const fetchMock = vi.fn<FetchFn>().mockRejectedValue(new TypeError('Failed to fetch'));
    const http = client(fetchMock);
    await expect(http.request('GET', '/v1/clients/a', { schema: Item })).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry an ApiError', async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      jsonResponse({ title: 'x', status: 500 }, 500, 'application/problem+json'),
    );
    const http = client(fetchMock);
    await expect(http.request('GET', '/v1/clients', { schema: Item })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses the global fetch when none is given', async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ id: 'g' }));
    vi.stubGlobal('fetch', fetchMock);
    const http = createHttpClient({
      baseUrl: '/api',
      getAccessToken: () => null,
      onUnauthorized: () => undefined,
    });
    await expect(http.request('GET', '/v1/x', { schema: Item })).resolves.toEqual({ id: 'g' });
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/v1/x');
  });
});
