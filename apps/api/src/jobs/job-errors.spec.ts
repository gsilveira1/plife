import { describe, expect, it } from 'vitest';
import {
  PartialJobFailureError,
  TransientJobError,
  classifyError,
  errorSummary,
} from './job-errors';

function withCode(code: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error('boom'), { code, ...extra });
}

describe('classifyError', () => {
  it.each(['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028', 'P2034'])(
    'retries the Prisma code %s',
    (code) => {
      expect(classifyError(withCode(code))).toBe('transient');
    },
  );

  it.each(['40001', '40P01', '57P01', '08006', '53300'])('retries the SQLSTATE %s', (code) => {
    expect(classifyError(withCode(code))).toBe('transient');
  });

  it('finds the code in the cause and in the driver adapter error', () => {
    const adapter = new Error('adapter', { cause: { originalCode: '40001' } });
    expect(classifyError(adapter)).toBe('transient');
    expect(
      classifyError(
        withCode('P2010', { meta: { driverAdapterError: { cause: { originalCode: '40P01' } } } }),
      ),
    ).toBe('transient');
  });

  it('retries the network errors of Node and a TransientJobError', () => {
    expect(classifyError(withCode('ECONNRESET'))).toBe('transient');
    expect(classifyError(new TransientJobError('later'))).toBe('transient');
  });

  it('does not retry the other errors', () => {
    expect(classifyError(new Error('bug'))).toBe('permanent');
    expect(classifyError(withCode('P2002'))).toBe('permanent'); // unique violation
    expect(classifyError(withCode('23503'))).toBe('permanent'); // foreign key violation
    expect(classifyError(new PartialJobFailureError(1, 3))).toBe('permanent');
    expect(classifyError('text')).toBe('permanent');
    expect(classifyError(null)).toBe('permanent');
  });
});

describe('errorSummary', () => {
  it('keeps the name and the codes, not the message', () => {
    const error = withCode('P2002', { cause: { code: '23505' } });
    error.message = 'Unique constraint failed on the value maria@example.com';
    const summary = errorSummary(error);
    expect(summary).toEqual({ errorName: 'Error', errorCodes: ['P2002', '23505'] });
    expect(JSON.stringify(summary)).not.toContain('maria');
  });
});
