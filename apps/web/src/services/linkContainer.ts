/**
 * Container of the client page (`/l/:token`). Requests send the token of the current link session.
 * It has no auth store, so the page does not load the trainer session code (finding A3).
 */
import { composeContainer, type Container } from './container.ts';

/** Stand-in for the auth store on the client page. A use of it is a defect, so each access throws. */
export function unavailableAuthStore(): Container['authStore'] {
  return new Proxy({} as Container['authStore'], {
    get(_target, property) {
      throw new Error(`The auth store is not available on the client page (${String(property)})`);
    },
  });
}

export function createLinkContainer(): Container {
  return composeContainer('client', ({ linkSessionStore }) => ({
    authStore: unavailableAuthStore(),
    getToken: () => linkSessionStore.getState().current()?.sessionToken ?? null,
    onUnauthorized: async () => {
      // A 401 on the link means the link was revoked or the PIN changed (section 7.5): drop the session.
      linkSessionStore.getState().leave();
      return null;
    },
  }));
}
