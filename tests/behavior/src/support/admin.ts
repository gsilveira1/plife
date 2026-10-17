import type { LoginResponse, PlatformConfig } from '@personallife/contracts';
import type { ApiResponse, ApiWorld } from './world.js';
import { totp } from './totp.js';

/**
 * Admin console support (RN05). The admin logs in with MFA. Credentials come from the dev seed
 * (`prisma/seeds/seed-dev.ts`) or from `BDD_ADMIN_EMAIL`, `BDD_ADMIN_PASSWORD`, `BDD_ADMIN_TOTP_SECRET`.
 */
export function adminCredentials(): { email: string; password: string; totpSecret: string } {
  return {
    email: process.env.BDD_ADMIN_EMAIL ?? 'admin@personallife.local',
    password: process.env.BDD_ADMIN_PASSWORD ?? 'Admin123456!!',
    totpSecret: process.env.BDD_ADMIN_TOTP_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
  };
}

export interface AdminState {
  adminToken?: string;
  accessToken?: string;
  accessExpiresAt?: string;
  tenantId?: string;
  originalConfig?: PlatformConfig;
}

const states = new WeakMap<ApiWorld, AdminState>();

export function adminState(world: ApiWorld): AdminState {
  let state = states.get(world);
  if (!state) {
    state = {};
    states.set(world, state);
  }
  return state;
}

/** Request with an explicit bearer token (the admin token or the access-with-reason token). */
export function requestAs(
  world: ApiWorld,
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResponse> {
  return world.request(method, path, body, {
    auth: false,
    headers: { authorization: `Bearer ${token}` },
  });
}

export async function loginAsAdmin(world: ApiWorld): Promise<string> {
  const state = adminState(world);
  if (state.adminToken) return state.adminToken;
  const { email, password, totpSecret } = adminCredentials();
  const login = await world.request('POST', '/v1/auth/login', { email, password }, { auth: false });
  if (login.status === 403) {
    // First login of a platform user: the API demands the MFA setup (section 7.5).
    const body = login.body as { code?: string; mfaToken?: string };
    if (body.code !== 'MFA_REQUIRED' || !body.mfaToken)
      throw new Error(`admin login refused: ${JSON.stringify(login.body)}`);
    const setup = await requestAs(world, body.mfaToken, 'POST', '/v1/auth/mfa/setup');
    if (setup.status !== 200) throw new Error(`mfa setup failed: ${setup.status}`);
    const secret = (setup.body as { secret: string }).secret;
    const enabled = await requestAs(world, body.mfaToken, 'POST', '/v1/auth/mfa/enable', {
      code: totp(secret),
    });
    if (enabled.status !== 200) throw new Error(`mfa enable failed: ${enabled.status}`);
    state.adminToken = (enabled.body as { accessToken: string }).accessToken;
    world.log('admin MFA enabled on first login; set BDD_ADMIN_TOTP_SECRET to the new secret');
    return state.adminToken;
  }
  if (login.status !== 200)
    throw new Error(
      `admin login failed with status ${login.status}: ${JSON.stringify(login.body)}`,
    );
  const payload = login.body as LoginResponse;
  if (!payload.mfaRequired) throw new Error('the platform admin must have MFA enabled (RN05)');
  const verified = await world.request(
    'POST',
    '/v1/auth/mfa/verify',
    { mfaToken: payload.mfaToken, code: totp(totpSecret) },
    { auth: false },
  );
  if (verified.status !== 200)
    throw new Error(
      `mfa verify failed with status ${verified.status}: ${JSON.stringify(verified.body)}`,
    );
  state.adminToken = (verified.body as { accessToken: string }).accessToken;
  return state.adminToken;
}

export async function adminRequest(
  world: ApiWorld,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResponse> {
  return requestAs(world, await loginAsAdmin(world), method, path, body);
}
