/**
 * Thin fetch wrapper (local stand-in for `@personallife/api-client`; the orchestrator swaps this one file).
 *
 * - Parses RFC 9457 Problem Details into `HttpError` with the `code` from contracts.
 * - Adds `Authorization: Bearer`, `Idempotency-Key`, `X-App-Version`, and `traceparent`.
 * - Sends cookies (`credentials: 'include'`) so the refresh cookie travels on `/v1/auth/refresh`.
 * - On 401, calls `onUnauthorized` once (silent refresh) and retries the request with the new token.
 * - Never swallows an error: a network failure becomes `NetworkError`.
 * - An idempotency replay (`Idempotency-Replayed: true`) has only the id fields of the first response.
 *   With `reread`, the client reads the resource again by its id and returns it.
 */
import { HEADERS, ProblemDetails, type ErrorCode } from '@personallife/contracts';
import type { ZodType } from 'zod';

/** Response header of an idempotency replay. The API exposes it through CORS. */
export const IDEMPOTENCY_REPLAYED_HEADER = 'Idempotency-Replayed';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode | string | undefined;
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail ?? problem.title);
    this.name = 'HttpError';
    this.status = problem.status;
    this.code = problem.code;
    this.problem = problem;
  }

  /** 5xx, 408, and 429 can succeed on a later retry. */
  get retryable(): boolean {
    return this.status >= 500 || this.status === 408 || this.status === 429;
  }
}

export class NetworkError extends Error {
  override readonly cause: unknown;

  constructor(cause: unknown) {
    super('Network request failed');
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

export interface RequestOptions<T> {
  body?: unknown;
  idempotencyKey?: string;
  /** Validates the response body. Without a schema the JSON is returned as `T` without a check. */
  schema?: ZodType<T>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip the Authorization header (login, register, unlock). */
  anonymous?: boolean;
  /**
   * Reads the resource again when the response is an idempotency replay. It gets the top-level `id`
   * and `...Id` string fields of the replay body.
   */
  reread?: (ids: Record<string, string>) => Promise<T>;
}

/** Top-level string fields `id` and `...Id` of a replay body. */
export function replayIds(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return out;
  for (const [field, value] of Object.entries(body as Record<string, unknown>))
    if ((field === 'id' || field.endsWith('Id')) && typeof value === 'string') out[field] = value;
  return out;
}

export interface HttpClientOptions {
  baseUrl: string;
  appVersion?: string;
  getToken?: () => string | null;
  /** Called once on 401. Returns a new token to retry with, or null to give up. */
  onUnauthorized?: () => Promise<string | null>;
  traceparent?: () => string;
  fetchImpl?: typeof fetch;
}

export interface HttpClient {
  request<T = unknown>(method: HttpMethod, path: string, options?: RequestOptions<T>): Promise<T>;
  get<T = unknown>(path: string, options?: RequestOptions<T>): Promise<T>;
  post<T = unknown>(path: string, body?: unknown, options?: RequestOptions<T>): Promise<T>;
  put<T = unknown>(path: string, body?: unknown, options?: RequestOptions<T>): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown, options?: RequestOptions<T>): Promise<T>;
  delete<T = unknown>(path: string, options?: RequestOptions<T>): Promise<T>;
}

/** Builds a Problem Details object from a response whose body is not a valid problem document. */
function fallbackProblem(status: number, path: string): ProblemDetails {
  return {
    type: 'about:blank',
    title: `HTTP ${status}`,
    status,
    instance: path,
    code:
      status === 401
        ? 'UNAUTHENTICATED'
        : status === 403
          ? 'FORBIDDEN'
          : status === 404
            ? 'NOT_FOUND'
            : status === 429
              ? 'RATE_LIMITED'
              : status >= 500
                ? 'INTERNAL'
                : undefined,
  };
}

export async function parseProblem(response: Response, path: string): Promise<ProblemDetails> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('json')) {
    try {
      const json: unknown = await response.json();
      const parsed = ProblemDetails.safeParse(json);
      if (parsed.success) return { ...parsed.data, status: parsed.data.status || response.status };
      console.warn('[http] response body is not RFC 9457', { path, status: response.status });
    } catch (error) {
      console.warn('[http] error body is not JSON', { path, status: response.status, error });
    }
  }
  return fallbackProblem(response.status, path);
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl.replace(/\/$/, '');

  async function send<T>(
    method: HttpMethod,
    path: string,
    opts: RequestOptions<T>,
    token: string | null,
  ): Promise<Response> {
    const headers: Record<string, string> = { accept: 'application/json', ...opts.headers };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (token && !opts.anonymous) headers['authorization'] = `Bearer ${token}`;
    if (opts.idempotencyKey) headers[HEADERS.idempotencyKey] = opts.idempotencyKey;
    if (options.appVersion) headers[HEADERS.appVersion] = options.appVersion;
    if (options.traceparent) headers[HEADERS.traceparent] = options.traceparent();
    try {
      return await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        credentials: 'include',
        signal: opts.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new NetworkError(error);
    }
  }

  async function request<T>(
    method: HttpMethod,
    path: string,
    opts: RequestOptions<T> = {},
  ): Promise<T> {
    let response = await send(method, path, opts, options.getToken?.() ?? null);
    if (response.status === 401 && !opts.anonymous && options.onUnauthorized) {
      const fresh = await options.onUnauthorized();
      if (fresh) response = await send(method, path, opts, fresh);
    }
    if (!response.ok) throw new HttpError(await parseProblem(response, path));
    if (response.status === 204) return undefined as T;
    // A 2xx response can have no body (for example `202 Accepted` of an asynchronous job).
    const text = await response.text();
    if (text.trim() === '') return undefined as T;
    const json: unknown = JSON.parse(text);
    const replayed = response.headers.get(IDEMPOTENCY_REPLAYED_HEADER) === 'true';
    if (replayed && opts.reread) return opts.reread(replayIds(json));
    if (opts.schema) {
      const parsed = opts.schema.safeParse(json);
      if (!parsed.success && replayed) {
        console.error('[http] replayed response has only ids and the caller has no reread', {
          path,
        });
      } else if (!parsed.success) {
        console.error('[http] response does not match the contract', {
          path,
          issues: parsed.error.issues,
        });
      }
      if (!parsed.success) {
        throw new HttpError({
          type: 'about:blank',
          title: 'Contract mismatch',
          status: response.status,
          code: 'VALIDATION_FAILED',
          instance: path,
        });
      }
      return parsed.data;
    }
    return json as T;
  }

  return {
    request,
    get: (path, opts) => request('GET', path, opts),
    post: (path, body, opts) => request('POST', path, { ...opts, body }),
    put: (path, body, opts) => request('PUT', path, { ...opts, body }),
    patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
    delete: (path, opts) => request('DELETE', path, opts),
  };
}

export function isHttpError(error: unknown, code?: ErrorCode): error is HttpError {
  return error instanceof HttpError && (code === undefined || error.code === code);
}

export function isNetworkError(error: unknown): error is NetworkError {
  return error instanceof NetworkError;
}

/** `reread` that reads the resource again by its `id` field. A replay without an id is a defect. */
export function rereadById<T>(
  read: (id: string) => Promise<T>,
): (ids: Record<string, string>) => Promise<T> {
  return (ids) => {
    const id = ids['id'];
    if (!id) return Promise.reject(new Error('The idempotency replay has no id to read again'));
    return read(id);
  };
}
