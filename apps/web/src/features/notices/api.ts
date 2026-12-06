/**
 * Typed calls of the notice bell over the http client of the container (the routes of
 * `packages/api-client` `api.notices`). The contracts validate every response.
 */
import { NoticeCountDto, NoticeListDto, type NoticeListTab } from '@personallife/contracts';
import type { HttpClient } from '../../services/http.ts';
import { queryString } from '../../services/query-string.ts';

export const NOTICE_PAGE_SIZE = 20;

export function noticesApi(http: HttpClient) {
  return {
    count: () => http.get('/v1/notices/count', { schema: NoticeCountDto }),
    list: (tab: NoticeListTab, cursor?: string) =>
      http.get(`/v1/notices${queryString({ tab, cursor, limit: NOTICE_PAGE_SIZE })}`, {
        schema: NoticeListDto,
      }),
    markRead: (id: string) => http.post<void>(`/v1/notices/${id}/read`),
    markAllRead: () => http.post<void>('/v1/notices/read-all'),
  };
}
