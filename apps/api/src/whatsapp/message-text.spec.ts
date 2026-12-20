import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { resolveWhatsappMessageText } from './message-text';

describe('resolveWhatsappMessageText', () => {
  const clientName = 'Maria Oliveira';

  it('uses the first name and the link in the default text', () => {
    const url = 'https://app.personallife.com.br/l/abc';
    const text = resolveWhatsappMessageText({ kind: 'MAGIC_LINK', clientName, url });
    expect(text).toContain('Olá, Maria!');
    expect(text).toContain(url);
  });

  it('uses the text of the trainer when it exists', () => {
    const input = { kind: 'WORKOUT_REMINDER', clientName, text: 'Oi' } as const;
    expect(resolveWhatsappMessageText(input)).toBe('Oi');
  });

  it('refuses CUSTOM without a text', () => {
    expect(() => resolveWhatsappMessageText({ kind: 'CUSTOM', clientName })).toThrow(
      ValidationError,
    );
  });
});
