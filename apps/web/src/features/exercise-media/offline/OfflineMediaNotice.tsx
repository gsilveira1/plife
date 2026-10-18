import { t, type TranslationKey } from '../../../i18n/index.ts';
import type { PartialReason, PredownloadState } from './useMediaPredownload.ts';

const REASON_TEXT: Record<PartialReason, TranslationKey> = {
  optional: 'media.offlinePartialOptional',
  failed: 'media.offlinePartialFailed',
  quota: 'media.offlinePartialQuota',
  budget: 'media.offlinePartialBudget',
};

export interface OfflineMediaNoticeProps {
  state: PredownloadState;
  /** "Baixar tudo agora": all media, whatever the connection. */
  onDownloadAll: () => void;
}

/** The text of the status region: the start and the end of a run only (R-W7). */
function announcementOf(state: PredownloadState): string {
  if (state.status === 'running') return t('media.offlineStart');
  if (state.status === 'idle') return '';
  const reasons = state.status === 'partial' ? state.reasons.map((r) => t(REASON_TEXT[r])) : [];
  return [t('media.offlineReady'), ...reasons].join(' ');
}

/**
 * Discreet notice of the pre-download (section 15.5). R-W7: one polite status region stays mounted
 * before its first message, and it announces only the start and the end of a run (with the causes of a
 * partial result). The file counter is visual text with no live role, so the screen reader does not
 * read each file during the workout.
 */
export function OfflineMediaNotice({ state, onDownloadAll }: OfflineMediaNoticeProps) {
  const announcement = announcementOf(state);
  // A press cannot help when the only cause is the 300 MB limit.
  const canRetry =
    state.status === 'partial' && state.reasons.some((reason) => reason !== 'budget');
  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {state.status !== 'idle' && (
        <div
          data-offline-notice
          className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-surface-raised px-3 py-2 text-xs text-text-muted"
        >
          <p className="flex flex-col">
            {state.status === 'running' ? (
              <span>{t('media.offlineProgress', { done: state.done, total: state.total })}</span>
            ) : (
              <span>{t('media.offlineReady')}</span>
            )}
            {state.status === 'partial' &&
              state.reasons.map((reason) => <span key={reason}>{t(REASON_TEXT[reason])}</span>)}
          </p>
          {canRetry && (
            <button
              type="button"
              onClick={onDownloadAll}
              className="min-h-10 rounded-card border border-border-strong px-3 text-xs font-medium text-text"
            >
              {t('media.offlineDownloadAll')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
