import { describe, expect, it, vi } from 'vitest';
import type { ClientExportContext } from '../clients/client-export';
import type { AppConfig } from '../config/app-config';
import { DisabledObjectStorage } from '../media/disabled-object-storage';
import { MediaService } from '../media/media.service';
import type { AssessmentRow } from './assessment.mapper';
import { AssessmentsClientData } from './assessments-client-data';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70';

const postureRow = (photoKeys: string[]): AssessmentRow => ({
  id: ID,
  tenantId: TENANT,
  clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
  trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  type: 'POSTURE',
  performedAt: new Date('2026-10-17T10:00:00.000Z'),
  notes: null,
  createdAt: new Date('2026-10-17T10:05:00.000Z'),
  skinfold: null,
  posture: { assessmentId: ID, tenantId: TENANT, checklistVersion: 1, findings: [], photoKeys },
});

function exportOf(rows: AssessmentRow[]) {
  const media = new MediaService(new DisabledObjectStorage(), {
    MEDIA_ENABLED: false,
    MEDIA_SIGNED_URL_TTL_SECONDS: 300,
  } as AppConfig);
  const context = {
    tenantId: TENANT,
    clientId: rows[0]?.clientId ?? '',
    db: { assessment: { findMany: vi.fn(async () => rows) } },
  } as unknown as ClientExportContext;
  return new AssessmentsClientData(media).collect(context);
}

/** P2-A8: with MEDIA_ENABLED=false there is no storage. A posture row with photos must not fail the export. */
describe('AssessmentsClientData.collect with the media off (P2-A8)', () => {
  it('exports a posture row with photo keys without URLs, and marks the photos as unavailable', async () => {
    const out = await exportOf([postureRow([`tenants/${TENANT}/POSTURE_PHOTO/a.jpg`])]);
    expect(out).toEqual([expect.objectContaining({ id: ID, photos: [], photosUnavailable: true })]);
  });

  it('does not mark a posture row without photo keys', async () => {
    const [dto] = await exportOf([postureRow([])]);
    expect(dto).toMatchObject({ photos: [] });
    expect(dto).not.toHaveProperty('photosUnavailable');
  });
});
