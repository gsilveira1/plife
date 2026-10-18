import { afterEach, describe, expect, it, vi } from 'vitest';
import * as loggerModule from '../telemetry/logger';
import { LoggingMailAdapter } from './mail.port';
import { createMailPort } from './mail-transport';

const MESSAGE = {
  to: 'Ana@Example.com',
  template: 'register-confirm' as const,
  data: { url: 'https://pr-7.example.test/confirm-registration#token=abc', validForMinutes: 1440 },
};

function captureLogs(): { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> } {
  const info = vi.fn();
  const error = vi.fn();
  vi.spyOn(loggerModule, 'getLogger').mockReturnValue({
    info,
    error,
    warn: vi.fn(),
    debug: vi.fn(),
  } as unknown as ReturnType<typeof loggerModule.getLogger>);
  return { info, error };
}

afterEach(() => vi.restoreAllMocks());

describe('LoggingMailAdapter (RC05, P2-A2)', () => {
  it('writes the link only when logLinks is true, and never the address', async () => {
    const logs = captureLogs();
    await new LoggingMailAdapter(true).send(MESSAGE);
    await new LoggingMailAdapter(false).send(MESSAGE);
    const [withLink] = logs.info.mock.calls[0] as [Record<string, unknown>];
    const [withoutLink] = logs.info.mock.calls[1] as [Record<string, unknown>];
    expect(withLink['devOnly']).toEqual({ url: MESSAGE.data.url });
    expect(withoutLink['devOnly']).toBeUndefined();
    expect(JSON.stringify(logs.info.mock.calls)).not.toMatch(/ana@example\.com/i);
  });
});

describe('createMailPort', () => {
  const base = { MAIL_SMTP_URL: undefined, MAIL_FROM: 'PersonalLife <x@y.z>' };

  it('a preview (production mode, MAIL_LOG_LINKS) logs the links and reports no config error', async () => {
    const logs = captureLogs();
    const port = createMailPort({
      ...base,
      MAIL_TRANSPORT: 'log',
      isProduction: true,
      mailLogLinks: true,
    });
    await port.send(MESSAGE);
    expect(logs.error).not.toHaveBeenCalled();
    expect(JSON.stringify(logs.info.mock.calls)).toContain(MESSAGE.data.url);
  });

  it('production with the log transport and no MAIL_LOG_LINKS logs an error and no link', async () => {
    const logs = captureLogs();
    const port = createMailPort({
      ...base,
      MAIL_TRANSPORT: 'log',
      isProduction: true,
      mailLogLinks: false,
    });
    await port.send(MESSAGE);
    expect(logs.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logs.info.mock.calls)).not.toContain(MESSAGE.data.url);
  });
});
