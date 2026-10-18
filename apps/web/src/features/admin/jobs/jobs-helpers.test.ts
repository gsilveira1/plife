import { describe, expect, it } from 'vitest';
import { HttpError, NetworkError } from '../../../services/http.ts';
import { actionErrorMessage, actionErrors } from './JobActionDialog.tsx';
import { ACTION_STATES, formatPayload } from './JobDetailModal.tsx';
import { EMPTY_DRAFT, validateJobFilters } from './JobList.tsx';
import { STATE_CLASS } from './JobStateBadge.tsx';

const problem = (status: number, code: string) =>
  new HttpError({ type: 'about:blank', title: 't', status, code });

describe('validateJobFilters', () => {
  it('gives the filters of a valid draft and drops the empty values', () => {
    const result = validateJobFilters({
      ...EMPTY_DRAFT,
      queue: 'auth.mail',
      state: 'failed',
      tenantId: ' 0b0e6c8e-1f7d-4c1e-9d6a-2f0f6a1c9b11 ',
    });
    expect(result).toEqual({
      ok: true,
      filters: {
        queue: 'auth.mail',
        state: 'failed',
        tenantId: '0b0e6c8e-1f7d-4c1e-9d6a-2f0f6a1c9b11',
        from: undefined,
        to: undefined,
      },
    });
  });

  it('converts the local dates to ISO and refuses a tenant id that is not valid', () => {
    const ok = validateJobFilters({ ...EMPTY_DRAFT, from: '2026-10-18T10:00' });
    expect(ok.ok && ok.filters.from).toBe(new Date('2026-10-18T10:00').toISOString());
    const bad = validateJobFilters({ ...EMPTY_DRAFT, tenantId: 'x' });
    expect(bad).toEqual({ ok: false, errors: { tenantId: 'Informe um id de tenant válido.' } });
  });
});

describe('actionErrors', () => {
  const retry = { kind: 'retry', queue: 'q', id: 'i' } as const;
  const run = { kind: 'run', jobType: 'anamnesis.expire' } as const;

  it('needs a reason of at least 10 characters after the trim', () => {
    expect(actionErrors(retry, '   short   ', '')).toEqual({
      reason: 'Descreva o motivo com pelo menos 10 caracteres.',
    });
    expect(actionErrors(retry, 'a good reason', '')).toEqual({});
  });

  it('checks the window of a run only', () => {
    expect(actionErrors(run, 'a good reason', 'bad window')).toHaveProperty('window');
    expect(actionErrors(run, 'a good reason', 'manual_1.x-2')).toEqual({});
    expect(actionErrors(run, 'a good reason', '')).toEqual({});
    expect(actionErrors(retry, 'a good reason', 'bad window')).toEqual({});
  });
});

describe('actionErrorMessage', () => {
  it('gives the texts of the panel for its codes', () => {
    expect(actionErrorMessage(problem(409, 'JOB_STATE_CONFLICT'))).toBe(
      'O estado da tarefa mudou. Atualize a lista e tente de novo.',
    );
    expect(actionErrorMessage(problem(503, 'JOBS_DISABLED'))).toBe(
      'As tarefas estão desligadas neste ambiente.',
    );
    expect(actionErrorMessage(problem(404, 'NOT_FOUND'))).toBe(
      'A tarefa ou a fila não existe mais.',
    );
    expect(actionErrorMessage(new NetworkError('offline'))).toBe(
      'Sem conexão com o servidor. Verifique sua internet.',
    );
    expect(actionErrorMessage(new Error('x'))).toBe(
      'Algo deu errado. Tente novamente em instantes.',
    );
  });
});

describe('formatPayload and the state rules', () => {
  it('formats an object as indented JSON and keeps a cut text as is', () => {
    expect(formatPayload({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(formatPayload('{"a": "cut')).toBe('{"a": "cut');
    expect(formatPayload(null)).toBeNull();
  });

  it('has the same action states as the API and a token class for each state', () => {
    expect(ACTION_STATES).toEqual({ retry: ['failed'], cancel: ['created', 'retry'] });
    for (const value of Object.values(STATE_CLASS)) expect(value).not.toMatch(/#|rgb|hsl\(/);
  });
});
