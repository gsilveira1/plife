import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RegisterForm } from './RegisterForm.tsx';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  post = vi.fn().mockResolvedValue({ status: 'CONFIRMATION_SENT' });
  container = {
    http: { post } as unknown as HttpClient,
    telemetry: noopTelemetry(),
  } as unknown as Container;
});

async function fill(email: string) {
  await userEvent.type(screen.getByLabelText('Nome'), 'Ana Souza');
  await userEvent.type(screen.getByLabelText('E-mail'), email);
  await userEvent.type(screen.getByLabelText('Senha'), 'Senha-forte-123');
  await userEvent.type(screen.getByLabelText('Confirme a senha'), 'Senha-forte-123');
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
}

describe('RegisterForm (S8)', () => {
  it('shows the "check your e-mail" state after the 202 answer', async () => {
    const { container: el } = render(<RegisterForm container={container} />);
    await fill('ana@example.com');
    expect(await screen.findByRole('heading', { name: 'Confira seu e-mail' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Enviamos um link para o e-mail informado.',
    );
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/register',
      expect.objectContaining({
        email: 'ana@example.com',
        acceptedTermsVersion: expect.any(String),
      }),
      expect.objectContaining({ anonymous: true, schema: expect.anything() }),
    );
    await expectNoA11yViolations(el);
  });

  it('shows the same text for every e-mail (no account enumeration)', async () => {
    const first = render(<RegisterForm container={container} />);
    await fill('new@example.com');
    const newText = (await screen.findByRole('status')).textContent;
    first.unmount();
    render(<RegisterForm container={container} />);
    await fill('known@example.com');
    expect((await screen.findByRole('status')).textContent).toBe(newText);
  });
});
