import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal } from 'lucide-react';
import { Cell, GroupedList, LargeTitleHeader, PhoneFiltersSheet } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { useHubPosts } from '../../hooks/useHubPosts';
import { HUB_POSTS_KEY } from '../../queries';
import { ALL_MONTHS, NO_MONTH, formatMonthKey, pickPostCardKind } from '../../lib/postView';
import {
  DEFAULT_POST_FILTERS,
  activeFilterCount,
  applyPostFilters,
  clientVisibleNewestFirst,
  mediaCounts,
  monthOptions,
  monthVanished,
  publishingRefetchInterval,
  statusCounts,
  type PostFilters,
} from '../../lib/postFilters';
import { getScrollY, onScroll, scrollToY } from '../ui/scroller';
import { readPostagensView, savePostagensView } from './postagens/viewState';
import { buildSections } from './postagens/postagensFilterSections';
import { PostGridTile } from './postagens/PostGridTile';
import { StoriesStrip } from './postagens/StoriesStrip';

/**
 * The Postagens list in app mode: stories strip, a three-column grid and a filters sheet.
 * Its view (filters, scroll, older posts loaded) survives a trip to the Post screen (ruling 4).
 * No writes here, so staff sees the same screen.
 */
export function PostagensAppPage() {
  const { t, i18n } = useTranslation('hubApp');
  const { t: tPosts } = useTranslation('hubPosts');
  const { token, workspace } = useHub();
  const qc = useQueryClient();
  const base = `/${workspace}/hub/${compactHubToken(token)}/postagens`;

  // Read once: the stored view seeds this mount only.
  const [saved] = useState(() => readPostagensView(token));
  const [filters, setFilters] = useState<PostFilters>(saved?.filters ?? DEFAULT_POST_FILTERS);
  const [sheetOpen, setSheetOpen] = useState(false);
  const filterBtn = useRef<HTMLButtonElement>(null);

  const {
    data,
    posts,
    isLoading,
    isError,
    loadOlder,
    hasOlder,
    isLoadingOlder,
    olderError,
    startedCursor,
  } = useHubPosts(token, {
    history: true,
    refetchInterval: publishingRefetchInterval,
    resumeCursor: saved?.startedCursor ?? null,
  });
  const fatal = isError && data === undefined;

  const allVisible = useMemo(() => clientVisibleNewestFirst(posts), [posts]);
  const visible = useMemo(() => applyPostFilters(allVisible, filters), [allVisible, filters]);
  const monthOpts = useMemo(() => monthOptions(allVisible, filters), [allVisible, filters]);
  const stories = visible.filter((p) => pickPostCardKind(p) === 'story');
  const tiles = visible.filter((p) => pickPostCardKind(p) !== 'story');
  const active = activeFilterCount(filters);

  // A refetch can delete the selected month's last post: fall back to every month so the grid
  // never sits empty behind a filter the sheet no longer offers (Review Focus 1). Only judged
  // on loaded data: before the shell arrives, or while resumed history refetches, a stored
  // month would look vanished.
  useEffect(() => {
    if (data === undefined || isLoadingOlder) return;
    if (monthVanished(filters, monthOpts)) setFilters((f) => ({ ...f, month: ALL_MONTHS }));
  }, [data, isLoadingOlder, filters, monthOpts]);

  // ---- View store: latest values in refs, saved on filter change and on unmount. ----
  const scrollRef = useRef(saved?.scrollY ?? 0);
  const filtersRef = useRef(filters);
  const cursorRef = useRef<string | null>(saved?.startedCursor ?? null);
  const hasData = data !== undefined;
  const olderCursor = data?.olderCursor ?? null;
  useLayoutEffect(() => {
    filtersRef.current = filters;
    // The hook returns the started cursor raw; it only means "history is on" when it matches
    // the shell's current cursor. Without shell data yet, keep whatever was stored.
    if (hasData) {
      cursorRef.current =
        startedCursor !== null && startedCursor === olderCursor ? startedCursor : null;
    }
  });

  const firstFilters = useRef(true);
  useEffect(() => {
    if (firstFilters.current) {
      firstFilters.current = false;
      return;
    }
    savePostagensView(token, {
      filters,
      scrollY: scrollRef.current,
      startedCursor: cursorRef.current,
    });
  }, [token, filters]);

  // Layout effect so the listener is gone before the next screen's DOM can clamp the scroll.
  useLayoutEffect(() => {
    const unsubscribe = onScroll(() => {
      scrollRef.current = getScrollY();
    });
    return () => {
      unsubscribe();
      savePostagensView(token, {
        filters: filtersRef.current,
        scrollY: scrollRef.current,
        startedCursor: cursorRef.current,
      });
    };
  }, [token]);

  // Restore the scroll once, after the grid (and any resumed history) has rendered. Layout
  // effect: the restored position is painted in the first frame, no flash at the top.
  const restored = useRef(false);
  const ready = data !== undefined && !isLoadingOlder;
  useLayoutEffect(() => {
    if (restored.current || !ready) return;
    restored.current = true;
    // Unconditional, 0 included: the shell's ScrollReset already ran, and a saved top is a
    // position too.
    if (saved) scrollToY(saved.scrollY);
  }, [ready, saved]);

  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const sections = buildSections({
    filters,
    setFilters,
    statusCounts: statusCounts(allVisible, filters),
    mediaCounts: mediaCounts(allVisible, filters),
    monthOptions: monthOpts,
    t,
    monthLabel: (key) =>
      key === NO_MONTH ? tPosts('postagens.monthFilter.none') : formatMonthKey(key, dateLang),
  });

  let body = null;
  if (fatal) {
    body = (
      <GroupedList aria-label={tPosts('postagens.loadError')}>
        <Cell
          label={tPosts('postagens.loadError')}
          subtitle={t('posts.retry')}
          onClick={() => void qc.refetchQueries({ queryKey: [HUB_POSTS_KEY, token], exact: true })}
        />
      </GroupedList>
    );
  } else if (!isLoading && allVisible.length === 0) {
    body = (
      <p className="hub-app-posts__empty">
        {hasOlder ? tPosts('postagens.emptyRecent') : tPosts('postagens.empty')}
      </p>
    );
  } else if (!isLoading) {
    body = (
      <>
        <div className="hub-app-posts__toolbar">
          <button
            ref={filterBtn}
            type="button"
            className="hub-app-posts__filter-btn"
            onClick={() => setSheetOpen(true)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            {active > 0 ? t('posts.filtersActive', { count: active }) : t('posts.filters')}
          </button>
          <span className="hub-app-posts__count">
            {t('posts.count', { count: visible.length })}
          </span>
        </div>
        {visible.length === 0 ? (
          <p className="hub-app-posts__empty">{tPosts('postagens.noResults')}</p>
        ) : (
          <>
            <StoriesStrip posts={stories} base={base} />
            {tiles.length > 0 && (
              <ul className="hub-app-grid" data-testid="postagens-grid">
                {tiles.map((p) => (
                  <li key={p.id}>
                    <PostGridTile post={p} href={`${base}/${p.id}`} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <PhoneFiltersSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          title={t('posts.filters')}
          sections={sections}
          activeCount={active}
          onClear={() => setFilters(DEFAULT_POST_FILTERS)}
          resultCount={visible.length}
          returnFocusRef={filterBtn}
        />
      </>
    );
  }

  return (
    <div>
      <LargeTitleHeader title={tPosts('postagens.title')} />
      {body}
      {!isLoading && !fatal && hasOlder && (
        <GroupedList aria-label={tPosts('postagens.loadOlder')}>
          <Cell
            label={
              isLoadingOlder
                ? tPosts('postagens.loadingOlder')
                : olderError
                  ? tPosts('postagens.retryOlder')
                  : tPosts('postagens.loadOlder')
            }
            subtitle={olderError && !isLoadingOlder ? tPosts('postagens.olderError') : undefined}
            disabled={isLoadingOlder}
            onClick={loadOlder}
          />
        </GroupedList>
      )}
    </div>
  );
}
