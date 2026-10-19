import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResetPasswordForm } from './ResetPasswordForm.tsx';
import { HttpError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';

const TOKEN = 'b'.repeat(43);
let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  post = vi.fn().mockResolvedValue(undefined);
  container = {
    http: { post } as unknown as HttpClient,
    telemetry: noopTelemetry(),
  } as unknown as Container;
});

async function submitNewPassword() {
  await userEvent.type(
    screen.getByLabelText('Nova senha', { selector: 'input' }),
    'Nova-senha-forte-1',
  );
  await userEvent.type(screen.getByLabelText('Confirme a senha'), 'Nova-senha-forte-1');
  await userEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
}

describe('ResetPasswordForm (P2-S2, item 11)', () => {
  it('sends the token of the link and forgets it after the new password is saved', async () => {
    const onTokenSpent = vi.fn();
    render(<ResetPasswordForm container={container} token={TOKEN} onTokenSpent={onTokenSpent} />);
    await submitNewPassword();
    expect(await screen.findByRole('status')).toHaveTextContent('Senha alterada!');
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/password-reset/confirm',
      { token: TOKEN, password: 'Nova-senha-forte-1' },
      { anonymous: true },
    );
    expect(onTokenSpent).toHaveBeenCalledTimes(1);
  });

  it('forgets a used or expired token, so that the page can ask for a new link later', async () => {
    post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' }),
    );
    const onTokenSpent = vi.fn();
    render(<ResetPasswordForm container={container} token={TOKEN} onTokenSpent={onTokenSpent} />);
    await submitNewPassword();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onTokenSpent).toHaveBeenCalledTimes(1);
  });
});
