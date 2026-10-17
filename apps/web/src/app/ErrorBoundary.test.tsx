import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { createTelemetry } from '../services/telemetry.ts';

function Boom(): never {
  throw new Error('render failed');
}

describe('ErrorBoundary', () => {
  it('reports the error to telemetry and shows the pt-BR message with a reference', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const telemetry = createTelemetry({
      surface: 'trainer',
      version: 't',
      otlpUrl: '',
      transport: async () => undefined,
    });
    const spy = vi.spyOn(telemetry, 'trackError');
    render(
      <ErrorBoundary telemetry={telemetry}>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Ops, algo quebrou por aqui');
    expect(spy).toHaveBeenCalledWith(expect.any(Error), { component: 'ErrorBoundary' });
    expect(screen.getByText(/Referência: [0-9a-f]{8}/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeInTheDocument();
    error.mockRestore();
  });
});
