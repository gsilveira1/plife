import { describe, expect, it } from 'vitest';
import { ConfirmPasswordForm, LoginForm, RegisterForm, validate } from './validation.ts';

describe('auth validation', () => {
  it('accepts a valid login and lowercases the e-mail', () => {
    const r = validate(LoginForm, { email: 'Ana@Example.com', password: 'x' });
    expect(r).toEqual({ ok: true, data: { email: 'ana@example.com', password: 'x' } });
  });

  it('reports pt-BR field errors', () => {
    const r = validate(LoginForm, { email: 'nope', password: '' });
    expect(r).toEqual({
      ok: false,
      errors: {
        email: 'Informe um e-mail válido.',
        password: 'A senha deve ter pelo menos 10 caracteres.',
      },
    });
  });

  it('validates the sign-up of the contracts (wave C: no password)', () => {
    const r = validate(RegisterForm, {
      name: 'A',
      email: 'a@b.co',
      acceptedTermsVersion: '',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).not.toHaveProperty('password');
      expect(r.errors.name).toBe('Informe seu nome (mínimo 2 letras).');
      expect(r.errors.acceptedTermsVersion).toBe('Você precisa aceitar os termos para continuar.');
    }
  });

  it('applies the password policy of the contracts on the confirmation page', () => {
    const token = 'a'.repeat(43);
    const short = validate(ConfirmPasswordForm, { token, password: 'short' });
    expect(short).toEqual({
      ok: false,
      errors: { password: 'A senha deve ter pelo menos 10 caracteres.' },
    });
    const long = validate(ConfirmPasswordForm, { token, password: 'x'.repeat(129) });
    expect(long).toEqual({
      ok: false,
      errors: { password: 'A senha deve ter no máximo 128 caracteres.' },
    });
    expect(validate(ConfirmPasswordForm, { token, password: 'x'.repeat(10) }).ok).toBe(true);
  });
});
