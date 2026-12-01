import { describe, expect, it } from 'vitest';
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
} from '../postFilters';
import { ALL_MONTHS } from '../postView';
import type { HubPost } from '../../types';

function post(id: number, over: Partial<HubPost> = {}): HubPost {
  return {
    id,
    titulo: `P${id}`,
    status: 'enviado_cliente',
    scheduled_at: '2026-03-15T12:00:00',
    media: [],
    ...over,
  } as unknown as HubPost;
}
const withMedia = [{ id: 1, kind: 'image' }] as unknown as HubPost['media'];

const posts: HubPost[] = [
  post(1, { status: 'enviado_cliente', scheduled_at: '2026-03-20T12:00:00', media: withMedia }),
  post(2, { status: 'enviado_cliente', scheduled_at: '2026-03-10T12:00:00' }),
  post(3, { status: 'aprovado_cliente', scheduled_at: '2026-02-10T12:00:00', media: withMedia }),
  post(4, { status: 'correcao_cliente', scheduled_at: '2026-02-05T12:00:00' }),
  post(5, { status: 'rascunho', scheduled_at: '2026-01-05T12:00:00' }),
];

describe('postFilters', () => {
  it('defaults and active count', () => {
    expect(DEFAULT_POST_FILTERS).toEqual({ status: 'all', month: ALL_MONTHS, media: 'all' });
    expect(activeFilterCount(DEFAULT_POST_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_POST_FILTERS, status: 'enviado_cliente' })).toBe(1);
    expect(activeFilterCount({ status: 'aprovado_cliente', month: '2026-02', media: 'with' })).toBe(
      3,
    );
  });

  it('hides internal posts and sorts newest first', () => {
    expect(clientVisibleNewestFirst(posts).map((p) => p.id)).toEqual([1, 2, 3, 4]);
  });

  it('applyPostFilters combines the three filters', () => {
    const all = clientVisibleNewestFirst(posts);
    expect(applyPostFilters(all, DEFAULT_POST_FILTERS)).toHaveLength(4);
    expect(
      applyPostFilters(all, { status: 'enviado_cliente', month: '2026-03', media: 'with' }).map(
        (p) => p.id,
      ),
    ).toEqual([1]);
    expect(
      applyPostFilters(all, { ...DEFAULT_POST_FILTERS, media: 'without' }).map((p) => p.id),
    ).toEqual([2, 4]);
  });

  it('status counts respect month and media', () => {
    const all = clientVisibleNewestFirst(posts);
    expect(statusCounts(all, DEFAULT_POST_FILTERS)).toEqual({
      all: 4,
      enviado_cliente: 2,
      correcao_cliente: 1,
      aprovado_cliente: 1,
    });
    expect(statusCounts(all, { ...DEFAULT_POST_FILTERS, month: '2026-03', media: 'with' })).toEqual(
      { all: 1, enviado_cliente: 1, correcao_cliente: 0, aprovado_cliente: 0 },
    );
    // The status filter itself never narrows its own counts.
    expect(statusCounts(all, { ...DEFAULT_POST_FILTERS, status: 'aprovado_cliente' }).all).toBe(4);
  });

  it('media counts respect month and status', () => {
    const all = clientVisibleNewestFirst(posts);
    expect(mediaCounts(all, DEFAULT_POST_FILTERS)).toEqual({ with: 2, without: 2 });
    expect(mediaCounts(all, { ...DEFAULT_POST_FILTERS, month: '2026-02' })).toEqual({
      with: 1,
      without: 1,
    });
    expect(mediaCounts(all, { ...DEFAULT_POST_FILTERS, status: 'enviado_cliente' })).toEqual({
      with: 1,
      without: 1,
    });
  });

  it('month counts respect status and media, the list comes from every visible post', () => {
    const all = clientVisibleNewestFirst(posts);
    expect(monthOptions(all, DEFAULT_POST_FILTERS)).toEqual([
      { key: '2026-03', count: 2 },
      { key: '2026-02', count: 2 },
    ]);
    expect(monthOptions(all, { ...DEFAULT_POST_FILTERS, status: 'enviado_cliente' })).toEqual([
      { key: '2026-03', count: 2 },
      { key: '2026-02', count: 0 },
    ]);
    // The month filter does not narrow the month list.
    expect(monthOptions(all, { ...DEFAULT_POST_FILTERS, month: '2026-02' })).toHaveLength(2);
  });

  it('monthVanished', () => {
    const two = [
      { key: '2026-03', count: 1 },
      { key: '2026-02', count: 1 },
    ];
    expect(monthVanished(DEFAULT_POST_FILTERS, two)).toBe(false);
    expect(monthVanished({ ...DEFAULT_POST_FILTERS, month: '2026-02' }, two)).toBe(false);
    expect(monthVanished({ ...DEFAULT_POST_FILTERS, month: '2025-12' }, two)).toBe(true);
    expect(monthVanished({ ...DEFAULT_POST_FILTERS, month: '2026-02' }, [two[1]])).toBe(true);
    expect(monthVanished({ ...DEFAULT_POST_FILTERS, month: '2026-02' }, [])).toBe(true);
    expect(monthVanished(DEFAULT_POST_FILTERS, [])).toBe(false);
  });

  it('publishingRefetchInterval polls while a post is publishing', () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const res = (ps: HubPost[]) => ({ state: { data: { posts: ps } as never } });
    expect(
      publishingRefetchInterval(res([post(1, { status: 'agendado', scheduled_at: past })])),
    ).toBe(15000);
    expect(
      publishingRefetchInterval(res([post(1, { status: 'agendado', scheduled_at: future })])),
    ).toBe(false);
    expect(publishingRefetchInterval({ state: {} })).toBe(false);
  });
});
