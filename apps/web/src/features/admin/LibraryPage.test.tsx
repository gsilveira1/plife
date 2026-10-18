import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { LibraryPage, parseExerciseDraft } from './LibraryPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const exercise = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f90',
  tenantId: null,
  name: 'Agachamento',
  category: 'STRENGTH',
  level: 'BEGINNER',
  force: 'PUSH',
  mechanic: 'COMPOUND',
  equipment: 'BARBELL',
  primaryMuscles: ['QUADRICEPS'],
  secondaryMuscles: ['GLUTES'],
  instructions: ['Desça.', 'Suba.'],
  mediaUrl: null,
  bodyPart: 'UPPER_LEGS',
  source: 'exercicios-bd-ptbr',
  sourceId: 'Squat',
  active: true,
  updatedAt: '2026-10-01T10:00:00.000Z',
};

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('LibraryPage', () => {
  it('lists the exercises and includes inactive rows on request', async () => {
    container.get.mockResolvedValue({ items: [exercise], nextCursor: null });
    const { container: el } = renderWithQuery(container, <LibraryPage />);
    expect(await screen.findByText('Agachamento')).toBeInTheDocument();
    expect(container.get).toHaveBeenCalledWith(
      '/v1/admin/exercise-library?includeInactive=false',
      expect.anything(),
    );
    await expectNoA11yViolations(el);
    await userEvent.click(screen.getByLabelText('Incluir inativos'));
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/exercise-library?includeInactive=true',
        expect.anything(),
      ),
    );
    // Patch 2: the body part filter, with the pt-BR labels.
    await userEvent.selectOptions(screen.getByLabelText('Parte do corpo'), 'Corpo inteiro');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/exercise-library?includeInactive=true&bodyPart=FULL_BODY',
        expect.anything(),
      ),
    );
  });

  it('shows the empty and the error states', async () => {
    container.get.mockResolvedValue({ items: [], nextCursor: null });
    const first = renderWithQuery(container, <LibraryPage />);
    expect(await screen.findByText('Nenhum exercício encontrado')).toBeInTheDocument();
    first.unmount();
    container = makeTestContainer();
    container.authStore.getState().setSession('tok', 900, platformUser);
    container.get.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 503 }),
    );
    renderWithQuery(container, <LibraryPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os dados.',
    );
  });

  it('edits an exercise and sends the request of the contract', async () => {
    container.get.mockImplementation(async (path: string) =>
      path.endsWith('/media')
        ? { tenant: [], platform: [], visibleOwner: null }
        : { items: [exercise], nextCursor: null },
    );
    container.put.mockResolvedValue({ ...exercise, name: 'Agachamento livre' });
    renderWithQuery(container, <LibraryPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar exercício' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    // The "Mídia" section of the platform media (admin routes) replaces the old URL field.
    expect(
      await within(dialog).findByRole('heading', { name: 'Mídia', hidden: true }),
    ).toBeInTheDocument();
    expect(container.get).toHaveBeenCalledWith(
      `/v1/admin/exercise-library/${exercise.id}/media`,
      expect.anything(),
    );
    expect(within(dialog).queryByLabelText('URL da mídia')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Parte do corpo')).toHaveValue('UPPER_LEGS');
    await userEvent.selectOptions(within(dialog).getByLabelText('Parte do corpo'), 'BACK');
    const name = within(dialog).getByLabelText(/^Nome/);
    await userEvent.clear(name);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar', hidden: true }));
    await vi.waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAccessibleDescription(/Informe o nome/);
    await userEvent.type(name, 'Agachamento livre');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar', hidden: true }));
    await vi.waitFor(() =>
      expect(container.put).toHaveBeenCalledWith(
        `/v1/admin/exercise-library/${exercise.id}`,
        expect.objectContaining({
          name: 'Agachamento livre',
          category: 'STRENGTH',
          primaryMuscles: ['QUADRICEPS'],
          instructions: ['Desça.', 'Suba.'],
          bodyPart: 'BACK',
          active: true,
        }),
        expect.anything(),
      ),
    );
  });

  it('imports the base and shows the counts', async () => {
    container.get.mockResolvedValue({ items: [], nextCursor: null });
    container.post.mockResolvedValue({
      total: 20,
      imported: 19,
      rejected: 1,
      unmappedValues: { 'x=y': 1 },
    });
    renderWithQuery(container, <LibraryPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Importar base' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Importação concluída: 19 importados, 1 rejeitados de 20.',
    );
    expect(container.post).toHaveBeenCalledWith(
      '/v1/admin/exercise-library/import',
      undefined,
      expect.anything(),
    );
  });
});

describe('parseExerciseDraft', () => {
  it('maps empty selects to null and splits the instructions', () => {
    const result = parseExerciseDraft({
      name: 'Prancha',
      category: '',
      level: '',
      force: '',
      mechanic: '',
      equipment: '',
      bodyPart: '',
      primaryMuscles: ['ABDOMINALS'],
      secondaryMuscles: [],
      instructions: 'Um\n\n Dois ',
      mediaUrl: '',
      active: false,
    });
    expect(result).toEqual({
      ok: true,
      data: expect.objectContaining({
        category: null,
        equipment: null,
        bodyPart: null,
        instructions: ['Um', 'Dois'],
        mediaUrl: null,
        active: false,
      }),
    });
  });

  it('rejects a bad media URL with a pt-BR message', () => {
    const result = parseExerciseDraft({
      name: 'Prancha',
      category: '',
      level: '',
      force: '',
      mechanic: '',
      equipment: '',
      bodyPart: '',
      primaryMuscles: [],
      secondaryMuscles: [],
      instructions: '',
      mediaUrl: 'not a url',
      active: true,
    });
    expect(result).toEqual({ ok: false, errors: { mediaUrl: 'Informe uma URL válida.' } });
  });
});
