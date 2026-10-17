import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCountdown, RestTimer } from './RestTimer.tsx';
import { expectNoA11yViolations } from '../../test/axe.ts';

describe('formatCountdown', () => {
  it('formats minutes and seconds, rounding up', () => {
    expect(formatCountdown(45_000)).toBe('0:45');
    expect(formatCountdown(90_500)).toBe('1:31');
    expect(formatCountdown(-10)).toBe('0:00');
  });
});

describe('RestTimer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts down, vibrates, and calls onFinish at zero', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.setSystemTime(new Date('2026-10-17T12:00:00Z'));
    const onFinish = vi.fn();
    const vibrate = vi.fn();
    const until = Date.now() + 3000;
    const { container } = render(
      <RestTimer until={until} onFinish={onFinish} onSkip={() => undefined} vibrate={vibrate} />,
    );
    expect(screen.getByRole('timer')).toHaveTextContent('0:03');
    expect(container.querySelector('[role="timer"]')).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('0:02');
    expect(onFinish).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith([200, 100, 200]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('renders nothing without a rest and offers a skip button', async () => {
    const onSkip = vi.fn();
    const { rerender } = render(
      <RestTimer
        until={null}
        onFinish={() => undefined}
        onSkip={onSkip}
        vibrate={() => undefined}
      />,
    );
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    rerender(
      <RestTimer
        until={Date.now() + 60_000}
        onFinish={() => undefined}
        onSkip={onSkip}
        vibrate={() => undefined}
      />,
    );
    expect(screen.getByRole('timer')).toHaveTextContent('1:00');
    await expectNoA11yViolations(document.body);
    await userEvent.click(screen.getByRole('button', { name: 'Pular descanso' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('announces only the start and the end through a status region that stays mounted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.setSystemTime(new Date('2026-10-17T12:00:00Z'));
    function Harness({ until }: { until: number | null }) {
      return (
        <RestTimer
          until={until}
          onFinish={onFinish}
          onSkip={() => undefined}
          vibrate={() => undefined}
        />
      );
    }
    let current: number | null = null;
    const onFinish = vi.fn(() => {
      current = null;
      rerender(<Harness until={current} />);
    });
    const { rerender } = render(<Harness until={null} />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('');

    current = Date.now() + 2000;
    rerender(<Harness until={current} />);
    expect(status).toHaveTextContent('Descanso de 2 s iniciado');
    // The countdown is not live: the timer has `aria-live="off"`, and the status does not change each second.
    expect(screen.getByRole('timer')).toHaveAttribute('aria-live', 'off');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(status).toHaveTextContent('Descanso de 2 s iniciado');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    // Same element: the region was not unmounted when the timer closed.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('Descanso terminado');
  });

  it('clears the start message when the user skips the rest', () => {
    const view = render(
      <RestTimer
        until={null}
        onFinish={() => undefined}
        onSkip={() => undefined}
        vibrate={() => undefined}
      />,
    );
    view.rerender(
      <RestTimer
        until={Date.now() + 60_000}
        onFinish={() => undefined}
        onSkip={() => undefined}
        vibrate={() => undefined}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Descanso de 1 min iniciado');
    view.rerender(
      <RestTimer
        until={null}
        onFinish={() => undefined}
        onSkip={() => undefined}
        vibrate={() => undefined}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
