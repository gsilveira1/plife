import { Injectable } from '@nestjs/common';
import type { ClientExportContext, ClientExportContributor } from '../clients/client-export';
import type { ClientDataPurger, ClientPurgeResult } from '../clients/client-purge';
import { MediaService } from '../media/media.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { toAssessmentDto } from './assessment.mapper';

/**
 * LGPD data of the assessments module (section 9, A1/S1). The export gives every assessment, with signed
 * read URLs for the posture photos (none, and `photosUnavailable`, when the media is off: P2-A8). The purge deletes the skinfold and posture detail rows (body data,
 * findings, photo keys) and the notes. The header row stays (type, date, trainer) without health data.
 * The caller deletes the returned photo keys after the commit.
 */
@Injectable()
export class AssessmentsClientData implements ClientExportContributor, ClientDataPurger {
  readonly section = 'assessments' as const;

  constructor(private readonly media: MediaService) {}

  async collect(context: ClientExportContext): Promise<unknown[]> {
    const rows = await context.db.assessment.findMany({
      where: { clientId: context.clientId },
      include: { skinfold: true, posture: true },
      orderBy: [{ performedAt: 'asc' }, { id: 'asc' }],
    });
    const out: unknown[] = [];
    for (const row of rows) {
      const photos = await this.media.readableUrls(row.posture?.photoKeys ?? []);
      out.push(toAssessmentDto(row, photos));
    }
    return out;
  }

  async purge(tx: TenantTx, _tenantId: string, clientId: string): Promise<ClientPurgeResult> {
    const assessments = await tx.assessment.findMany({
      where: { clientId },
      select: { id: true, posture: { select: { photoKeys: true } } },
    });
    if (assessments.length === 0) return {};
    const ids = assessments.map((row) => row.id);
    await tx.skinfoldAssessment.deleteMany({ where: { assessmentId: { in: ids } } });
    await tx.postureAssessment.deleteMany({ where: { assessmentId: { in: ids } } });
    await tx.assessment.updateMany({ where: { clientId }, data: { notes: null } });
    return { mediaKeys: assessments.flatMap((row) => row.posture?.photoKeys ?? []) };
  }
}
