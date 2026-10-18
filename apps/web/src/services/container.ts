/**
 * Composition root of an island. Wires the telemetry, the http client, and the stores once per surface.
 * Components reach the stores through the hooks exported here. Tests build their own stores with the factories.
 *
 * This module does not import the auth store: the client page (`linkContainer.ts`) must not load the
 * trainer session code (finding A3). The surfaces with a user session use `userContainer.ts`.
 */
import { QueryClient } from '@tanstack/react-query';
import { createDexieStorage } from '../offline/db.ts';
import { createAnamnesisDraftStore } from '../stores/anamnesisDraftStore.ts';
import type { createAuthStore } from '../stores/authStore.ts';
import { createLinkSessionStore } from '../stores/linkSessionStore.ts';
import type { StorePorts } from '../stores/ports.ts';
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

/** How a surface authenticates its requests: the user session or the link session. */
export interface SurfaceAuth {
  authStore: Container['authStore'];
  getToken: () => string | null;
  /** Called once on a 401. Returns a new token to retry with, or null. */
  onUnauthorized: () => Promise<string | null>;
}

export interface SurfaceAuthParts {
  ports: StorePorts;
  linkSessionStore: Container['linkSessionStore'];
}

export type ContainerFactory = (surface: Surface) => Container;

let current: Container | null = null;

/** Builds the parts that all surfaces share. `auth` gives the session of the surface. */
export function composeContainer(
  surface: Surface,
  auth: (parts: SurfaceAuthParts) => SurfaceAuth,
): Container {
  const telemetry = createTelemetry({ surface, version: env.appVersion, otlpUrl: env.otlpUrl });
  const ports = { http: () => container.http, telemetry: () => telemetry };
  const storage = createDexieStorage();

  const linkSessionStore = createLinkSessionStore(ports, { storage });
  const { authStore, getToken, onUnauthorized } = auth({ ports, linkSessionStore });

  const httpOptions = {
    baseUrl: env.apiUrl,
    appVersion: env.appVersion,
    traceparent: () => telemetry.traceparent(),
  };
  const http = createHttpClient({ ...httpOptions, getToken, onUnauthorized });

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
  /** Key of the current link session (the link token), or null. It owns the outbox and the workout. */
  const linkOwner = (): string | null => {
    if (surface !== 'client') return null;
    const link = linkSessionStore.getState();
    return link.current() ? link.token : null;
  };
  const syncStore = createSyncStore();
  syncStore.getState().bindOutbox({ owner: linkOwner, httpFor, telemetry });

  // Shared device (follow-up 7): each link session keeps its own workout in progress. The screen
  // shows only the workout of the current link session, never the workout of another client.
  const workoutSessionStore = createWorkoutSessionStore(storage);
  const bindWorkoutOwner = () => workoutSessionStore.getState().bindOwner(linkOwner());
  linkSessionStore.subscribe(bindWorkoutOwner);
  bindWorkoutOwner();

  const container: Container = {
    surface,
    telemetry,
    http,
    queryClient,
    authStore,
    linkSessionStore,
    syncStore,
    uiStore: createUiStore(),
    workoutSessionStore,
    anamnesisDraftStore: createAnamnesisDraftStore(storage),
  };
  return container;
}

/** Sets the active container. Each island calls it once before the first render. */
export function bootContainer(surface: Surface, create: ContainerFactory): Container {
  if (current && current.surface === surface) return current;
  current = create(surface);
  return current;
}

/** Test support: inject a prepared container. */
export function setContainer(container: Container | null): void {
  current = container;
}

/** The booted container, or null before the boot (unit tests that render one component). */
export function peekContainer(): Container | null {
  return current;
}

export function getContainer(): Container {
  if (!current) throw new Error('Container is not booted. Call bootContainer(surface) first.');
  return current;
}
