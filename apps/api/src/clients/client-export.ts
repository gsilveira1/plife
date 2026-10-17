import { Inject, Injectable, Optional } from '@nestjs/common';
import type { TenantPrisma } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';

/** Sections of `ClientExport` that other modules fill (anamnesis, assessments, sheets, training logs). */
export type ClientExportSection = 'anamneses' | 'assessments' | 'sheets' | 'sessions';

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
 * Two ways to register, both without an edit of the clients module:
 * 1. Provide an array under the `CLIENT_EXPORT_CONTRIBUTORS` token in your module and import `ClientsModule`;
 *    the registry reads the token when it starts.
 * 2. Inject `ClientExportRegistry` and call `register(contributor)` in `onModuleInit`.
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
   */
  async collect(
    context: ClientExportContext,
  ): Promise<{ sections: ClientExportSections; failedSections: ClientExportSection[] }> {
    const sections: ClientExportSections = {
      anamneses: [],
      assessments: [],
      sheets: [],
      sessions: [],
    };
    const failedSections: ClientExportSection[] = [];
    for (const contributor of this.contributors) {
      try {
        const rows = await contributor.collect(context);
        sections[contributor.section] = sections[contributor.section].concat(rows);
      } catch (error) {
        failedSections.push(contributor.section);
        this.logger.error(
          { err: error, section: contributor.section, tenantId: context.tenantId },
          'client export contributor failed',
        );
      }
    }
    return { sections, failedSections };
  }
}
