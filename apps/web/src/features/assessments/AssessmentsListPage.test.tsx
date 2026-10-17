import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssessmentsListPage } from './AssessmentsListPage.tsx';
import { createUiStore } from '../../stores/uiStore.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const CLIENT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62';
const client = {
  id: CLIENT_ID,
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
  trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  name: 'Ana Presencial',
  phone: null,
  birthDate: '1992-05-10',
  sex: 'FEMALE',
  goal: null,
  status: 'ACTIVE',
  modality: 'PRESENCIAL',
  hasPin: true,
  pinLockedUntil: null,
  consentAt: null,
  entitlements: { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: true },
  activeLinkId: null,
  activeSheetId: null,
  medicalClearanceAlert: false,
  version: 1,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};
const skinfold = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  clientId: CLIENT_ID,
  trainerId: client.trainerId,
  type: 'SKINFOLD',
  performedAt: '2026-10-17T12:00:00.000Z',
  notes: null,
  createdAt: '2026-10-17T12:00:00.000Z',
  sex: 'FEMALE',
  ageYears: 34,
  heightCm: 165,
  weightKg: 52,
  folds: {
    chest: 5,
    triceps: 7,
    midaxillary: 3,
    subscapular: 5,
    thigh: 10,
    suprailiac: 3,
    abdominal: 11,
  },
  girths: {},
  result: {
    protocol: 'JP7_SIRI',
    formulaVersion: 1,
    targetFatPct: 25,
    sumFoldsMm: 44,
    bodyDensity: 1.0731,
    fatPct: 11.3,
    fatMassKg: 5.88,
    leanMassKg: 46.12,
    idealWeightKg: 61.5,
  },
};

let get: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  get = vi.fn((path: string) => {
    if (path === `/v1/clients/${CLIENT_ID}`) return Promise.resolve(client);
    if (path.startsWith(`/v1/clients/${CLIENT_ID}/assessments/skinfold/evolution`))
      return Promise.resolve({ points: [] });
    return Promise.resolve({ items: [skinfold], nextCursor: null });
  });
  container = {
    http: { get } as unknown as HttpClient,
    telemetry: noopTelemetry(),
    uiStore: createUiStore(undefined),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  } as unknown as Container;
});

describe('AssessmentsListPage', () => {
  it('disables the button of a flag that is off with a hint, lists the history, and opens an item', async () => {
    const onNew = vi.fn();
    const onOpen = vi.fn();
    const { container: el } = render(
      <QueryClientProvider client={container.queryClient}>
        <AssessmentsListPage
          container={container}
          clientId={CLIENT_ID}
          onNew={onNew}
          onOpen={onOpen}
          onBack={() => undefined}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Ana Presencial')).toBeInTheDocument();
    const posture = screen.getByRole('button', { name: 'Nova avaliação postural' });
    expect(posture).toBeDisabled();
    expect(posture).toHaveAccessibleDescription(/Ligue o direito/);
    const skinfoldButton = screen.getByRole('button', { name: 'Nova avaliação de dobras' });
    expect(skinfoldButton).toBeEnabled();
    await userEvent.click(skinfoldButton);
    expect(onNew).toHaveBeenCalledWith('SKINFOLD');

    const card = await screen.findByRole('button', { name: /Dobras cutâneas.*11,30/ });
    await userEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith(skinfold.id);
    expect(screen.getByText(/Registre duas avaliações/)).toBeInTheDocument();
    await expectNoA11yViolations(el);

    await userEvent.click(screen.getByRole('tab', { name: 'Postural' }));
    expect(get).toHaveBeenCalledWith(
      expect.stringContaining(`/v1/clients/${CLIENT_ID}/assessments?type=POSTURE`),
      expect.anything(),
    );
  });
});
