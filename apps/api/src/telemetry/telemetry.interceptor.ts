import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import type { Observable } from 'rxjs';
import type { RequestWithPrincipal } from '../authz/principal';

/**
 * Attaches `tenant.id`, `user.role`, and `link.type` to the active span (section 10).
 * It never attaches personal data (RC05).
 */
@Injectable()
export class TelemetryInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const span = trace.getActiveSpan();
    if (span) {
      const request = context.switchToHttp().getRequest<RequestWithPrincipal>();
      const principal = request.principal;
      if (principal?.kind === 'user') {
        if (principal.tenantId) span.setAttribute('tenant.id', principal.tenantId);
        span.setAttribute('user.role', principal.roleKeys.join(','));
        if (principal.impersonation) span.setAttribute('user.impersonation', true);
      } else if (principal?.kind === 'link') {
        span.setAttribute('tenant.id', principal.tenantId);
        span.setAttribute('link.type', principal.linkType);
      }
      span.setAttribute('http.route', `${request.method} ${request.route?.path ?? request.path}`);
    }
    return next.handle();
  }
}
