import { Injectable } from '@nestjs/common';
import type { ClientExportContext, ClientExportContributor } from '../clients/client-export';
import { toClientServicePlanDto } from './service-plans.mapper';
import { ServicePlansRepository } from './service-plans.repository';

/**
 * LGPD data of the service plans module (section 9 and section 16.1). The export gives every plan period
 * of the client, oldest first, in the `ClientServicePlan` shape. There is no purger: a period holds a plan
 * id, copies of the price and the period, and dates, and no personal data. The anonymization keeps the rows
 * (see `ClientPurgeSection`).
 */
@Injectable()
export class ServicePlansClientData implements ClientExportContributor {
  readonly section = 'servicePlans' as const;

  constructor(private readonly repository: ServicePlansRepository) {}

  async collect(context: ClientExportContext): Promise<unknown[]> {
    const rows = await this.repository.periodsOf(context.db, context.clientId, 'oldest');
    return rows.map(toClientServicePlanDto);
  }
}
