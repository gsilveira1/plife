import { Injectable } from '@nestjs/common';
import type { AuditPage, ListAuditQuery } from '@personallife/contracts';
import { decodeCursor, toPage } from './cursor';
import { toAuditEntry } from './mappers';
import { PlatformPrisma } from './platform-prisma';

/** Reads the audit log across tenants (`platform:audit:read`). */
@Injectable()
export class AuditQueryService {
  constructor(private readonly platform: PlatformPrisma) {}

  async list(query: ListAuditQuery): Promise<AuditPage> {
    const cursorId = decodeCursor(query.cursor);
    const rows = await this.platform.db.auditLog.findMany({
      where: {
        ...(query.tenantId ? { tenantId: query.tenantId } : {}),
        ...(query.action ? { action: { startsWith: query.action } } : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAuditEntry), nextCursor: page.nextCursor };
  }
}
