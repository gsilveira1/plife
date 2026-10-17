import { Injectable } from '@nestjs/common';
import type {
  AnamnesisTemplate as AnamnesisTemplateDto,
  AnamnesisTemplateList,
  SaveTemplateRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError, NotFoundError, ValidationError } from '../common/errors/domain-error';
import type { AnamnesisTemplate, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { toTemplateDto } from './mapper';
import { validateTemplateSchema } from './rules';

/** Versioned anamnesis templates (section 8.4): the platform template plus the templates of the tenant. */
@Injectable()
export class AnamnesisTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The latest version of each name: platform names and tenant names are listed apart. */
  async list(user: UserPrincipal): Promise<AnamnesisTemplateList> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const rows = await db.anamnesisTemplate.findMany({
      orderBy: [{ name: 'asc' }, { version: 'desc' }],
    });
    const latest = new Map<string, AnamnesisTemplate>();
    for (const row of rows) {
      const key = `${row.tenantId ?? 'platform'}:${row.name}`;
      if (!latest.has(key)) latest.set(key, row);
    }
    const items = [...latest.values()]
      .sort((a, b) => Number(a.tenantId === null) - Number(b.tenantId === null))
      .map(toTemplateDto);
    return { items };
  }

  async get(user: UserPrincipal, id: string): Promise<AnamnesisTemplateDto> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const row = await db.anamnesisTemplate.findUnique({ where: { id } });
    if (!row) throw new NotFoundError('Template not found');
    return toTemplateDto(row);
  }

  /**
   * Saves a tenant template. The new row gets `1 + the highest version of that name in the tenant`.
   * With `previousTemplateId`, the name of a tenant template is inherited; a platform template is copied
   * under the name of the body.
   */
  async save(user: UserPrincipal, input: SaveTemplateRequest): Promise<AnamnesisTemplateDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const issues = validateTemplateSchema(input.schema);
    if (issues.length > 0)
      throw new ValidationError(
        'Template schema is invalid',
        issues.map((i) => ({ path: `schema.${i.path}`, message: i.message })),
      );
    let name = input.name;
    if (input.previousTemplateId) {
      const previous = await db.anamnesisTemplate.findUnique({
        where: { id: input.previousTemplateId },
      });
      if (!previous) throw new NotFoundError('Previous template not found');
      if (previous.tenantId === tenantId) name = previous.name;
    }
    const row = await db.$transaction(async (tx) => {
      const last = await tx.anamnesisTemplate.findFirst({
        where: { tenantId, name },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const created = await tx.anamnesisTemplate.create({
        data: {
          tenantId,
          name,
          version: (last?.version ?? 0) + 1,
          schema: input.schema as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'anamnesis-template.save',
          targetId: created.id,
          reason: input.previousTemplateId ? `previous:${input.previousTemplateId}` : null,
        },
        tx,
      );
      return created;
    });
    return toTemplateDto(row);
  }

  /** Template of a new request: the given one, else the newest tenant template, else the platform template. */
  async resolveForRequest(
    db: TenantTx,
    tenantId: string,
    templateId: string | undefined,
  ): Promise<AnamnesisTemplate> {
    if (templateId) {
      const row = await db.anamnesisTemplate.findUnique({ where: { id: templateId } });
      if (!row) throw new NotFoundError('Template not found');
      return row;
    }
    const tenantRow = await db.anamnesisTemplate.findFirst({
      where: { tenantId },
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
    });
    if (tenantRow) return tenantRow;
    const platformRow = await db.anamnesisTemplate.findFirst({
      where: { tenantId: null },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
    });
    if (!platformRow) throw new NotFoundError('No anamnesis template is available');
    return platformRow;
  }

  private requireTenant(user: UserPrincipal): string {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    return user.tenantId;
  }
}
