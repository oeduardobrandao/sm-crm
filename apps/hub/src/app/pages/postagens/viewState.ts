import type { PostFilters } from '../../../lib/postFilters';

/**
 * What the Postagens list restores when the client comes back from a Post (ruling 4): the
 * filters, the page scroll and which older-posts cursor was loaded. Memory only, per Hub
 * token: lost on reload, never shared between two Hubs open in the same app.
 */
export interface PostagensView {
  filters: PostFilters;
  scrollY: number;
  startedCursor: string | null;
}

const views = new Map<string, PostagensView>();

export function readPostagensView(token: string): PostagensView | null {
  const view = views.get(token);
  return view ? { ...view, filters: { ...view.filters } } : null;
}

export function savePostagensView(token: string, view: PostagensView): void {
  views.set(token, { ...view, filters: { ...view.filters } });
}

/** Tests only. */
export function clearPostagensViews(): void {
  views.clear();
}
