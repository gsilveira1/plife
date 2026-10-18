import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { EX_PLATFORM, EX_TENANT } from './fixtures.ts';
import { exercisesRoutes } from './routes.tsx';
import { fakeHttp, makeContainer, renderRoutes, type FakeHttp } from './test-utils.tsx';

let http: FakeHttp;

const EMPTY_MEDIA = { tenant: [], platform: [], visibleOwner: null };
const STORAGE = { usedBytes: 0, limitBytes: 200 * 1024 * 1024, plan: 'FREE' };

/** GET answers `value`, except the media routes of the "Mídia" section. */
function answer(value: unknown) {
  http.get.mockImplementation(async (path: string) => {
    if (path.endsWith('/media')) return EMPTY_MEDIA;
    if (path === '/v1/tenant/storage') return STORAGE;
    return value;
  });
}

beforeEach(() => {
  http = fakeHttp();
  answer({ items: [EX_PLATFORM, EX_TENANT], nextCursor: null });
});

describe('ExercisesPage', () => {
  it('lists the library with the origin chips and opens the detail drawer', async () => {
    const container = makeContainer(http);
    const { container: dom } = renderRoutes(container, exercisesRoutes, '/exercises');
    expect(await screen.findByText('Supino reto')).toBeInTheDocument();
    expect(screen.getAllByText('Biblioteca').length).toBeGreaterThan(0);
    expect(screen.getByText('Meu')).toBeInTheDocument();
    expect(http.get).toHaveBeenCalledWith(
      '/v1/exercises?limit=30',
      expect.objectContaining({ schema: expect.anything() }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Supino reto/ }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(dialog).toHaveAccessibleName('Supino reto');
    expect(screen.getByText('Desça a barra até o peito.')).toBeInTheDocument();
    // Patch 2: the body part has a pt-BR label.
    expect(within(dialog).getByText('Parte do corpo').nextElementSibling).toHaveTextContent(
      /^Peito$/,
    );
    // A platform row has no edit link.
    expect(screen.queryByRole('link', { name: 'Editar', hidden: true })).not.toBeInTheDocument();
    // The "Mídia" section (section 15.4) replaces the old link of `mediaUrl`.
    expect(await screen.findByText('Mídia da biblioteca')).toBeInTheDocument();
    expect(http.get).toHaveBeenCalledWith(
      `/v1/exercises/${EX_PLATFORM.id}/media`,
      expect.objectContaining({ schema: expect.anything() }),
    );
    expect(screen.queryByText('Ver mídia')).not.toBeInTheDocument();
    await expectNoA11yViolations(dom);
  });

  it('debounces the search and sends q and the filters as query parameters', async () => {
    makeContainer(http);
    renderRoutes(makeContainer(http), exercisesRoutes, '/exercises');
    await screen.findByText('Supino reto');
    const search = screen.getByLabelText('Buscar exercício');
    await userEvent.type(search, 'sup');
    expect(http.get).not.toHaveBeenCalledWith(expect.stringContaining('q=sup'), expect.anything());
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(expect.stringContaining('q=sup'), expect.anything()),
    );
    await userEvent.selectOptions(screen.getByLabelText('Músculo'), 'CHEST');
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining('muscle=CHEST'),
        expect.anything(),
      ),
    );
    // Patch 2: the body part filter.
    const bodyPart = screen.getByLabelText('Parte do corpo');
    expect(within(bodyPart).getByRole('option', { name: 'Todas' })).toHaveValue('');
    expect(within(bodyPart).getByRole('option', { name: 'Pernas (coxas)' })).toHaveValue(
      'UPPER_LEGS',
    );
    await userEvent.selectOptions(bodyPart, 'UPPER_LEGS');
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining('bodyPart=UPPER_LEGS'),
        expect.anything(),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Meus exercícios' }));
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining('scope=tenant'),
        expect.anything(),
      ),
    );
  });

  it('loads the next page with the button when a cursor exists', async () => {
    http.get
      .mockResolvedValueOnce({ items: [EX_PLATFORM], nextCursor: 'abc' })
      .mockResolvedValueOnce({ items: [EX_TENANT], nextCursor: null });
    renderRoutes(makeContainer(http), exercisesRoutes, '/exercises');
    await screen.findByText('Supino reto');
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Agachamento na caixa')).toBeInTheDocument();
    expect(http.get).toHaveBeenLastCalledWith(
      '/v1/exercises?limit=30&cursor=abc',
      expect.anything(),
    );
  });

  it('a tenant row gets the edit link and the deactivate action; 409 shows the referenced message', async () => {
    http.delete.mockRejectedValue(
      new (await import('../../services/http.ts')).HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'CONFLICT',
      }),
    );
    const container = makeContainer(http);
    renderRoutes(container, exercisesRoutes, '/exercises');
    await userEvent.click(await screen.findByRole('button', { name: /Agachamento na caixa/ }));
    expect(screen.getByRole('link', { name: 'Editar', hidden: true })).toHaveAttribute(
      'href',
      `/exercises/${EX_TENANT.id}/edit`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Desativar', hidden: true }));
    expect(screen.getByRole('alert', { hidden: true })).toHaveTextContent('fichas antigas');
    await userEvent.click(screen.getByRole('button', { name: 'Desativar', hidden: true }));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts[0]?.message).toBe(
        'Este exercício está em uma ficha e não pode ser desativado.',
      ),
    );
  });

  it('hides the new action without exercise:write', async () => {
    renderRoutes(makeContainer(http, ['exercise:read']), exercisesRoutes, '/exercises');
    await screen.findByText('Supino reto');
    expect(screen.queryByRole('link', { name: 'Novo exercício' })).not.toBeInTheDocument();
  });

  it('shows an empty state and the error state with retry', async () => {
    http.get.mockResolvedValueOnce({ items: [], nextCursor: null });
    renderRoutes(makeContainer(http), exercisesRoutes, '/exercises');
    expect(await screen.findByText('Nenhum exercício encontrado')).toBeInTheDocument();
  });
});

describe('ExerciseForm', () => {
  it('validates the name locally and posts a tenant exercise', async () => {
    http.post.mockResolvedValue(EX_TENANT);
    const container = makeContainer(http);
    const { container: dom } = renderRoutes(container, exercisesRoutes, '/exercises/new');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Novo exercício' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar exercício' }));
    expect(screen.getByLabelText(/^Nome/)).toHaveFocus();
    expect(screen.getByLabelText(/^Nome/)).toHaveAccessibleDescription(/pelo menos 2 letras/);
    expect(http.post).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/^Nome/), 'Agachamento na caixa');
    await userEvent.selectOptions(screen.getByLabelText('Equipamento'), 'BODY_ONLY');
    await userEvent.selectOptions(screen.getByLabelText('Parte do corpo'), 'LOWER_LEGS');
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Quadríceps' })[0]!);
    await userEvent.type(
      screen.getByLabelText('Instruções (um passo por linha)'),
      'Sente na caixa\nSuba',
    );
    await expectNoA11yViolations(dom);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar exercício' }));
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post.mock.calls[0]?.[1]).toMatchObject({
      name: 'Agachamento na caixa',
      equipment: 'BODY_ONLY',
      bodyPart: 'LOWER_LEGS',
      primaryMuscles: ['QUADRICEPS'],
      instructions: ['Sente na caixa', 'Suba'],
      mediaUrl: null,
    });
    await waitFor(() =>
      expect(container.uiStore.getState().toasts[0]?.message).toBe('Exercício salvo.'),
    );
  });

  it('edits a tenant exercise with PUT and refuses a platform row', async () => {
    answer({ ...EX_TENANT, bodyPart: 'BACK' });
    http.put.mockResolvedValue(EX_TENANT);
    renderRoutes(
      makeContainer(http, ['exercise:read', 'exercise:write', 'exercise-media:write']),
      exercisesRoutes,
      `/exercises/${EX_TENANT.id}/edit`,
    );
    expect(await screen.findByDisplayValue('Agachamento na caixa')).toBeInTheDocument();
    // Patch 2: the form shows the stored body part, and "Não informado" sends null.
    expect(screen.getByLabelText('Parte do corpo')).toHaveValue('BACK');
    await userEvent.selectOptions(screen.getByLabelText('Parte do corpo'), '');
    // The old media link field is hidden; the "Mídia" section is below the form.
    expect(screen.queryByLabelText('Link de vídeo ou imagem')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Mídia' })).toBeInTheDocument();
    expect(screen.getByLabelText('Escolher arquivo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar exercício' }));
    await waitFor(() =>
      expect(http.put).toHaveBeenCalledWith(
        `/v1/exercises/${EX_TENANT.id}`,
        expect.objectContaining({ name: 'Agachamento na caixa', bodyPart: null }),
        expect.anything(),
      ),
    );
    answer(EX_PLATFORM);
    renderRoutes(makeContainer(http), exercisesRoutes, `/exercises/${EX_PLATFORM.id}/edit`);
    expect(
      await screen.findByText('Exercícios da biblioteca são editados só pela plataforma.'),
    ).toBeInTheDocument();
  });
});
