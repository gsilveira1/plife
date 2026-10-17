import { describe, expect, it } from 'vitest';
import { LoginForm, RegisterForm, validate } from './validation.ts';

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

  it('applies the password policy of the contracts on registration', () => {
    const r = validate(RegisterForm, {
      name: 'A',
      email: 'a@b.co',
      password: 'short',
      acceptedTermsVersion: '',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.password).toBe('A senha deve ter pelo menos 10 caracteres.');
      expect(r.errors.name).toBe('Informe seu nome (mínimo 2 letras).');
      expect(r.errors.acceptedTermsVersion).toBe('Você precisa aceitar os termos para continuar.');
    }
  });
});
