import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Input } from './Input.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

describe('Input', () => {
  it('links the label, the hint, and the error', async () => {
    const { container, rerender } = render(
      <Input label="E-mail" type="email" hint="Use o e-mail da conta" />,
    );
    const input = screen.getByLabelText('E-mail');
    expect(input).toHaveAccessibleDescription('Use o e-mail da conta');
    rerender(<Input label="E-mail" type="email" error="Informe um e-mail válido." />);
    expect(screen.getByLabelText('E-mail')).toBeInvalid();
    expect(screen.getByLabelText('E-mail')).toHaveAccessibleDescription(
      'Informe um e-mail válido.',
    );
    // One error summary per form at most: a field error is not a live region (N errors gave N+1 announcements).
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('toggles the password visibility', async () => {
    const { container } = render(<Input label="Senha" type="password" revealable />);
    const input = screen.getByLabelText('Senha');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Ocultar senha' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoA11yViolations(container);
  });
});
