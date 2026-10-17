import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ClientDetailPage } from './ClientDetailPage.tsx';
import { LgpdTab } from './tabs/LgpdTab.tsx';
import { CLIENT_ID, fakeContainer, fakeNav, renderWithQuery, sampleClient } from './testing.tsx';

let setup: ReturnType<typeof fakeContainer>;

beforeEach(() => {
  setup = fakeContainer();
  // jsdom has no `close()` on <dialog>; the Modal falls back to the attribute for `showModal` only.
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
});

describe('ClientDetailPage', () => {
  it('links to the pages of the client that the user can open', async () => {
    setup = fakeContainer(['client:read:own', 'sheet:read', 'anamnesis:read']);
    setup.http.get.mockResolvedValue(sampleClient());
    const nav = fakeNav();
    renderWithQuery(
      setup.container,
      <ClientDetailPage container={setup.container} nav={nav} clientId={CLIENT_ID} />,
    );
    const pages = await screen.findByRole('navigation', { name: 'Páginas do cliente' });
    const links = within(pages).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Fichas', 'Anamneses']);
    expect(links[0]).toHaveAttribute('href', `/app/clients/${CLIENT_ID}/sheets`);
    await userEvent.click(links[1]!);
    expect(nav.toSection).toHaveBeenCalledWith(CLIENT_ID, 'anamneses');
  });

  it('shows the header, the data tab, and switches tabs', async () => {
    setup.http.get.mockImplementation((path: string) =>
      path.endsWith('/modality-history')
        ? Promise.resolve([
            {
              id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f91',
              from: 'PRESENCIAL',
              to: 'HIBRIDO',
              changedBy: sampleClient().trainerId,
              changedAt: '2026-10-17T10:00:00.000Z',
            },
            {
              id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f92',
              from: null,
              to: 'PRESENCIAL',
              changedBy: sampleClient().trainerId,
              changedAt: '2026-10-01T10:00:00.000Z',
            },
          ])
        : Promise.resolve(sampleClient({ hasPin: false })),
    );
    const nav = fakeNav();
    const { container } = renderWithQuery(
      setup.container,
      <ClientDetailPage container={setup.container} nav={nav} clientId={CLIENT_ID} />,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Ana Silva' })).toBeInTheDocument();
    expect(screen.getByText('Híbrido · Ativo · Sem PIN')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Dados', selected: true })).toBeInTheDocument();
    expect(screen.getByText('Hipertrofia')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(nav.toEdit).toHaveBeenCalledWith(CLIENT_ID);

    await userEvent.click(screen.getByRole('tab', { name: 'Modalidade' }));
    expect(await screen.findByText('De Presencial para Híbrido')).toBeInTheDocument();
    expect(screen.getByText('Cadastro como Presencial')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Direitos' }));
    expect(screen.getByRole('switch', { name: 'Avaliação postural' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Link e PIN' }));
    expect(screen.getByRole('button', { name: 'Gerar link' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'LGPD' }));
    expect(screen.getByRole('button', { name: 'Baixar dados (JSON)' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('changes the modality and refuses the same value', async () => {
    setup.http.get.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith('/modality-history') ? [] : sampleClient()),
    );
    setup.http.put.mockResolvedValue(sampleClient({ modality: 'CONSULTORIA', version: 2 }));
    renderWithQuery(
      setup.container,
      <ClientDetailPage
        container={setup.container}
        nav={fakeNav()}
        clientId={CLIENT_ID}
        initialTab="modality"
      />,
    );
    const button = await screen.findByRole('button', { name: 'Alterar modalidade' });
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Escolha uma modalidade diferente da atual.',
    );
    await userEvent.selectOptions(screen.getByLabelText('Nova modalidade'), 'CONSULTORIA');
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(setup.http.put).toHaveBeenCalledWith(
        `/v1/clients/${CLIENT_ID}/modality`,
        { modality: 'CONSULTORIA' },
        expect.anything(),
      ),
    );
    expect(
      await screen.findByText('Consultoria', { selector: 'span.font-semibold' }),
    ).toBeInTheDocument();
  });

  it('shows the not-found state', async () => {
    setup.http.get.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 404, code: 'NOT_FOUND' }),
    );
    renderWithQuery(
      setup.container,
      <ClientDetailPage container={setup.container} nav={fakeNav()} clientId={CLIENT_ID} />,
    );
    expect(
      await screen.findByRole('heading', { name: 'Cliente não encontrado.' }),
    ).toBeInTheDocument();
  });
});

describe('LgpdTab', () => {
  it('downloads the export and deletes after the confirmation', async () => {
    const exported = {
      exportedAt: '2026-10-17T10:00:00.000Z',
      client: sampleClient(),
      modalityHistory: [],
      consents: [],
      anamneses: [],
      assessments: [],
      sheets: [],
      sessions: [],
    };
    setup.http.get.mockResolvedValue(exported);
    setup.http.delete.mockResolvedValue(undefined);
    const download = vi.fn();
    const onDeleted = vi.fn();
    const { container } = renderWithQuery(
      setup.container,
      <LgpdTab
        container={setup.container}
        client={sampleClient()}
        onDeleted={onDeleted}
        download={download}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Baixar dados (JSON)' }));
    await vi.waitFor(() =>
      expect(download).toHaveBeenCalledWith(`cliente-${CLIENT_ID}.json`, exported),
    );
    expect(setup.http.get).toHaveBeenCalledWith(
      `/v1/clients/${CLIENT_ID}/export`,
      expect.anything(),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Excluir cliente' }));
    expect(screen.getByRole('heading', { name: 'Excluir Ana Silva?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sim, excluir' }));
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(setup.http.delete).toHaveBeenCalledWith(`/v1/clients/${CLIENT_ID}`);
    expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toBe('Cliente excluído.');
    await expectNoA11yViolations(container);
  });
});
