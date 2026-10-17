import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

describe('Button', () => {
  it('renders and handles click', async () => {
    const onClick = vi.fn();
    const { container } = render(<Button onClick={onClick}>Salvar</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
    await expectNoA11yViolations(container);
  });

  it('is disabled and busy while loading', async () => {
    const { container } = render(
      <Button loading loadingLabel="Entrando…">
        Entrar
      </Button>,
    );
    const button = screen.getByRole('button');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveTextContent('Entrando…');
    await expectNoA11yViolations(container);
  });
});
