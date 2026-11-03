/* Test support of the clients slice: a fake container with a mocked http client and a query provider. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { Client, ClientSummary } from '@personallife/contracts';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { setContainer, type Container } from '../../services/container.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { createUiStore } from '../../stores/uiStore.ts';
import type { ClientsNav } from './nav.ts';

export interface FakeHttp {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
}

/** Permissions of the default fake trainer: the pages that the client detail page links to. */
export const TRAINER_PERMISSIONS = [
  'client:read:own',
  'sheet:read',
  'training-log:read',
  'anamnesis:read',
  'assessment:read',
];

export function fakeContainer(permissions: string[] = TRAINER_PERMISSIONS): {
  container: Container;
  http: FakeHttp;
} {
  const http: FakeHttp = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  const telemetry = noopTelemetry();
  const container = {
    surface: 'trainer',
    http: http as unknown as HttpClient,
    telemetry,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    uiStore: createUiStore(undefined),
    authStore: { getState: () => ({ can: (p: string) => permissions.includes(p) }) },
  } as unknown as Container;
  setContainer(container);
  return { container, http };
}

export function fakeNav(): ClientsNav {
  return {
    listHref: '/app/clients',
    newHref: '/app/clients/new',
    detailHref: (id) => `/app/clients/${id}`,
    editHref: (id) => `/app/clients/${id}/edit`,
    sectionHref: (id, section) => `/app/clients/${id}/${section}`,
    toList: vi.fn(),
    toNew: vi.fn(),
    toDetail: vi.fn(),
    toEdit: vi.fn(),
    toSection: vi.fn(),
  };
}

export function renderWithQuery(container: Container, ui: ReactNode) {
  return render(<QueryClientProvider client={container.queryClient}>{ui}</QueryClientProvider>);
}

export const CLIENT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60';

export function sampleClient(overrides: Partial<Client> = {}): Client {
  return {
    id: CLIENT_ID,
    tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
    trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
    name: 'Ana Silva',
    phone: '+55 11 99999-0000',
    birthDate: '1990-05-20',
    sex: 'FEMALE',
    goal: 'Hipertrofia',
    status: 'ACTIVE',
    paymentStatus: 'CURRENT',
    modality: 'HIBRIDO',
    hasPin: true,
    pinLockedUntil: null,
    consentAt: null,
    entitlements: { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: true },
    activeLinkId: null,
    activeSheetId: null,
    medicalClearanceAlert: false,
    version: 1,
    createdAt: '2026-10-17T10:00:00.000Z',
    updatedAt: '2026-10-17T10:00:00.000Z',
    ...overrides,
  };
}

export function sampleSummary(overrides: Partial<ClientSummary> = {}): ClientSummary {
  const full = sampleClient();
  return {
    id: full.id,
    name: full.name,
    status: full.status,
    paymentStatus: full.paymentStatus,
    modality: full.modality,
    trainerId: full.trainerId,
    hasPin: full.hasPin,
    activeSheetId: full.activeSheetId,
    medicalClearanceAlert: full.medicalClearanceAlert,
    updatedAt: full.updatedAt,
    ...overrides,
  };
}
