import type { AdminJobState, AdminJobsOverview, AdminQueueKind } from '@personallife/contracts';
import { t } from '../../../i18n/index.ts';
import { cn } from '../../../utils/cn.ts';

/** The colors of each job state, from the HSL tokens of the project (only the hue changes). */
export const STATE_CLASS: Record<AdminJobState, string> = {
  created: 'bg-surface-sunken text-text border-border-strong',
  retry: 'bg-warning text-warning-fg border-transparent',
  active: 'bg-primary-soft text-primary-soft-fg border-transparent',
  completed: 'bg-success-soft text-success-soft-fg border-transparent',
  cancelled: 'bg-surface-sunken text-text-muted border-border',
  failed: 'bg-danger-soft text-danger-soft-fg border-transparent',
};

export const JOB_STATES: readonly AdminJobState[] = [
  'created',
  'retry',
  'active',
  'completed',
  'cancelled',
  'failed',
];

export function stateLabel(state: AdminJobState): string {
  switch (state) {
    case 'created':
      return t('adminConsole.jobsStateCreated');
    case 'retry':
      return t('adminConsole.jobsStateRetry');
    case 'active':
      return t('adminConsole.jobsStateActive');
    case 'completed':
      return t('adminConsole.jobsStateCompleted');
    case 'cancelled':
      return t('adminConsole.jobsStateCancelled');
    case 'failed':
      return t('adminConsole.jobsStateFailed');
  }
}

export function kindLabel(kind: AdminQueueKind): string {
  switch (kind) {
    case 'PRIMARY':
      return t('adminConsole.jobsKindPrimary');
    case 'TENANT':
      return t('adminConsole.jobsKindTenant');
    case 'DEAD_LETTER':
      return t('adminConsole.jobsKindDeadLetter');
    case 'EVENT':
      return t('adminConsole.jobsKindEvent');
  }
}

export function runnerLabel(state: AdminJobsOverview['runnerState']): string {
  switch (state) {
    case 'disabled':
      return t('adminConsole.jobsRunnerDisabled');
    case 'starting':
      return t('adminConsole.jobsRunnerStarting');
    case 'running':
      return t('adminConsole.jobsRunnerRunning');
    case 'failed':
      return t('adminConsole.jobsRunnerFailed');
    case 'stopped':
      return t('adminConsole.jobsRunnerStopped');
  }
}

/**
 * A job state as a badge. The text names the state, so the color is not the only sign (WCAG 1.4.1).
 * With `count`, the badge shows the number only: the column header of the table names the state.
 */
export function JobStateBadge({ state, count }: { state: AdminJobState; count?: number }) {
  const muted = count === 0;
  return (
    <span
      className={cn(
        'inline-flex min-h-6 items-center gap-1 rounded-full border px-2 text-xs font-semibold whitespace-nowrap',
        muted ? 'border-transparent bg-transparent text-text-muted' : STATE_CLASS[state],
      )}
    >
      {count === undefined ? stateLabel(state) : count}
    </span>
  );
}
