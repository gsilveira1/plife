import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import { PersonalLifeDb } from '../../offline/db.ts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer, renderRoutes, type FakeHttp } from '../exercises/test-utils.tsx';
import { draftKey, loadDraft, saveDraft } from './draftStorage.ts';
import { emptyBuilder } from './builder.ts';
import { imageMedia, trainerMedia, variantUrl } from '../exercise-media/fixtures.ts';
import { CLIENT_A, EX_ID, SHEET_ID, draftSheet, scriptedGet } from './fixtures.ts';
import { sheetsRoutes } from './routes.tsx';
import { SheetBuilder } from './SheetBuilder.tsx';

let http: FakeHttp;

beforeEach(async () => {
  http = fakeHttp();
  http.get.mockImplementation(scriptedGet());
  await new PersonalLifeDb().cache.clear();
});

describe('SheetBuilder (create)', () => {
  /**
   * The steps of the create flow: two workouts, "Supino reto" with 8-12 repetitions in "Treino B",
   * then "Treino A" moves after "Treino B". The flow test and the accessibility test both use it,
   * so that each test does less work under a full CPU load.
   */
  async function buildTwoWorkoutDraft() {
    const view = renderRoutes(
      makeContainer(http),
      sheetsRoutes,
      `/sheets/new?clientId=${CLIENT_A}`,
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Nova ficha' }),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Nome da ficha/), 'Hipertrofia');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar treino' }));
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar treino' }));
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Treino A',
      'Treino B',
    ]);
    expect(screen.getByRole('tab', { name: 'Treino B' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar exercício' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Adicionar: Supino reto', hidden: true }),
    );
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('1. Supino reto')).toBeInTheDocument();
    await userEvent.clear(within(panel).getByLabelText('Repetições'));
    await userEvent.type(within(panel).getByLabelText('Repetições'), '8-12');
    await userEvent.click(screen.getByRole('tab', { name: 'Treino A' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Mover treino Treino A para depois' }),
    );
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Treino B',
      'Treino A',
    ]);
    return view;
  }

  it('builds a draft with two workouts, picks an exercise, and posts the normalized request', async () => {
    http.post.mockResolvedValue(draftSheet);
    const { router } = await buildTwoWorkoutDraft();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar ficha' }));
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    const [path, body] = http.post.mock.calls[0] as unknown as [string, { workouts: unknown[] }];
    expect(path).toBe(`/v1/clients/${CLIENT_A}/sheets`);
    expect(body).toMatchObject({
      name: 'Hipertrofia',
      workouts: [
        {
          name: 'Treino B',
          order: 0,
          items: [
            {
              exerciseId: draftSheet.exercises[0]!.id,
              order: 0,
              sets: 3,
              reps: '8-12',
              restSeconds: 60,
            },
          ],
        },
        { name: 'Treino A', order: 1, items: [] },
      ],
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/sheets/${SHEET_ID}`));
    expect(await loadDraft(draftKey({ clientId: CLIENT_A }))).toBeNull();
  });

  it('has no accessibility violations with two workouts and an exercise in the draft', async () => {
    const { container: dom } = await buildTwoWorkoutDraft();
    await expectNoA11yViolations(dom);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('shows the local validation errors instead of calling the API', async () => {
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/new?clientId=${CLIENT_A}`);
    await screen.findByRole('heading', { level: 1, name: 'Nova ficha' });
    await userEvent.click(screen.getByRole('button', { name: 'Salvar ficha' }));
    expect(screen.getByRole('alert')).toHaveTextContent('pelo menos 2 letras');
    expect(http.post).not.toHaveBeenCalled();
  });

  it('autosaves every change to IndexedDB and restores the draft with a banner', async () => {
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/new?clientId=${CLIENT_A}`);
    await screen.findByRole('heading', { level: 1, name: 'Nova ficha' });
    await userEvent.type(screen.getByLabelText(/Nome da ficha/), 'Rascunho local');
    await waitFor(
      async () =>
        expect((await loadDraft(draftKey({ clientId: CLIENT_A })))?.state.name).toBe(
          'Rascunho local',
        ),
      { timeout: 3000 },
    );
    expect(screen.queryByText('Rascunho restaurado deste aparelho.')).not.toBeInTheDocument();

    // A new mount with a stored draft restores it and offers the discard.
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/new?clientId=${CLIENT_A}`);
    expect(
      (await screen.findAllByText('Rascunho restaurado deste aparelho.')).length,
    ).toBeGreaterThan(0);
    expect((await screen.findAllByDisplayValue('Rascunho local')).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: 'Descartar rascunho' })[0]!);
    expect(await loadDraft(draftKey({ clientId: CLIENT_A }))).toBeNull();
  });

  it('does not write the draft again after a save when the builder stays on the screen', async () => {
    // Regression: the autosave timer of the last edit survived the save. When the navigation took
    // longer than the debounce, the timer wrote the saved sheet back as a draft after `clearDraft`.
    http.post.mockResolvedValue(draftSheet);
    const onSaved = vi.fn();
    render(
      <AppProviders container={makeContainer(http)}>
        <SheetBuilder mode="create" clientId={CLIENT_A} onSaved={onSaved} />
      </AppProviders>,
    );
    const key = draftKey({ clientId: CLIENT_A });
    await userEvent.type(screen.getByLabelText(/Nome da ficha/), 'Hi');
    // The first autosave proves that the builder read the stored draft and that autosave is on.
    await waitFor(async () => expect((await loadDraft(key))?.state.name).toBe('Hi'), {
      timeout: 3000,
    });
    // This edit starts a new debounce timer. The save occurs before the timer expires.
    await userEvent.type(screen.getByLabelText(/Nome da ficha/), 'pertrofia');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar ficha' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(draftSheet));
    expect(await loadDraft(key)).toBeNull();
    // Wait for more than two debounce periods (400 ms each). No write can occur after the save.
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(await loadDraft(key)).toBeNull();
  });

  it('asks before it chooses the client when the URL has no clientId', async () => {
    renderRoutes(makeContainer(http), sheetsRoutes, '/sheets/new');
    const select = await screen.findByLabelText('Cliente');
    expect(screen.queryByLabelText(/Nome da ficha/)).not.toBeInTheDocument();
    await userEvent.selectOptions(select, CLIENT_A);
    expect(await screen.findByLabelText(/Nome da ficha/)).toBeInTheDocument();
  });
});

describe('SheetBuilder (edit)', () => {
  it('loads the sheet, sends the version, and shows the reload prompt on VERSION_CONFLICT', async () => {
    http.put.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'VERSION_CONFLICT',
      }),
    );
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/${SHEET_ID}/edit`);
    expect(await screen.findByDisplayValue('Hipertrofia')).toBeInTheDocument();
    expect(screen.getByText('1. Supino reto')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar ficha' }));
    await waitFor(() => expect(http.put).toHaveBeenCalled());
    expect(http.put.mock.calls[0]?.[0]).toBe(`/v1/sheets/${SHEET_ID}`);
    expect(http.put.mock.calls[0]?.[1]).toMatchObject({ version: 1, name: 'Hipertrofia' });
    expect(
      await screen.findByRole('dialog', { name: 'A ficha mudou em outro lugar', hidden: true }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Recarregue para ver a versão atual/)).toBeInTheDocument();
    const calls = http.get.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Recarregar ficha', hidden: true }));
    await waitFor(() => expect(http.get).toHaveBeenCalledTimes(calls + 1));
    expect(http.get.mock.calls.at(-1)?.[0]).toBe(`/v1/sheets/${SHEET_ID}/full`);
  });

  it('ignores a stored draft of another version and sends the trainer back for an archived sheet', async () => {
    await saveDraft(draftKey({ sheetId: SHEET_ID }), {
      state: { ...emptyBuilder(), name: 'Velho' },
      version: 99,
      updatedAt: 1,
    });
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/${SHEET_ID}/edit`);
    expect(await screen.findByDisplayValue('Hipertrofia')).toBeInTheDocument();
    expect(screen.queryByText('Rascunho restaurado deste aparelho.')).not.toBeInTheDocument();

    http.get.mockImplementation(
      scriptedGet({ [`/v1/sheets/${SHEET_ID}`]: { ...draftSheet, status: 'ARCHIVED' } }),
    );
    const container = makeContainer(http);
    const { router } = renderRoutes(container, sheetsRoutes, `/sheets/${SHEET_ID}/edit`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/sheets/${SHEET_ID}`));
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Fichas arquivadas são somente leitura.',
    );
  });
});

describe('SheetBuilder thumbnails (section 15.4)', () => {
  it('shows the media of the saved sheet next to each exercise without a media request', async () => {
    const withMedia = {
      ...draftSheet,
      exercises: draftSheet.exercises.map((e) => ({ ...e, media: [imageMedia('m')] })),
    };
    http.get.mockImplementation(scriptedGet({ [`/v1/sheets/${SHEET_ID}`]: withMedia }));
    const { container: dom } = renderRoutes(
      makeContainer(http),
      sheetsRoutes,
      `/sheets/${SHEET_ID}/edit`,
    );
    const name = await screen.findByText('1. Supino reto');
    const row = name.closest('li')!;
    expect(row.querySelector('img')).toHaveAttribute('src', variantUrl('m', 'thumb'));
    expect(row.querySelector('img')).toHaveAttribute('alt', '');
    expect(http.get).not.toHaveBeenCalledWith(expect.stringMatching(/\/media$/), expect.anything());
    await expectNoA11yViolations(dom);
  });

  it('reads the media of a newly picked exercise and resolves it with RN38', async () => {
    const platform = trainerMedia(imageMedia('p'), { owner: 'PLATFORM', tenantId: null });
    http.get.mockImplementation(
      scriptedGet({
        [`/v1/exercises/${EX_ID}/media`]: {
          tenant: [],
          platform: [platform],
          visibleOwner: 'PLATFORM',
        },
      }),
    );
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/new?clientId=${CLIENT_A}`);
    await screen.findByRole('heading', { level: 1, name: 'Nova ficha' });
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar treino' }));
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar exercício' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Adicionar: Supino reto', hidden: true }),
    );
    const row = within(screen.getByRole('tabpanel')).getByText('1. Supino reto').closest('li')!;
    await waitFor(() =>
      expect(row.querySelector('img')).toHaveAttribute('src', variantUrl('p', 'thumb')),
    );
  });

  it('shows the muscle-group icon for an exercise without media', async () => {
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/${SHEET_ID}/edit`);
    const row = (await screen.findByText('1. Supino reto')).closest('li')!;
    expect(
      row.querySelector('[data-media-thumb="fallback"] svg[data-region="upper"]'),
    ).not.toBeNull();
  });
});
