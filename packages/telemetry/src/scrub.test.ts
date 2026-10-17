import { describe, expect, it } from 'vitest';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import {
  FORBIDDEN_ATTRIBUTE_KEYS,
  isForbiddenAttributeKey,
  ScrubbingSpanProcessor,
  scrubAttributes,
} from './scrub.js';

describe('FORBIDDEN_ATTRIBUTE_KEYS', () => {
  it('lists the personal data keys of RC05 and section 10', () => {
    expect([...FORBIDDEN_ATTRIBUTE_KEYS]).toEqual([
      'name',
      'phone',
      'email',
      'pin',
      'token',
      'password',
      'answers',
      'authorization',
      'cookie',
    ]);
  });
});

describe('isForbiddenAttributeKey', () => {
  it('matches an exact key, case-insensitive', () => {
    expect(isForbiddenAttributeKey('name')).toBe(true);
    expect(isForbiddenAttributeKey('Email')).toBe(true);
    expect(isForbiddenAttributeKey('PIN')).toBe(true);
  });

  it('matches a segment of a dotted, snake, kebab, or camel key', () => {
    expect(isForbiddenAttributeKey('client.name')).toBe(true);
    expect(isForbiddenAttributeKey('client_phone')).toBe(true);
    expect(isForbiddenAttributeKey('access-token')).toBe(true);
    expect(isForbiddenAttributeKey('accessToken')).toBe(true);
    expect(isForbiddenAttributeKey('http.request.header.authorization')).toBe(true);
    expect(isForbiddenAttributeKey('http.request.header.cookie')).toBe(true);
    expect(isForbiddenAttributeKey('anamnesis.answers')).toBe(true);
    expect(isForbiddenAttributeKey('userEmailAddress')).toBe(true);
  });

  it('keeps the standard semantic keys that contain the word name', () => {
    expect(isForbiddenAttributeKey('service.name')).toBe(false);
    expect(isForbiddenAttributeKey('db.name')).toBe(false);
    expect(isForbiddenAttributeKey('db.namespace')).toBe(false);
    expect(isForbiddenAttributeKey('host.name')).toBe(false);
    expect(isForbiddenAttributeKey('net.peer.name')).toBe(false);
    expect(isForbiddenAttributeKey('code.function.name')).toBe(false);
  });

  it('keeps unrelated keys', () => {
    expect(isForbiddenAttributeKey('http.route')).toBe(false);
    expect(isForbiddenAttributeKey('tenant.id')).toBe(false);
    expect(isForbiddenAttributeKey('tokens.count')).toBe(false);
    expect(isForbiddenAttributeKey('pinned')).toBe(false);
    expect(isForbiddenAttributeKey('')).toBe(false);
  });
});

describe('scrubAttributes', () => {
  it('removes the forbidden keys and keeps the others', () => {
    const scrubbed = scrubAttributes({
      'tenant.id': 't1',
      'client.name': 'Ana',
      phone: '+55 11 9',
      'http.route': '/v1/clients',
      pin: '123456',
      'link.type': 'CLIENT',
    });
    expect(scrubbed).toEqual({
      'tenant.id': 't1',
      'http.route': '/v1/clients',
      'link.type': 'CLIENT',
    });
  });

  it('returns a new object and does not change the input', () => {
    const input = { email: 'a@b.c', ok: 1 };
    const out = scrubAttributes(input);
    expect(out).not.toBe(input);
    expect(input).toEqual({ email: 'a@b.c', ok: 1 });
  });

  it('accepts undefined', () => {
    expect(scrubAttributes(undefined)).toEqual({});
  });
});

describe('ScrubbingSpanProcessor', () => {
  function provider() {
    const exporter = new InMemorySpanExporter();
    const tracerProvider = new TracerProvider({
      spanProcessors: [new ScrubbingSpanProcessor(), new SimpleSpanProcessor({ exporter })],
    });
    return { exporter, tracer: tracerProvider.getTracer('test'), tracerProvider };
  }

  it('removes forbidden attributes given at the start of the span', () => {
    const { exporter, tracer } = provider();
    tracer.startSpan('s', { attributes: { 'client.name': 'Ana', 'tenant.id': 't1' } }).end();
    expect(exporter.getFinishedSpans()[0]!.attributes).toEqual({ 'tenant.id': 't1' });
  });

  it('removes forbidden attributes set with setAttribute and setAttributes', () => {
    const { exporter, tracer } = provider();
    const span = tracer.startSpan('s');
    span.setAttribute('email', 'a@b.c');
    span.setAttribute('http.status_code', 200);
    span.setAttributes({ token: 'x', 'user.role': 'TRAINER' });
    span.end();
    expect(exporter.getFinishedSpans()[0]!.attributes).toEqual({
      'http.status_code': 200,
      'user.role': 'TRAINER',
    });
  });

  it('removes forbidden attributes from span events', () => {
    const { exporter, tracer } = provider();
    const span = tracer.startSpan('s');
    span.addEvent('pin.failure', { pin: '000000', 'client.id': 'c1' });
    span.end();
    const event = exporter.getFinishedSpans()[0]!.events[0]!;
    expect(event.name).toBe('pin.failure');
    expect(event.attributes).toEqual({ 'client.id': 'c1' });
  });

  it('counts the removed attributes', () => {
    const processor = new ScrubbingSpanProcessor();
    const exporter = new InMemorySpanExporter();
    const tracerProvider = new TracerProvider({
      spanProcessors: [processor, new SimpleSpanProcessor({ exporter })],
    });
    const span = tracerProvider.getTracer('t').startSpan('s', { attributes: { name: 'x' } });
    span.setAttribute('phone', '1');
    span.end();
    expect(processor.removedCount).toBe(2);
  });

  it('removes a forbidden attribute that reached the span by another path', async () => {
    const processor = new ScrubbingSpanProcessor();
    const exporter = new InMemorySpanExporter();
    const tracerProvider = new TracerProvider({
      spanProcessors: [processor, new SimpleSpanProcessor({ exporter })],
    });
    const span = tracerProvider.getTracer('t').startSpan('s');
    // Simulate an instrumentation that writes to the attributes object directly.
    (span as unknown as { attributes: Record<string, string> }).attributes['password'] = 'secret';
    span.end();
    expect(exporter.getFinishedSpans()[0]!.attributes).toEqual({});
    await expect(processor.forceFlush()).resolves.toBeUndefined();
    await expect(processor.shutdown()).resolves.toBeUndefined();
  });
});
