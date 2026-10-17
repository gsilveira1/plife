import { expect, type APIRequestContext } from '@playwright/test';

/**
 * API helpers of the specs. Each test creates its own client, so the Playwright projects can run in
 * parallel: a shared client lets one project cancel the anamnesis request or archive the sheet of
 * another project.
 */
export const apiUrl = (process.env.E2E_API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
export const TRAINER_EMAIL = process.env.E2E_TRAINER_EMAIL ?? 'trainer@personallife.local';
export const TRAINER_PASSWORD = process.env.E2E_TRAINER_PASSWORD ?? 'Trainer123456!';
/** The PIN of every client that `createClient` creates. */
export const CLIENT_PIN = '123456';

export type AuthHeaders = { authorization: string };

export async function trainerHeaders(request: APIRequestContext): Promise<AuthHeaders> {
  const login = await request.post(`${apiUrl}/v1/auth/login`, {
    data: { email: TRAINER_EMAIL, password: TRAINER_PASSWORD },
  });
  expect(login.ok(), `login answered ${login.status()}`).toBe(true);
  const { accessToken } = (await login.json()) as { accessToken: string };
  return { authorization: `Bearer ${accessToken}` };
}

export interface CreatedClient {
  id: string;
  name: string;
}

export async function createClient(
  request: APIRequestContext,
  headers: AuthHeaders,
  input: {
    name: string;
    sex: 'FEMALE' | 'MALE';
    modality: 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO';
  },
): Promise<CreatedClient> {
  const name = `${input.name} ${Date.now().toString(36)}`;
  const response = await request.post(`${apiUrl}/v1/clients`, {
    headers,
    data: { name, sex: input.sex, modality: input.modality, pin: CLIENT_PIN },
  });
  expect(response.ok(), `client create answered ${response.status()}`).toBe(true);
  return { id: ((await response.json()) as { id: string }).id, name };
}
