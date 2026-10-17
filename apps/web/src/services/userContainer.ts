/**
 * Container of the surfaces with a user session (trainer, admin, and the public sign-in pages).
 * Requests send the access token, and a 401 runs one silent refresh.
 */
import { createAuthStore } from '../stores/authStore.ts';
import { composeContainer, type Container } from './container.ts';
import type { Surface } from './telemetry.ts';

export function createUserContainer(surface: Surface): Container {
  return composeContainer(surface, ({ ports }) => {
    const authStore = createAuthStore(ports);
    return {
      authStore,
      getToken: () => authStore.getState().accessToken,
      onUnauthorized: () => authStore.getState().refresh(),
    };
  });
}
