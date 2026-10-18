import { Inject, Injectable, Optional } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type { TenantPrisma } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';

/**
 * Sections of `ClientExport` that other modules fill (anamnesis, assessments, sheets, training logs, and
 * the service plans of patch 2).
 */
export type ClientExportSection =
  'anamneses' | 'assessments' | 'sheets' | 'sessions' | 'servicePlans';

/** Every section must have a contributor. A section without one is reported as failed, not as empty. */
export const CLIENT_EXPORT_SECTIONS: readonly ClientExportSection[] = [
  'anamneses',
  'assessments',
  'sheets',
  'sessions',
  'servicePlans',
];

const failedSectionCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.client_export.failed_sections', {
    description: 'Sections of the LGPD export that failed or had no contributor',
  });

export interface ClientExportContext {
  tenantId: string;
  clientId: string;
  /** Tenant-scoped client. The contributor reads only the data of this client. */
  db: TenantPrisma;
}

/**
 * Extension point of the LGPD export (section 9). A module that owns data of a client implements this
 * interface and registers one contributor for its section. The clients module never imports those modules.
 *
 * Register without an edit of the clients module: inject `ClientExportRegistry` and call
 * `register(contributor)` in `onModuleInit`. `ClientDataModule` does this for the four feature modules.
 * The `CLIENT_EXPORT_CONTRIBUTORS` token works only for a provider in the scope of `ClientsModule`.
 */
export interface ClientExportContributor {
  readonly section: ClientExportSection;
  collect(context: ClientExportContext): Promise<unknown[]>;
}

export const CLIENT_EXPORT_CONTRIBUTORS = Symbol('CLIENT_EXPORT_CONTRIBUTORS');

export type ClientExportSections = Record<ClientExportSection, unknown[]>;

@Injectable()
export class ClientExportRegistry {
  private readonly logger = getLogger('clients.export');
  private readonly contributors: ClientExportContributor[] = [];

  constructor(
    @Optional()
    @Inject(CLIENT_EXPORT_CONTRIBUTORS)
    initial: ClientExportContributor[] | undefined,
  ) {
    for (const contributor of initial ?? []) this.register(contributor);
  }

  register(contributor: ClientExportContributor): void {
    this.contributors.push(contributor);
  }

  sections(): ClientExportSection[] {
    return this.contributors.map((c) => c.section);
  }

  /**
   * Collects every section. A failing contributor does not hide the export: its section stays empty,
   * the failure is logged with the section name, and the caller gets the `failedSections` list.
   * A section without a registered contributor is also in `failedSections` (A1): an empty section must
   * always mean "the client has no data", never "nobody collected the data".
   */
  async collect(
    context: ClientExportContext,
  ): Promise<{ sections: ClientExportSections; failedSections: ClientExportSection[] }> {
    const sections: ClientExportSections = {
      anamneses: [],
      assessments: [],
      sheets: [],
      sessions: [],
      servicePlans: [],
    };
    const failedSections: ClientExportSection[] = [];
    for (const contributor of this.contributors) {
      try {
        const rows = await contributor.collect(context);
        sections[contributor.section] = sections[contributor.section].concat(rows);
      } catch (error) {
        if (!failedSections.includes(contributor.section)) failedSections.push(contributor.section);
        failedSectionCounter.add(1, { section: contributor.section, reason: 'error' });
        this.logger.error(
          { err: error, section: contributor.section, tenantId: context.tenantId },
          'client export contributor failed',
        );
      }
    }
    const registered = new Set(this.sections());
    for (const section of CLIENT_EXPORT_SECTIONS) {
      if (registered.has(section)) continue;
      failedSections.push(section);
      failedSectionCounter.add(1, { section, reason: 'no-contributor' });
      this.logger.warn(
        { section, tenantId: context.tenantId },
        'client export section has no contributor',
      );
    }
    return { sections, failedSections };
  }
}
