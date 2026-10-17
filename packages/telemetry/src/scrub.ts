import type { Attributes, AttributeValue, Context, TimeInput } from '@opentelemetry/api';
import type { ReadableSpan, Span, SpanProcessor } from '@opentelemetry/sdk-trace';

/**
 * Attribute keys that can carry personal data (RC05, section 10).
 * A key is forbidden when one of its segments equals one of these words.
 */
export const FORBIDDEN_ATTRIBUTE_KEYS = [
  'name',
  'phone',
  'email',
  'pin',
  'token',
  'password',
  'answers',
  'authorization',
  'cookie',
] as const;

/**
 * Standard semantic keys that contain the word `name` but hold no personal data.
 * The scrubber keeps them. The match is exact.
 */
export const ALLOWED_ATTRIBUTE_KEYS: ReadonlySet<string> = new Set([
  'service.name',
  'service.namespace',
  'db.name',
  'db.namespace',
  'db.system.name',
  'db.collection.name',
  'db.operation.name',
  'db.query.name',
  'host.name',
  'net.host.name',
  'net.peer.name',
  'server.address',
  'network.protocol.name',
  'code.function',
  'code.function.name',
  'process.runtime.name',
  'process.executable.name',
  'telemetry.sdk.name',
  'os.name',
  'thread.name',
  'exception.type',
]);

const FORBIDDEN: ReadonlySet<string> = new Set(FORBIDDEN_ATTRIBUTE_KEYS);

/** Split `http.request.header.cookie`, `access_token`, and `accessToken` into lower-case segments. */
function segments(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s._-]+/)
    .filter((s) => s.length > 0);
}

/** True when the attribute key must not leave the process. */
export function isForbiddenAttributeKey(key: string): boolean {
  if (ALLOWED_ATTRIBUTE_KEYS.has(key)) {
    return false;
  }
  return segments(key).some((segment) => FORBIDDEN.has(segment));
}

/** Return a copy of `attrs` without the forbidden keys. */
export function scrubAttributes(attrs: Attributes | undefined): Attributes {
  const out: Attributes = {};
  if (attrs === undefined) {
    return out;
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (!isForbiddenAttributeKey(key)) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Remove forbidden keys from the attribute object of a span, in place.
 * The SDK types `ReadableSpan.attributes` as read-only, but the exporter reads the same object.
 * This is the last line of defence before export.
 */
function stripInPlace(attrs: Attributes): number {
  let removed = 0;
  for (const key of Object.keys(attrs)) {
    if (isForbiddenAttributeKey(key)) {
      delete attrs[key];
      removed += 1;
    }
  }
  return removed;
}

/**
 * Span processor that drops forbidden attributes.
 * On start it wraps `setAttribute`, `setAttributes`, and `addEvent` of the span, so forbidden keys never land.
 * On end it strips the attribute object again, for keys that reached the span by another path.
 * Register it before the exporting processor.
 */
export class ScrubbingSpanProcessor implements SpanProcessor {
  /** Number of attributes removed since the processor started. Exposed for tests and metrics. */
  removedCount = 0;

  onStart(span: Span, _parentContext: Context): void {
    this.removedCount += stripInPlace(span.attributes);
    const setAttribute = span.setAttribute.bind(span);
    const setAttributes = span.setAttributes.bind(span);
    const addEvent = span.addEvent.bind(span);
    span.setAttribute = (key: string, value: AttributeValue): Span => {
      if (isForbiddenAttributeKey(key)) {
        this.removedCount += 1;
        return span;
      }
      return setAttribute(key, value);
    };
    span.setAttributes = (attrs: Attributes): Span => {
      const clean = scrubAttributes(attrs);
      this.removedCount += Object.keys(attrs).length - Object.keys(clean).length;
      return setAttributes(clean);
    };
    span.addEvent = (
      name: string,
      attrsOrStart?: Attributes | TimeInput,
      timeStamp?: TimeInput,
    ): Span => {
      if (
        attrsOrStart !== undefined &&
        typeof attrsOrStart === 'object' &&
        !Array.isArray(attrsOrStart) &&
        !(attrsOrStart instanceof Date)
      ) {
        const clean = scrubAttributes(attrsOrStart);
        this.removedCount += Object.keys(attrsOrStart).length - Object.keys(clean).length;
        return addEvent(name, clean, timeStamp);
      }
      return addEvent(name, attrsOrStart, timeStamp);
    };
  }

  onEnd(span: ReadableSpan): void {
    this.removedCount += stripInPlace(span.attributes);
    for (const event of span.events) {
      if (event.attributes !== undefined) {
        this.removedCount += stripInPlace(event.attributes);
      }
    }
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
