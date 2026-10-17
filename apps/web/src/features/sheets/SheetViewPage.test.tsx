import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer, renderRoutes, type FakeHttp } from '../exercises/test-utils.tsx';
import { CLIENT_A, CLIENT_B, SHEET_ID, draftSheet, scriptedGet } from './fixtures.ts';
import { sheetsRoutes } from './routes.tsx';

let http: FakeHttp;

beforeEach(() => {
  http = fakeHttp();
  http.get.mockImplementation(scriptedGet());
});

describe('SheetViewPage', () => {
  it('renders the prescription read only and activates after the confirmation', async () => {
    http.post.mockResolvedValue({
      ...draftSheet,
      status: 'ACTIVE',
      activatedAt: '2026-10-17T12:00:00.000Z',
    });
    const container = makeContainer(http);
    const { container: dom } = renderRoutes(container, sheetsRoutes, `/sheets/${SHEET_ID}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Hipertrofia' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ana Souza')).toBeInTheDocument();
    expect(screen.getByText('Rascunho')).toBeInTheDocument();
    expect(screen.getByText('1. Supino reto')).toBeInTheDocument();
    expect(screen.getByText(/3 x 10/).textContent).toContain('Carga: 20kg');
    await expectNoA11yViolations(dom);
    await userEvent.click(screen.getByRole('button', { name: 'Ativar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ativar esta ficha?', hidden: true });
    expect(dialog).toHaveTextContent('A ficha ativa atual do cliente será arquivada');
    await userEvent.click(screen.getByRole('button', { name: 'Ativar ficha', hidden: true }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        `/v1/sheets/${SHEET_ID}/activate`,
        undefined,
        expect.anything(),
      ),
    );
    await waitFor(() =>
      expect(container.uiStore.getState().toasts[0]?.message).toBe('Ficha ativada.'),
    );
  });

  it('explains a 400 on activation (empty workout) with the dedicated message', async () => {
    http.post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        code: 'VALIDATION_FAILED',
      }),
    );
    const container = makeContainer(http);
    renderRoutes(container, sheetsRoutes, `/sheets/${SHEET_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Ativar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ativar ficha', hidden: true }));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts[0]?.message).toBe(
        'Adicione pelo menos um exercício em cada treino antes de ativar.',
      ),
    );
  });

  it('duplicates to another client and navigates to the copy', async () => {
    const copyId = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99';
    http.post.mockResolvedValue({
      ...draftSheet,
      id: copyId,
      clientId: CLIENT_B,
      copiedFromId: SHEET_ID,
    });
    const { router } = renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/${SHEET_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Duplicar' }));
    await userEvent.selectOptions(
      screen.getByLabelText('Para qual cliente?', { exact: false }),
      CLIENT_B,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Criar cópia', hidden: true }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        `/v1/sheets/${SHEET_ID}/duplicate?clientId=${CLIENT_B}`,
        undefined,
        expect.anything(),
      ),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/sheets/${copyId}`));
  });

  it('an archived sheet is read only: no edit, activate, or delete actions', async () => {
    http.get.mockImplementation(
      scriptedGet({
        [`/v1/sheets/${SHEET_ID}`]: {
          ...draftSheet,
          status: 'ARCHIVED',
          archivedAt: '2026-10-17T12:00:00.000Z',
        },
      }),
    );
    renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/${SHEET_ID}`);
    expect(await screen.findByText('Ficha arquivada: somente leitura.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ativar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir rascunho' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Duplicar' })).toBeInTheDocument();
  });

  it('deletes a draft after the confirmation and returns to the client history', async () => {
    http.delete.mockResolvedValue(undefined);
    const { router } = renderRoutes(makeContainer(http), sheetsRoutes, `/sheets/${SHEET_ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir rascunho' }));
    await userEvent.click(screen.getByRole('button', { name: 'Excluir', hidden: true }));
    await waitFor(() => expect(http.delete).toHaveBeenCalledWith(`/v1/sheets/${SHEET_ID}`));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/clients/${CLIENT_A}/sheets`));
  });
});

describe('SheetsPage and ClientSheetsPage', () => {
  it('groups the sheets by client with status badges and filters by status', async () => {
    const container = makeContainer(http);
    const { container: dom } = renderRoutes(container, sheetsRoutes, '/sheets');
    expect(await screen.findByRole('heading', { level: 2, name: 'Ana Souza' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Bia Lima' })).toBeInTheDocument();
    expect(dom.querySelectorAll('[data-status="ARCHIVED"]')).toHaveLength(1);
    expect(dom.querySelectorAll('[data-status="ACTIVE"]')).toHaveLength(1);
    await expectNoA11yViolations(dom);
    await userEvent.selectOptions(screen.getByLabelText('Situação'), 'ACTIVE');
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining('/v1/sheets?status=ACTIVE'),
        expect.anything(),
      ),
    );
  });

  it('shows the history of one client in three sections', async () => {
    const { container: dom } = renderRoutes(
      makeContainer(http),
      sheetsRoutes,
      `/clients/${CLIENT_A}/sheets`,
    );
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Ficha ativa' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Força/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Rascunhos' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma ficha arquivada.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nova ficha' })).toHaveAttribute(
      'href',
      `/sheets/new?clientId=${CLIENT_A}`,
    );
    await expectNoA11yViolations(dom);
  });
});
