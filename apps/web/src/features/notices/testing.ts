/** Test support of the notice bell: a notice DTO with the given fields. */
import type { NoticeDto } from '@personallife/contracts';

export const NOTICE_NOW = new Date('2026-12-06T12:00:00.000Z');

let seq = 0;

export function makeNotice(fields: Partial<NoticeDto> = {}): NoticeDto {
  seq += 1;
  const id = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
  return {
    id,
    type: 'ANAMNESIS_SUBMITTED',
    subjectKey: `anamnesis:${id}`,
    clientId: '11111111-1111-4111-8111-111111111111',
    anamnesisId: '22222222-2222-4222-8222-222222222222',
    senderId: null,
    clientName: 'Ana Souza',
    occurrences: 1,
    readAt: null,
    resolvedAt: null,
    createdAt: '2026-12-06T11:00:00.000Z',
    updatedAt: '2026-12-06T11:50:00.000Z',
    urgent: false,
    ...fields,
  };
}
