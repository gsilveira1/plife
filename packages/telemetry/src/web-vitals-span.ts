import type { Tracer } from '@opentelemetry/api';
import type { Metric } from 'web-vitals';

/**
 * Write one Web Vital as a zero-duration span named `web_vital.<NAME>`.
 * The collector turns these spans into metrics by surface (section 10).
 * A span keeps the trace exporter as the only transport in the browser.
 */
export function recordWebVital(tracer: Tracer, metric: Metric, context: { surface: string }): void {
  const now = Date.now();
  const span = tracer.startSpan(`web_vital.${metric.name}`, {
    startTime: now,
    attributes: {
      'web_vital.name': metric.name,
      'web_vital.value': metric.value,
      'web_vital.rating': metric.rating,
      'web_vital.delta': metric.delta,
      'web_vital.id': metric.id,
      'web_vital.navigation_type': metric.navigationType,
      'app.surface': context.surface,
    },
  });
  span.end(now);
}
