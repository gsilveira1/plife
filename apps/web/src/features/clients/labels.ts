import type { ClientModality, ClientStatus, Sex } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

export const MODALITIES: readonly ClientModality[] = ['PRESENCIAL', 'CONSULTORIA', 'HIBRIDO'];
export const STATUSES: readonly ClientStatus[] = ['ACTIVE', 'INACTIVE'];

export function modalityLabel(modality: ClientModality): string {
  return t(`clients.modality${modality}`);
}

export function statusLabel(status: ClientStatus): string {
  return t(`clients.status${status}`);
}

export function sexLabel(sex: Sex | null): string {
  return sex ? t(`clients.form.sex${sex}`) : t('clients.form.sexUnset');
}

/** Formats an ISO date (`YYYY-MM-DD`) or date-time as a pt-BR date. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return t('clients.data.notInformed');
  const date = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return t('clients.data.notInformed');
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}
