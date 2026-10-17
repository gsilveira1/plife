import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EvolutionChart } from './EvolutionChart.tsx';
import { expectNoA11yViolations } from '../../test/axe.ts';

const points = [
  {
    assessmentId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
    performedAt: '2026-09-01T12:00:00.000Z',
    weightKg: 52,
    fatPct: 6.59,
    leanMassKg: 48.57,
    girths: {},
  },
  {
    assessmentId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
    performedAt: '2026-10-01T12:00:00.000Z',
    weightKg: 54,
    fatPct: 6.1,
    leanMassKg: 50.7,
    girths: {},
  },
  {
    assessmentId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72',
    performedAt: '2026-11-01T12:00:00.000Z',
    weightKg: 55.5,
    fatPct: 5.8,
    leanMassKg: 52.3,
    girths: {},
  },
];

describe('EvolutionChart', () => {
  it('renders one point for each assessment in both series and the values table', async () => {
    const { container } = render(<EvolutionChart points={points} />);
    expect(
      screen.getByRole('img', { name: 'Gráfico de evolução de % de gordura e peso' }),
    ).toBeInTheDocument();
    expect(container.querySelectorAll('[data-point="fatPct"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-point="weightKg"]')).toHaveLength(3);
    expect(container.querySelectorAll('path')).toHaveLength(2);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('6,59')).toBeInTheDocument();
    expect(screen.getByText('55,50')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows the empty hint with fewer than two points', () => {
    render(<EvolutionChart points={points.slice(0, 1)} />);
    expect(screen.getByText(/Registre duas avaliações/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
