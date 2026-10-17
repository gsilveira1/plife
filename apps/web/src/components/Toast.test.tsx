import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ToastRegion } from './Toast.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

describe('ToastRegion', () => {
  it('renders toasts with the right roles and dismisses on click', async () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <ToastRegion
        toasts={[
          { id: 'a', kind: 'error', message: 'Falhou', durationMs: 0 },
          { id: 'b', kind: 'success', message: 'Salvo', durationMs: 0 },
        ]}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falhou');
    expect(screen.getByRole('status')).toHaveTextContent('Salvo');
    await userEvent.click(screen.getAllByRole('button', { name: 'Dispensar' })[0]!);
    expect(onDismiss).toHaveBeenCalledWith('a');
    await expectNoA11yViolations(container);
  });

  it('auto-dismisses after the duration', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <ToastRegion
        toasts={[{ id: 'a', kind: 'info', message: 'x', durationMs: 1000 }]}
        onDismiss={onDismiss}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(1001);
    });
    expect(onDismiss).toHaveBeenCalledWith('a');
    vi.useRealTimers();
  });
});
