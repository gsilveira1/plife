import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { TemplatePage, checkTemplateText } from './TemplatePage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const schema = {
  sections: [
    {
      id: 'parq',
      title: 'PAR-Q+',
      questions: [
        { id: 'q1', label: 'Pergunta', type: 'BOOLEAN', required: true, medicalFlag: true },
      ],
    },
  ],
};
const template = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5fa0',
  tenantId: null,
  name: 'Anamnese padrão',
  version: 1,
  schema,
  createdAt: '2026-10-01T10:00:00.000Z',
};

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('checkTemplateText', () => {
  it('reports invalid JSON', () => {
    expect(checkTemplateText('{ nope')).toEqual({
      ok: false,
      kind: 'json',
      messages: ['O texto não é um JSON válido.'],
    });
  });

  it('reports schema errors with the path', () => {
    const result = checkTemplateText(JSON.stringify({ sections: [] }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('schema');
      expect(result.messages[0]).toMatch(/^sections/);
    }
  });

  it('accepts a valid schema', () => {
    expect(checkTemplateText(JSON.stringify(schema)).ok).toBe(true);
  });
});

describe('TemplatePage', () => {
  it('loads the template into the editor and saves a new version', async () => {
    container.get.mockResolvedValue(template);
    container.put.mockResolvedValue({ ...template, version: 2 });
    const { container: el } = renderWithQuery(container, <TemplatePage />);
    const editor = await screen.findByLabelText('Esquema do modelo (JSON)');
    expect(editor).toHaveValue(JSON.stringify(schema, null, 2));
    expect(screen.getByText('Versão 1: Anamnese padrão')).toBeInTheDocument();
    await expectNoA11yViolations(el);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() =>
      expect(container.put).toHaveBeenCalledWith(
        '/v1/admin/anamnesis-template',
        { name: 'Anamnese padrão', schema },
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts[0]?.message).toBe('Nova versão 2 salva.');
  });

  it('blocks the save on invalid JSON and shows the message', async () => {
    container.get.mockResolvedValue(template);
    renderWithQuery(container, <TemplatePage />);
    const editor = await screen.findByLabelText('Esquema do modelo (JSON)');
    await userEvent.clear(editor);
    await userEvent.type(editor, '{{ nope');
    expect(screen.getByText('O texto não é um JSON válido.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    expect(container.put).not.toHaveBeenCalled();
  });
});
