import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select, TextArea } from './fields.tsx';

/**
 * P2-W11 (WCAG 1.4.11): the boundary of a control needs 3:1 against the surface. `--border` (1.48:1) is
 * only decorative, so a control uses `--border-strong` (see `tokens.css`).
 */
describe('admin form controls (P2-W11)', () => {
  it('the select uses the strong border', () => {
    render(<Select label="Plano" options={[{ value: 'FREE', label: 'Grátis' }]} />);
    const select = screen.getByLabelText('Plano');
    expect(select).toHaveClass('border-border-strong');
    expect(select).not.toHaveClass('border-border');
  });

  it('the text area uses the strong border', () => {
    render(<TextArea label="Motivo" />);
    const area = screen.getByLabelText('Motivo');
    expect(area).toHaveClass('border-border-strong');
    expect(area).not.toHaveClass('border-border');
  });
});
