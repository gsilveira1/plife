import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../offline/db.ts';
import { WORKOUT_SESSION_STORAGE_KEY } from '../stores/workoutSessionStore.ts';
import type { Container } from './container.ts';
import { createLinkContainer, unavailableAuthStore } from './linkContainer.ts';
import { createUserContainer } from './userContainer.ts';

function session(token: string) {
  return {
    sessionToken: token,
    expiresAt: Date.now() + 60_000,
    linkType: 'CLIENT' as const,
    scopes: [],
    client: { firstName: 'X', modality: 'CONSULTORIA' as const },
    trainerName: 'T',
    consentRequired: false,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('client container outbox binding (A2)', () => {
  it('the current link session owns the outbox; each owner sends its own token', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const container = createLinkContainer();
    const link = container.linkSessionStore.getState();
    link.setSession('token-a', session('jwt-a'));
    link.setSession('token-b', session('jwt-b'));
    container.linkSessionStore.getState().selectToken('token-b');

    const sync = container.syncStore.getState();
    expect(sync.outboxOwner()).toBe('token-b');
    const binding = sync.binding!;
    await binding.httpFor('token-a').request('POST', '/v1/link/sessions');
    await binding.httpFor('token-b').request('POST', '/v1/link/sessions');
    const auth = fetchMock.mock.calls.map(
      (call) =>
        ((call as unknown as [string, RequestInit])[1].headers as Record<string, string>)[
          'authorization'
        ],
    );
    expect(auth).toEqual(['Bearer jwt-a', 'Bearer jwt-b']);
  });

  it('a 401 on one owner clears only that session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    const container = createLinkContainer();
    const link = container.linkSessionStore.getState();
    link.setSession('token-a', session('jwt-a'));
    link.setSession('token-b', session('jwt-b'));
    container.linkSessionStore.getState().selectToken('token-b');
    await expect(
      container.syncStore.getState().binding!.httpFor('token-a').request('POST', '/x'),
    ).rejects.toThrow();
    expect(Object.keys(container.linkSessionStore.getState().sessions)).toEqual(['token-b']);
  });

  it('a surface without link sessions has no owner', () => {
    const container = createUserContainer('trainer');
    expect(container.syncStore.getState().outboxOwner()).toBeNull();
  });
});

describe('client container without the auth store (A3)', () => {
  it('throws a clear error when code uses the auth store on the client page', () => {
    const container = createLinkContainer();
    expect(() => container.authStore.getState()).toThrow(/not available on the client page/);
    expect(() => unavailableAuthStore().subscribe).toThrow(/subscribe/);
  });

  it('the user container has the auth store', () => {
    const container = createUserContainer('trainer');
    expect(container.authStore.getState().accessToken).toBeNull();
  });
});

describe('client container workout session on a shared device (follow-up 7)', () => {
  /** One page load of `/l/:token`: a new container over the same IndexedDB. */
  async function openPage(token: string, unlock = false): Promise<Container> {
    const container = createLinkContainer();
    await vi.waitFor(() => {
      expect(container.linkSessionStore.persist.hasHydrated()).toBe(true);
      expect(container.workoutSessionStore.persist.hasHydrated()).toBe(true);
    });
    if (unlock) container.linkSessionStore.getState().setSession(token, session(`jwt-${token}`));
    container.linkSessionStore.getState().selectToken(token);
    return container;
  }

  async function persisted(text: string): Promise<void> {
    await vi.waitFor(async () => {
      const row = await getDb().cache.get(WORKOUT_SESSION_STORAGE_KEY);
      expect(String(row?.value)).toContain(text);
    });
  }

  const loggedSet = (id: string) => ({
    id,
    sheetExerciseId: 'row-1',
    exerciseId: 'ex-1',
    setNumber: 1,
    reps: 10,
    load: 20,
    loggedAt: 1,
  });

  it('client B starts and ends a workout without a change to the workout of client A', async () => {
    await getDb().cache.clear();

    const pageA = await openPage('token-a', true);
    const workoutA = pageA.workoutSessionStore.getState();
    workoutA.start({
      sessionId: 'session-a',
      sheetId: 'sheet-a',
      workoutId: 'w-a',
      mode: 'SELF_GUIDED',
    });
    pageA.workoutSessionStore.getState().addSet(loggedSet('set-a1'));
    await persisted('set-a1');

    const pageB = await openPage('token-b', true);
    // The data of client A never shows on the page of client B.
    expect(pageB.workoutSessionStore.getState()).toMatchObject({ sessionId: null, sets: [] });
    pageB.workoutSessionStore
      .getState()
      .start({ sessionId: 'session-b', sheetId: 'sheet-b', workoutId: 'w-b', mode: 'SELF_GUIDED' });
    pageB.workoutSessionStore.getState().addSet(loggedSet('set-b1'));
    pageB.workoutSessionStore.getState().finish();
    await vi.waitFor(async () => {
      const row = await getDb().cache.get(WORKOUT_SESSION_STORAGE_KEY);
      expect(String(row?.value)).not.toContain('session-b');
    });

    const againA = await openPage('token-a');
    expect(againA.workoutSessionStore.getState()).toMatchObject({
      sessionId: 'session-a',
      sheetId: 'sheet-a',
      sets: [loggedSet('set-a1')],
    });
    expect(againA.workoutSessionStore.getState().isOpenFor('sheet-a')).toBe(true);
  });
});
