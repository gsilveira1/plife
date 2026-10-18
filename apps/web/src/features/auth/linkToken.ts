/**
 * The token of an e-mail link (the sign-up confirmation and the password reset).
 *
 * P2-S2 (patch 2, wave C): the e-mail link carries the token in the fragment (`#token=`). The browser never
 * sends a fragment to a server, so nginx and the `Referer` header never see it. The island reads the
 * token when its module loads, before any request, and removes it from the address bar and the history.
 * An old link with `?token=` still works for one release (the decision of section 8.3 of the plan).
 *
 * Item 11: the token stays in the `sessionStorage` of the tab until the page ends its work (a success or
 * a bad token). Thus a reload of the page still works, and a new tab or a closed tab forgets it.
 */

/** The `sessionStorage` key of the confirmation token. */
export const CONFIRM_TOKEN_KEY = 'pl.auth.confirm-registration.token';
/** The `sessionStorage` key of the reset token. */
export const RESET_TOKEN_KEY = 'pl.auth.reset-password.token';

type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface LinkTokenEnv {
  location: Pick<Location, 'href'>;
  history: Pick<History, 'state' | 'replaceState'>;
  storage: TokenStorage | null;
}

function tabStorage(): TokenStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    // A browser can block the storage (privacy settings). The page then works without a reload copy.
    return null;
  }
}

function browserEnv(): LinkTokenEnv {
  return { location: window.location, history: window.history, storage: tabStorage() };
}

function warnStorage(error: unknown): void {
  console.warn(
    '[auth] the storage of the tab does not work: a reload of this page needs the e-mail link again',
    error,
  );
}

/** Reads the token of the link, removes it from the address bar, and keeps it in the tab. */
export function takeLinkToken(key: string, env: LinkTokenEnv = browserEnv()): string | null {
  const url = new URL(env.location.href);
  const fromFragment = new URLSearchParams(url.hash.replace(/^#/, '')).get('token');
  const fromQuery = url.searchParams.get('token');
  if (fromFragment !== null || fromQuery !== null) {
    url.searchParams.delete('token');
    env.history.replaceState(env.history.state, '', `${url.pathname}${url.search}`);
  }
  const token = fromFragment || fromQuery || null;
  try {
    if (token) {
      env.storage?.setItem(key, token);
      return token;
    }
    return env.storage?.getItem(key) ?? null;
  } catch (error) {
    warnStorage(error);
    return token;
  }
}

/** Removes the token from the tab after a success or a bad token. */
export function forgetLinkToken(key: string, storage: TokenStorage | null = tabStorage()): void {
  try {
    storage?.removeItem(key);
  } catch (error) {
    warnStorage(error);
  }
}
