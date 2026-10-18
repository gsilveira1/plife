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

  it('with persistentHint, keeps the hint (the rules) visible and linked next to an error', () => {
    render(
      <Input
        label="Senha"
        type="password"
        hint="Use de 10 a 128 caracteres."
        persistentHint
        error="A senha deve ter pelo menos 10 caracteres."
      />,
    );
    expect(screen.getByText('Use de 10 a 128 caracteres.')).toBeVisible();
    expect(screen.getByLabelText('Senha')).toHaveAccessibleDescription(
      'A senha deve ter pelo menos 10 caracteres. Use de 10 a 128 caracteres.',
    );
  });

  it('by default, an error replaces the hint, and the description has no hidden text', () => {
    render(<Input label="Nome" hint="Como no documento." error="Informe o nome." />);
    expect(screen.queryByText('Como no documento.')).not.toBeInTheDocument();
    const input = screen.getByLabelText('Nome');
    expect(input).toHaveAccessibleDescription('Informe o nome.');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toHaveLength(1);
  });

  it('P2-W16: the reveal toggle has one fixed name and tells its state with aria-pressed', async () => {
    const { container } = render(<Input label="Senha" type="password" revealable />);
    const input = screen.getByLabelText('Senha');
    const toggle = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(input).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    // The same button, the same name, a new state; the focus stays on it.
    expect(screen.getByRole('button', { name: 'Mostrar senha' })).toBe(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Ocultar senha' })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    // A 48 px target (WCAG 2.5.8).
    expect(toggle.className).toMatch(/\bmin-h-12\b/);
    expect(toggle.className).toMatch(/\bmin-w-12\b/);
    await expectNoA11yViolations(container);
  });
});
