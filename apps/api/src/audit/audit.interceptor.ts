import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { metrics } from '@opentelemetry/api';
import type { Observable } from 'rxjs';
import { from, switchMap } from 'rxjs';
import { actorOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { getLogger } from '../telemetry/logger';
import { AuditService } from './audit.service';
import { AUDITED_KEY } from './audited.decorator';

export const auditWriteFailureCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.audit.write_failures', {
    description: 'Audit rows of @Audited routes that the interceptor could not write',
  });

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = getLogger('audit');

  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const action = this.reflector.getAllAndOverride<string | undefined>(AUDITED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!action) return next.handle();
    const request = context.switchToHttp().getRequest<RequestWithPrincipal>();
    return next.handle().pipe(
      switchMap((body) =>
        from(
          (async () => {
            const { actorType, actorId } = actorOf(request.principal);
            const targetId =
              typeof request.params?.['id'] === 'string' ? request.params['id'] : null;
            try {
              await this.audit.record({
                tenantId: request.principal?.tenantId ?? null,
                actorType,
                actorId,
                action,
                targetId,
                traceId: request.id,
              });
            } catch (error) {
              // The business action already succeeded. Log the failure, count it (review finding A11),
              // and return the response.
              auditWriteFailureCounter.add(1, { action });
              this.logger.error({ err: error, action }, 'audit row could not be written');
            }
            return body;
          })(),
        ),
      ),
    );
  }
}
