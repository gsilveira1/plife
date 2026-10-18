import { useEffect } from 'react';
import type { Telemetry } from '../../services/telemetry.ts';
import { isStandalone, requestPersistentStorage } from './install.ts';

/**
 * Calls `navigator.storage.persist()` when the page runs as the installed app, or when the browser fires
 * `appinstalled` (section 6.4). iOS has no `appinstalled` event: the installed app runs standalone.
 */
export function usePersistAfterInstall(
  telemetry: Telemetry,
  request: () => Promise<boolean | null> = requestPersistentStorage,
): void {
  useEffect(() => {
    const persist = () => {
      request()
        .then((persisted) => {
          if (persisted !== null) {
            telemetry.trackEvent('media.cache.persist', { 'media.cache.persisted': persisted });
          }
        })
        .catch((error: unknown) => telemetry.trackError(error, { component: 'link.persist' }));
    };
    if (isStandalone()) persist();
    window.addEventListener('appinstalled', persist);
    return () => window.removeEventListener('appinstalled', persist);
  }, [telemetry, request]);
}
