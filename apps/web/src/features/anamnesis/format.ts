import type { AnswerValue, Question } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

/** Human text of one answer, for the review step and the trainer view. */
export function formatAnswer(question: Question, value: AnswerValue | null | undefined): string {
  if (value === undefined || value === null || value === '') return t('anamnesis.noAnswer');
  const labelOf = (option: string): string =>
    question.options?.find((o) => o.value === option)?.label ?? option;
  switch (question.type) {
    case 'BOOLEAN':
      return value === true ? t('anamnesis.answerYes') : t('anamnesis.answerNo');
    case 'CHOICE':
      return labelOf(String(value));
    case 'MULTI_CHOICE':
      return Array.isArray(value) && value.length > 0
        ? value.map(labelOf).join(', ')
        : t('anamnesis.noAnswer');
    case 'DATE': {
      const parsed = new Date(`${String(value)}T00:00:00`);
      return Number.isNaN(parsed.getTime()) ? String(value) : dateOnly.format(parsed);
    }
    default:
      return String(value);
  }
}

/** Remaining time until `expiresAt` as "x dia(s)", "x h", or "x min". Empty when already past. */
export function formatRemaining(expiresAt: string, now: number): string {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return '';
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return t('anamnesis.expiresInMinutes', { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('anamnesis.expiresInHours', { hours });
  return t('anamnesis.expiresInDays', { days: Math.floor(hours / 24) });
}
