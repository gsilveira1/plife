import type { CallHandler, ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditWriteFailureCounter, AuditInterceptor } from './audit.interceptor';
import type { AuditService } from './audit.service';

afterEach(() => vi.restoreAllMocks());

function context(): ExecutionContext {
  const request = {
    id: 'req-1',
    params: { id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02' },
    principal: { kind: 'user', userId: 'u1', tenantId: 't1' },
  };
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('AuditInterceptor (A11)', () => {
  it('returns the response and counts the failure when the audit row cannot be written', async () => {
    const counter = vi.spyOn(auditWriteFailureCounter, 'add');
    const reflector = { getAllAndOverride: () => 'client.read' } as unknown as Reflector;
    const audit = {
      record: vi.fn(async () => {
        throw new Error('database is down');
      }),
    } as unknown as AuditService;
    const interceptor = new AuditInterceptor(reflector, audit);
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await expect(lastValueFrom(interceptor.intercept(context(), next))).resolves.toEqual({
      ok: true,
    });
    expect(counter).toHaveBeenCalledWith(1, { action: 'client.read' });
  });
});
