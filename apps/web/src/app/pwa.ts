/**
 * Service worker registration with the "nova versão disponível" prompt (section 6.3).
 * The virtual module exists only when the PWA integration runs (build and preview); in tests it is absent.
 */
import type { createUiStore } from '../stores/uiStore.ts';
import type { Telemetry } from '../services/telemetry.ts';

export async function registerPwa(
  uiStore: ReturnType<typeof createUiStore>,
  telemetry: Telemetry,
): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const { registerSW } = await import('virtual:pwa-register');
    const update = registerSW({
      onNeedRefresh: () => uiStore.getState().setUpdateAvailable(() => update(true)),
      onOfflineReady: () => uiStore.getState().setOfflineReady(true),
      onRegisterError: (error) => telemetry.trackError(error, { component: 'pwa.register' }),
    });
  } catch (error) {
    // Without the virtual module (dev server) the app works as a plain web page.
    console.warn('[pwa] service worker registration skipped', error);
  }
}
