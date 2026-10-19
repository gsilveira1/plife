import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select } from './Select.tsx';

describe('exercise Select (P2-W11)', () => {
  it('uses the strong border for the control boundary (WCAG 1.4.11), and the danger border on an error', () => {
    const { rerender } = render(
      <Select label="Equipamento" options={[{ value: 'BARBELL', label: 'Barra' }]} />,
    );
    const select = screen.getByLabelText('Equipamento');
    expect(select).toHaveClass('border-border-strong');
    expect(select).not.toHaveClass('border-border');
    rerender(
      <Select label="Equipamento" options={[{ value: 'BARBELL', label: 'Barra' }]} error="Erro" />,
    );
    expect(select).toHaveClass('border-danger');
  });
});
