import { afterEach, describe, expect, it, vi } from 'vitest';
import { metrics, trace } from '@opentelemetry/api';
import { startNodeTelemetry } from './node.js';

const base = { serviceName: 'api-test', serviceVersion: '0.1.0', environment: 'test' };

describe('startNodeTelemetry', () => {
  let shutdown: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await shutdown?.();
    shutdown = undefined;
    vi.unstubAllEnvs();
  });

  it('starts with a no-op exporter and logs one info line when no endpoint is configured', async () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', '');
    const info = vi.fn();
    const warn = vi.fn();
    const telemetry = startNodeTelemetry({ ...base, logger: { info, warn, error: vi.fn() } });
    shutdown = telemetry.shutdown;
    expect(telemetry.exporting).toBe(false);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]![0]).toMatchObject({ service: 'api-test' });
    expect(String(info.mock.calls[0]![1])).toMatch(/without an OTLP endpoint/i);
    expect(warn).not.toHaveBeenCalled();
    // The global tracer and meter providers are registered and usable.
    const span = trace.getTracer('t').startSpan('s');
    span.end();
    metrics.getMeter('m').createCounter('c').add(1);
    await expect(telemetry.shutdown()).resolves.toBeUndefined();
  });

  it('configures the OTLP exporters when an endpoint is given', async () => {
    const info = vi.fn();
    const telemetry = startNodeTelemetry({
      ...base,
      otlpEndpoint: 'http://127.0.0.1:1',
      logger: { info, warn: vi.fn(), error: vi.fn() },
    });
    shutdown = telemetry.shutdown;
    expect(telemetry.exporting).toBe(true);
    expect(String(info.mock.calls[0]![1])).toMatch(/OTLP/);
    expect(info.mock.calls[0]![0]).toMatchObject({ otlpEndpoint: 'http://127.0.0.1:1' });
  });

  it('reads the endpoint from OTEL_EXPORTER_OTLP_ENDPOINT', async () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://127.0.0.1:1/');
    const telemetry = startNodeTelemetry({
      ...base,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    shutdown = telemetry.shutdown;
    expect(telemetry.exporting).toBe(true);
    expect(telemetry.otlpEndpoint).toBe('http://127.0.0.1:1');
  });
});
