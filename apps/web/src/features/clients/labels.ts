import type {
  ClientModality,
  ClientPaymentStatus,
  ClientStatus,
  Sex,
} from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import * as dates from '../../utils/dates.ts';

export const MODALITIES: readonly ClientModality[] = ['PRESENCIAL', 'CONSULTORIA', 'HIBRIDO'];
export const STATUSES: readonly ClientStatus[] = ['ACTIVE', 'INACTIVE'];
export const PAYMENT_STATUSES: readonly ClientPaymentStatus[] = ['CURRENT', 'OVERDUE'];

export function modalityLabel(modality: ClientModality): string {
  return t(`clients.modality${modality}`);
}

export function statusLabel(status: ClientStatus): string {
  return t(`clients.status${status}`);
}

export function paymentStatusLabel(status: ClientPaymentStatus): string {
  return t(`clients.paymentStatus_${status}`);
}

export function sexLabel(sex: Sex | null): string {
  return sex ? t(`clients.form.sex${sex}`) : t('clients.form.sexUnset');
}

/** Formats an ISO date (`YYYY-MM-DD`) or date-time as a pt-BR date. An empty value is "not informed". */
export function formatDate(iso: string | null | undefined): string {
  return iso ? dates.formatDate(iso) : t('clients.data.notInformed');
}

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dates.formatDateTime(iso) : t('clients.data.notInformed');
}
