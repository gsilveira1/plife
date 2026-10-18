import { ADMIN_JOB_PAYLOAD_MAX_BYTES } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import {
  DEPTH_LIMIT_VALUE,
  MAX_PAYLOAD_DEPTH,
  REDACTED_VALUE,
  cutUtf8,
  redactPayload,
  safePayload,
} from './admin-jobs-payload';

describe('redactPayload (RN48)', () => {
  it('keeps a payload with ids only and reports no redaction', () => {
    const data = { tenantId: '0b0e6c8e-1f7d-4c1e-9d6a-2f0f6a1c9b11', window: '20261018T10' };
    const result = redactPayload(data);
    expect(result).toEqual({ value: data, redacted: false, truncated: false });
  });

  it('replaces each key that matches the pattern, at all depths and in arrays', () => {
    const data = {
      token: 'abc',
      nested: { Password: 'x', deeper: { 'e-mail': 'a@b.c', ok: 1 } },
      list: [{ resetPin: '123456' }, { authorization: 'Bearer t' }, 'plain'],
      passwordHash: 'h',
      Cookie: 'c',
      clientSecret: 's',
      email: 'x@y.z',
      passwd: 'p',
    };
    const result = redactPayload(data);
    expect(result.redacted).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.value).toEqual({
      token: REDACTED_VALUE,
      nested: { Password: REDACTED_VALUE, deeper: { 'e-mail': REDACTED_VALUE, ok: 1 } },
      list: [{ resetPin: REDACTED_VALUE }, { authorization: REDACTED_VALUE }, 'plain'],
      passwordHash: REDACTED_VALUE,
      Cookie: REDACTED_VALUE,
      clientSecret: REDACTED_VALUE,
      email: REDACTED_VALUE,
      passwd: REDACTED_VALUE,
    });
  });

  it('replaces an object value of a matched key as a whole', () => {
    const result = redactPayload({ secret: { inner: 'value' } });
    expect(result.value).toEqual({ secret: REDACTED_VALUE });
  });

  it('does not change the input', () => {
    const data = { token: 'abc', nested: { pin: '1' } };
    redactPayload(data);
    expect(data).toEqual({ token: 'abc', nested: { pin: '1' } });
  });

  it('keeps scalar and null payloads', () => {
    expect(redactPayload(null).value).toBeNull();
    expect(redactPayload('text').value).toBe('text');
    expect(redactPayload(42).value).toBe(42);
  });

  it('stops at the depth limit and marks the payload as truncated', () => {
    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < MAX_PAYLOAD_DEPTH + 5; i += 1) deep = { child: deep };
    const result = redactPayload(deep);
    expect(result.truncated).toBe(true);
    expect(JSON.stringify(result.value)).toContain(DEPTH_LIMIT_VALUE);
  });
});

describe('cutUtf8', () => {
  it('keeps a short text', () => {
    expect(cutUtf8('abc', 10)).toBe('abc');
  });

  it('never splits a multi-byte character', () => {
    // "ç" and "ã" have 2 bytes each in UTF-8.
    const text = 'açãoçãoção';
    for (let max = 0; max <= Buffer.byteLength(text); max += 1) {
      const cut = cutUtf8(text, max);
      expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(max);
      expect(text.startsWith(cut)).toBe(true);
      expect(cut).not.toContain('�');
    }
  });
});

describe('safePayload (size limit)', () => {
  it('keeps a payload under the limit as an object', () => {
    const result = safePayload({ window: 'w' });
    expect(result).toEqual({ value: { window: 'w' }, redacted: false, truncated: false });
  });

  it('gives null for an absent payload', () => {
    expect(safePayload(undefined)).toEqual({ value: null, redacted: false, truncated: false });
    expect(safePayload(null)).toEqual({ value: null, redacted: false, truncated: false });
  });

  it('cuts a payload above the limit to the first bytes of its JSON text', () => {
    const data = { items: Array.from({ length: 2000 }, (_, i) => `item-${i}`) };
    const result = safePayload(data);
    expect(result.truncated).toBe(true);
    expect(typeof result.value).toBe('string');
    const text = result.value as string;
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(ADMIN_JOB_PAYLOAD_MAX_BYTES);
    expect(JSON.stringify(data).startsWith(text)).toBe(true);
  });

  it('redacts before the cut, so the cut text never contains a secret', () => {
    const data = { token: 'TOP-SECRET-VALUE', filler: 'x'.repeat(ADMIN_JOB_PAYLOAD_MAX_BYTES * 2) };
    const result = safePayload(data);
    expect(result.redacted).toBe(true);
    expect(result.truncated).toBe(true);
    expect(result.value as string).not.toContain('TOP-SECRET-VALUE');
    expect(result.value as string).toContain(REDACTED_VALUE);
  });

  it('accepts a payload of exactly the limit', () => {
    const base = JSON.stringify({ a: '' }).length;
    const data = { a: 'x'.repeat(100 - base) };
    expect(safePayload(data, 100)).toEqual({ value: data, redacted: false, truncated: false });
    expect(safePayload({ a: 'x'.repeat(101 - base) }, 100).truncated).toBe(true);
  });
});
