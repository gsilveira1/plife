/**
 * Boot sequence shared by the islands: container, theme, telemetry, online events, PWA, and outbox triggers.
 */
import { registerMessages, type Messages } from '../i18n/index.ts';
import { startOutboxTriggers, flush, registerBackgroundSync } from '../offline/outbox.ts';
import { bootContainer, type Container, type ContainerFactory } from '../services/container.ts';
import type { Surface } from '../services/telemetry.ts';
import { applyThemeToDocument } from '../stores/uiStore.ts';
import { bindOnlineEvents } from '../stores/syncStore.ts';
import { registerPwa } from './pwa.ts';

export interface BootOptions {
  surface: Surface;
  /** Only the client page flushes the link outbox; the trainer area flushes the user outbox. */
  outboxScope?: 'link' | 'user';
  /** Texts of the island in addition to the `core` texts (the client page loads only its own texts). */
  messages: readonly Messages[];
  /** Builds the container of the surface (`createUserContainer` or `createLinkContainer`). */
  createContainer: ContainerFactory;
}

const booted = new Set<Surface>();

export function bootIsland({
  surface,
  outboxScope,
  messages,
  createContainer,
}: BootOptions): Container {
  const container = bootContainer(surface, createContainer);
  if (booted.has(surface)) return container;
  booted.add(surface);
  registerMessages(...messages);

  applyThemeToDocument(container.uiStore.getState().theme);
  container.telemetry.trackEvent('boot', {
    route: window.location.pathname.replace(/\/l\/.+/, '/l/[token]'),
  });
  container.telemetry.trackWebVitals();
  bindOnlineEvents(container.syncStore);
  void registerPwa(container.uiStore, container.telemetry);

  if (outboxScope) {
    const runFlush = () =>
      container.syncStore.getState().runFlush(flush, { http: container.http, scope: outboxScope });
    startOutboxTriggers({ flush: runFlush });
    void registerBackgroundSync();
    if (outboxScope === 'link') {
      // The entries of a link session go out when that session becomes current (unlock on this page).
      let owner = container.syncStore.getState().outboxOwner();
      container.linkSessionStore.subscribe(() => {
        const next = container.syncStore.getState().outboxOwner();
        if (next === owner) return;
        owner = next;
        if (next) void runFlush();
      });
    }
  }

  window.addEventListener('pagehide', () => void container.telemetry.flush());
  return container;
}
