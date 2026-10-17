import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { from, switchMap } from 'rxjs';
import { AuditService } from '../audit/audit.service';
import type { RequestWithPrincipal } from '../authz/principal';

/**
 * RN05: every request made with an access-with-reason token writes `admin.tenant.request` with the
 * method and the route path (no query string, no body, no personal data) before the handler runs,
 * so that denied and failed requests are recorded too.
 */
@Injectable()
export class ImpersonationAuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const principal = request.principal;
    if (principal?.kind !== 'user' || !principal.impersonation || !principal.tenantId) {
      return next.handle();
    }
    const record = this.audit.record({
      tenantId: principal.tenantId,
      actorType: 'USER',
      actorId: principal.userId,
      action: 'admin.tenant.request',
      targetId: principal.tenantId,
      reason: `${request.method} ${request.path}`,
      traceId: request.id,
    });
    return from(record).pipe(switchMap(() => next.handle()));
  }
}
