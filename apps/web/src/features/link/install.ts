/** Install-on-home-screen detection (section 6.4). */
export type InstallPlatform = 'ios' | 'android' | 'other';

export function isStandalone(win: Window = window): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || win.matchMedia?.('(display-mode: standalone)').matches === true;
}

export function detectPlatform(userAgent: string = navigator.userAgent): InstallPlatform {
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios';
  if (/android/i.test(userAgent)) return 'android';
  return 'other';
}

export const INSTALL_DISMISS_PREFIX = 'personallife:install-dismissed:';

export function wasInstallDismissed(
  token: string,
  storage: Pick<Storage, 'getItem'> = localStorage,
): boolean {
  try {
    return storage.getItem(`${INSTALL_DISMISS_PREFIX}${token}`) === '1';
  } catch (error) {
    console.warn('[install] cannot read storage', error);
    return false;
  }
}

export function dismissInstall(
  token: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(`${INSTALL_DISMISS_PREFIX}${token}`, '1');
  } catch (error) {
    console.warn('[install] cannot write storage', error);
  }
}

/**
 * Section 6.4 and 15.5: after the install on the home screen, ask the browser to keep the storage of the
 * page (the offline media) when the device is low on space. Returns the result, or null when the browser
 * has no Storage API.
 */
export async function requestPersistentStorage(
  storage: Pick<StorageManager, 'persist' | 'persisted'> | undefined = typeof navigator ===
  'undefined'
    ? undefined
    : navigator.storage,
): Promise<boolean | null> {
  if (!storage || typeof storage.persist !== 'function') return null;
  if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
  return storage.persist();
}
