import { Injectable } from '@nestjs/common';
import type { ClientExportContext, ClientExportContributor } from '../clients/client-export';
import type { ClientDataPurger, ClientPurgeResult } from '../clients/client-purge';
import type { TenantTx } from '../tenancy/prisma.service';
import { toSheetDto } from './sheet.mapper';
import { SHEET_INCLUDE } from './workout-sheets.repository';

/** Placeholder name of a sheet of an anonymized client. A trainer can put the client name in a sheet name. */
export const ANONYMIZED_SHEET_NAME = 'Ficha removida';

/**
 * LGPD data of the workout sheets module (section 9, A1/S1). The export gives every sheet with its
 * workouts and items. The purge overwrites the free texts that can hold personal or health data: the
 * sheet name and goal, and the notes of each exercise item. The structure (sets, reps, loads) stays.
 */
@Injectable()
export class WorkoutSheetsClientData implements ClientExportContributor, ClientDataPurger {
  readonly section = 'sheets' as const;

  async collect(context: ClientExportContext): Promise<unknown[]> {
    const rows = await context.db.workoutSheet.findMany({
      where: { clientId: context.clientId },
      include: SHEET_INCLUDE,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toSheetDto);
  }

  async purge(tx: TenantTx, _tenantId: string, clientId: string): Promise<ClientPurgeResult> {
    await tx.workoutSheet.updateMany({
      where: { clientId },
      data: { name: ANONYMIZED_SHEET_NAME, goal: null },
    });
    await tx.workoutExercise.updateMany({
      where: { workout: { sheet: { clientId } } },
      data: { notes: null },
    });
    return {};
  }
}
