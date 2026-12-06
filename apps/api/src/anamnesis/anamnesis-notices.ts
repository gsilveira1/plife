import type { NoticeType } from '@personallife/contracts';
import type { NoticeSubject } from '../notices';

/** The notice types that the trainer resolves when the trainer opens the anamnesis (notices plan, step 4). */
export const ANAMNESIS_READ_NOTICE_TYPES: readonly NoticeType[] = [
  'ANAMNESIS_SUBMITTED',
  'MEDICAL_CLEARANCE',
];

/** The group key of the anamnesis notices (section 4 of the notices plan). */
export function anamnesisNoticeKey(anamnesisId: string): string {
  return `anamnesis:${anamnesisId}`;
}

/** The subject of an anamnesis notice: the group key and the links to the anamnesis and its client. */
export function anamnesisNoticeSubject(row: { id: string; clientId: string }): NoticeSubject {
  return { subjectKey: anamnesisNoticeKey(row.id), clientId: row.clientId, anamnesisId: row.id };
}

/** RN38: a "yes" in the PAR-Q+ replaces `ANAMNESIS_SUBMITTED` with the urgent `MEDICAL_CLEARANCE`. */
export function submittedNoticeType(medicalClearanceAlert: boolean): NoticeType {
  return medicalClearanceAlert ? 'MEDICAL_CLEARANCE' : 'ANAMNESIS_SUBMITTED';
}
