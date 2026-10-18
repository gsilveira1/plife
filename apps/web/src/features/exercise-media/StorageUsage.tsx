import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';
import { useStorageUsage, type ExerciseMediaApi } from './api.ts';
import { formatBytes } from './labels.ts';

/** The storage use of the plan (section 15.3): processed files against the quota. */
export function StorageUsage({ api }: { api: ExerciseMediaApi }) {
  const usage = useStorageUsage(api);
  if (!usage.data) return null;
  const { usedBytes, limitBytes } = usage.data;
  const percent =
    limitBytes === 0 ? 100 : Math.min(100, Math.round((usedBytes / limitBytes) * 100));
  const text = t('media.storageUse', {
    used: formatBytes(usedBytes),
    limit: formatBytes(limitBytes),
  });
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium text-text">{t('media.storageLabel')}</p>
      <div
        role="progressbar"
        aria-label={t('media.storageLabel')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={text}
        className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
      >
        <div
          className={cn('h-full', percent >= 90 ? 'bg-danger' : 'bg-primary')}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-text-muted">{text}</p>
    </div>
  );
}
