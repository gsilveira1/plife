/**
 * Test helpers of the admin console pages: a container with a fake http client and a platform user.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { AuthUser } from '@personallife/contracts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { setContainer, type Container } from '../../services/container.ts';
import type { HttpClient } from '../../services/http.ts';
import { createAuthStore } from '../../stores/authStore.ts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createUiStore } from '../../stores/uiStore.ts';

export const platformUser: AuthUser = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'admin@example.com',
  name: 'Admin',
  mfaEnabled: true,
  memberships: [
    {
      tenantId: null,
      tenantName: null,
      plan: null,
      roleKey: 'PLATFORM_ADMIN',
      roleScope: 'PLATFORM',
    },
  ],
  permissions: [
    'platform:tenants:read',
    'platform:tenants:manage',
    'platform:tenants:impersonate',
    'platform:users:manage',
    'platform:exercise-library:manage',
    'platform:anamnesis-template:manage',
    'platform:audit:read',
    'platform:config:manage',
  ],
  tenantId: null,
};

export interface TestContainer extends Container {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  del: ReturnType<typeof vi.fn>;
}

function fakeSession() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

/** Builds and registers a container whose http client is four `vi.fn()` mocks. */
export function makeTestContainer(): TestContainer {
  const get = vi.fn();
  const post = vi.fn();
  const put = vi.fn();
  const del = vi.fn();
  const http = { get, post, put, delete: del } as unknown as HttpClient;
  const telemetry = noopTelemetry();
  const container = {
    surface: 'admin',
    http,
    telemetry,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    authStore: createAuthStore(
      { http: () => http, telemetry: () => telemetry },
      () => Date.now(),
      fakeSession(),
    ),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
    get,
    post,
    put,
    del,
  } as unknown as TestContainer;
  setContainer(container);
  return container;
}

export function renderWithQuery(container: Container, element: ReactElement) {
  return render(
    <QueryClientProvider client={container.queryClient}>{element}</QueryClientProvider>,
  );
}
