import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/app-config';
import { EvolutionClient, phoneOfJid } from './evolution-client';

const INSTANCE = { instanceName: '01a198f8-c9fb-45ad-8d2c-36ab0d7dd6c7', token: 'instance-token' };
const CONFIG = {
  EVOLUTION_API_URL: 'http://evolution:8080/',
  EVOLUTION_API_KEY: 'global-key',
  EVOLUTION_WEBHOOK_SECRET: 'webhook-secret',
  publicApiUrl: 'http://api:3000',
} as AppConfig;

function setup(reply: { status?: number; body?: unknown } | Error, config = CONFIG) {
  const fetchMock = vi.fn((_url: string, _init: RequestInit) =>
    reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve(
          new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 }),
        ),
  );
  vi.stubGlobal('fetch', fetchMock);
  const call = () => {
    const [url, init] = fetchMock.mock.calls[0]!;
    return {
      url,
      method: init.method,
      apikey: (init.headers as Record<string, string>)['apikey'],
      body: init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null,
    };
  };
  return { client: new EvolutionClient(config), fetchMock, call };
}

describe('EvolutionClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('creates an instance with the global key, the secret header, and no message event', async () => {
    const { client, call } = setup({ status: 201 });
    await client.createInstance(INSTANCE);
    expect(call()).toMatchObject({
      url: 'http://evolution:8080/instance/create',
      apikey: 'global-key',
      body: {
        instanceName: INSTANCE.instanceName,
        token: INSTANCE.token,
        syncFullHistory: false,
        webhook: {
          url: 'http://api:3000/v1/webhooks/evolution',
          headers: { 'X-Webhook-Secret': 'webhook-secret' },
          events: ['CONNECTION_UPDATE'],
        },
      },
    });
  });

  it('uses EVOLUTION_WEBHOOK_URL when it is set', async () => {
    const url = 'http://personallife-api.internal:3000/v1/webhooks/evolution';
    const { client, call } = setup({}, { ...CONFIG, EVOLUTION_WEBHOOK_URL: url });
    await client.createInstance(INSTANCE);
    expect(call().body).toMatchObject({ webhook: { url } });
  });

  it('sends a text with the token of the instance and without a link preview', async () => {
    const { client, call } = setup({
      status: 201,
      body: { key: { id: '3EB0ABC' }, status: 'PENDING' },
    });
    await expect(client.sendText(INSTANCE, '5511987654321', 'Oi')).resolves.toEqual({
      messageId: '3EB0ABC',
      status: 'queued',
    });
    expect(call()).toMatchObject({
      url: `http://evolution:8080/message/sendText/${INSTANCE.instanceName}`,
      apikey: 'instance-token',
      body: { number: '5511987654321', text: 'Oi', linkPreview: false },
    });
  });

  it('maps a number without WhatsApp to 422', async () => {
    const message = [{ exists: false, jid: 'x@s.whatsapp.net', number: '5511987654321' }];
    const { client } = setup({ status: 400, body: { response: { message } } });
    await expect(client.sendText(INSTANCE, '5511987654321', 'Oi')).rejects.toMatchObject({
      code: 'WHATSAPP_CLIENT_PHONE_INVALID',
      status: 422,
    });
  });

  it('reads the state, and a 404 is `missing`', async () => {
    const open = setup({ body: { instance: { state: 'open' } } });
    await expect(open.client.getState(INSTANCE)).resolves.toBe('open');
    const refused = setup({ body: { instance: { state: 'refused' } } });
    await expect(refused.client.getState(INSTANCE)).resolves.toBe('close');
    await expect(setup({ status: 404 }).client.getState(INSTANCE)).resolves.toBe('missing');
  });

  it('a delete of a missing instance is a success', async () => {
    await expect(setup({ status: 404 }).client.deleteInstance('x')).resolves.toBeUndefined();
  });

  it.each([
    ['an error status', { status: 500, body: { phone: '5511987654321' } }],
    ['no answer', new Error('fetch failed')],
    ['an unexpected body', { body: { other: true } }],
  ])('%s is 503 WHATSAPP_UNAVAILABLE, with no phone in the message', async (_name, reply) => {
    const error = await setup(reply)
      .client.sendText(INSTANCE, '5511987654321', 'Oi')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'WHATSAPP_UNAVAILABLE', status: 503 });
    expect((error as Error).message).not.toContain('5511987654321');
  });

  it('answers 503 without a request when the environment has no Evolution API', async () => {
    const { client, fetchMock } = setup({}, { publicApiUrl: 'http://api:3000' } as AppConfig);
    expect(client.isConfigured()).toBe(false);
    await expect(client.getState(INSTANCE)).rejects.toMatchObject({ code: 'WHATSAPP_UNAVAILABLE' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('phoneOfJid', () => {
  it('reads the digits of a phone id and refuses an anonymous id', () => {
    expect(phoneOfJid('5511987654321:12@s.whatsapp.net')).toBe('5511987654321');
    expect(phoneOfJid('5511987654321@s.whatsapp.net')).toBe('5511987654321');
    expect(phoneOfJid('123456789012345@lid')).toBeNull();
    expect(phoneOfJid(undefined)).toBeNull();
  });
});
