import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TenantWhatsappStatus } from '@personallife/contracts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import {
  fakeHttp,
  makeContainer,
  renderRoutes,
  TENANT_ID,
  trainerUser,
} from '../exercises/test-utils.tsx';
import { WHATSAPP_CONNECT_PATH, WHATSAPP_BOT_PATH, WHATSAPP_STATUS_PATH } from './api.ts';
import { WHATSAPP_SETTINGS_ROUTE, whatsappRoutes } from './routes.tsx';

const DISABLED_STATUS: TenantWhatsappStatus = {
  enabled: false,
  plan: 'START',
  planIncluded: false,
  override: null,
  priceCents: 4990,
  botcenterConfigured: true,
  instanceId: null,
  externalRef: `tenant_${TENANT_ID}`,
  instanceStatus: null,
  phoneMasked: null,
  botPublished: false,
  rateLimitPerMinute: 20,
};

const ENABLED_STATUS: TenantWhatsappStatus = {
  enabled: true,
  plan: 'PRO',
  planIncluded: true,
  override: null,
  priceCents: 4990,
  botcenterConfigured: true,
  instanceId: '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7',
  externalRef: `tenant_${TENANT_ID}`,
  instanceStatus: 'connected',
  phoneMasked: '5511*****4321',
  botPublished: false,
  rateLimitPerMinute: 20,
};

const permissions = [...trainerUser.permissions, 'tenant:read' as const, 'tenant:manage' as const];

describe('WhatsappSettingsPage', () => {
  it('shows the paid-feature upgrade banner and link to /app/account/plans when enabled is false', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue(DISABLED_STATUS);
    const container = makeContainer(http, permissions);
    const { container: el } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

    expect(await screen.findByText('Inativo (recurso pago)')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'WhatsApp (BotCenter)' })).toBeVisible();
    expect(screen.getByText('START')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recurso pago para tenants' })).toBeVisible();
    const plansLink = screen.getByRole('link', { name: 'Consultar planos da plataforma' });
    expect(plansLink).toHaveAttribute('href', '/app/account/plans');
    expect(screen.queryByRole('button', { name: 'Conectar instância do WhatsApp' })).toBeNull();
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
    expect(screen.queryByRole('button', { name: 'Conectar instância do WhatsApp' })).toBeNull();
  });

  it('connects the WhatsApp instance (qrcode & pairing_code) and validates phone input when enabled is true', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue(ENABLED_STATUS);
    http.post.mockImplementation((path: string, body?: unknown) => {
      if (path === WHATSAPP_CONNECT_PATH) {
        const reqBody = body as { method?: string; phone?: string } | undefined;
        return Promise.resolve({
          instanceId: ENABLED_STATUS.instanceId,
          status: 'connecting',
          eventsUrl:
            'http://localhost:13000/v1/instances/01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7/events',
          pairingCode: reqBody?.method === 'pairing_code' ? '1234-5678' : null,
        });
      }
      return Promise.resolve({});
    });

    const container = makeContainer(http, permissions);
    const { container: el } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

    expect(await screen.findByText('Ativo na sua conta')).toBeVisible();
    expect(screen.getByText('01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7')).toBeVisible();
    expect(screen.getByText('5511*****4321')).toBeVisible();
    await expectNoA11yViolations(el);

    await userEvent.click(screen.getByRole('button', { name: 'Conectar instância do WhatsApp' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        WHATSAPP_CONNECT_PATH,
        { method: 'qrcode', phone: undefined },
        expect.anything(),
      ),
    );
    expect(
      await screen.findByText(
        'http://localhost:13000/v1/instances/01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7/events',
      ),
    ).toBeVisible();

    // Switch to pairing_code and verify phone validation before submitting valid phone
    await userEvent.selectOptions(screen.getByLabelText('Método de conexão'), 'pairing_code');
    await userEvent.click(screen.getByRole('button', { name: 'Conectar instância do WhatsApp' }));
    expect(
      await screen.findByText('Informe o telefone com DDI (10 a 15 dígitos, ex.: 5511987654321).'),
    ).toBeVisible();

    await userEvent.type(
      screen.getByLabelText('Telefone com DDI (ex.: 5511987654321)'),
      '5511987654321',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Conectar instância do WhatsApp' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        WHATSAPP_CONNECT_PATH,
        { method: 'pairing_code', phone: '5511987654321' },
        expect.anything(),
      ),
    );
    expect(await screen.findByText('1234-5678')).toBeVisible();
  });

  it('surfaces translated error toasts for 409 WHATSAPP_INSTANCE_NOT_READY and 503 WHATSAPP_UNAVAILABLE', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue(ENABLED_STATUS);
    http.post.mockImplementation((path: string) => {
      if (path === WHATSAPP_CONNECT_PATH) {
        return Promise.reject(
          new HttpError({
            status: 503,
            code: 'WHATSAPP_UNAVAILABLE',
            title: 'Service Unavailable',
            type: 'https://api.personallife.app/errors/WHATSAPP_UNAVAILABLE',
          }),
        );
      }
      return Promise.resolve({});
    });
    http.put.mockRejectedValue(
      new HttpError({
        status: 409,
        code: 'WHATSAPP_INSTANCE_NOT_READY',
        title: 'Conflict',
        type: 'https://api.personallife.app/errors/WHATSAPP_INSTANCE_NOT_READY',
      }),
    );

    const container = makeContainer(http, permissions);
    renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

    expect(await screen.findByText('Ativo na sua conta')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Conectar instância do WhatsApp' }));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'O serviço de WhatsApp (BotCenter) está indisponível no momento.',
      ),
    );

    await userEvent.click(screen.getByRole('switch', { name: 'Assistente conversacional ativo' }));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'Conecte sua instância do WhatsApp antes de realizar esta ação.',
      ),
    );
    expect(screen.getByRole('switch', { name: 'Assistente conversacional ativo' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  describe('bot toggle', () => {
    const SWITCH = { name: 'Assistente conversacional ativo' };

    it('reflects botPublished and activates the bot with PUT /v1/whatsapp/bot { enabled: true }', async () => {
      const http = fakeHttp();
      http.get.mockResolvedValue(ENABLED_STATUS);
      http.put.mockResolvedValue({
        botId: `personallife-assistant-${TENANT_ID}`,
        instanceId: ENABLED_STATUS.instanceId,
        enabled: true,
      });
      const container = makeContainer(http, permissions);
      const { container: el } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      const toggle = await screen.findByRole('switch', SWITCH);
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      expect(toggle).toBeEnabled();
      expect(screen.queryByRole('button', { name: /Publicar assistente/ })).toBeNull();
      await expectNoA11yViolations(el);

      http.get.mockResolvedValue({ ...ENABLED_STATUS, botPublished: true });
      await userEvent.click(toggle);
      await waitFor(() =>
        expect(http.put).toHaveBeenCalledWith(
          WHATSAPP_BOT_PATH,
          { enabled: true },
          expect.anything(),
        ),
      );
      await waitFor(() =>
        expect(screen.getByRole('switch', SWITCH)).toHaveAttribute('aria-checked', 'true'),
      );
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'Assistente ativado no BotCenter!',
      );
      expect(http.post).not.toHaveBeenCalled();
    });

    it('deactivates an active bot with { enabled: false }', async () => {
      const http = fakeHttp();
      http.get.mockResolvedValue({ ...ENABLED_STATUS, botPublished: true });
      http.put.mockResolvedValue({
        botId: `personallife-assistant-${TENANT_ID}`,
        instanceId: ENABLED_STATUS.instanceId,
        enabled: false,
      });
      const container = makeContainer(http, permissions);
      renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      const toggle = await screen.findByRole('switch', SWITCH);
      expect(toggle).toHaveAttribute('aria-checked', 'true');
      http.get.mockResolvedValue({ ...ENABLED_STATUS, botPublished: false });
      await userEvent.click(toggle);
      await waitFor(() =>
        expect(http.put).toHaveBeenCalledWith(
          WHATSAPP_BOT_PATH,
          { enabled: false },
          expect.anything(),
        ),
      );
      await waitFor(() =>
        expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
          'Assistente desativado no BotCenter.',
        ),
      );
    });

    it('is disabled and busy while the request is in flight', async () => {
      const http = fakeHttp();
      http.get.mockResolvedValue(ENABLED_STATUS);
      let resolve!: (value: unknown) => void;
      http.put.mockReturnValue(new Promise((r) => (resolve = r)));
      const container = makeContainer(http, permissions);
      renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      await userEvent.click(await screen.findByRole('switch', SWITCH));
      await waitFor(() => expect(screen.getByRole('switch', SWITCH)).toBeDisabled());
      expect(screen.getByRole('switch', SWITCH)).toHaveAttribute('aria-busy', 'true');
      resolve({ botId: 'b', instanceId: ENABLED_STATUS.instanceId, enabled: true });
      await waitFor(() => expect(screen.getByRole('switch', SWITCH)).toBeEnabled());
    });

    it('is disabled and explains why when there is no instance yet', async () => {
      const http = fakeHttp();
      http.get.mockResolvedValue({ ...ENABLED_STATUS, instanceId: null, instanceStatus: null });
      const container = makeContainer(http, permissions);
      const { container: el } = renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      const toggle = await screen.findByRole('switch', SWITCH);
      expect(toggle).toBeDisabled();
      expect(toggle).toHaveAccessibleDescription(
        'Conecte sua instância do WhatsApp antes de ativar o assistente.',
      );
      await expectNoA11yViolations(el);
    });

    it('is not rendered when the add-on is disabled', async () => {
      const http = fakeHttp();
      http.get.mockResolvedValue(DISABLED_STATUS);
      const container = makeContainer(http, permissions);
      renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      expect(await screen.findByText('Inativo (recurso pago)')).toBeVisible();
      expect(screen.queryByRole('switch')).toBeNull();
    });

    it('shows a translated error toast when the API refuses the toggle', async () => {
      const http = fakeHttp();
      http.get.mockResolvedValue(ENABLED_STATUS);
      http.put.mockRejectedValue(
        new HttpError({
          status: 403,
          code: 'WHATSAPP_FEATURE_DISABLED',
          title: 'Forbidden',
          type: 'about:blank',
        }),
      );
      const container = makeContainer(http, permissions);
      renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      await userEvent.click(await screen.findByRole('switch', SWITCH));
      await waitFor(() =>
        expect(container.uiStore.getState().toasts.at(-1)).toMatchObject({
          kind: 'error',
          message: expect.stringContaining('recurso pago de WhatsApp (BotCenter) não está ativo'),
        }),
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

  it('streams connect events via SSE and renders the live WhatsApp QR Code image, pairing code, and connected state', async () => {
    class FakeEventSource {
      static instances: FakeEventSource[] = [];
      listeners: Record<string, ((event: MessageEvent<string>) => void)[]> = {};
      url: string;
      closed = false;

      constructor(url: string) {
        this.url = url;
        FakeEventSource.instances.push(this);
      }

      addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type]!.push(listener);
      }

      emit(type: string, data: unknown) {
        const raw = typeof data === 'string' ? data : JSON.stringify(data);
        const event = { data: raw } as MessageEvent<string>;
        this.listeners[type]?.forEach((l) => l(event));
      }

      close() {
        this.closed = true;
      }
    }

    const originalEventSource = globalThis.EventSource;
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;

    try {
      const http = fakeHttp();
      http.get.mockResolvedValue(ENABLED_STATUS);
      http.post.mockResolvedValue({
        instanceId: ENABLED_STATUS.instanceId,
        status: 'connecting',
        eventsUrl:
          'http://localhost:13000/v1/instances/01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7/events',
        pairingCode: null,
      });

      const container = makeContainer(http, permissions);
      renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

      expect(await screen.findByText('Ativo na sua conta')).toBeVisible();

      await userEvent.click(screen.getByRole('button', { name: 'Conectar instância do WhatsApp' }));

      // Wait for SSE connection to be created
      await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
      const sse = FakeEventSource.instances[0]!;
      expect(sse.url).toBe(
        'http://localhost:13000/v1/instances/01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7/events',
      );

      // Emit QR Code event
      sse.emit('qrcode', {
        type: 'qrcode',
        png_base64:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        code: '2@raw-whatsapp-qr-code',
      });

      // Assert QR Code image is rendered and visible
      const qrImg = await screen.findByTestId('whatsapp-qrcode-img');
      expect(qrImg).toBeVisible();
      expect(qrImg).toHaveAttribute(
        'src',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      );

      // Emit connected status event
      sse.emit('status', {
        type: 'status',
        status: 'connected',
      });

      expect(
        (await screen.findAllByText('WhatsApp conectado com sucesso!')).length,
      ).toBeGreaterThanOrEqual(1);
      expect(sse.closed).toBe(true);
    } finally {
      globalThis.EventSource = originalEventSource;
    }
  });
});
