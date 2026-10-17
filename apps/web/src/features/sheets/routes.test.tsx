import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { exercisesRoutes } from '../exercises/routes.tsx';
import { fakeHttp, makeContainer, renderRoutes, type FakeHttp } from '../exercises/test-utils.tsx';
import { scriptedGet } from './fixtures.ts';
import { sheetsRoutes } from './routes.tsx';

let http: FakeHttp;

beforeEach(() => {
  http = fakeHttp();
  http.get.mockImplementation(scriptedGet());
});

const routePaths = (routes: typeof sheetsRoutes) => {
  const container = makeContainer(http);
  return routes(() => undefined as never, container).map(
    (r) => (r.options as { path: string }).path,
  );
};

describe('route trees of the slice', () => {
  it('exports the sheet and exercise paths that replace the placeholder sections', () => {
    expect(routePaths(sheetsRoutes)).toEqual([
      '/sheets',
      '/sheets/new',
      '/sheets/$sheetId',
      '/sheets/$sheetId/edit',
      '/clients/$clientId/sheets',
    ]);
    expect(routePaths(exercisesRoutes)).toEqual([
      '/exercises',
      '/exercises/new',
      '/exercises/$exerciseId/edit',
    ]);
  });

  it('sends a user without sheet:read to the home page with a toast', async () => {
    const container = makeContainer(http, ['exercise:read']);
    const { router } = renderRoutes(container, sheetsRoutes, '/sheets');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Sua conta não tem acesso a esta área.',
    );
    expect(http.get).not.toHaveBeenCalled();
  });

  it('sends a user without exercise:read to the home page with a toast', async () => {
    const container = makeContainer(http, ['sheet:read']);
    const { router } = renderRoutes(container, exercisesRoutes, '/exercises');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Sua conta não tem acesso a esta área.',
    );
  });

  it('opens the sheet list for a trainer with sheet:read', async () => {
    renderRoutes(makeContainer(http), sheetsRoutes, '/sheets');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fichas de treino' }),
    ).toBeInTheDocument();
  });
});
