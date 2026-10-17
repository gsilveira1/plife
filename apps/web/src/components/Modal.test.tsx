import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

describe('Modal', () => {
  it('shows the title and closes with the close button', async () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal open title="Descartar registro?" onClose={onClose}>
        <p>Conteúdo</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { hidden: true });
    expect(dialog).toHaveAccessibleName('Descartar registro?');
    await userEvent.click(screen.getByRole('button', { name: 'Fechar janela', hidden: true }));
    expect(onClose).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('renders nothing inside when closed', () => {
    render(
      <Modal open={false} title="x" onClose={() => undefined}>
        <p>Conteúdo</p>
      </Modal>,
    );
    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument();
  });
});
