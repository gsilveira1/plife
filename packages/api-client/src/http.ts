import { ProblemDetails } from '@personallife/contracts';
import type { ProblemDetails as ProblemDetailsType } from '@personallife/contracts';
import { HEADERS } from '@personallife/contracts';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Query values. `undefined` values are not sent. */
export type Query = Record<string, string | number | boolean | undefined>;

export interface RequestOptions<T> {
  body?: unknown;
  query?: Query;
  /** Sent as `Idempotency-Key` (section 6.3). */
  idempotencyKey?: string;
  /** Validates the JSON response. Without a schema the body is discarded and the call resolves with undefined. */
  schema?: ZodType<T>;
  /** Extra headers for this call only. */
  headers?: Record<string, string>;
}

export interface HttpClient {
  request<T = void>(method: HttpMethod, path: string, options?: RequestOptions<T>): Promise<T>;
}

export interface HttpClientOptions {
  /** Origin and prefix of the API, for example `https://api.example.test` or `/api`. */
  baseUrl: string;
  /** Access token of the user or of the link session. Null when there is none. */
  getAccessToken: () => string | null | undefined;
  /** Called once for each 401 response, before the error is thrown. */
  onUnauthorized: (error: ApiError) => void;
  /** Fetch implementation. Default: the global `fetch`. */
  fetch?: typeof globalThis.fetch;
  /** Headers for every call, for example `X-App-Version` and `traceparent`. */
  headers?: () => Record<string, string>;
}

/** The API answered with an error (RFC 9457 Problem Details). */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly title: string;
  readonly detail: string | undefined;
  readonly code: string | undefined;
  readonly errors: ProblemDetailsType['errors'];
  readonly traceId: string | undefined;

  constructor(
    readonly method: HttpMethod,
    readonly path: string,
    readonly problem: ProblemDetailsType,
  ) {
    super(
      `${method} ${path} failed with ${problem.status}${problem.code ? ` (${problem.code})` : ''}: ${problem.title}`,
    );
    this.status = problem.status;
    this.title = problem.title;
    this.detail = problem.detail;
    this.code = problem.code;
    this.errors = problem.errors;
    this.traceId = problem.traceId;
  }
}

/** The request did not reach the API, or the response did not arrive. */
export class NetworkError extends Error {
  override readonly name = 'NetworkError';

  constructor(
    readonly method: HttpMethod,
    readonly path: string,
    /** True when the browser reports that it is offline. */
    readonly offline: boolean,
    override readonly cause: unknown,
  ) {
    super(`${method} ${path}: network failure${offline ? ' (offline)' : ''}`);
  }
}

/** The API answered with a body that does not match the contract. */
export class ContractError extends Error {
  override readonly name = 'ContractError';

  constructor(
    readonly method: HttpMethod,
    readonly path: string,
    readonly issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
  ) {
    super(
      `${method} ${path}: response does not match the contract: ${issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
    );
  }
}

function isOffline(): boolean {
  const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  return nav?.onLine === false;
}

function buildUrl(baseUrl: string, path: string, query: Query | undefined): string {
  const base = baseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return `${base}${path}${qs.length > 0 ? `?${qs}` : ''}`;
}

async function readProblem(
  method: HttpMethod,
  path: string,
  response: Response,
): Promise<ApiError> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('json')) {
    try {
      const parsed = ProblemDetails.safeParse(await response.json());
      if (parsed.success) {
        return new ApiError(method, path, { ...parsed.data, status: response.status });
      }
    } catch (error) {
      // A malformed error body is still an API error. Keep the HTTP status and the cause below.
      return new ApiError(method, path, {
        type: 'about:blank',
        title: response.statusText || `HTTP ${response.status}`,
        status: response.status,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return new ApiError(method, path, {
    type: 'about:blank',
    title: response.statusText || `HTTP ${response.status}`,
    status: response.status,
  });
}

/**
 * HTTP client of the PWA. It sends JSON, adds the bearer token, the `Idempotency-Key`,
 * and the caller headers, parses Problem Details, validates the response with Zod,
 * wraps network failures as `NetworkError`, and retries an idempotent GET once.
 */
export function createHttpClient(options: HttpClientOptions): HttpClient {
  const fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args));

  async function send<T>(
    method: HttpMethod,
    path: string,
    requestOptions: RequestOptions<T>,
  ): Promise<T> {
    const headers = new Headers(options.headers?.());
    headers.set('accept', 'application/json, application/problem+json');
    for (const [key, value] of Object.entries(requestOptions.headers ?? {})) {
      headers.set(key, value);
    }
    const token = options.getAccessToken();
    if (token) {
      headers.set('authorization', `Bearer ${token}`);
    }
    if (requestOptions.idempotencyKey !== undefined) {
      headers.set(HEADERS.idempotencyKey, requestOptions.idempotencyKey);
    }
    let body: string | undefined;
    if (requestOptions.body !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(requestOptions.body);
    }

    let response: Response;
    try {
      response = await fetchImpl(buildUrl(options.baseUrl, path, requestOptions.query), {
        method,
        headers,
        body,
        credentials: 'include',
      });
    } catch (error) {
      throw new NetworkError(method, path, isOffline(), error);
    }

    if (!response.ok) {
      const apiError = await readProblem(method, path, response);
      if (apiError.status === 401) {
        options.onUnauthorized(apiError);
      }
      throw apiError;
    }

    if (requestOptions.schema === undefined) {
      return undefined as T;
    }
    let json: unknown;
    try {
      json = response.status === 204 ? null : await response.json();
    } catch (error) {
      throw new ContractError(method, path, [
        {
          path: [],
          message: `body is not JSON: ${error instanceof Error ? error.message : String(error)}`,
        },
      ]);
    }
    if (json === null) {
      throw new ContractError(method, path, [{ path: [], message: 'empty body, JSON expected' }]);
    }
    try {
      return requestOptions.schema.parse(json);
    } catch (error) {
      if (error instanceof ZodError) {
        throw new ContractError(
          method,
          path,
          error.issues.map((i) => ({ path: [...i.path], message: i.message })),
        );
      }
      throw error;
    }
  }

  return {
    async request<T = void>(
      method: HttpMethod,
      path: string,
      requestOptions: RequestOptions<T> = {},
    ): Promise<T> {
      try {
        return await send(method, path, requestOptions);
      } catch (error) {
        if (method === 'GET' && error instanceof NetworkError) {
          return send(method, path, requestOptions);
        }
        throw error;
      }
    },
  };
}
