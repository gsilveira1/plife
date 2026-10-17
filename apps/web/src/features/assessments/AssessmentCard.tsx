import type { Assessment } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import { formatDate, formatNumber } from './format.ts';

export interface AssessmentCardProps {
  assessment: Assessment;
  onOpen?: (assessmentId: string) => void;
}

/** One row of a list of assessments. With `onOpen` it is a button that opens the detail. */
export function AssessmentCard({ assessment, onOpen }: AssessmentCardProps) {
  const typeLabel =
    assessment.type === 'SKINFOLD' ? t('assessments.typeSkinfold') : t('assessments.typePosture');
  const summary =
    assessment.type === 'SKINFOLD'
      ? `${t('assessments.skinfold.fatPct')}: ${formatNumber(assessment.result.fatPct)} · ${t('assessments.skinfold.weightKg')}: ${formatNumber(assessment.weightKg)}`
      : `${t('assessments.posture.findingsTitle')}: ${assessment.findings.length} · ${t('assessments.posture.photosTitle')}: ${assessment.photos.length}`;
  const content = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="font-semibold text-text">{typeLabel}</span>
        <span className="text-sm text-text-muted">{formatDate(assessment.performedAt)}</span>
      </span>
      <span className="text-sm text-text-muted">{summary}</span>
    </>
  );
  const className =
    'flex w-full flex-col gap-1 rounded-card border border-border bg-surface-raised p-4 text-left';
  if (!onOpen) return <div className={className}>{content}</div>;
  return (
    <button
      type="button"
      className={`${className} hover:bg-surface-sunken`}
      onClick={() => onOpen(assessment.id)}
    >
      {content}
    </button>
  );
}
