import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantWhatsappStatus } from '@personallife/contracts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { CLIENT_ID, fakeContainer, renderWithQuery } from '../clients/testing.tsx';
import { WHATSAPP_STATUS_PATH, clientWhatsappMessagesPath } from './api.ts';
import { SendViaBotCenter } from './SendViaBotCenter.tsx';

const ENABLED: TenantWhatsappStatus = {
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

const SENT = {
  messageId: '01928f3e-8a3b-7c4d-9e5f-0123456789ab',
  status: 'queued',
  to: '5511999990000',
  clientId: CLIENT_ID,
  kind: 'MAGIC_LINK',
  text: 'Olá!',
};

let setup: ReturnType<typeof fakeContainer>;

function mockStatus(status: Partial<TenantWhatsappStatus> | Promise<never>) {
  setup.http.get.mockImplementation((path: string) =>
    path === WHATSAPP_STATUS_PATH
      ? status instanceof Promise
        ? status
        : Promise.resolve({ ...ENABLED, ...status })
      : Promise.reject(new Error(`unexpected GET ${path}`)),
  );
}

function blocked(reason: unknown, where: 'top' | 'extensions' = 'top') {
  return new HttpError({
    type: 'about:blank',
    title: 'Unprocessable Entity',
    status: 422,
    code: 'WHATSAPP_RECIPIENT_BLOCKED',
    ...(where === 'top' ? { reason } : { extensions: { reason } }),
  });
}

beforeEach(() => {
  setup = fakeContainer();
});

describe('SendViaBotCenter', () => {
  it('renders nothing while the status loads', () => {
    mockStatus(new Promise<never>(() => undefined));
    const { container } = renderWithQuery(
      setup.container,
      <SendViaBotCenter container={setup.container} clientId={CLIENT_ID} kind="MAGIC_LINK" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the add-on is disabled (hidden, not disabled)', async () => {
    mockStatus({ enabled: false });
    const { container } = renderWithQuery(
      setup.container,
      <SendViaBotCenter container={setup.container} clientId={CLIENT_ID} kind="MAGIC_LINK" />,
    );
    await waitFor(() => expect(setup.http.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the status failed to load', async () => {
    setup.http.get.mockRejectedValue(new Error('boom'));
    const { container } = renderWithQuery(
      setup.container,
      <SendViaBotCenter container={setup.container} clientId={CLIENT_ID} kind="MAGIC_LINK" />,
    );
    await waitFor(() => expect(setup.http.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container).toBeEmptyDOMElement();
  });

  it('with a fixed kind shows a single send button and posts kind + url, then calls onSent', async () => {
    mockStatus({});
    setup.http.post.mockResolvedValue(SENT);
    const onSent = vi.fn();
    const url = 'http://localhost:4321/l/abc';
    const { container } = renderWithQuery(
      setup.container,
      <SendViaBotCenter
        container={setup.container}
        clientId={CLIENT_ID}
        kind="MAGIC_LINK"
        url={url}
        onSent={onSent}
      />,
    );
    const button = await screen.findByRole('button', { name: 'Enviar pelo BotCenter' });
    expect(screen.queryByLabelText('Tipo de mensagem')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    await expectNoA11yViolations(container);
    await userEvent.click(button);
    await waitFor(() =>
      expect(setup.http.post).toHaveBeenCalledWith(
        clientWhatsappMessagesPath(CLIENT_ID),
        { kind: 'MAGIC_LINK', text: undefined, url },
        expect.anything(),
      ),
    );
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toBe(
      'Mensagem enviada pelo WhatsApp (BotCenter)!',
    );
  });

  it('without a fixed kind lets the trainer pick the kind and requires text for CUSTOM', async () => {
    mockStatus({});
    setup.http.post.mockResolvedValue(SENT);
    renderWithQuery(
      setup.container,
      <SendViaBotCenter
        container={setup.container}
        clientId={CLIENT_ID}
        heading="WhatsApp Oficial (BotCenter)"
      />,
    );
    expect(
      await screen.findByRole('heading', { name: 'WhatsApp Oficial (BotCenter)' }),
    ).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText('Tipo de mensagem'), 'CUSTOM');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar pelo BotCenter' }));
    expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toBe(
      'Digite o texto da mensagem personalizada.',
    );
    expect(setup.http.post).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Texto da mensagem/), '  Oi, tudo bem?  ');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar pelo BotCenter' }));
    await waitFor(() =>
      expect(setup.http.post).toHaveBeenCalledWith(
        clientWhatsappMessagesPath(CLIENT_ID),
        { kind: 'CUSTOM', text: 'Oi, tudo bem?', url: undefined },
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.getByLabelText(/Texto da mensagem/)).toHaveValue(''));
  });

  it('prefills the text with defaultText', async () => {
    mockStatus({});
    renderWithQuery(
      setup.container,
      <SendViaBotCenter container={setup.container} clientId={CLIENT_ID} defaultText="Olá Ana" />,
    );
    expect(await screen.findByLabelText(/Texto da mensagem/)).toHaveValue('Olá Ana');
  });

  it.each([
    ['NOT_IN_PORTFOLIO', 'não está na sua carteira'],
    ['CLIENT_INACTIVE', 'cliente está inativo'],
    ['CLIENT_OVERDUE', 'inadimplente'],
  ])('translates the 422 WHATSAPP_RECIPIENT_BLOCKED reason %s', async (reason, fragment) => {
    mockStatus({});
    setup.http.post.mockRejectedValue(blocked(reason));
    const onSent = vi.fn();
    renderWithQuery(
      setup.container,
      <SendViaBotCenter
        container={setup.container}
        clientId={CLIENT_ID}
        kind="MAGIC_LINK"
        onSent={onSent}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar pelo BotCenter' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(fragment);
    expect(setup.container.uiStore.getState().toasts.at(-1)).toMatchObject({
      kind: 'error',
      message: expect.stringContaining(fragment),
    });
    expect(onSent).not.toHaveBeenCalled();
  });

  it('reads the reason from problem.extensions too and falls back to a generic blocked message', async () => {
    mockStatus({});
    setup.http.post
      .mockRejectedValueOnce(blocked('CLIENT_OVERDUE', 'extensions'))
      .mockRejectedValueOnce(blocked('SOMETHING_NEW'));
    renderWithQuery(
      setup.container,
      <SendViaBotCenter container={setup.container} clientId={CLIENT_ID} kind="MAGIC_LINK" />,
    );
    const button = await screen.findByRole('button', { name: 'Enviar pelo BotCenter' });
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('inadimplente');
    await userEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Não é possível enviar mensagem'),
    );
  });

  it('clears the inline error on a later successful send and handles non-blocked errors via toast', async () => {
    mockStatus({});
    setup.http.post
      .mockRejectedValueOnce(blocked('CLIENT_OVERDUE'))
      .mockResolvedValueOnce(SENT)
      .mockRejectedValueOnce(
        new HttpError({
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          code: 'WHATSAPP_FEATURE_DISABLED',
        }),
      )
      .mockRejectedValueOnce(new Error('network'));
    renderWithQuery(
      setup.container,
      <SendViaBotCenter container={setup.container} clientId={CLIENT_ID} kind="MAGIC_LINK" />,
    );
    const button = await screen.findByRole('button', { name: 'Enviar pelo BotCenter' });
    await userEvent.click(button);
    await screen.findByRole('alert');
    await userEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await userEvent.click(button);
    await waitFor(() =>
      expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toContain(
        'recurso pago de WhatsApp (BotCenter) não está ativo',
      ),
    );
    await userEvent.click(button);
    await waitFor(() =>
      expect(setup.container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'Algo deu errado. Tente novamente em instantes.',
      ),
    );
  });
});
