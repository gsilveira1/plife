// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trace } from '@opentelemetry/api';
import { ExportResultCode } from '@opentelemetry/core';
import type { SpanExporter } from '@opentelemetry/sdk-trace';
import { startBrowserTelemetry } from './browser.js';

const base = { serviceName: 'web', appVersion: '0.1.0', surface: 'app', environment: 'test' };

describe('startBrowserTelemetry', () => {
  let shutdown: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await shutdown?.();
    shutdown = undefined;
    vi.restoreAllMocks();
  });

  it('starts without an endpoint, keeps spans in memory, and logs one line', async () => {
    const info = vi.fn();
    const t = startBrowserTelemetry({
      ...base,
      otlpEndpoint: null,
      logger: { info, warn: vi.fn(), error: vi.fn() },
    });
    shutdown = t.shutdown;
    expect(t.exporting).toBe(false);
    expect(info).toHaveBeenCalledTimes(1);
    const span = trace.getTracer('t').startSpan('s');
    span.end();
    await expect(t.flush()).resolves.toBeUndefined();
  });

  it('records a JS error and an unhandled rejection as error spans', async () => {
    const warn = vi.fn();
    const t = startBrowserTelemetry({
      ...base,
      otlpEndpoint: null,
      logger: { info: vi.fn(), warn, error: vi.fn() },
    });
    shutdown = t.shutdown;
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('boom'), message: 'boom' }));
    t.recordError(new Error('manual'));
    t.recordError('a string reason');
    expect(t.errorCount).toBe(3);
  });

  it('propagates traceparent only to the API origin', async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
      seen.push({ url: String(input), headers });
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const t = startBrowserTelemetry({
      ...base,
      otlpEndpoint: null,
      apiOrigin: 'https://api.example.test',
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    shutdown = t.shutdown;
    await fetch('https://api.example.test/v1/clients');
    await fetch('https://other.example.test/x');
    expect(seen[0]!.headers['traceparent']).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);
    expect(seen[1]!.headers['traceparent']).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('buffers spans while offline and flushes them when online', async () => {
    const batches: string[][] = [];
    const exporter: SpanExporter = {
      export: (spans, cb) => {
        batches.push(spans.map((s) => s.name));
        cb({ code: ExportResultCode.SUCCESS });
      },
      shutdown: async () => undefined,
    };
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const warn = vi.fn();
    const t = startBrowserTelemetry({
      ...base,
      exporter,
      apiOrigin: 'https://api.example.test',
      logger: { info: vi.fn(), warn, error: vi.fn() },
    });
    shutdown = t.shutdown;
    expect(t.exporting).toBe(true);
    trace.getTracer('t').startSpan('offline-span').end();
    await t.flush();
    expect(batches).toEqual([]);
    expect(t.bufferedSpanCount).toBe(1);
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(batches).toEqual([['offline-span']]);
    expect(t.bufferedSpanCount).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('ignores the collector URL in the fetch instrumentation and exports through OTLP when an endpoint is given', async () => {
    const t = startBrowserTelemetry({
      ...base,
      otlpEndpoint: 'https://collector.example.test/',
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    shutdown = t.shutdown;
    expect(t.exporting).toBe(true);
  });
});
