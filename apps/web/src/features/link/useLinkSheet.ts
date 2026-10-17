import { useQuery } from '@tanstack/react-query';
import { LinkSheetResponse } from '@personallife/contracts/links';
import type { Container } from '../../services/container.ts';

/** Query key prefix of the link data. The token is part of the key so two links never share a cache. */
export const linkSheetQueryKey = ['link', 'sheet'] as const;
export const linkHistoryQueryKey = ['link', 'history'] as const;

export function useLinkSheet(container: Container, token: string) {
  return useQuery({
    queryKey: [...linkSheetQueryKey, token],
    queryFn: () => container.http.get('/v1/link/sheet', { schema: LinkSheetResponse }),
    // Offline: keep the cached sheet; the service worker also serves it stale-while-revalidate.
    networkMode: 'offlineFirst',
    staleTime: 60_000,
  });
}
