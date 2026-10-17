import { describe, expect, it, vi } from 'vitest';
import { formatDuration, t, tError } from './index.ts';

describe('t()', () => {
  it('returns the pt-BR text of a key', () => {
    expect(t('auth.loginTitle')).toBe('Entrar');
  });

  it('interpolates values', () => {
    expect(t('trainer.welcome', { name: 'Ana' })).toBe('Olá, Ana');
    expect(t('sync.pending', { count: 3 })).toBe('3 registro(s) aguardando envio');
  });

  it('keeps an unknown placeholder visible', () => {
    expect(t('trainer.welcome', {})).toBe('Olá, {name}');
  });

  it('returns the key and warns when the key is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // @ts-expect-error: the key does not exist; the function must not throw.
    expect(t('nope.missing')).toBe('nope.missing');
    expect(warn).toHaveBeenCalledWith('[i18n] missing key: nope.missing');
    warn.mockRestore();
  });
});

describe('tError()', () => {
  it('maps a known API code', () => {
    expect(tError('CREDENTIALS_INVALID')).toBe('E-mail ou senha incorretos.');
  });

  it('falls back to the generic message for unknown or missing codes', () => {
    expect(tError('SOMETHING_NEW')).toBe(t('common.unknownError'));
    expect(tError(undefined)).toBe(t('common.unknownError'));
  });
});

describe('formatDuration()', () => {
  it('formats seconds, minutes, and both', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(120)).toBe('2 min');
    expect(formatDuration(95)).toBe('1 min 35 s');
    expect(formatDuration(-3)).toBe('0 s');
  });
});
