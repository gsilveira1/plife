import { describe, expect, it } from 'vitest';
import { Writable } from 'node:stream';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { TracerProvider } from '@opentelemetry/sdk-trace';
import { createLogger, REDACT_PATHS } from './logger.js';

function sink() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(JSON.parse(String(chunk)) as Record<string, unknown>);
      cb();
    },
  });
  return { lines, stream };
}

describe('createLogger', () => {
  it('writes JSON lines with the service and the level label', () => {
    const { lines, stream } = sink();
    const log = createLogger({ service: 'api', destination: stream, sync: true });
    log.info({ route: '/v1/clients' }, 'request');
    expect(lines[0]).toMatchObject({
      level: 'info',
      service: 'api',
      route: '/v1/clients',
      msg: 'request',
    });
    expect(lines[0]).toHaveProperty('time');
  });

  it('adds traceId and spanId from the active span', () => {
    const { lines, stream } = sink();
    const log = createLogger({ service: 'api', destination: stream, sync: true });
    const manager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(manager);
    const tracer = new TracerProvider().getTracer('t');
    const span = tracer.startSpan('op');
    context.with(trace.setSpan(context.active(), span), () => {
      log.info('inside');
    });
    span.end();
    log.info('outside');
    context.disable();
    manager.disable();
    const ctx = span.spanContext();
    expect(lines[0]).toMatchObject({ traceId: ctx.traceId, spanId: ctx.spanId });
    expect(lines[1]).not.toHaveProperty('traceId');
  });

  it('redacts the forbidden keys at every depth', () => {
    const { lines, stream } = sink();
    const log = createLogger({ service: 'api', destination: stream, sync: true });
    log.info(
      {
        email: 'a@b.c',
        client: { name: 'Ana', phone: '+55' },
        req: { headers: { authorization: 'Bearer x', cookie: 'rt=1', accept: 'json' } },
        body: { answers: { q1: true }, pin: '123456', token: 't', password: 'p' },
      },
      'payload',
    );
    expect(lines[0]).toMatchObject({
      email: '[REDACTED]',
      client: { name: '[REDACTED]', phone: '[REDACTED]' },
      req: { headers: { authorization: '[REDACTED]', cookie: '[REDACTED]', accept: 'json' } },
      body: {
        answers: '[REDACTED]',
        pin: '[REDACTED]',
        token: '[REDACTED]',
        password: '[REDACTED]',
      },
    });
  });

  it('exposes the redact paths', () => {
    expect(REDACT_PATHS).toContain('email');
    expect(REDACT_PATHS).toContain('*.email');
    expect(REDACT_PATHS).toContain('*.*.*.email');
  });

  it('honours the level option', () => {
    const { lines, stream } = sink();
    const log = createLogger({ service: 'api', destination: stream, sync: true, level: 'warn' });
    log.info('hidden');
    log.warn('shown');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 'warn' });
  });
});
