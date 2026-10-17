import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLinkSessionStore } from '../../stores/linkSessionStore.ts';
import { HttpError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { setContainer, type Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { PinScreen } from './PinScreen.tsx';

const TOKEN = 'd'.repeat(43);
let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  localStorage.clear();
  post = vi.fn();
  const http = { post } as unknown as HttpClient;
  const telemetry = noopTelemetry();
  container = {
    surface: 'client',
    http,
    telemetry,
    linkSessionStore: createLinkSessionStore(
      { http: () => http, telemetry: () => telemetry },
      { storage: localStorage, now: () => Date.now() },
    ),
  } as unknown as Container;
  setContainer(container);
  container.linkSessionStore.getState().selectToken(TOKEN);
});

describe('PinScreen', () => {
  it('announces the lock once, keeps the countdown outside the live region, and focuses the title', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 423,
        code: 'PIN_LOCKED',
        retryAfterSeconds: 300,
      } as never),
    );
    const { container: el } = render(<PinScreen container={container} />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('');

    const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
    await userEvent.click(boxes[0]!);
    await userEvent.keyboard('000000');

    const title = await screen.findByRole('heading', { name: 'Acesso bloqueado por enquanto' });
    expect(title).toHaveFocus();
    // The same region (it stayed mounted) speaks the lock.
    expect(screen.getByRole('status')).toBe(status);
    const announced = status.textContent;
    expect(announced).toMatch(/^Acesso bloqueado\. Tente novamente em (5 min|4 min 59 s)\.$/);

    const countdown = screen.getByText(/Você errou o PIN 5 vezes/);
    expect(countdown.closest('[role="status"], [aria-live]')).toBeNull();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100));
    });
    expect(status.textContent).toBe(announced);
    await expectNoA11yViolations(el);
  });
});
