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
import {
  WHATSAPP_CONNECT_PATH,
  WHATSAPP_PUBLISH_BOT_PATH,
  WHATSAPP_STATUS_PATH,
} from './api.ts';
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
    expect(
      screen.getByRole('heading', { name: 'Recurso pago para tenants' }),
    ).toBeVisible();
    const plansLink = screen.getByRole('link', { name: 'Consultar planos da plataforma' });
    expect(plansLink).toHaveAttribute('href', '/app/account/plans');
    expect(
      screen.queryByRole('button', { name: 'Conectar instância do WhatsApp' }),
    ).toBeNull();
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
    expect(
      screen.getByRole('heading', { name: 'Recurso pago para tenants' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Conectar instância do WhatsApp' }),
    ).toBeNull();
  });

  it('connects the WhatsApp instance (qrcode & pairing_code), validates phone input, and publishes the assistant bot when enabled is true', async () => {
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
      if (path === WHATSAPP_PUBLISH_BOT_PATH) {
        return Promise.resolve({
          botId: 'personallife-assistant',
          instanceId: ENABLED_STATUS.instanceId,
          published: true,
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
    await userEvent.selectOptions(
      screen.getByLabelText('Método de conexão'),
      'pairing_code',
    );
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

    await userEvent.click(
      screen.getByRole('button', { name: 'Publicar assistente no BotCenter' }),
    );
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        WHATSAPP_PUBLISH_BOT_PATH,
        undefined,
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
      'Assistente publicado com sucesso no BotCenter!',
    );
  });

  it('surfaces translated error toasts for 409 WHATSAPP_INSTANCE_NOT_READY and 503 WHATSAPP_UNAVAILABLE', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue({ ...ENABLED_STATUS, instanceId: null, instanceStatus: null });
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
      if (path === WHATSAPP_PUBLISH_BOT_PATH) {
        return Promise.reject(
          new HttpError({
            status: 409,
            code: 'WHATSAPP_INSTANCE_NOT_READY',
            title: 'Conflict',
            type: 'https://api.personallife.app/errors/WHATSAPP_INSTANCE_NOT_READY',
          }),
        );
      }
      return Promise.resolve({});
    });

    const container = makeContainer(http, permissions);
    renderRoutes(container, whatsappRoutes, WHATSAPP_SETTINGS_ROUTE);

    expect(await screen.findByText('Ativo na sua conta')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Conectar instância do WhatsApp' }));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'O serviço de WhatsApp (BotCenter) está indisponível no momento.',
      ),
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Publicar assistente no BotCenter' }),
    );
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'Conecte sua instância do WhatsApp antes de realizar esta ação.',
      ),
    );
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
