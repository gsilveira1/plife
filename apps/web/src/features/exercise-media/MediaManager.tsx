import { MAX_MEDIA_PER_EXERCISE, type ExerciseMedia } from '@personallife/contracts';
import { useId, useMemo, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { useExerciseMediaList, type ExerciseMediaApi } from './api.ts';
import { isMediaDisabled } from './labels.ts';
import { inDisplayOrder } from './media.ts';
import { MediaDisabledNotice } from './MediaDisabledNotice.tsx';
import { MediaItemList } from './MediaItemList.tsx';
import { MediaUploader } from './MediaUploader.tsx';
import { StorageUsage } from './StorageUsage.tsx';
import { useMediaActions } from './useMediaActions.ts';
import { useProcessingAnnouncement } from './useProcessingAnnouncement.ts';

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
  /** The poll stops after this time (R-A3). */
  pollMaxMs?: number;
  /** Test seams of the upload. */
  uploadDeps?: {
    xhr?: () => XMLHttpRequest;
    probeDuration?: (file: File) => Promise<number | null>;
  };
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
  pollMaxMs,
  uploadDeps,
}: MediaManagerProps) {
  const titleId = useId();
  const { query, pollTimedOut, retryPoll } = useExerciseMediaList(
    api,
    exerciseId,
    pollMs,
    pollMaxMs,
  );
  const actions = useMediaActions({ api, exerciseId, xhr: uploadDeps?.xhr });
  const [wantsOwn, setWantsOwn] = useState(false);
  const listData = query.data;
  const ownerList = useMemo(
    () =>
      listData
        ? inDisplayOrder(api.owner === 'PLATFORM' ? listData.platform : listData.tenant)
        : [],
    [listData, api.owner],
  );
  const processingMessage = useProcessingAnnouncement(ownerList);
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const SubHeading = headingLevel === 2 ? 'h3' : 'h4';

  if (query.isPending) return <Skeleton lines={3} />;
  // Patch 2: the media is off in this environment (503 MEDIA_DISABLED). A retry gives the same answer.
  if (query.isError && isMediaDisabled(query.error)) {
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-2" data-media-manager>
        <Heading id={titleId} className="font-semibold">
          {t('media.sectionTitle')}
        </Heading>
        <MediaDisabledNotice />
      </section>
    );
  }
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
  const platformList = inDisplayOrder(data.platform);
  const showPlatform = api.owner === 'TENANT' && isPlatformExercise;
  const editorVisible = !showPlatform || ownerList.length > 0 || wantsOwn;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3" data-media-manager>
      <div>
        <Heading id={titleId} className="font-semibold">
          {t('media.sectionTitle')}
        </Heading>
        <p className="text-sm text-text-muted">{t('media.sectionHint')}</p>
      </div>
      <p role="status" className="sr-only">
        {actions.announcement}
      </p>
      <p role="status" className="sr-only" data-media-processing-status>
        {processingMessage}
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
          {pollTimedOut && (
            <div className="flex flex-wrap items-center gap-2 rounded-card bg-warning p-2 text-sm text-warning-fg">
              <p>{t('media.pollTimeout')}</p>
              <Button variant="secondary" onClick={retryPoll}>
                {t('media.pollRetry')}
              </Button>
            </div>
          )}
          {ownerList.length === 0 ? (
            <p className="text-sm text-text-muted">{t('media.empty')}</p>
          ) : (
            <MediaItemList
              items={ownerList}
              exerciseName={exerciseName}
              removing={actions.removing}
              {...(canWrite
                ? {
                    onMove: (from: number, to: number) => void actions.reorder(ownerList, from, to),
                    onRemove: (item: ExerciseMedia) => void actions.remove(item),
                  }
                : {})}
            />
          )}
          {canWrite && (
            <MediaUploader
              count={ownerList.length}
              onUpload={actions.upload}
              onYoutube={actions.addYoutube}
              errorText={actions.errorText}
              probeDuration={uploadDeps?.probeDuration}
            />
          )}
          {api.storage && <StorageUsage api={api} />}
        </div>
      )}
    </section>
  );
}
