import { describe, expect, it, vi } from 'vitest';
import { forgetLinkToken, takeLinkToken, type LinkTokenEnv } from './linkToken.ts';

const KEY = 'pl.test.token';

function env(href: string, stored: Record<string, string> = {}) {
  const storage = new Map(Object.entries(stored));
  const replaceState = vi.fn();
  const value: LinkTokenEnv = {
    location: { href },
    history: { state: { from: 'test' }, replaceState },
    storage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, item) => void storage.set(key, item),
      removeItem: (key) => void storage.delete(key),
    },
  };
  return { value, storage, replaceState };
}

describe('takeLinkToken (P2-S2, item 11)', () => {
  it('reads the token of the fragment and removes it from the address bar', () => {
    const { value, storage, replaceState } = env(
      'https://app.test/confirm-registration#token=abc_DEF-1',
    );
    expect(takeLinkToken(KEY, value)).toBe('abc_DEF-1');
    expect(replaceState).toHaveBeenCalledWith({ from: 'test' }, '', '/confirm-registration');
    // A reload of the tab still has the token until the submit.
    expect(storage.get(KEY)).toBe('abc_DEF-1');
  });

  it('accepts an old link with ?token= (one release) and keeps the other query values', () => {
    const { value, replaceState } = env('https://app.test/reset-password/?token=old&utm=x');
    expect(takeLinkToken(KEY, value)).toBe('old');
    expect(replaceState).toHaveBeenCalledWith({ from: 'test' }, '', '/reset-password/?utm=x');
  });

  it('prefers the fragment and removes both', () => {
    const { value, replaceState } = env('https://app.test/reset-password?token=old#token=new');
    expect(takeLinkToken(KEY, value)).toBe('new');
    expect(replaceState).toHaveBeenCalledWith({ from: 'test' }, '', '/reset-password');
  });

  it('after a reload (no token in the address bar), reads the token of the tab', () => {
    const { value, replaceState } = env('https://app.test/confirm-registration', { [KEY]: 'kept' });
    expect(takeLinkToken(KEY, value)).toBe('kept');
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('returns null without a token', () => {
    expect(takeLinkToken(KEY, env('https://app.test/confirm-registration').value)).toBeNull();
    expect(
      takeLinkToken(KEY, env('https://app.test/confirm-registration#other=1').value),
    ).toBeNull();
  });

  it('still returns the token when the storage of the tab does not work', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { value } = env('https://app.test/confirm-registration#token=abc');
    value.storage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => undefined,
    };
    expect(takeLinkToken(KEY, value)).toBe('abc');
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('forgetLinkToken removes the token of the tab', () => {
    const { value, storage } = env('https://app.test/x', { [KEY]: 'kept' });
    forgetLinkToken(KEY, value.storage);
    expect(storage.has(KEY)).toBe(false);
  });
});
