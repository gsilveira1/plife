import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';

export interface SkeletonProps {
  className?: string;
  /** Number of placeholder lines. */
  lines?: number;
}

/** Loading placeholder. Announces "loading" once to screen readers. */
export function Skeleton({ className, lines = 3 }: SkeletonProps) {
  return (
    <div role="status" aria-busy="true" className={cn('flex flex-col gap-2', className)}>
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className={cn(
            'h-4 animate-pulse rounded bg-surface-sunken',
            i === lines - 1 ? 'w-2/3' : 'w-full',
          )}
        />
      ))}
    </div>
  );
}
