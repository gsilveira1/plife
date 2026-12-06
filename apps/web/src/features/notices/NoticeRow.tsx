import type { NoticeDto } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';
import { isUnread, NOTICE_ICON, noticeText, relativeTime } from './format.ts';

export interface NoticeRowProps {
  notice: NoticeDto;
  onOpen: (notice: NoticeDto) => void;
}

/** One notice: type icon, text, time since the last event, badges, and the unread mark. */
export function NoticeRow({ notice, onOpen }: NoticeRowProps) {
  const unread = isUnread(notice);
  const resolved = notice.resolvedAt !== null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(notice)}
        className={cn(
          'flex min-h-11 w-full gap-3 px-4 py-3 text-left text-sm hover:bg-surface-sunken',
          unread && 'bg-primary-soft/40',
        )}
      >
        <span aria-hidden="true" className="text-lg leading-6">
          {NOTICE_ICON[notice.type]}
        </span>
        <span className="flex-1">
          <span
            className={cn(
              'block',
              unread && 'font-semibold',
              resolved && 'text-text-muted line-through',
            )}
          >
            {noticeText(notice)}
          </span>
          <span className="mt-0.5 flex flex-wrap gap-2 text-xs text-text-muted">
            <time dateTime={notice.updatedAt}>{relativeTime(notice.updatedAt)}</time>
            {resolved && (
              <span className="rounded-full bg-success-soft px-2 text-success-soft-fg">
                {t('notices.resolved')}
              </span>
            )}
            {notice.urgent && !resolved && (
              <span className="rounded-full bg-danger-soft px-2 text-danger-soft-fg">
                {t('notices.urgent')}
              </span>
            )}
          </span>
        </span>
        {unread && (
          <span className="mt-1.5 flex size-2.5 shrink-0 rounded-full bg-primary">
            <span className="sr-only">{t('notices.unread')}</span>
          </span>
        )}
      </button>
    </li>
  );
}
