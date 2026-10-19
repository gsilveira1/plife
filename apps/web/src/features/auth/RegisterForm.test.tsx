import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RegisterForm } from './RegisterForm.tsx';
import { HttpError, type HttpClient } from '../../services/http.ts';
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
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
}

describe('RegisterForm (S8, wave C)', () => {
  it('asks only for the name, the e-mail, and the tenant name (no password)', () => {
    render(<RegisterForm container={container} />);
    expect(screen.getByLabelText('Nome')).toBeRequired();
    expect(screen.getByLabelText('E-mail')).toBeRequired();
    expect(screen.queryByLabelText(/Senha/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Confirme a senha')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('P2-W3: after the 202, shows "Confira seu e-mail" and moves the focus to its heading', async () => {
    const { container: el } = render(<RegisterForm container={container} />);
    await fill('ana@example.com');
    const heading = await screen.findByRole('heading', { name: 'Confira seu e-mail' });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Enviamos um link para o e-mail informado.',
    );
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/register',
      {
        name: 'Ana Souza',
        email: 'ana@example.com',
        acceptedTermsVersion: expect.any(String),
      },
      expect.objectContaining({ anonymous: true, schema: expect.anything() }),
    );
    await expectNoA11yViolations(el);
  });

  it('P2-W19: shows the same texts for every e-mail, with the 15-minute hint', async () => {
    const first = render(<RegisterForm container={container} />);
    await fill('new@example.com');
    await screen.findByRole('status');
    const newText = first.container.textContent;
    expect(newText).toContain('Se não chegar em 15 minutos,');
    first.unmount();
    const second = render(<RegisterForm container={container} />);
    await fill('known@example.com');
    await screen.findByRole('status');
    expect(second.container.textContent).toBe(newText);
  });

  it('P2-S6: a terms version that is not current shows a pt-BR message', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'TERMS_VERSION_MISMATCH',
      }),
    );
    render(<RegisterForm container={container} />);
    await fill('ana@example.com');
    expect(await screen.findByRole('alert')).toHaveTextContent('Os termos de uso mudaram.');
  });
});
