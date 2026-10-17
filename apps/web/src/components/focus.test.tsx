import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { focusFirstInvalid, focusProgrammatically, useFocusFirstInvalid } from './focus.ts';

describe('focus helpers', () => {
  it('focuses a heading that has no tabindex', () => {
    render(<h2>Título</h2>);
    const heading = screen.getByRole('heading', { name: 'Título' });
    expect(focusProgrammatically(heading)).toBe(true);
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(focusProgrammatically(null)).toBe(false);
  });

  it('focuses the first control of an invalid group, and returns false when nothing is invalid', () => {
    const { container } = render(
      <div>
        <input aria-label="Nome" />
        <div role="radiogroup" aria-label="Grupo" aria-invalid="true">
          <input type="radio" name="g" aria-label="Sim" />
          <input type="radio" name="g" aria-label="Não" />
        </div>
      </div>,
    );
    expect(focusFirstInvalid(container)).toBe(true);
    expect(screen.getByRole('radio', { name: 'Sim' })).toHaveFocus();
    expect(focusFirstInvalid(document.createElement('div'))).toBe(false);
  });

  it('moves the focus to the first invalid field on each submit with errors', async () => {
    function Form() {
      const [errors, setErrors] = useState<Record<string, string>>({});
      const ref = useFocusFirstInvalid(errors);
      return (
        <form
          ref={ref}
          onSubmit={(e) => {
            e.preventDefault();
            setErrors({ b: 'x' });
          }}
        >
          <input aria-label="A" />
          <input aria-label="B" aria-invalid={errors.b ? true : undefined} />
          <button type="submit">Enviar</button>
        </form>
      );
    }
    render(<Form />);
    expect(screen.getByLabelText('B')).not.toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByLabelText('B')).toHaveFocus();
    // A second submit with the same errors moves the focus again.
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByLabelText('B')).toHaveFocus();
  });
});
