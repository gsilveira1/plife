/**
 * Composition root of an island. Wires the telemetry, the http client, and the stores once per surface.
 * Components reach the stores through the hooks exported here. Tests build their own stores with the factories.
 */
import { QueryClient } from '@tanstack/react-query';
import { createDexieStorage } from '../offline/db.ts';
import { createAnamnesisDraftStore } from '../stores/anamnesisDraftStore.ts';
import { createAuthStore } from '../stores/authStore.ts';
import { createLinkSessionStore } from '../stores/linkSessionStore.ts';
import { createSyncStore } from '../stores/syncStore.ts';
import { createUiStore } from '../stores/uiStore.ts';
import { createWorkoutSessionStore } from '../stores/workoutSessionStore.ts';
import { env } from './env.ts';
import { createHttpClient, isHttpError, type HttpClient } from './http.ts';
import { createTelemetry, type Surface, type Telemetry } from './telemetry.ts';

export interface Container {
  surface: Surface;
  telemetry: Telemetry;
  http: HttpClient;
  queryClient: QueryClient;
  authStore: ReturnType<typeof createAuthStore>;
  linkSessionStore: ReturnType<typeof createLinkSessionStore>;
  syncStore: ReturnType<typeof createSyncStore>;
  uiStore: ReturnType<typeof createUiStore>;
  workoutSessionStore: ReturnType<typeof createWorkoutSessionStore>;
  anamnesisDraftStore: ReturnType<typeof createAnamnesisDraftStore>;
}

let current: Container | null = null;

export function createContainer(surface: Surface): Container {
  const telemetry = createTelemetry({ surface, version: env.appVersion, otlpUrl: env.otlpUrl });
  const ports = { http: () => container.http, telemetry: () => telemetry };
  const storage = createDexieStorage();

  const authStore = createAuthStore(ports);
  const linkSessionStore = createLinkSessionStore(ports, { storage });

  const httpOptions = {
    baseUrl: env.apiUrl,
    appVersion: env.appVersion,
    traceparent: () => telemetry.traceparent(),
  };
  const http = createHttpClient({
    baseUrl: env.apiUrl,
    appVersion: env.appVersion,
    traceparent: () => telemetry.traceparent(),
    // The client page sends the link session; the other surfaces send the user access token.
    getToken: () =>
      surface === 'client'
        ? (linkSessionStore.getState().current()?.sessionToken ?? null)
        : authStore.getState().accessToken,
    onUnauthorized: async () => {
      if (surface === 'client') {
        // A 401 on the link means the link was revoked or the PIN changed (section 7.5): drop the session.
        linkSessionStore.getState().leave();
        return null;
      }
      return authStore.getState().refresh();
    },
  });

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) => !isHttpError(error) && count < 2,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: 0 },
    },
  });

  // The outbox of the client page belongs to the current link session (finding A2). Each owner gets
  // an http client that sends the token of that session, never the token of another session.
  const linkHttp = new Map<string, HttpClient>();
  const httpFor = (owner: string): HttpClient => {
    let client = linkHttp.get(owner);
    if (!client) {
      client = createHttpClient({
        ...httpOptions,
        getToken: () => {
          const session = linkSessionStore.getState().sessions[owner];
          return session && session.expiresAt > Date.now() ? session.sessionToken : null;
        },
        onUnauthorized: async () => {
          linkSessionStore.getState().clearSession(owner);
          return null;
        },
      });
      linkHttp.set(owner, client);
    }
    return client;
  };
  const syncStore = createSyncStore();
  syncStore.getState().bindOutbox({
    owner: () => {
      if (surface !== 'client') return null;
      const link = linkSessionStore.getState();
      return link.current() ? link.token : null;
    },
    httpFor,
    telemetry,
  });

  const container: Container = {
    surface,
    telemetry,
    http,
    queryClient,
    authStore,
    linkSessionStore,
    syncStore,
    uiStore: createUiStore(),
    workoutSessionStore: createWorkoutSessionStore(storage),
    anamnesisDraftStore: createAnamnesisDraftStore(storage),
  };
  return container;
}

/** Sets the active container. Each island calls it once before the first render. */
export function bootContainer(surface: Surface): Container {
  if (current && current.surface === surface) return current;
  current = createContainer(surface);
  return current;
}

/** Test support: inject a prepared container. */
export function setContainer(container: Container | null): void {
  current = container;
}

export function getContainer(): Container {
  if (!current) throw new Error('Container is not booted. Call bootContainer(surface) first.');
  return current;
}
