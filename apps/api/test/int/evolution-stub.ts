import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const EVOLUTION_KEY = 'global-key-0123456789';

export interface StubInstance {
  token: string;
  state: 'close' | 'connecting' | 'open';
  ownerJid: string | null;
  pairingPhone: string | null;
}

/**
 * A small Evolution API v2.3.7. The behavior comes from a probe of the real server (2026-12-19):
 * - the global key or the token of the instance opens an instance route, and a missing instance is 404;
 * - `connect` uses the number only when it starts the pairing of a closed instance;
 * - `sendText` does not answer when the instance is not `open` (here: 500, so that a test fails fast).
 */
export class EvolutionStub {
  readonly instances = new Map<string, StubInstance>();
  readonly created: Record<string, unknown>[] = [];
  readonly sent: { instance: string; number: string; text: string }[] = [];
  /** Runs before the answer of the route, to make a race in a test. */
  beforeCreate: (() => Promise<void>) | null = null;
  beforeState: (() => Promise<void>) | null = null;
  private server: Server | undefined;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      void this.handle(request).then(({ status, body }) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => this.server?.close(resolve));
  }

  private async handle(request: IncomingMessage): Promise<{ status: number; body: unknown }> {
    const url = new URL(request.url ?? '/', 'http://stub');
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const key = request.headers['apikey'];
    const [, area, action, pathName] = url.pathname.split('/');
    if (action === 'create') {
      if (key !== EVOLUTION_KEY) return { status: 401, body: {} };
      await this.beforeCreate?.();
      this.created.push(body);
      const { instanceName, token } = body as { instanceName: string; token: string };
      this.instances.set(instanceName, {
        token,
        state: 'close',
        ownerJid: null,
        pairingPhone: null,
      });
      return { status: 201, body: { instance: { instanceName, status: 'close' } } };
    }
    const name = pathName ?? url.searchParams.get('instanceName') ?? '';
    const instance = this.instances.get(name);
    if (!instance) return { status: 404, body: { status: 404 } };
    if (key !== EVOLUTION_KEY && key !== instance.token) return { status: 401, body: {} };
    switch (`${area}/${action}`) {
      case 'instance/delete':
        if (key !== EVOLUTION_KEY) return { status: 401, body: {} };
        this.instances.delete(name);
        return { status: 200, body: { status: 'SUCCESS' } };
      case 'instance/connectionState':
        await this.beforeState?.();
        return { status: 200, body: { instance: { instanceName: name, state: instance.state } } };
      case 'instance/fetchInstances':
        return { status: 200, body: [{ name, ownerJid: instance.ownerJid }] };
      case 'instance/connect':
        if (instance.state === 'close') {
          instance.state = 'connecting';
          instance.pairingPhone = url.searchParams.get('number');
        }
        return {
          status: 200,
          body: { code: '2@qr', pairingCode: instance.pairingPhone ? 'ABCD1234' : null, count: 1 },
        };
      case 'message/sendText':
        if (instance.state !== 'open') return { status: 500, body: {} };
        this.sent.push({ instance: name, number: body['number']!, text: body['text']! });
        return { status: 201, body: { key: { id: `3EB0${randomUUID()}` }, status: 'PENDING' } };
      default:
        return { status: 404, body: {} };
    }
  }
}
