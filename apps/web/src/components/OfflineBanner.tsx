import { t } from '../i18n/index.ts';
import type { SyncStatus } from '../stores/syncStore.ts';

export interface OfflineBannerProps {
  online: boolean;
  status: SyncStatus;
  pendingCount: number;
  errorMessage?: string | undefined;
  onRetry?: () => void;
  onDiscard?: () => void;
}

/** Shows the connection state and the outbox. Rendered only when there is something to say. */
export function OfflineBanner({
  online,
  status,
  pendingCount,
  errorMessage,
  onRetry,
  onDiscard,
}: OfflineBannerProps) {
  if (online && status !== 'error' && pendingCount === 0 && status !== 'syncing') return null;
  const isError = status === 'error';
  const message = !online
    ? t('sync.offline')
    : status === 'syncing'
      ? t('sync.syncing')
      : isError
        ? t('sync.failed', { message: errorMessage ?? '' })
        : t('sync.pending', { count: pendingCount });
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={
        isError
          ? 'flex flex-wrap items-center gap-2 bg-danger-soft px-4 py-2 text-sm text-danger-soft-fg'
          : 'flex flex-wrap items-center gap-2 bg-warning px-4 py-2 text-sm text-warning-fg'
      }
    >
      <span className="flex-1">{message}</span>
      {/* Online, the message itself is the pending count. Offline, the count follows the message. */}
      {!online && pendingCount > 0 && (
        <span className="text-xs">{t('sync.pending', { count: pendingCount })}</span>
      )}
      {isError && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-11 items-center rounded-card px-2 font-semibold underline"
        >
          {t('common.retry')}
        </button>
      )}
      {isError && onDiscard && (
        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex min-h-11 items-center rounded-card px-2 font-semibold underline"
        >
          {t('sync.discard')}
        </button>
      )}
    </div>
  );
}
