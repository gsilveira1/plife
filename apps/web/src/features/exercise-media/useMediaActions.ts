/**
 * The write actions of the media manager: reorder, remove, upload, and YouTube link. Each action reads
 * the list again after it ends, announces the result, and gives a pt-BR text for each failure.
 */
import type { ExerciseMedia, ExerciseMediaListResponse } from '@personallife/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { mediaKeys, type ExerciseMediaApi } from './api.ts';
import { mediaErrorText } from './labels.ts';
import { uploadExerciseMedia } from './upload.ts';

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

export interface MediaActionsOptions {
  api: ExerciseMediaApi;
  exerciseId: string;
  /** Test seam: the XHR constructor of the PUT. */
  xhr?: () => XMLHttpRequest;
}

export function useMediaActions({ api, exerciseId, xhr }: MediaActionsOptions) {
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const listKey = mediaKeys.list(api, exerciseId);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: listKey });
    if (api.storage) void queryClient.invalidateQueries({ queryKey: mediaKeys.storage });
  };

  /**
   * R-W10: the toast region is a polite live region, so it is the only channel of the result. The status
   * region of the section announces only the moves, which have no toast.
   */
  const notify = (message: string, tone: 'success' | 'error') => {
    getContainer().uiStore.getState().pushToast(message, tone);
  };

  /** The pt-BR text of a failure. An unexpected error goes to the telemetry with a reference. */
  const errorText = (error: unknown): string => {
    const known = mediaErrorText(error);
    if (known) return known;
    getContainer().telemetry.trackError(error, { component: 'MediaManager' });
    return t('common.unknownError');
  };

  /** Optimistic reorder of the owner list, then `PUT .../order` with all ids. */
  const reorder = async (ownerList: readonly ExerciseMedia[], from: number, to: number) => {
    const next = move(ownerList, from, to);
    const field = api.owner === 'PLATFORM' ? 'platform' : 'tenant';
    queryClient.setQueryData<ExerciseMediaListResponse>(listKey, (old) =>
      old ? { ...old, [field]: next.map((item, position) => ({ ...item, position })) } : old,
    );
    try {
      await api.reorder(
        exerciseId,
        next.map((item) => item.id),
      );
      setAnnouncement(t('media.moved', { position: to + 1 }));
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      refresh();
    }
  };

  const remove = async (item: ExerciseMedia) => {
    setRemoving(item.id);
    try {
      await api.remove(exerciseId, item.id);
      notify(t('media.removed'), 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setRemoving(null);
      refresh();
    }
  };

  /** Rejects on failure: the uploader shows the error next to the drop zone. */
  const upload = async (file: File, caption: string, onProgress: (percent: number) => void) => {
    try {
      await uploadExerciseMedia(api, exerciseId, file, {
        caption,
        onProgress,
        xhr,
        onDiscardError: (error) =>
          getContainer().telemetry.trackError(error, {
            component: 'MediaManager.discardPending',
          }),
      });
      notify(t('media.uploaded'), 'success');
    } finally {
      refresh();
    }
  };

  /** Rejects on failure: the uploader shows the error next to the form. */
  const addYoutube = async (url: string, caption: string) => {
    try {
      const text = caption.trim();
      await api.addYoutube(exerciseId, {
        url,
        rightsConfirmed: true,
        ...(text ? { caption: text } : {}),
      });
      notify(t('media.youtubeAdded'), 'success');
    } finally {
      refresh();
    }
  };

  return { reorder, remove, upload, addYoutube, errorText, removing, announcement };
}
