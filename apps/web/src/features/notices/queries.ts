/**
 * TanStack Query hooks of the notice bell. Keys start with `['notices', ...]`, so one invalidation
 * reads the count and the lists again after a read action.
 */
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { NoticeListTab } from '@personallife/contracts';
import { useEffect } from 'react';
import { getContainer } from '../../services/container.ts';
import { noticesApi } from './api.ts';

export const noticeKeys = {
  all: ['notices'] as const,
  count: ['notices', 'count'] as const,
  list: (tab: NoticeListTab) => ['notices', 'list', tab] as const,
};

/** The count polls every minute and when the window gets the focus again (step 5 of the plan). */
export const NOTICE_COUNT_INTERVAL_MS = 60_000;

function api() {
  return noticesApi(getContainer().http);
}

/** Sends a failed query to the telemetry one time for each new error (no silent failure). */
function useReportError(query: Pick<UseQueryResult, 'error'>, component: string) {
  const { error } = query;
  useEffect(() => {
    if (error) getContainer().telemetry.trackError(error, { component });
  }, [error, component]);
}

export function useNoticeCount() {
  const query = useQuery({
    queryKey: noticeKeys.count,
    queryFn: () => api().count(),
    refetchInterval: NOTICE_COUNT_INTERVAL_MS,
    refetchOnWindowFocus: true,
  });
  useReportError(query, 'NoticeBell.count');
  return query;
}

export function useNoticeList(tab: NoticeListTab) {
  const query = useInfiniteQuery({
    queryKey: noticeKeys.list(tab),
    queryFn: ({ pageParam }) => api().list(tab, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Each open of the panel reads the list again.
    staleTime: 0,
  });
  useReportError(query, 'NoticeBell.list');
  return query;
}

function useInvalidateNotices() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: noticeKeys.all });
}

export function useMarkNoticeRead() {
  const invalidate = useInvalidateNotices();
  return useMutation({
    mutationFn: (id: string) => api().markRead(id),
    onSettled: invalidate,
  });
}

export function useMarkAllNoticesRead() {
  const invalidate = useInvalidateNotices();
  return useMutation({
    mutationFn: () => api().markAllRead(),
    onSettled: invalidate,
  });
}
