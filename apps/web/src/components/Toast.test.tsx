import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastRegion } from './Toast.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('ToastRegion', () => {
  it('has one live region, no live role per toast, and dismisses on click', async () => {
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
    const region = screen.getByRole('region', { name: 'Notificações' });
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveTextContent('Falhou');
    expect(region).toHaveTextContent('Salvo');
    expect(container.querySelectorAll('[aria-live], [role="alert"], [role="status"]')).toHaveLength(
      1,
    );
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
  });

  it('pauses the close timer on hover and keeps the time that is left', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <ToastRegion
        toasts={[{ id: 'a', kind: 'info', message: 'Salvo', durationMs: 1000 }]}
        onDismiss={onDismiss}
      />,
    );
    const toast = screen.getByText('Salvo').parentElement!;
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.mouseEnter(toast);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.mouseLeave(toast);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(onDismiss).toHaveBeenCalledWith('a');
  });

  it('pauses the close timer while the focus is in the toast', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <ToastRegion
        toasts={[{ id: 'a', kind: 'warning', message: 'Atenção', durationMs: 1000 }]}
        onDismiss={onDismiss}
      />,
    );
    const close = screen.getByRole('button', { name: 'Dispensar' });
    act(() => close.focus());
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => close.blur());
    act(() => {
      vi.advanceTimersByTime(1001);
    });
    expect(onDismiss).toHaveBeenCalledWith('a');
  });

  it('gives the close button a 44 px target', () => {
    render(
      <ToastRegion
        toasts={[{ id: 'a', kind: 'info', message: 'x', durationMs: 0 }]}
        onDismiss={() => undefined}
      />,
    );
    const close = screen.getByRole('button', { name: 'Dispensar' });
    expect(close.className).toContain('min-h-11');
    expect(close.className).toContain('min-w-11');
  });
});
