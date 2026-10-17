import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Question } from '@personallife/contracts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { QuestionField } from './QuestionField.tsx';

const yesNo: Question = {
  id: 'parq.heart',
  label: 'Coração?',
  type: 'BOOLEAN',
  required: true,
  medicalFlag: true,
};

describe('QuestionField', () => {
  it('shows the focus ring of the sr-only yes/no radio on its label', async () => {
    const { container } = render(
      <QuestionField question={yesNo} value={undefined} onChange={() => undefined} />,
    );
    for (const name of ['Sim', 'Não']) {
      const label = screen.getByRole('radio', { name }).closest('label');
      expect(label?.className).toContain('has-[:focus-visible]:outline-focus');
      expect(label?.className).toContain('has-[:focus-visible]:outline-2');
    }
    await expectNoA11yViolations(container);
  });

  it('marks the group invalid and describes it with the error, without a live region', async () => {
    const { container } = render(
      <QuestionField
        question={yesNo}
        value={undefined}
        onChange={() => undefined}
        error="Responda esta pergunta para continuar."
      />,
    );
    const group = screen.getByRole('radiogroup');
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAccessibleDescription('Responda esta pergunta para continuar.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('marks a text answer invalid without a live region', () => {
    render(
      <QuestionField
        question={{
          id: 'notes',
          label: 'Observações',
          type: 'TEXT',
          required: true,
          medicalFlag: false,
        }}
        value=""
        onChange={() => undefined}
        error="Resposta inválida."
      />,
    );
    expect(screen.getByLabelText('Observações')).toBeInvalid();
    expect(screen.getByLabelText('Observações')).toHaveAccessibleDescription('Resposta inválida.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
