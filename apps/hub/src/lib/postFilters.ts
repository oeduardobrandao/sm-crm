import type { StatusFilter } from '../components/StatusFilterChips';
import type { MediaFilter } from '../components/MediaFilterDropdown';
import type { MonthFilterOption } from '../components/MonthFilterDropdown';
import type { HubPost, HubPostsResponse } from '../types';
import {
  ALL_MONTHS,
  countPostsByMonth,
  getPostMonthKey,
  getPostPublishState,
  groupPostsByMonth,
  isPostClientVisible,
  postHasMedia,
  sortPostsNewestFirst,
} from './postView';

/** The three Postagens filters. Pure rules shared by the web page and the app screen. */
export interface PostFilters {
  status: StatusFilter;
  month: string;
  media: MediaFilter;
}

export const DEFAULT_POST_FILTERS: PostFilters = {
  status: 'all',
  month: ALL_MONTHS,
  media: 'all',
};

export function clientVisibleNewestFirst(posts: HubPost[]): HubPost[] {
  return sortPostsNewestFirst(posts.filter(isPostClientVisible));
}

const inMonth = (p: HubPost, f: PostFilters) =>
  f.month === ALL_MONTHS || getPostMonthKey(p) === f.month;
const inStatus = (p: HubPost, f: PostFilters) => f.status === 'all' || p.status === f.status;
const inMedia = (p: HubPost, f: PostFilters) =>
  f.media === 'all' || (f.media === 'with') === postHasMedia(p);

export function applyPostFilters(all: HubPost[], f: PostFilters): HubPost[] {
  return all.filter((p) => inStatus(p, f) && inMonth(p, f) && inMedia(p, f));
}

// The three filters are cross-faceted: each control's counts reflect the other two
// selections, so a chip or menu option never advertises posts the current combination hides.
export function statusCounts(all: HubPost[], f: PostFilters): Record<StatusFilter, number> {
  const scoped = all.filter((p) => inMonth(p, f) && inMedia(p, f));
  return {
    all: scoped.length,
    enviado_cliente: scoped.filter((p) => p.status === 'enviado_cliente').length,
    correcao_cliente: scoped.filter((p) => p.status === 'correcao_cliente').length,
    aprovado_cliente: scoped.filter((p) => p.status === 'aprovado_cliente').length,
  };
}

export function mediaCounts(all: HubPost[], f: PostFilters): { with: number; without: number } {
  const scoped = all.filter((p) => inMonth(p, f) && inStatus(p, f));
  const withMedia = scoped.filter(postHasMedia).length;
  return { with: withMedia, without: scoped.length - withMedia };
}

// Which months exist comes from every visible post (so choosing a status never removes the
// selected month from under the user); each month's count respects the other filters.
export function monthOptions(all: HubPost[], f: PostFilters): MonthFilterOption[] {
  const counts = countPostsByMonth(all.filter((p) => inStatus(p, f) && inMedia(p, f)));
  return groupPostsByMonth(all).map(({ key }) => ({ key, count: counts.get(key) ?? 0 }));
}

/**
 * The month dropdown unmounts itself with a single option, so a selected month that vanished
 * in a refetch would leave the grid empty with no control to clear it: reset to every month.
 */
export function monthVanished(f: PostFilters, options: MonthFilterOption[]): boolean {
  if (f.month === ALL_MONTHS) return false;
  return !(options.length > 1 && options.some((o) => o.key === f.month));
}

export function activeFilterCount(f: PostFilters): number {
  return (
    (f.status !== 'all' ? 1 : 0) + (f.month !== ALL_MONTHS ? 1 : 0) + (f.media !== 'all' ? 1 : 0)
  );
}

/** Poll while a post is mid-publishing so the client sees it flip to "Publicado". */
export function publishingRefetchInterval(query: {
  state: { data?: HubPostsResponse };
}): number | false {
  return (query.state.data?.posts ?? []).some((p) => getPostPublishState(p) === 'publicando')
    ? 15000
    : false;
}
