import type { SheetStatus } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';

const STYLE: Record<SheetStatus, string> = {
  DRAFT: 'bg-warning text-warning-fg',
  ACTIVE: 'bg-success-soft text-success-soft-fg',
  ARCHIVED: 'bg-surface-sunken text-text-muted',
};

export function SheetStatusBadge({ status }: { status: SheetStatus }) {
  return (
    <span
      data-status={status}
      className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', STYLE[status])}
    >
      {t(`sheets.status.${status}`)}
    </span>
  );
}
