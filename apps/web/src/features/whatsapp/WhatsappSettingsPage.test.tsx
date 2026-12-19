import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantWhatsappStatus, WhatsappConnectionDto } from '@personallife/contracts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer, renderRoutes, trainerUser } from '../exercises/test-utils.tsx';
import {
  WHATSAPP_CONNECT_PATH,
  WHATSAPP_CONNECTION_INTERVAL_MS,
  WHATSAPP_CONNECTION_PATH,
  WHATSAPP_STATUS_PATH,
} from './api.ts';
import { WHATSAPP_SETTINGS_ROUTE, whatsappRoutes } from './routes.tsx';

const DISABLED_STATUS: TenantWhatsappStatus = {
  enabled: false,
  plan: 'START',
  planIncluded: false,
  override: null,
  priceCents: 4990,
  configured: true,
  instanceId: null,
  instanceStatus: null,
  phoneMasked: null,
};

const ENABLED_STATUS: TenantWhatsappStatus = {
  enabled: true,
  plan: 'PRO',
  planIncluded: true,
  override: null,
  priceCents: 4990,
  configured: true,
  instanceId: '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7',
  instanceStatus: 'connected',
  phoneMasked: '5511*****4321',
};

const CONNECT = { name: 'Conectar WhatsApp' };
const QR = { name: 'QR Code para conexão do WhatsApp' };
const PHONE_LABEL = 'Telefone com DDI (ex.: 5511987654321)';

function connection(patch: Partial<WhatsappConnectionDto> = {}): WhatsappConnectionDto {
  return {
    instanceId: '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7',
    status: 'connecting',
    qrCode: null,
    pairingCode: null,
    ...patch,
  };
}

const permissions = [...trainerUser.permissions, 'tenant:read' as const, 'tenant:manage' as const];

/** Renders the page of a tenant with the add-on and no number yet. The setters change the next answers. */
function renderPage(patch: Partial<TenantWhatsappStatus> = {}) {
  const http = fakeHttp();
  let status = { ...ENABLED_STATUS, instanceStatus: null, phoneMasked: null, ...patch };
  let live: WhatsappConnectionDto | Error = connection();
  http.get.mockImplementation((path: string) => {
    if (path === WHATSAPP_STATUS_PATH) return Promise.resolve(status);
    return live instanceof Error ? Promise.reject(live) : Promise.resolve(live);
  });
  const container = makeContainer(http, permissions);
  const { container: el } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);
  return {
    http,
    container,
    el,
    setStatus: (next: Partial<TenantWhatsappStatus>) => {
      status = { ...status, ...next } as typeof status;
    },
    setConnection: (next: WhatsappConnectionDto | Error) => {
      live = next;
    },
  };
}

describe('WhatsappSettingsPage', () => {
  it('shows the paid-feature upgrade banner and link to /app/account/plans when enabled is false', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue(DISABLED_STATUS);
    const container = makeContainer(http, permissions);
    const { container: el } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

    expect(await screen.findByText('Inativo (recurso pago)')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();
    expect(screen.getByText('START')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recurso pago para tenants' })).toBeVisible();
    const plansLink = screen.getByRole('link', { name: 'Consultar planos da plataforma' });
    expect(plansLink).toHaveAttribute('href', '/app/account/plans');
    expect(screen.queryByRole('button', { name: 'Conectar WhatsApp' })).toBeNull();
    expect(http.get).toHaveBeenCalledWith(WHATSAPP_STATUS_PATH, expect.anything());
    await expectNoA11yViolations(el);
  });

  it('shows blocked by admin rule and upgrade banner when admin sets override: false on a PRO tenant', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue({
      ...DISABLED_STATUS,
      plan: 'PRO',
      planIncluded: true,
      override: false,
      enabled: false,
    });
    const container = makeContainer(http, permissions);
    renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

    expect(await screen.findByText('Inativo (recurso pago)')).toBeVisible();
    expect(screen.getByText('PRO')).toBeVisible();
    expect(screen.getByText('Bloqueado pelo administrador')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recurso pago para tenants' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Conectar WhatsApp' })).toBeNull();
  });

  it('shows the connected number without the connect form, a toast, or a bot section', async () => {
    const { http, container, el, setConnection } = renderPage({
      instanceStatus: 'connected',
      phoneMasked: '5511*****4321',
    });
    setConnection(connection({ status: 'connected' }));

    expect(await screen.findByText('5511*****4321')).toBeVisible();
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(WHATSAPP_CONNECTION_PATH, expect.anything()),
    );
    expect(screen.getByText('Conectada')).toBeVisible();
    expect(screen.queryByRole('button', CONNECT)).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(/assistente/i)).toBeNull();
    expect(container.uiStore.getState().toasts).toHaveLength(0);
    await expectNoA11yViolations(el);
  });

  it('offers the form when the live state shows that a stored connected number is down', async () => {
    const { setConnection } = renderPage({ instanceStatus: 'connected' });
    setConnection(connection({ status: 'disconnected' }));
    expect(await screen.findByRole('button', CONNECT)).toBeEnabled();
  });

  it('shows the QR code of a pairing in progress after a reload', async () => {
    const { http, setConnection } = renderPage({ instanceStatus: 'connecting' });
    setConnection(connection({ qrCode: '2@waiting' }));
    expect(await screen.findByRole('img', QR)).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('does not read the live connection without tenant:manage', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue(ENABLED_STATUS);
    const container = makeContainer(
      http,
      permissions.filter((permission) => permission !== 'tenant:manage'),
    );
    renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);
    expect(await screen.findByText('5511*****4321')).toBeVisible();
    expect(http.get).not.toHaveBeenCalledWith(WHATSAPP_CONNECTION_PATH, expect.anything());
  });

  it('hides the form and explains why when the environment has no WhatsApp settings', async () => {
    renderPage({ configured: false });
    expect(
      await screen.findByText('A conexão com o WhatsApp ainda não está disponível neste ambiente.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', CONNECT)).toBeNull();
  });

  it('shows a translated toast when the connect request fails', async () => {
    const { http, container } = renderPage();
    http.post.mockRejectedValue(
      new HttpError({
        status: 503,
        code: 'WHATSAPP_UNAVAILABLE',
        title: 'Service Unavailable',
        type: 'about:blank',
      }),
    );
    await userEvent.click(await screen.findByRole('button', CONNECT));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'O serviço de WhatsApp está indisponível no momento.',
      ),
    );
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('asks for the phone only for the pairing code, validates it, and shows the code', async () => {
    const { http, el } = renderPage();
    http.post.mockResolvedValue(connection({ pairingCode: '1234-5678' }));

    await screen.findByRole('button', CONNECT);
    expect(screen.queryByLabelText(PHONE_LABEL)).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Método de conexão'), 'pairing_code');
    await userEvent.click(screen.getByRole('button', CONNECT));
    expect(
      await screen.findByText('Informe o telefone com DDI (10 a 15 dígitos, ex.: 5511987654321).'),
    ).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(PHONE_LABEL), '5511987654321');
    await userEvent.click(screen.getByRole('button', CONNECT));
    expect(await screen.findByText('1234-5678')).toBeVisible();
    expect(http.post).toHaveBeenCalledWith(
      WHATSAPP_CONNECT_PATH,
      { method: 'pairing_code', phone: '5511987654321' },
      expect.anything(),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Conectar com número de telefone');
    await expectNoA11yViolations(el);
  });

  describe('polling of the connection', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const tick = () => act(() => vi.advanceTimersByTimeAsync(WHATSAPP_CONNECTION_INTERVAL_MS));
    const polls = (http: ReturnType<typeof fakeHttp>) =>
      http.get.mock.calls.filter(([path]) => path === WHATSAPP_CONNECTION_PATH).length;
    const qrPath = () => screen.getByRole('img', QR).querySelector('path')?.getAttribute('d');

    it('refreshes the QR code, then shows the connected state, one toast, and stops', async () => {
      const { http, container, setStatus, setConnection } = renderPage();
      // The fake clock also removes the toasts, so the test collects each toast that appears.
      const toastIds = new Set<string | number>();
      container.uiStore.subscribe(({ toasts }) => toasts.forEach((x) => toastIds.add(x.id)));
      http.post.mockResolvedValue(connection({ qrCode: '2@first' }));
      setConnection(connection({ qrCode: '2@second' }));

      await user().click(await screen.findByRole('button', CONNECT));
      expect(http.post).toHaveBeenCalledWith(
        WHATSAPP_CONNECT_PATH,
        { method: 'qrcode' },
        expect.anything(),
      );
      await screen.findByRole('img', QR);
      const first = qrPath();
      await tick();
      await waitFor(() => expect(qrPath()).not.toBe(first));

      setStatus({ instanceStatus: 'connected', phoneMasked: '5511*****4321' });
      setConnection(connection({ status: 'connected' }));
      await tick();
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('WhatsApp conectado com sucesso!'),
      );
      expect(await screen.findByText('5511*****4321')).toBeVisible();
      expect(screen.queryByRole('img', QR)).toBeNull();
      expect(screen.queryByRole('button', CONNECT)).toBeNull();

      const count = polls(http);
      await tick();
      await tick();
      expect(polls(http)).toBe(count);
      expect(toastIds.size).toBe(1);
    });

    it.each([
      ['banned', 'O número pode estar bloqueado'],
      ['disconnected', 'A sessão de conexão expirou'],
    ] as const)('stops on %s, explains it, and offers the form again', async (status, text) => {
      const { http, setConnection } = renderPage();
      http.post.mockResolvedValue(connection({ qrCode: '2@first' }));
      setConnection(connection({ status }));

      await user().click(await screen.findByRole('button', CONNECT));
      await tick();
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(text));
      expect(screen.queryByRole('img', QR)).toBeNull();
      expect(screen.getByRole('button', CONNECT)).toBeEnabled();
      const count = polls(http);
      await tick();
      expect(polls(http)).toBe(count);
    });

    it('stops on an error and continues after a retry', async () => {
      const { http, setConnection } = renderPage();
      http.post.mockResolvedValue(connection({ qrCode: '2@first' }));
      setConnection(new Error('offline'));

      await user().click(await screen.findByRole('button', CONNECT));
      await tick();
      expect(await screen.findByText('Não foi possível ler o estado da conexão.')).toBeVisible();
      const count = polls(http);
      await tick();
      expect(polls(http)).toBe(count);

      setConnection(connection({ status: 'connected' }));
      await user().click(screen.getByRole('button', { name: 'Tentar novamente' }));
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('WhatsApp conectado com sucesso!'),
      );
    });
  });

  it('sends a user without tenant:read away with a notice', async () => {
    const http = fakeHttp();
    const container = makeContainer(http, trainerUser.permissions);
    const { router } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);
    await waitFor(() => expect(router.state.location.pathname).not.toBe(WHATSAPP_SETTINGS_ROUTE));
    expect(http.get).not.toHaveBeenCalled();
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Sua conta não tem acesso a esta área.',
    );
  });
});
