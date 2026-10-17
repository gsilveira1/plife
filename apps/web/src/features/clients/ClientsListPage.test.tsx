import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ClientsListPage } from './ClientsListPage.tsx';
import { fakeContainer, fakeNav, renderWithQuery, sampleSummary } from './testing.tsx';

let setup: ReturnType<typeof fakeContainer>;

beforeEach(() => {
  setup = fakeContainer();
});

describe('ClientsListPage', () => {
  it('renders the clients with the modality badge, the PIN warning, and the medical alert', async () => {
    setup.http.get.mockResolvedValueOnce({
      items: [
        sampleSummary(),
        sampleSummary({
          id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
          name: 'Bruno Costa',
          modality: 'CONSULTORIA',
          hasPin: false,
          medicalClearanceAlert: true,
          status: 'INACTIVE',
          activeSheetId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f80',
        }),
      ],
      nextCursor: null,
    });
    const nav = fakeNav();
    const { container } = renderWithQuery(
      setup.container,
      <ClientsListPage container={setup.container} nav={nav} />,
    );
    const list = await screen.findByRole('list', { name: 'Clientes' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('Híbrido')).toBeInTheDocument();
    expect(within(items[0]!).queryByText('Sem PIN')).not.toBeInTheDocument();
    expect(within(items[1]!).getByText('Consultoria')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Sem PIN')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Alerta médico')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Inativo')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Ficha ativa')).toBeInTheDocument();
    expect(screen.getByText('Fim da lista')).toBeInTheDocument();
    expect(setup.http.get).toHaveBeenCalledWith('/v1/clients?limit=20', expect.anything());

    await userEvent.click(screen.getByRole('link', { name: 'Abrir Ana Silva' }));
    expect(nav.toDetail).toHaveBeenCalledWith(sampleSummary().id);
    await expectNoA11yViolations(container);
  });

  it('shows the empty state with the create action, and the filtered empty state', async () => {
    setup.http.get.mockResolvedValue({ items: [], nextCursor: null });
    const nav = fakeNav();
    renderWithQuery(setup.container, <ClientsListPage container={setup.container} nav={nav} />);
    expect(
      await screen.findByRole('heading', { name: 'Nenhum cliente ainda' }),
    ).toBeInTheDocument();
    const actions = screen.getAllByRole('button', { name: 'Novo cliente' });
    await userEvent.click(actions[actions.length - 1]!);
    expect(nav.toNew).toHaveBeenCalled();

    await userEvent.selectOptions(screen.getByLabelText('Modalidade'), 'PRESENCIAL');
    expect(
      await screen.findByRole('heading', { name: 'Nenhum cliente encontrado' }),
    ).toBeInTheDocument();
    expect(setup.http.get).toHaveBeenLastCalledWith(
      '/v1/clients?limit=20&modality=PRESENCIAL',
      expect.anything(),
    );
  });

  it('searches by name and loads the next page with the cursor', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup.http.get
      .mockResolvedValueOnce({ items: [sampleSummary()], nextCursor: 'abc' })
      .mockResolvedValueOnce({
        items: [sampleSummary({ id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71', name: 'Zé' })],
        nextCursor: null,
      })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    renderWithQuery(
      setup.container,
      <ClientsListPage container={setup.container} nav={fakeNav()} />,
    );
    const more = await screen.findByRole('button', { name: 'Carregar mais' });
    await userEvent.click(more);
    expect(await screen.findByText('Zé')).toBeInTheDocument();
    expect(setup.http.get).toHaveBeenNthCalledWith(
      2,
      '/v1/clients?limit=20&cursor=abc',
      expect.anything(),
    );
    await userEvent.type(screen.getByLabelText('Buscar por nome'), 'an');
    await vi.advanceTimersByTimeAsync(350);
    await vi.waitFor(() =>
      expect(setup.http.get).toHaveBeenLastCalledWith(
        '/v1/clients?limit=20&q=an',
        expect.anything(),
      ),
    );
    vi.useRealTimers();
  });
});
