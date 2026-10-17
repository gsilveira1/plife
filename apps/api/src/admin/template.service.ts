import { Injectable } from '@nestjs/common';
import type { AnamnesisTemplate, SavePlatformTemplateRequest } from '@personallife/contracts';
import { NotFoundError } from '../common/errors/domain-error';
import { getLogger } from '../telemetry/logger';
import { toTemplate } from './mappers';
import { PlatformPrisma } from './platform-prisma';

const DEFAULT_NAME = 'Anamnese padrão PersonalLife';

/** The platform anamnesis template (`tenantId = null`, section 8.4): versions only grow. */
@Injectable()
export class TemplateService {
  private readonly logger = getLogger('admin');

  constructor(private readonly platform: PlatformPrisma) {}

  async latest(): Promise<AnamnesisTemplate> {
    const row = await this.platform.db.anamnesisTemplate.findFirst({
      where: { tenantId: null },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
    });
    if (!row) throw new NotFoundError('Platform template not found: run the platform seed');
    return toTemplate(row);
  }

  /** Saves `version + 1` of the platform template. Old versions stay for the anamneses that use them. */
  async saveNewVersion(input: SavePlatformTemplateRequest): Promise<AnamnesisTemplate> {
    const row = await this.platform.db.$transaction(async (tx) => {
      const current = await tx.anamnesisTemplate.findFirst({
        where: { tenantId: null },
        orderBy: { version: 'desc' },
        select: { name: true, version: true },
      });
      const name = input.name ?? current?.name ?? DEFAULT_NAME;
      const last = await tx.anamnesisTemplate.findFirst({
        where: { tenantId: null, name },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = Math.max(current?.version ?? 0, last?.version ?? 0) + 1;
      return tx.anamnesisTemplate.create({
        data: { tenantId: null, name, version, schema: input.schema },
      });
    });
    this.logger.info({ version: row.version }, 'platform anamnesis template saved');
    return toTemplate(row);
  }
}
