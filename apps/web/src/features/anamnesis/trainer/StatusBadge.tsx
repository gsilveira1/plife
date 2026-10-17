import type { AnamnesisStatus } from '@personallife/contracts';
import { cn } from '../../../utils/cn.ts';
import { t } from '../../../i18n/index.ts';

const CLASS: Record<AnamnesisStatus, string> = {
  PENDING: 'bg-warning text-warning-fg',
  SUBMITTED: 'bg-success-soft text-success-soft-fg',
  EXPIRED: 'bg-surface-sunken text-text-muted',
};

export function StatusBadge({ status }: { status: AnamnesisStatus }) {
  return (
    <span
      className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-semibold', CLASS[status])}
    >
      {t(`anamnesis.status${status}`)}
    </span>
  );
}

/** RN38 tag shown next to a submitted anamnesis. */
export function MedicalAlertTag() {
  return (
    <span className="inline-block rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger-soft-fg">
      {t('anamnesis.medicalAlertShort')}
    </span>
  );
}
