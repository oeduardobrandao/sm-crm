import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getScheduledPosts,
  getInstagramAccountStatuses,
  type IgAccountStatus,
  type ScheduledPost,
} from '../../../store';
import { monthRangeISO, bucketByLocalDay } from './scheduledPostsUtils';
import { getPostPublishState } from '../postLabels';

/**
 * Workspace-wide scheduled posts for `month`, bucketed by local day, plus a
 * client-scoped Instagram account-status map for inline publish gating.
 *
 * `enabled` MUST be passed explicitly: CalendarView is mounted for the whole
 * Calendar tab regardless of its internal mode, so mounting alone does not gate
 * the fetch. Pass `mode === 'publicacoes'`.
 *
 * `filterPosts` (the page's Publicações filters) runs before the day bucketing,
 * so the cell counts and the day panel show only the matching posts. The
 * Instagram status lookup still covers every client of the month.
 */
export function useScheduledPosts(
  month: Date,
  enabled: boolean,
  filterPosts?: (posts: ScheduledPost[]) => ScheduledPost[],
) {
  const { startISO, endISO } = monthRangeISO(month);

  const postsQuery = useQuery({
    queryKey: ['scheduled-posts', startISO, endISO],
    queryFn: () => getScheduledPosts(startISO, endISO),
    enabled,
    // While any post is mid-publishing (agendado + scheduled time passed), poll so
    // the calendar flips to "Postado" on its own. Stops once nothing is publishing.
    refetchInterval: (query) =>
      (query.state.data ?? []).some((p) => getPostPublishState(p) === 'publicando') ? 15000 : false,
  });

  const posts = useMemo(() => postsQuery.data ?? [], [postsQuery.data]);

  const clientIds = useMemo(
    () =>
      Array.from(
        new Set(posts.map((p) => p.cliente_id).filter((id): id is number => id != null)),
      ).sort((a, b) => a - b),
    [posts],
  );

  const igQuery = useQuery({
    queryKey: ['ig-account-statuses', clientIds.join(',')],
    queryFn: () => getInstagramAccountStatuses(clientIds),
    enabled: enabled && !postsQuery.isLoading && clientIds.length > 0,
  });

  const byDay = useMemo(
    () => bucketByLocalDay(filterPosts ? filterPosts(posts) : posts),
    [posts, filterPosts],
  );

  const igStatuses = useMemo(
    () => igQuery.data ?? new Map<number, IgAccountStatus>(),
    [igQuery.data],
  );

  return {
    byDay,
    igStatuses,
    isLoading: postsQuery.isLoading,
  };
}
