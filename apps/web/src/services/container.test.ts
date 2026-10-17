import { afterEach, describe, expect, it, vi } from 'vitest';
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
