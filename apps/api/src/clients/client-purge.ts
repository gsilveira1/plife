import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../tenancy/prisma.service';
import type { ClientExportSection } from './client-export';

/**
 * The modules that own personal or health data of a client. Each one has one purger.
 * `servicePlans` has no purger: a plan period holds a plan id, a price, a period, and dates, and no personal
 * data. The anonymization keeps those rows as the anonymous history of the tenant (section 16.1).
 * `notices` has a purger but no export section: a notice has no personal data, but it links a user to the
 * client, so the anonymization deletes it (notices plan, step 3).
 */
export type ClientPurgeSection = Exclude<ClientExportSection, 'servicePlans'> | 'notices';

/** Every section must have a purger. Without one, the anonymization stops and changes nothing. */
export const CLIENT_PURGE_SECTIONS: readonly ClientPurgeSection[] = [
  'anamneses',
  'assessments',
  'sheets',
  'sessions',
  'notices',
];

export interface ClientPurgeResult {
  /** Object storage keys to delete after the commit (posture photos). Keys are not personal data. */
  mediaKeys?: string[];
}

/**
 * Extension point of the LGPD anonymization (section 9, finding A1/S1). A module that owns data of a
 * client removes or overwrites the personal and health fields of that client. The purge runs in the
 * transaction of `ClientsService.anonymizeClient`, so all modules change together or nothing changes.
 * A purger must be idempotent: a second call on the same client changes nothing.
 * Register with `ClientPurgeRegistry.register(purger)` in `onModuleInit` (see `ClientDataModule`).
 */
export interface ClientDataPurger {
  readonly section: ClientPurgeSection;
  purge(tx: TenantTx, tenantId: string, clientId: string): Promise<ClientPurgeResult>;
}

@Injectable()
export class ClientPurgeRegistry {
  private readonly purgers: ClientDataPurger[] = [];

  register(purger: ClientDataPurger): void {
    this.purgers.push(purger);
  }

  all(): readonly ClientDataPurger[] {
    return this.purgers;
  }

  /** The sections that have no purger. The anonymization refuses to run while this list is not empty. */
  missingSections(): ClientPurgeSection[] {
    const registered = new Set(this.purgers.map((purger) => purger.section));
    return CLIENT_PURGE_SECTIONS.filter((section) => !registered.has(section));
  }
}
