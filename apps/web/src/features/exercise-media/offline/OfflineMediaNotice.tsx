import { t } from '../../../i18n/index.ts';
import type { PredownloadState } from './useMediaPredownload.ts';

export interface OfflineMediaNoticeProps {
  state: PredownloadState;
  /** "Baixar tudo agora": all media, whatever the connection. */
  onDownloadAll: () => void;
}

/**
 * Discreet notice of the pre-download (section 15.5). A polite status region: the screen reader reads
 * the change from "Baixando" to "pronta" without an interruption.
 */
export function OfflineMediaNotice({ state, onDownloadAll }: OfflineMediaNoticeProps) {
  if (state.status === 'idle') return null;
  const text =
    state.status === 'running'
      ? t('media.offlineProgress', { done: state.done, total: state.total })
      : t('media.offlineReady');
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-surface-raised px-3 py-2 text-xs text-text-muted">
      <p role="status" className="flex flex-col">
        <span>{text}</span>
        {state.status === 'partial' && <span>{t('media.offlinePartial')}</span>}
      </p>
      {state.status === 'partial' && (
        <button
          type="button"
          onClick={onDownloadAll}
          className="min-h-10 rounded-card border border-border-strong px-3 text-xs font-medium text-text"
        >
          {t('media.offlineDownloadAll')}
        </button>
      )}
    </div>
  );
}
