import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { AssessmentsTab } from './AssessmentsTab.tsx';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const point = (id: string, performedAt: string, fatPct: number, weightKg: number) => ({
  assessmentId: id,
  performedAt,
  weightKg,
  fatPct,
  leanMassKg: 48,
  girths: {},
});
const skinfold = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
  trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  type: 'SKINFOLD',
  performedAt: '2026-10-17T12:00:00.000Z',
  notes: null,
  createdAt: '2026-10-17T12:00:00.000Z',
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
  girths: {},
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
};

function containerWith(assessments: unknown[], points: unknown[]): Container {
  const get = vi.fn((path: string) =>
    Promise.resolve(path.endsWith('/evolution') ? { points } : { assessments }),
  );
  return {
    http: { get } as unknown as HttpClient,
    telemetry: noopTelemetry(),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  } as unknown as Container;
}

describe('AssessmentsTab (RN35)', () => {
  it('lists the released assessments with the evolution chart', async () => {
    const container = containerWith(
      [skinfold],
      [
        point('6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71', '2026-09-01T12:00:00.000Z', 7.2, 51),
        point(skinfold.id, skinfold.performedAt, 6.59, 52),
      ],
    );
    const { container: el } = render(
      <QueryClientProvider client={container.queryClient}>
        <AssessmentsTab container={container} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Suas avaliações' }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId('evolution-chart')).toBeInTheDocument();
    expect(el.querySelectorAll('[data-point="fatPct"]')).toHaveLength(2);
    expect(screen.getByText(/Dobras cutâneas/)).toBeInTheDocument();
    await expectNoA11yViolations(el);
  });

  it('shows the empty state when nothing is released', async () => {
    const container = containerWith([], []);
    render(
      <QueryClientProvider client={container.queryClient}>
        <AssessmentsTab container={container} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Nenhuma avaliação liberada ainda.')).toBeInTheDocument();
    expect(screen.queryByTestId('evolution-chart')).not.toBeInTheDocument();
  });
});
