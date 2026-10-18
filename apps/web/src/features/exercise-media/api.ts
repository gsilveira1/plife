/**
 * Calls of the exercise media routes (section 15.6), as thin typed functions over `container.http`.
 * One adapter interface has two implementations: the trainer area (tenant media) and the admin console
 * (platform media). The media manager takes the adapter as a prop, so the two areas share one component
 * (review finding A10).
 *
 * Finding R-A12: the paths are the same as `api.exerciseMedia` and `api.admin.libraryMedia*` of
 * `@personallife/api-client`, but the PWA does not use that package yet:
 * - the PWA transport (`services/http.ts`) has the token refresh, `reread` for idempotency replays, and
 *   `signal`, and the transport of the package does not;
 * - `createApi` builds all the routes with all their schemas, and the PWA does not import the package
 *   (the size budget of the client page is 188.0 KB);
 * - the package validates `complete` and `addYoutube` against `ExerciseMedia`, and the PWA does not read
 *   these bodies. A change to the package schema would be a behavior change.
 * When the PWA moves to the package (one transport for both), only this file changes.
 */
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import {
  CreateExerciseMediaUploadResponse,
  ExerciseMediaListResponse,
  TenantStorageUsage,
  type AddYoutubeMediaRequest,
  type CreateExerciseMediaUploadRequest,
  type MediaOwner,
} from '@personallife/contracts';
import type { HttpClient } from '../../services/http.ts';

export interface ExerciseMediaApi {
  /** The owner list that this adapter writes (RN37). */
  owner: MediaOwner;
  /** Part of the query keys: the two adapters never share cached data. */
  key: 'tenant' | 'platform';
  list(exerciseId: string): Promise<ExerciseMediaListResponse>;
  createUpload(
    exerciseId: string,
    body: CreateExerciseMediaUploadRequest,
  ): Promise<CreateExerciseMediaUploadResponse>;
  /** Starts the processing after the PUT (202). */
  complete(exerciseId: string, mediaId: string): Promise<void>;
  addYoutube(exerciseId: string, body: AddYoutubeMediaRequest): Promise<void>;
  /** All ids of the owner list, in the new order. */
  reorder(exerciseId: string, ids: string[]): Promise<void>;
  remove(exerciseId: string, mediaId: string): Promise<void>;
  /** The storage use of the plan (section 15.3). Only a tenant has a quota. */
  storage?: () => Promise<TenantStorageUsage>;
}

function mediaApi(
  http: HttpClient,
  base: string,
  owner: MediaOwner,
  key: ExerciseMediaApi['key'],
): ExerciseMediaApi {
  const path = (exerciseId: string, rest = '') => `${base}/${exerciseId}/media${rest}`;
  return {
    owner,
    key,
    list: (exerciseId) => http.get(path(exerciseId), { schema: ExerciseMediaListResponse }),
    createUpload: (exerciseId, body) =>
      http.post(path(exerciseId, '/uploads'), body, {
        schema: CreateExerciseMediaUploadResponse,
      }),
    // The next list read gives the new state; these responses are not read.
    complete: async (exerciseId, mediaId) => {
      await http.post(path(exerciseId, `/${mediaId}/complete`));
    },
    addYoutube: async (exerciseId, body) => {
      await http.post(path(exerciseId, '/youtube'), body);
    },
    reorder: async (exerciseId, ids) => {
      await http.put(path(exerciseId, '/order'), { ids });
    },
    remove: async (exerciseId, mediaId) => {
      await http.delete(path(exerciseId, `/${mediaId}`));
    },
  };
}

/** Trainer area: the media of the tenant (`exercise-media:write`, RN39). */
export function tenantMediaApi(http: HttpClient): ExerciseMediaApi {
  return {
    ...mediaApi(http, '/v1/exercises', 'TENANT', 'tenant'),
    storage: () => http.get('/v1/tenant/storage', { schema: TenantStorageUsage }),
  };
}

/** Admin console: the media of the platform library (`platform:exercise-library:manage`). */
export function platformMediaApi(http: HttpClient): ExerciseMediaApi {
  return mediaApi(http, '/v1/admin/exercise-library', 'PLATFORM', 'platform');
}

export const mediaKeys = {
  list: (api: ExerciseMediaApi, exerciseId: string) =>
    ['exercise-media', api.key, exerciseId] as const,
  storage: ['tenant', 'storage'] as const,
};

/** The ids of the items that are not processed yet (PENDING or PROCESSING), sorted, as one key. */
export function pendingKeyOf(data: ExerciseMediaListResponse | undefined): string {
  if (!data) return '';
  return [...data.tenant, ...data.platform]
    .filter((item) => item.status === 'PENDING' || item.status === 'PROCESSING')
    .map((item) => item.id)
    .sort()
    .join(',');
}

/** True while an item of the lists is not processed yet. */
export function hasPendingItems(data: ExerciseMediaListResponse | undefined): boolean {
  return pendingKeyOf(data) !== '';
}

/** Default interval of the status poll while an item is PENDING or PROCESSING. */
export const MEDIA_POLL_MS = 3000;

/**
 * R-A3: the poll stops after this time for one set of unprocessed items. A video takes a few minutes;
 * after a failed upload, the sweep fails a PENDING item 20 to 35 minutes after its creation (patch 2).
 */
export const MEDIA_POLL_MAX_MS = 10 * 60 * 1000;

/**
 * The media list of one exercise. It polls only while an item is PENDING or PROCESSING, and stops when
 * all items are READY or FAILED or after `pollMaxMs` (`pollTimedOut`; `retryPoll` starts it again).
 */
export function useExerciseMediaList(
  api: ExerciseMediaApi,
  exerciseId: string,
  pollMs = MEDIA_POLL_MS,
  pollMaxMs = MEDIA_POLL_MAX_MS,
) {
  /** The set of unprocessed items for which the poll stopped. A new set (a new upload) polls again. */
  const [timedOutFor, setTimedOutFor] = useState<string | null>(null);
  const query = useQuery({
    queryKey: mediaKeys.list(api, exerciseId),
    queryFn: () => api.list(exerciseId),
    refetchInterval: (current) => {
      const key = pendingKeyOf(current.state.data);
      return key !== '' && key !== timedOutFor ? pollMs : false;
    },
  });
  const pendingKey = pendingKeyOf(query.data);
  const pollTimedOut = pendingKey !== '' && pendingKey === timedOutFor;

  useEffect(() => {
    if (pendingKey === '' || pollTimedOut) return;
    const handle = setTimeout(() => setTimedOutFor(pendingKey), pollMaxMs);
    return () => clearTimeout(handle);
  }, [pendingKey, pollTimedOut, pollMaxMs]);

  const { refetch } = query;
  const retryPoll = useCallback(() => {
    setTimedOutFor(null);
    void refetch();
  }, [refetch]);

  return { query, pollTimedOut, retryPoll };
}

export function useStorageUsage(api: ExerciseMediaApi) {
  const read = api.storage;
  return useQuery({
    queryKey: mediaKeys.storage,
    queryFn: () => {
      if (!read) throw new Error('This media API has no storage quota');
      return read();
    },
    enabled: read !== undefined,
  });
}
