import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { AssessmentDetailPage } from './AssessmentDetailPage.tsx';
import { createUiStore } from '../../stores/uiStore.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const base = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
  trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  performedAt: '2026-10-17T12:00:00.000Z',
  notes: 'obs',
  createdAt: '2026-10-17T12:00:00.000Z',
};

function containerWith(assessment: unknown): Container {
  return {
    http: { get: vi.fn().mockResolvedValue(assessment) } as unknown as HttpClient,
    telemetry: noopTelemetry(),
    uiStore: createUiStore(undefined),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  } as unknown as Container;
}

function renderPage(container: Container) {
  return render(
    <QueryClientProvider client={container.queryClient}>
      <AssessmentDetailPage
        container={container}
        assessmentId={base.id}
        onBack={() => undefined}
        onDeleted={() => undefined}
      />
    </QueryClientProvider>,
  );
}

describe('AssessmentDetailPage', () => {
  it('shows the results and the girths of a skinfold assessment', async () => {
    const container = containerWith({
      ...base,
      type: 'SKINFOLD',
      sex: 'MALE',
      ageYears: 34,
      heightCm: 170,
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
      girths: { waist: 70.5 },
      result: {
        protocol: 'JP7_SIRI',
        formulaVersion: 1,
        targetFatPct: 15,
        sumFoldsMm: 44,
        bodyDensity: 1.08412,
        fatPct: 6.59,
        fatMassKg: 3.43,
        leanMassKg: 48.57,
        idealWeightKg: 57.15,
      },
    });
    const { container: el } = renderPage(container);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Dobras cutâneas' }),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('skinfold-results').querySelector('[data-result="fatPct"]'),
    ).toHaveTextContent('6,59');
    expect(screen.getByText('Cintura')).toBeInTheDocument();
    expect(screen.getByText('70,50')).toBeInTheDocument();
    expect(screen.getByText('obs')).toBeInTheDocument();
    await expectNoA11yViolations(el);
  });

  it('shows the findings and the photos of a posture assessment', async () => {
    const container = containerWith({
      ...base,
      type: 'POSTURE',
      checklistVersion: 1,
      findings: [
        { view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MODERATE', note: 'direito' },
      ],
      photos: [{ key: 'tenants/t/POSTURE_PHOTO/a.jpg', url: 'https://x/a.jpg' }],
    });
    const { container: el } = renderPage(container);
    expect(await screen.findByRole('heading', { level: 1, name: 'Postural' })).toBeInTheDocument();
    expect(screen.getByText(/Anterior: Joelho valgo \(Moderado\)/)).toBeInTheDocument();
    expect(screen.getByText('direito')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Fotos 1' })).toHaveAttribute('src', 'https://x/a.jpg');
    await expectNoA11yViolations(el);
  });

  it('P2-A8: says that the photos are not available when the media is off in this environment', async () => {
    const container = containerWith({
      ...base,
      type: 'POSTURE',
      checklistVersion: 1,
      findings: [],
      photos: [],
      photosUnavailable: true,
    });
    const { container: el } = renderPage(container);
    expect(await screen.findByRole('heading', { level: 1, name: 'Postural' })).toBeInTheDocument();
    expect(screen.getByText('Foto indisponível neste ambiente.')).toBeInTheDocument();
    expect(screen.queryByText('Sem fotos.')).toBeNull();
    await expectNoA11yViolations(el);
  });
});
