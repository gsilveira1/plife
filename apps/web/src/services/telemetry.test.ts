import { describe, expect, it, vi } from 'vitest';
import { createTelemetry, scrubAttributes, scrubPath } from './telemetry.ts';

describe('scrubAttributes()', () => {
  it('keeps only allow-listed keys', () => {
    expect(scrubAttributes({ surface: 'client', name: 'Ana', 'http.status': 200 })).toEqual({
      surface: 'client',
      'http.status': 200,
    });
  });

  it('redacts values that look like e-mails or tokens', () => {
    const token = 'a'.repeat(43);
    expect(scrubAttributes({ route: 'ana@example.com', 'http.path': token })).toEqual({
      route: '[redacted]',
      'http.path': '[redacted]',
    });
  });
});

describe('scrubPath()', () => {
  it('hides the magic link token and reset tokens', () => {
    expect(scrubPath('/l/abcDEF123_-xyz')).toBe('/l/[token]');
    expect(scrubPath('/reset-password?token=abc')).toBe('/reset-password?[redacted]');
    expect(scrubPath('/confirm-registration?token=abc')).toBe('/confirm-registration?[redacted]');
    // P2-S2: the token of the fragment, also after the trailing slash of the static page.
    expect(scrubPath('/reset-password#token=abc')).toBe('/reset-password?[redacted]');
    expect(scrubPath('/confirm-registration/#token=abc')).toBe('/confirm-registration/?[redacted]');
    expect(scrubPath('/confirm-registration/?token=a#token=b')).toBe(
      '/confirm-registration/?[redacted]',
    );
    expect(scrubPath('/confirm-registration/')).toBe('/confirm-registration/');
    expect(scrubPath('/app/clients')).toBe('/app/clients');
  });
});

describe('createTelemetry()', () => {
  it('buffers events and exports OTLP logs to the collector', async () => {
    const transport = vi.fn(async () => undefined);
    const tel = createTelemetry({
      surface: 'trainer',
      version: '1.0',
      otlpUrl: 'https://otlp',
      transport,
      now: () => 1000,
    });
    tel.trackEvent('boot', { route: '/app' });
    expect(tel.buffer).toHaveLength(1);
    await tel.flush();
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, body] = transport.mock.calls[0] as unknown as [string, string];
    expect(url).toBe('https://otlp/v1/logs');
    const parsed = JSON.parse(body);
    expect(parsed.resourceLogs[0].scopeLogs[0].logRecords[0].body.stringValue).toBe('boot');
    expect(tel.buffer).toHaveLength(0);
  });

  it('does not export without an OTLP URL', async () => {
    const transport = vi.fn(async () => undefined);
    const tel = createTelemetry({ surface: 'trainer', version: '1.0', otlpUrl: '', transport });
    tel.trackEvent('boot');
    await tel.flush();
    expect(transport).not.toHaveBeenCalled();
    expect(tel.buffer).toHaveLength(1);
  });

  it('trackError returns a reference, logs to the console, and records the error code', async () => {
    const transport = vi.fn(async () => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tel = createTelemetry({
      surface: 'client',
      version: '1.0',
      otlpUrl: 'https://otlp',
      transport,
    });
    const ref = tel.trackError(Object.assign(new Error('boom'), { code: 'PIN_LOCKED' }));
    expect(ref).toMatch(/^[0-9a-f]{8}$/);
    expect(error).toHaveBeenCalled();
    await tel.flush();
    const body = JSON.parse((transport.mock.calls[0] as unknown as [string, string])[1]);
    const attrs = body.resourceLogs[0].scopeLogs[0].logRecords[0].attributes as Array<{
      key: string;
      value: { stringValue?: string };
    }>;
    expect(attrs.find((a) => a.key === 'error.code')?.value.stringValue).toBe('PIN_LOCKED');
    error.mockRestore();
  });

  it('logs an export failure instead of hiding it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tel = createTelemetry({
      surface: 'client',
      version: '1.0',
      otlpUrl: 'https://otlp',
      transport: async () => {
        throw new Error('503');
      },
    });
    tel.trackEvent('x');
    await tel.flush();
    expect(error).toHaveBeenCalledWith('[telemetry] export failed', expect.any(Error));
    error.mockRestore();
  });

  it('builds a valid W3C traceparent', () => {
    const tel = createTelemetry({ surface: 'public', version: '1.0', otlpUrl: '' });
    expect(tel.traceparent()).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  });
});
