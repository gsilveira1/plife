import type { ClientModality, SessionMode, SessionRecorder } from '@personallife/contracts';

/**
 * RN25: a CONSULTORIA client accepts only sessions that the client records through the link,
 * in SELF_GUIDED mode. PRESENCIAL and HIBRIDO accept both recorders and both modes.
 */
export function canRecordSession(
  modality: ClientModality,
  recordedBy: SessionRecorder,
  mode: SessionMode,
): boolean {
  if (modality === 'CONSULTORIA') {
    return recordedBy === 'CLIENT_LINK' && mode === 'SELF_GUIDED';
  }
  return true;
}
