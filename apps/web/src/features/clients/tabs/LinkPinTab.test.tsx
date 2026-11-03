import type { TenantWhatsappStatus } from '@personallife/contracts';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../../services/http.ts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { fakeContainer, renderWithQuery, sampleClient } from '../testing.tsx';
import { LinkPinTab, whatsappShareUrl } from './LinkPinTab.tsx';

const STATUS_ENABLED: TenantWhatsappStatus = {
  enabled: true,
  plan: 'PRO',
  planIncluded: true,
  override: null,
  priceCents: 4990,
  botcenterConfigured: true,
  instanceId: '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7',
  externalRef: 'tenant_x',
  instanceStatus: 'connected',
  phoneMasked: '5511*****4321',
  botPublished: true,
  rateLimitPerMinute: 20,
};

let setup: ReturnType<typeof fakeContainer>;

beforeEach(() => {
  setup = fakeContainer();
  setup.http.get.mockImplementation((path: string) => {
    if (path === '/v1/whatsapp/status') return Promise.resolve(STATUS_ENABLED);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
});

async function typePin(pin: string) {
  const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
  await userEvent.click(boxes[0]!);
  await userEvent.keyboard(pin);
}

describe('LinkPinTab', () => {
  it('rejects a short PIN locally and saves a six-digit PIN', async () => {
    setup.http.put.mockResolvedValue(undefined);
    const client = sampleClient({ hasPin: false });
    const { container } = renderWithQuery(
      setup.container,
      <LinkPinTab container={setup.container} client={client} />,
    );
    expect(screen.getByText(/PIN não definido/)).toBeInTheDocument();
    await typePin('12345');
    await userEvent.click(screen.getByRole('button', { name: 'Definir PIN' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O PIN deve ter 6 dígitos.');
    expect(setup.http.put).not.toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText('Dígito 6 de 6'));
    await userEvent.keyboard('6');
    await userEvent.click(screen.getByRole('button', { name: 'Definir PIN' }));
    await vi.waitFor(() =>
      expect(setup.http.put).toHaveBeenCalledWith(`/v1/clients/${client.id}/pin`, {
        pin: '123456',
      }),
    );
    expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toMatch(/PIN salvo/);
    await expectNoA11yViolations(container);
  });

  it('shows the lock status', () => {
    const until = new Date(Date.now() + 10 * 60_000).toISOString();
    renderWithQuery(
      setup.container,
      <LinkPinTab container={setup.container} client={sampleClient({ pinLockedUntil: until })} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Bloqueado por tentativas erradas até/);
    expect(screen.getByRole('button', { name: 'Redefinir PIN' })).toBeInTheDocument();
  });

  it('generates the link, shows the URL once with copy and WhatsApp share', async () => {
    const url = 'http://localhost:4321/l/abc';
    setup.http.post.mockResolvedValue({
      link: {
        id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f90',
        clientId: sampleClient().id,
        type: 'CLIENT',
        anamnesisId: null,
        version: 1,
        expiresAt: null,
        revokedAt: null,
        lastUsedAt: null,
        createdAt: '2026-10-17T10:00:00.000Z',
      },
      url,
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithQuery(
      setup.container,
      <LinkPinTab container={setup.container} client={sampleClient()} />,
    );
    expect(screen.getByText('Este cliente ainda não tem link.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar link' }));
    expect(await screen.findByRole('textbox', { name: 'Endereço do link' })).toHaveValue(url);
    expect(screen.getByText(/aparece só uma vez/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(writeText).toHaveBeenCalledWith(url);
    expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toBe('Link copiado!');
    const share = screen.getByRole('link', { name: 'Enviar pelo WhatsApp' });
    expect(share).toHaveAttribute('target', '_blank');
    expect(share.getAttribute('href')).toContain('https://wa.me/?text=');
    expect(decodeURIComponent(share.getAttribute('href') ?? '')).toContain(url);
    expect(decodeURIComponent(share.getAttribute('href') ?? '')).not.toContain('123456');
    expect(setup.http.post).toHaveBeenCalledWith(
      `/v1/clients/${sampleClient().id}/link`,
      undefined,
      expect.anything(),
    );
  });

  it('builds the WhatsApp URL without a phone, with the message encoded', () => {
    expect(whatsappShareUrl('olá & tchau')).toBe('https://wa.me/?text=ol%C3%A1%20%26%20tchau');
  });

  it('sends an active WhatsApp message via BotCenter and shows paid-feature error when disabled', async () => {
    const client = sampleClient();
    setup.http.post
      .mockResolvedValueOnce({
        messageId: '01928f3e-8a3b-7c4d-9e5f-0123456789ab',
        status: 'queued',
        to: '5511999990000',
        clientId: client.id,
        kind: 'WORKOUT_REMINDER',
        text: 'Olá!',
      })
      .mockRejectedValueOnce(
        new HttpError({
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          code: 'WHATSAPP_FEATURE_DISABLED',
        }),
      );

    renderWithQuery(setup.container, <LinkPinTab container={setup.container} client={client} />);

    const sendBtn = await screen.findByRole('button', { name: 'Enviar pelo BotCenter' });
    await userEvent.click(sendBtn);
    await vi.waitFor(() =>
      expect(setup.http.post).toHaveBeenCalledWith(
        `/v1/clients/${client.id}/whatsapp/messages`,
        { kind: 'WORKOUT_REMINDER', text: undefined, url: undefined },
        expect.anything(),
      ),
    );
    expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toBe(
      'Mensagem enviada pelo WhatsApp (BotCenter)!',
    );

    await userEvent.click(sendBtn);
    await vi.waitFor(() =>
      expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toContain(
        'recurso pago de WhatsApp (BotCenter) não está ativo',
      ),
    );
  });

  it('hides the BotCenter section when the WhatsApp add-on is disabled for the tenant', async () => {
    setup.http.get.mockImplementation((path: string) => {
      if (path === '/v1/whatsapp/status')
        return Promise.resolve({ ...STATUS_ENABLED, enabled: false });
      return Promise.reject(new Error(`unexpected GET ${path}`));
    });
    const client = sampleClient();
    renderWithQuery(setup.container, <LinkPinTab container={setup.container} client={client} />);
    await vi.waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Enviar pelo BotCenter' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByText('WhatsApp Oficial (BotCenter)')).not.toBeInTheDocument();
  });
});
