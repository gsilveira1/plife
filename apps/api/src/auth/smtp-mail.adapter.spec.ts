import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TransientJobError, classifyError } from '../jobs/job-errors';
import { MailDeliveryError, SmtpMailAdapter, classifySmtpError } from './smtp-mail.adapter';

interface FakeSmtp {
  url: string;
  messages: string[];
  close(): Promise<void>;
}

/**
 * A small SMTP server for the tests (no Docker). `rcptReply` is the reply to RCPT TO, for example
 * `451 4.7.1 try later` or `550 5.1.1 unknown user`.
 */
async function fakeSmtp(rcptReply = '250 OK'): Promise<FakeSmtp> {
  const messages: string[] = [];
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let data: string | null = null;
    let buffer = '';
    socket.write('220 fake.smtp ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          messages.push(data + buffer.slice(0, end));
          buffer = buffer.slice(end + 5);
          data = null;
          socket.write('250 2.0.0 queued\r\n');
          continue;
        }
        const line = buffer.indexOf('\r\n');
        if (line < 0) return;
        const command = buffer.slice(0, line).toUpperCase();
        buffer = buffer.slice(line + 2);
        if (command.startsWith('EHLO') || command.startsWith('HELO')) {
          socket.write('250-fake.smtp\r\n250 8BITMIME\r\n');
        } else if (command.startsWith('MAIL FROM')) {
          socket.write('250 OK\r\n');
        } else if (command.startsWith('RCPT TO')) {
          socket.write(`${rcptReply}\r\n`);
        } else if (command === 'DATA') {
          data = '';
          socket.write('354 go ahead\r\n');
        } else if (command === 'QUIT') {
          socket.end('221 bye\r\n');
        } else if (command === 'RSET') {
          socket.write('250 OK\r\n');
        } else {
          socket.write('502 not implemented\r\n');
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `smtp://127.0.0.1:${port}`,
    messages,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

const RESET_URL = 'http://localhost:4321/reset-password#token=abcdefghijklmnopqrstuvwxyz012345';

describe('SmtpMailAdapter', () => {
  let server: FakeSmtp | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('sends the HTML and the text version with the sender of MAIL_FROM', async () => {
    server = await fakeSmtp();
    const adapter = new SmtpMailAdapter({
      url: server.url,
      from: 'PersonalLife <nao-responda@personallife.com.br>',
    });
    await adapter.send({
      to: 'ana@example.com',
      template: 'password-reset',
      data: { url: RESET_URL, validForMinutes: 60 },
    });
    expect(server.messages).toHaveLength(1);
    const raw = server.messages[0]!;
    expect(raw).toMatch(/^From: PersonalLife <nao-responda@personallife\.com\.br>/m);
    expect(raw).toMatch(/^To: ana@example\.com/m);
    expect(raw).toMatch(/Content-Type: text\/plain/);
    expect(raw).toMatch(/Content-Type: text\/html/);
  });

  it('turns an SMTP 4xx reply into a transient error (pg-boss retries the job)', async () => {
    server = await fakeSmtp('451 4.7.1 ana@example.com is busy, try later');
    const adapter = new SmtpMailAdapter({ url: server.url, from: 'a@personallife.com.br' });
    const error = await adapter
      .send({
        to: 'ana@example.com',
        template: 'password-reset',
        data: { url: RESET_URL, validForMinutes: 60 },
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TransientJobError);
    expect(classifyError(error)).toBe('transient');
    expect((error as Error).cause).toBeInstanceOf(MailDeliveryError);
    expect(((error as Error).cause as MailDeliveryError).originalCode).toBe('SMTP_451');
    // RC05: the server message (with the address) is not kept.
    expect(JSON.stringify({ message: (error as Error).message })).not.toContain('ana@example.com');
    expect(((error as Error).cause as Error).message).not.toContain('ana@example.com');
  });

  it('turns an SMTP 5xx reply into a permanent error (the job goes to the dead-letter queue)', async () => {
    server = await fakeSmtp('550 5.1.1 ana@example.com: unknown user');
    const adapter = new SmtpMailAdapter({ url: server.url, from: 'a@personallife.com.br' });
    const error = await adapter
      .send({
        to: 'ana@example.com',
        template: 'register-notice',
        data: { url: RESET_URL, validForMinutes: 60 },
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MailDeliveryError);
    expect(classifyError(error)).toBe('permanent');
    expect((error as MailDeliveryError).originalCode).toBe('SMTP_550');
    expect((error as Error).message).not.toContain('ana@example.com');
  });

  it('turns a refused connection into a transient error', async () => {
    server = await fakeSmtp();
    const url = server.url;
    await server.close();
    server = undefined;
    const adapter = new SmtpMailAdapter({ url, from: 'a@personallife.com.br', timeoutMs: 2000 });
    const error = await adapter
      .send({
        to: 'ana@example.com',
        template: 'register-confirm',
        data: { url: RESET_URL, validForMinutes: 60 },
      })
      .catch((caught: unknown) => caught);
    expect(classifyError(error)).toBe('transient');
  });
});

describe('classifySmtpError', () => {
  it('retries only the temporary replies and the lost connections', () => {
    expect(classifySmtpError({ code: 'EENVELOPE', responseCode: 421 })).toBeInstanceOf(
      TransientJobError,
    );
    expect(classifySmtpError({ code: 'ETIMEDOUT' })).toBeInstanceOf(TransientJobError);
    expect(classifySmtpError({ code: 'ECONNECTION' })).toBeInstanceOf(TransientJobError);
    expect(classifySmtpError({ code: 'EAUTH', responseCode: 535 })).toBeInstanceOf(
      MailDeliveryError,
    );
    expect(classifySmtpError({ code: 'EMESSAGE' })).toBeInstanceOf(MailDeliveryError);
    expect(classifySmtpError(new Error('unknown'))).toBeInstanceOf(MailDeliveryError);
  });
});
