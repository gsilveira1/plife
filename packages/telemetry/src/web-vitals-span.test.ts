import { describe, expect, it } from 'vitest';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import type { Metric } from 'web-vitals';
import { recordWebVital } from './web-vitals-span.js';

describe('recordWebVital', () => {
  it('writes one zero-duration span with the metric as attributes', () => {
    const exporter = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    });
    const metric = {
      name: 'LCP',
      value: 1234.5,
      rating: 'good',
      delta: 1234.5,
      id: 'v3-1',
      navigationType: 'navigate',
      entries: [],
      navigationId: 1,
    } as Metric;
    recordWebVital(provider.getTracer('web'), metric, { surface: 'link' });
    const [span] = exporter.getFinishedSpans();
    expect(span!.name).toBe('web_vital.LCP');
    expect(span!.attributes).toEqual({
      'web_vital.name': 'LCP',
      'web_vital.value': 1234.5,
      'web_vital.rating': 'good',
      'web_vital.delta': 1234.5,
      'web_vital.id': 'v3-1',
      'web_vital.navigation_type': 'navigate',
      'app.surface': 'link',
    });
    expect(span!.ended).toBe(true);
  });
});
