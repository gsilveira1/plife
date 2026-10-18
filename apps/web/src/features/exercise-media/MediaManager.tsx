import {
  MAX_MEDIA_PER_EXERCISE,
  type ExerciseMedia,
  type ExerciseMediaListResponse,
} from '@personallife/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { mediaKeys, useExerciseMediaList, type ExerciseMediaApi } from './api.ts';
import { mediaErrorText } from './labels.ts';
import { inDisplayOrder } from './media.ts';
import { MediaItemList } from './MediaItemList.tsx';
import { MediaUploader } from './MediaUploader.tsx';
import { StorageUsage } from './StorageUsage.tsx';
import { uploadExerciseMedia } from './upload.ts';

export interface MediaManagerProps {
  /** Tenant media (trainer area) or platform media (admin console). */
  api: ExerciseMediaApi;
  exerciseId: string;
  exerciseName: string;
  /** True for an exercise of the platform library (`tenantId === null`). */
  isPlatformExercise: boolean;
  /** RN39: `exercise-media:write` (trainer) or `platform:exercise-library:manage` (admin). */
  canWrite: boolean;
  /** The level of the section heading in the page. */
  headingLevel?: 2 | 3;
  /** Interval of the status poll while an item is processed. */
  pollMs?: number;
  /** Test seams of the upload. */
  uploadDeps?: {
    xhr?: () => XMLHttpRequest;
    probeDuration?: (file: File) => Promise<number | null>;
  };
}

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/**
 * The "Mídia" section of an exercise (section 15.4): the status of each item (with a poll until READY or
 * FAILED), upload, YouTube link, reorder, and remove. For a platform exercise in the trainer area, it
 * shows the platform media and "Usar minha mídia" (RN37, RN38). The admin console uses the same
 * component with the platform adapter.
 */
export function MediaManager({
  api,
  exerciseId,
  exerciseName,
  isPlatformExercise,
  canWrite,
  headingLevel = 3,
  pollMs,
  uploadDeps,
}: MediaManagerProps) {
  const titleId = useId();
  const queryClient = useQueryClient();
  const query = useExerciseMediaList(api, exerciseId, pollMs);
  const [wantsOwn, setWantsOwn] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const SubHeading = headingLevel === 2 ? 'h3' : 'h4';
  const listKey = mediaKeys.list(api, exerciseId);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: listKey });
    if (api.storage) void queryClient.invalidateQueries({ queryKey: mediaKeys.storage });
  };

  const notify = (message: string, tone: 'success' | 'error') => {
    setAnnouncement(message);
    getContainer().uiStore.getState().pushToast(message, tone);
  };

  /** The pt-BR text of a failure. An unexpected error goes to the telemetry with a reference. */
  const errorText = (error: unknown): string => {
    const known = mediaErrorText(error);
    if (known) return known;
    getContainer().telemetry.trackError(error, { component: 'MediaManager' });
    return t('common.unknownError');
  };

  if (query.isPending) return <Skeleton lines={3} />;
  if (query.isError) {
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-2">
        <Heading id={titleId} className="font-semibold">
          {t('media.sectionTitle')}
        </Heading>
        <p role="alert" className="text-sm text-danger">
          {t('media.loadError')}
        </p>
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {t('common.retry')}
        </Button>
      </section>
    );
  }

  const data = query.data;
  const ownerList = inDisplayOrder(api.owner === 'PLATFORM' ? data.platform : data.tenant);
  const platformList = inDisplayOrder(data.platform);
  const showPlatform = api.owner === 'TENANT' && isPlatformExercise;
  const editorVisible = !showPlatform || ownerList.length > 0 || wantsOwn;

  const reorder = async (from: number, to: number) => {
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

  const upload = async (file: File, caption: string, onProgress: (percent: number) => void) => {
    try {
      await uploadExerciseMedia(api, exerciseId, file, {
        caption,
        onProgress,
        xhr: uploadDeps?.xhr,
      });
      notify(t('media.uploaded'), 'success');
    } finally {
      refresh();
    }
  };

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

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3" data-media-manager>
      <div>
        <Heading id={titleId} className="font-semibold">
          {t('media.sectionTitle')}
        </Heading>
        <p className="text-sm text-text-muted">{t('media.sectionHint')}</p>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>

      {showPlatform && (
        <div className="flex flex-col gap-2">
          <SubHeading className="text-sm font-semibold">{t('media.platformTitle')}</SubHeading>
          {platformList.length === 0 ? (
            <p className="text-sm text-text-muted">{t('media.platformEmpty')}</p>
          ) : (
            <>
              {data.visibleOwner === 'PLATFORM' && (
                <p className="text-sm text-text-muted">{t('media.platformHint')}</p>
              )}
              <MediaItemList items={platformList} exerciseName={exerciseName} />
            </>
          )}
          {canWrite && !editorVisible && (
            <Button variant="secondary" onClick={() => setWantsOwn(true)}>
              {t('media.useMine')}
            </Button>
          )}
        </div>
      )}

      {editorVisible && (
        <div className="flex flex-col gap-2">
          {showPlatform && (
            <SubHeading className="text-sm font-semibold">{t('media.tenantTitle')}</SubHeading>
          )}
          {showPlatform && data.visibleOwner === 'TENANT' && (
            <p className="text-sm text-text-muted">{t('media.tenantVisible')}</p>
          )}
          <p className="text-xs text-text-muted">
            {t('media.count', { count: ownerList.length, max: MAX_MEDIA_PER_EXERCISE })}
          </p>
          {ownerList.length === 0 ? (
            <p className="text-sm text-text-muted">{t('media.empty')}</p>
          ) : (
            <MediaItemList
              items={ownerList}
              exerciseName={exerciseName}
              removing={removing}
              {...(canWrite
                ? {
                    onMove: (from: number, to: number) => void reorder(from, to),
                    onRemove: (item: ExerciseMedia) => void remove(item),
                  }
                : {})}
            />
          )}
          {canWrite && (
            <MediaUploader
              count={ownerList.length}
              onUpload={upload}
              onYoutube={addYoutube}
              errorText={errorText}
              probeDuration={uploadDeps?.probeDuration}
            />
          )}
          {api.storage && <StorageUsage api={api} />}
        </div>
      )}
    </section>
  );
}
