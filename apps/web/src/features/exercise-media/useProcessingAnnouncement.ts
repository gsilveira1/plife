/**
 * R-W5 (WCAG 4.1.3): the text of a polite status region when the status poll changes an item to READY
 * or FAILED. One message for each change. The first read of the list announces nothing.
 */
import type { ExerciseMedia, MediaStatus } from '@personallife/contracts';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { failReasonLabel } from './labels.ts';

/** `items` is the owner list in display order (the positions of the announcement). */
export function useProcessingAnnouncement(items: readonly ExerciseMedia[]): string {
  const previous = useRef<Map<string, MediaStatus> | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const before = previous.current;
    previous.current = new Map(items.map((item) => [item.id, item.status]));
    if (!before) return;
    const parts: string[] = [];
    items.forEach((item, index) => {
      const old = before.get(item.id);
      if (old === undefined || old === item.status) return;
      const position = index + 1;
      if (item.status === 'READY') parts.push(t('media.announceReady', { position }));
      if (item.status === 'FAILED') {
        parts.push(
          t('media.announceFailed', { position, reason: failReasonLabel(item.failReason) }),
        );
      }
    });
    // The poll changes the list after a server read: the message reacts to that external event.
    if (parts.length > 0) setMessage(parts.join(' '));
  }, [items]);

  return message;
}
