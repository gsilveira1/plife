/**
 * Browser telemetry (local stand-in for `@personallife/telemetry`; the orchestrator swaps this one file).
 *
 * Intent: traces for fetch, Web Vitals, and errors, exported as OTLP/JSON logs to the collector.
 * Rule RC05: no personal data in attributes. The scrubber keeps only an allow-list of attribute keys.
 */

export type Surface = 'trainer' | 'admin' | 'client' | 'public';

export interface TelemetryConfig {
  surface: Surface;
  version: string;
  /** OTLP/HTTP base URL. Empty disables the export (events stay in the local buffer). */
  otlpUrl: string;
  /** Injected for tests. */
  transport?: (url: string, body: string) => Promise<void>;
  now?: () => number;
}

export type Attributes = Record<string, string | number | boolean | undefined>;

export interface TelemetryEvent {
  name: string;
  severity: 'INFO' | 'WARN' | 'ERROR';
  time: number;
  attributes: Attributes;
}

export interface Telemetry {
  trackEvent(name: string, attributes?: Attributes): void;
  trackError(error: unknown, attributes?: Attributes): string;
  trackWebVitals(): void;
  /** W3C `traceparent` header for one outgoing request. */
  traceparent(): string;
  flush(): Promise<void>;
  readonly buffer: readonly TelemetryEvent[];
}

const ALLOWED_KEYS = new Set([
  'surface',
  'version',
  'route',
  'http.method',
  'http.path',
  'http.status',
  'error.code',
  'error.name',
  'error.ref',
  'vital.name',
  'vital.value',
  'outbox.size',
  'outbox.entry',
  'link.type',
  'component',
  // PWA telemetry of the exercise media (section 15.7): counts and bytes only.
  'media.cache.total',
  'media.cache.hits',
  'media.cache.downloaded',
  'media.cache.failed',
  'media.cache.skipped',
  'media.cache.removed',
  'media.cache.bytes',
  'media.cache.quota',
  'media.cache.persisted',
  // A media file that did not load (R-A15): the kind (IMAGE, VIDEO, YOUTUBE) and the file role only.
  'media.kind',
  'media.role',
]);

/** Keeps only allow-listed keys and redacts values that look like tokens or e-mails. */
export function scrubAttributes(input: Attributes | undefined): Attributes {
  const out: Attributes = {};
  if (!input) return out;
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_KEYS.has(key) || value === undefined) continue;
    if (typeof value === 'string' && (value.includes('@') || /^[A-Za-z0-9_-]{32,}$/.test(value))) {
      out[key] = '[redacted]';
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Removes a token from a URL path so a path like `/l/<token>` is safe to log. Patch 2: also the token of
 * the sign-up confirmation link. Wave C (P2-S2): the e-mail links carry the token in the fragment
 * (`#token=`), and an old link has it in the query. Both parts go away for the two pages.
 */
export function scrubPath(path: string): string {
  return path
    .replace(/\/l\/[^/?#]+/, '/l/[token]')
    .replace(/\/(reset-password|confirm-registration)(\/?)[?#].*$/, '/$1$2?[redacted]');
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function defaultTransport(url: string, body: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const ok = navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
    if (ok) return Promise.resolve();
  }
  return fetch(url, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json' },
    keepalive: true,
  }).then((res) => {
    if (!res.ok) throw new Error(`OTLP export failed with status ${res.status}`);
  });
}

export function createTelemetry(config: TelemetryConfig): Telemetry {
  const now = config.now ?? (() => Date.now());
  const transport = config.transport ?? defaultTransport;
  const buffer: TelemetryEvent[] = [];
  const traceId = randomHex(16);
  let flushing: Promise<void> | null = null;

  const base: Attributes = { surface: config.surface, version: config.version };

  function push(event: TelemetryEvent): void {
    buffer.push(event);
    if (buffer.length >= 20) void flush();
  }

  async function flush(): Promise<void> {
    if (flushing) return flushing;
    if (buffer.length === 0 || !config.otlpUrl) return;
    const batch = buffer.splice(0, buffer.length);
    const body = JSON.stringify({
      resourceLogs: [
        {
          resource: { attributes: toOtlp({ 'service.name': 'personallife-web', ...base }) },
          scopeLogs: [
            {
              scope: { name: 'personallife-web' },
              logRecords: batch.map((e) => ({
                timeUnixNano: String(e.time * 1_000_000),
                severityText: e.severity,
                body: { stringValue: e.name },
                attributes: toOtlp(e.attributes),
                traceId,
              })),
            },
          ],
        },
      ],
    });
    flushing = transport(`${config.otlpUrl}/v1/logs`, body)
      .catch((error: unknown) => {
        // Telemetry must never break the app, but the failure must be visible.
        console.error('[telemetry] export failed', error);
      })
      .finally(() => {
        flushing = null;
      });
    return flushing;
  }

  return {
    buffer,
    trackEvent(name, attributes) {
      push({
        name,
        severity: 'INFO',
        time: now(),
        attributes: scrubAttributes({ ...base, ...attributes }),
      });
    },
    trackError(error, attributes) {
      const ref = randomHex(4);
      const err = error instanceof Error ? error : new Error(String(error));
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : undefined;
      push({
        name: 'error',
        severity: 'ERROR',
        time: now(),
        attributes: scrubAttributes({
          ...base,
          ...attributes,
          'error.name': err.name,
          'error.code': code,
          'error.ref': ref,
        }),
      });
      console.error(`[telemetry] error ref=${ref}`, err);
      void flush();
      return ref;
    },
    trackWebVitals() {
      if (typeof PerformanceObserver === 'undefined') return;
      const observe = (type: string, handler: (entries: PerformanceEntryList) => void) => {
        try {
          const po = new PerformanceObserver((list) => handler(list.getEntries()));
          po.observe({ type, buffered: true });
        } catch (error) {
          // An unsupported entry type is not a failure of the app; record it once.
          console.warn(`[telemetry] PerformanceObserver type "${type}" unavailable`, error);
        }
      };
      observe('largest-contentful-paint', (entries) => {
        const last = entries[entries.length - 1];
        if (last)
          this.trackEvent('web-vital', {
            'vital.name': 'LCP',
            'vital.value': Math.round(last.startTime),
          });
      });
      observe('layout-shift', (entries) => {
        let cls = 0;
        for (const entry of entries) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) cls += shift.value;
        }
        if (cls > 0)
          this.trackEvent('web-vital', {
            'vital.name': 'CLS',
            'vital.value': Number(cls.toFixed(4)),
          });
      });
    },
    traceparent() {
      return `00-${traceId}-${randomHex(8)}-01`;
    },
    flush,
  };
}

function toOtlp(attributes: Attributes): Array<{ key: string; value: Record<string, unknown> }> {
  return Object.entries(attributes)
    .filter(([, v]) => v !== undefined)
    .map(([key, value]) => ({
      key,
      value:
        typeof value === 'number'
          ? Number.isInteger(value)
            ? { intValue: String(value) }
            : { doubleValue: value }
          : typeof value === 'boolean'
            ? { boolValue: value }
            : { stringValue: String(value) },
    }));
}

/** No-op telemetry for tests and for code paths that run before boot. */
export function noopTelemetry(): Telemetry {
  return createTelemetry({
    surface: 'public',
    version: 'test',
    otlpUrl: '',
    transport: async () => undefined,
  });
}
