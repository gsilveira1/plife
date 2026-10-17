import { Injectable } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import type { AuditActorType } from '@personallife/contracts';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';

export interface AuditEntryInput {
  tenantId: string | null;
  actorType: AuditActorType;
  actorId: string;
  action: string;
  targetId?: string | null;
  reason?: string | null;
  traceId?: string | null;
}

/** Audit log (section 7.1). Writes in the caller transaction when one is given. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntryInput, tx?: TenantTx): Promise<{ id: string }> {
    const data = {
      tenantId: entry.tenantId,
      actorType: entry.actorType,
      actorId: entry.actorId,
      action: entry.action,
      targetId: entry.targetId ?? null,
      reason: entry.reason ?? null,
      traceId: entry.traceId ?? trace.getActiveSpan()?.spanContext().traceId ?? null,
    };
    if (tx) return tx.auditLog.create({ data, select: { id: true } });
    const client = entry.tenantId ? this.prisma.forTenant(entry.tenantId) : this.prisma.base;
    return client.auditLog.create({ data, select: { id: true } });
  }
}
