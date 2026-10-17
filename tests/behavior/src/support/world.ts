import { setWorldConstructor, World, type IWorldOptions } from '@cucumber/cucumber';
import type { LoginResponse, RegisterTrainerRequest } from '@personallife/contracts';

export interface ApiResponse {
  status: number;
  headers: Headers;
  body: unknown;
}

export interface RequestOptions {
  /** Send the access token of the trainer. Default true when a token exists. */
  auth?: boolean;
  headers?: Record<string, string>;
}

/** Credentials of the seeded trainer (or of the trainer this harness registers). */
export function trainerCredentials(): { email: string; password: string; name: string } {
  return {
    email: process.env.BDD_TRAINER_EMAIL ?? 'bdd-trainer@personallife.test',
    password: process.env.BDD_TRAINER_PASSWORD ?? 'Bdd-trainer-password-1',
    name: 'Treinador BDD',
  };
}

export function apiUrl(): string {
  const url = process.env.API_URL;
  if (!url) {
    throw new Error(
      'API_URL is not set. The behavior tests expect a running API, for example API_URL=http://127.0.0.1:3000.',
    );
  }
  return url.replace(/\/+$/, '');
}

/**
 * Shared state of one scenario: base URL, trainer token and the last response.
 * The harness starts nothing. CI starts the API with .github/actions/start-api.
 */
export class ApiWorld extends World {
  readonly baseUrl: string;
  accessToken: string | undefined;
  lastResponse: ApiResponse | undefined;

  constructor(options: IWorldOptions) {
    super(options);
    this.baseUrl = apiUrl();
  }

  async request(
    method: string,
    path: string,
    body?: unknown,
    options: RequestOptions = {},
  ): Promise<ApiResponse> {
    const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const useAuth = options.auth ?? this.accessToken !== undefined;
    if (useAuth && this.accessToken) headers.authorization = `Bearer ${this.accessToken}`;

    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: unknown = text;
    if (text.length > 0 && (response.headers.get('content-type') ?? '').includes('json')) {
      parsed = JSON.parse(text);
    }
    this.lastResponse = { status: response.status, headers: response.headers, body: parsed };
    this.log(`${method} ${path} -> ${response.status}`);
    return this.lastResponse;
  }

  /** Logs in the seeded trainer. When the account does not exist (401), registers it first. */
  async loginAsTrainer(): Promise<void> {
    const { email, password, name } = trainerCredentials();
    let login = await this.request('POST', '/v1/auth/login', { email, password }, { auth: false });

    if (login.status === 401) {
      this.log(`trainer ${email} not found, registering it`);
      const register: RegisterTrainerRequest = {
        name,
        email,
        password,
        acceptedTermsVersion: process.env.BDD_TERMS_VERSION ?? '2026-10',
      };
      const created = await this.request('POST', '/v1/auth/register', register, { auth: false });
      if (created.status !== 201 && created.status !== 200) {
        throw new Error(
          `register failed with status ${created.status}: ${JSON.stringify(created.body)}`,
        );
      }
      login = await this.request('POST', '/v1/auth/login', { email, password }, { auth: false });
    }

    if (login.status !== 200) {
      throw new Error(`login failed with status ${login.status}: ${JSON.stringify(login.body)}`);
    }
    const payload = login.body as LoginResponse;
    if (payload.mfaRequired) {
      throw new Error('the BDD trainer must not have MFA enabled');
    }
    this.accessToken = payload.accessToken;
  }

  expectStatus(expected: number): void {
    if (!this.lastResponse) throw new Error('no request was made in this scenario');
    if (this.lastResponse.status !== expected) {
      throw new Error(
        `expected status ${expected}, got ${this.lastResponse.status}: ${JSON.stringify(this.lastResponse.body)}`,
      );
    }
  }
}

setWorldConstructor(ApiWorld);
