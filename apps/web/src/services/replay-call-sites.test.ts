import { describe, expect, it, vi } from 'vitest';
import { createPosture, createSkinfold } from '../features/assessments/api.ts';
import { clientsApi } from '../features/clients/api.ts';
import { recordSession } from '../features/training/api.ts';
import type { HttpClient, RequestOptions } from './http.ts';
import { rereadById } from './http.ts';

/**
 * An idempotency replay returns only the id fields. Each create that parses the full resource gives a
 * `reread` that reads the resource again by its id.
 */
type Reread = NonNullable<RequestOptions<unknown>['reread']>;

function fakeHttp(getResult: unknown) {
  let reread: Reread | undefined;
  const get = vi.fn(async () => getResult);
  const post = vi.fn(async (_path: string, _body: unknown, options?: RequestOptions<unknown>) => {
    reread = options?.reread;
    return {};
  });
  const http = { get, post } as unknown as HttpClient;
  return { http, get, reread: () => reread! };
}

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const SHEET_ID = '22222222-2222-4222-8222-222222222222';

describe('reread after an idempotency replay', () => {
  it('POST /v1/clients reads the client again', async () => {
    const fake = fakeHttp({ id: 'c1', name: 'Bia' });
    await clientsApi(fake.http).create({ name: 'Bia' } as never, 'key-00000001');
    expect(await fake.reread()({ id: 'c1', tenantId: 't1' })).toEqual({ id: 'c1', name: 'Bia' });
    expect(fake.get).toHaveBeenCalledWith('/v1/clients/c1', expect.anything());
  });

  it.each([
    ['skinfold', createSkinfold],
    ['posture', createPosture],
  ] as const)('the %s assessment create reads the assessment again', async (_name, create) => {
    const fake = fakeHttp({ id: 'a1' });
    await create(fake.http, 'c1', {} as never, 'key-00000001');
    await fake.reread()({ id: 'a1', clientId: 'c1' });
    expect(fake.get).toHaveBeenCalledWith('/v1/assessments/a1', expect.anything());
  });

  it('recordSession finds the session in the list at its start time', async () => {
    const session = { id: SESSION_ID };
    const fake = fakeHttp({ items: [{ id: 'other' }, session], nextCursor: null });
    const startedAt = '2026-10-17T10:00:00.000Z';
    await recordSession(fake.http, 'c1', {
      id: SESSION_ID,
      sheetId: SHEET_ID,
      workoutId: SHEET_ID,
      startedAt,
      sets: [],
    });
    expect(await fake.reread()({ id: SESSION_ID })).toBe(session);
    const path = (fake.get.mock.calls[0] as unknown as [string])[0];
    expect(path).toContain('/v1/clients/c1/sessions?');
    expect(new URLSearchParams(path.split('?')[1]).get('from')).toBe(startedAt);
    expect(new URLSearchParams(path.split('?')[1]).get('to')).toBe(startedAt);
  });

  it('recordSession fails when the replayed session is not in the list', async () => {
    const fake = fakeHttp({ items: [], nextCursor: null });
    await recordSession(fake.http, 'c1', {
      id: SESSION_ID,
      sheetId: SHEET_ID,
      workoutId: SHEET_ID,
      startedAt: '2026-10-17T10:00:00.000Z',
      sets: [],
    });
    await expect(fake.reread()({ id: SESSION_ID })).rejects.toThrow(/not in the session list/);
  });

  it('rereadById refuses a replay without an id', async () => {
    await expect(rereadById(async () => 1)({ clientId: 'c1' })).rejects.toThrow(/no id/);
  });
});
