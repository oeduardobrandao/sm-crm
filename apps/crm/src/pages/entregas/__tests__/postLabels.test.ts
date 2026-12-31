import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import {
  getPostPublishState,
  TIPO_COLORS,
  TIPO_BADGE_COLORS,
  TIPO_ORDER,
  TIPO_LABELS,
  TIPO_LEGEND,
  FORMAT_ORDER,
  postFormat,
  buildTipoDayMarkers,
  getStatusAutomationHint,
  POST_STATUS_ORDER,
  STATUS_OWNER,
  STATUS_CLIENT_VISIBILITY,
  isVisibleToClient,
} from '../postLabels';
import { formatPostDateFull } from '@/utils/postDate';
import type { ClientePost } from '@/store/posts';

describe('tipo palette', () => {
  it('labels tipos neutrally, from the platform registry', () => {
    expect(TIPO_LABELS).toEqual({
      feed: 'Imagem',
      carrossel: 'Carrossel',
      reels: 'Vídeo vertical',
      video_horizontal: 'Vídeo horizontal',
      stories: 'Stories',
    });
  });

  it('uses the CRM palette, not the Hub palette', () => {
    expect(TIPO_COLORS).toEqual({
      feed: '#eab308',
      reels: '#E1306C',
      stories: '#42c8f5',
      carrossel: '#3ecf8e',
      video_horizontal: '#f97316',
    });
  });

  it('derives badge colors as text = solid hex, bg = hex + 25 alpha', () => {
    expect(TIPO_BADGE_COLORS.carrossel).toEqual({ bg: '#3ecf8e25', text: '#3ecf8e' });
    for (const tipo of FORMAT_ORDER) {
      expect(TIPO_BADGE_COLORS[tipo].text).toBe(TIPO_COLORS[tipo]);
      expect(TIPO_BADGE_COLORS[tipo].bg).toBe(`${TIPO_COLORS[tipo]}25`);
    }
  });

  it('orders tipos feed, carrossel, reels, stories', () => {
    expect(TIPO_ORDER).toEqual(['feed', 'carrossel', 'reels', 'stories']);
  });

  it('covers every tipo that has a label', () => {
    expect(Object.keys(TIPO_COLORS).sort()).toEqual(Object.keys(TIPO_LABELS).sort());
    expect([...FORMAT_ORDER].sort()).toEqual(Object.keys(TIPO_LABELS).sort());
  });

  it('lists the five display formats in the legend, video formats side by side', () => {
    expect(TIPO_LEGEND.map((l) => l.label)).toEqual([
      'Imagem',
      'Carrossel',
      'Vídeo vertical',
      'Vídeo horizontal',
      'Stories',
    ]);
  });

  it('derives the display format of a post, defaulting a missing orientation to vertical', () => {
    expect(postFormat({ tipo: 'reels', video_orientacao: 'horizontal' })).toBe('video_horizontal');
    expect(postFormat({ tipo: 'reels' })).toBe('reels');
    expect(postFormat({ tipo: 'reels', video_orientacao: null })).toBe('reels');
    expect(postFormat({ tipo: 'feed', video_orientacao: 'horizontal' })).toBe('feed');
  });
});

describe('getPostPublishState', () => {
  // ─── Pre-existing behavior (IG-only / no platform info) — must stay unchanged ──

  it('returns the raw status for non-agendado posts', () => {
    expect(getPostPublishState({ status: 'aprovado_cliente', scheduled_at: null })).toBe(
      'aprovado_cliente',
    );
  });

  it('returns agendado when scheduled_at is in the future', () => {
    expect(getPostPublishState({ status: 'agendado', scheduled_at: '2099-01-01T00:00:00Z' })).toBe(
      'agendado',
    );
  });

  it('returns publicando when scheduled_at is due', () => {
    expect(getPostPublishState({ status: 'agendado', scheduled_at: '2000-01-01T00:00:00Z' })).toBe(
      'publicando',
    );
  });

  it('returns agendado when scheduled_at is missing', () => {
    expect(getPostPublishState({ status: 'agendado', scheduled_at: null })).toBe('agendado');
  });

  // ─── TikTok extension ────────────────────────────────────────────────────────

  it.each(['initiated', 'processing'] as const)(
    'returns publicando for platform tiktok when tiktok_publish_status is %s, even if not due',
    (s) => {
      expect(
        getPostPublishState({
          status: 'agendado',
          scheduled_at: '2099-01-01T00:00:00Z',
          platform: 'tiktok',
          tiktok_publish_status: s,
        }),
      ).toBe('publicando');
    },
  );

  it('returns publicando for platform both when tiktok_publish_status is processing, even if not due', () => {
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2099-01-01T00:00:00Z',
        platform: 'both',
        tiktok_publish_status: 'processing',
      }),
    ).toBe('publicando');
  });

  it('returns agendado for platform tiktok when tiktok_publish_status is null and not due', () => {
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2099-01-01T00:00:00Z',
        platform: 'tiktok',
        tiktok_publish_status: null,
      }),
    ).toBe('agendado');
  });

  it('ignores tiktok_publish_status for platform instagram', () => {
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2099-01-01T00:00:00Z',
        platform: 'instagram',
        tiktok_publish_status: 'processing',
      }),
    ).toBe('agendado');
  });

  it('ignores tiktok_publish_status when platform is undefined (defaults to instagram)', () => {
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2099-01-01T00:00:00Z',
        tiktok_publish_status: 'processing',
      }),
    ).toBe('agendado');
  });

  it('does not treat failed or published tiktok_publish_status as publicando', () => {
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2099-01-01T00:00:00Z',
        platform: 'tiktok',
        tiktok_publish_status: 'failed',
      }),
    ).toBe('agendado');
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2099-01-01T00:00:00Z',
        platform: 'tiktok',
        tiktok_publish_status: 'published',
      }),
    ).toBe('agendado');
  });

  it('due scheduled_at still wins even when tiktok_publish_status would say otherwise', () => {
    expect(
      getPostPublishState({
        status: 'agendado',
        scheduled_at: '2000-01-01T00:00:00Z',
        platform: 'tiktok',
        tiktok_publish_status: 'failed',
      }),
    ).toBe('publicando');
  });
});

type P = Pick<ClientePost, 'id' | 'tipo' | 'video_orientacao' | 'scheduled_at'>;
// Local-noon timestamps keep the assertions timezone-independent.
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0).toISOString();

describe('buildTipoDayMarkers', () => {
  it('returns an empty map for no posts', () => {
    expect(buildTipoDayMarkers([]).size).toBe(0);
  });

  it('skips posts with no scheduled_at', () => {
    const posts: P[] = [{ id: 1, tipo: 'feed', scheduled_at: null }];
    expect(buildTipoDayMarkers(posts).size).toBe(0);
  });

  it('emits one dot per distinct tipo, not per post', () => {
    const posts: P[] = [
      { id: 1, tipo: 'feed', scheduled_at: at(2026, 7, 24) },
      { id: 2, tipo: 'feed', scheduled_at: at(2026, 7, 24) },
      { id: 3, tipo: 'feed', scheduled_at: at(2026, 7, 24) },
    ];
    const marker = buildTipoDayMarkers(posts).get('2026-07-24');
    expect(marker?.colors).toEqual(['#eab308']);
    expect(marker?.label).toBe('3 Imagem');
  });

  it('orders dots feed, carrossel, reels, stories regardless of input order', () => {
    const posts: P[] = [
      { id: 1, tipo: 'stories', scheduled_at: at(2026, 7, 24) },
      { id: 2, tipo: 'reels', scheduled_at: at(2026, 7, 24) },
      { id: 3, tipo: 'feed', scheduled_at: at(2026, 7, 24) },
      { id: 4, tipo: 'carrossel', scheduled_at: at(2026, 7, 24) },
    ];
    const marker = buildTipoDayMarkers(posts).get('2026-07-24');
    expect(marker?.colors).toEqual(['#eab308', '#3ecf8e', '#E1306C', '#42c8f5']);
    expect(marker?.label).toBe('1 Imagem · 1 Carrossel · 1 Vídeo vertical · 1 Stories');
  });

  it('counts vertical and horizontal video apart', () => {
    const posts: P[] = [
      { id: 1, tipo: 'reels', video_orientacao: 'horizontal', scheduled_at: at(2026, 7, 24) },
      { id: 2, tipo: 'reels', video_orientacao: 'vertical', scheduled_at: at(2026, 7, 24) },
    ];
    const marker = buildTipoDayMarkers(posts).get('2026-07-24');
    expect(marker?.colors).toEqual(['#E1306C', '#f97316']);
    expect(marker?.label).toBe('1 Vídeo vertical · 1 Vídeo horizontal');
  });

  describe('local vs UTC day keys', () => {
    // A local-time key and a `toISOString().slice(0, 10)` key only diverge when the process
    // offset is non-zero. CI runners default to TZ=UTC, where the two coincide — so without
    // pinning an offset here this test would be inert in exactly the environment that gates
    // merges. Pin UTC-3 (no DST year-round) so local 23:00 lands on the NEXT UTC day.
    const realTZ = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = 'America/Sao_Paulo';
    });
    afterAll(() => {
      process.env.TZ = realTZ;
    });

    it('groups by local date, not UTC date', () => {
      // Local 2026-07-24 23:00 at UTC-3 is 2026-07-25T02:00:00.000Z. A UTC-based key would
      // land on '2026-07-25'; the correct local-date grouping keys it '2026-07-24'.
      const posts: P[] = [
        { id: 1, tipo: 'feed', scheduled_at: new Date(2026, 6, 24, 23, 0, 0).toISOString() },
      ];
      const keys = [...buildTipoDayMarkers(posts).keys()];
      expect(keys).toEqual(['2026-07-24']);
    });
  });

  it('separates distinct days', () => {
    const posts: P[] = [
      { id: 1, tipo: 'feed', scheduled_at: at(2026, 7, 24) },
      { id: 2, tipo: 'reels', scheduled_at: at(2026, 7, 25) },
    ];
    const map = buildTipoDayMarkers(posts);
    expect(map.get('2026-07-24')?.colors).toEqual(['#eab308']);
    expect(map.get('2026-07-25')?.colors).toEqual(['#E1306C']);
  });

  it('excludes the post being edited so it does not warn about itself', () => {
    const posts: P[] = [
      { id: 1, tipo: 'feed', scheduled_at: at(2026, 7, 24) },
      { id: 2, tipo: 'reels', scheduled_at: at(2026, 7, 24) },
    ];
    const marker = buildTipoDayMarkers(posts, { excludePostId: 1 }).get('2026-07-24');
    expect(marker?.colors).toEqual(['#E1306C']);
    expect(marker?.label).toBe('1 Vídeo vertical');
  });

  it('drops a day entirely when the excluded post was its only one', () => {
    const posts: P[] = [{ id: 1, tipo: 'feed', scheduled_at: at(2026, 7, 24) }];
    expect(buildTipoDayMarkers(posts, { excludePostId: 1 }).size).toBe(0);
  });
});

describe('status ownership', () => {
  it('assigns every canonical status an owner', () => {
    expect(Object.keys(STATUS_OWNER).sort()).toEqual([...POST_STATUS_ORDER].sort());
  });

  it('marks only the statuses the CRM user actually sets as theirs', () => {
    const byOwner = (owner: string) => POST_STATUS_ORDER.filter((s) => STATUS_OWNER[s] === owner);

    expect(byOwner('cliente')).toEqual(['aprovado_cliente', 'correcao_cliente']);
    expect(byOwner('sistema')).toEqual(['postado', 'falha_publicacao']);
    // Everything else is a decision made in the CRM.
    expect(byOwner('equipe')).toHaveLength(POST_STATUS_ORDER.length - 4);
  });
});

describe('getStatusAutomationHint', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const past = new Date(Date.now() - 86_400_000).toISOString();

  it('names the publish date for an armed scheduled post', () => {
    const hint = getStatusAutomationHint({ status: 'agendado', scheduled_at: future });
    expect(hint).toMatch(/Publica sozinho em/);
    expect(hint).toContain(formatPostDateFull(future));
  });

  it('falls back to generic copy when a scheduled post has no date', () => {
    const hint = getStatusAutomationHint({ status: 'agendado', scheduled_at: null });
    expect(hint).toMatch(/Publica sozinho na data agendada/);
  });

  it('switches to the in-flight sentence once the scheduled time has passed', () => {
    expect(getStatusAutomationHint({ status: 'agendado', scheduled_at: past })).toMatch(
      /Publicando agora/,
    );
  });

  it('explains that the client, not the user, moves a post out of enviado_cliente', () => {
    expect(getStatusAutomationHint({ status: 'enviado_cliente' })).toMatch(
      /muda sozinho quando ele aprovar/,
    );
  });

  it('says a failed publish is retried automatically', () => {
    expect(getStatusAutomationHint({ status: 'falha_publicacao' })).toMatch(/até 3 vezes/);
  });

  it('returns null for the statuses where nothing happens on its own', () => {
    for (const status of ['rascunho', 'revisao_interna', 'aprovado_interno', 'postado'] as const) {
      expect(getStatusAutomationHint({ status })).toBeNull();
    }
  });
});

describe('client visibility', () => {
  it('covers every canonical status', () => {
    expect(Object.keys(STATUS_CLIENT_VISIBILITY).sort()).toEqual([...POST_STATUS_ORDER].sort());
  });

  it('keeps the three pre-send statuses internal and everything after them visible', () => {
    expect(POST_STATUS_ORDER.filter((s) => !isVisibleToClient(s))).toEqual([
      'rascunho',
      'revisao_interna',
      'aprovado_interno',
    ]);
  });

  it('is sticky from enviado_cliente onward — including a failed publish', () => {
    // A post that failed to publish has already been in the client's portal for a
    // while; hiding it again on failure would be a surprise, so the rule keeps it up.
    const sendIdx = POST_STATUS_ORDER.indexOf('enviado_cliente');
    for (const status of POST_STATUS_ORDER.slice(sendIdx)) {
      expect(isVisibleToClient(status)).toBe(true);
    }
    expect(isVisibleToClient('falha_publicacao')).toBe(true);
  });

  it('matches the rule the drawer used to inline as isExternallyVisible', () => {
    const legacy = (s: string) =>
      s === 'enviado_cliente' ||
      s === 'aprovado_cliente' ||
      s === 'correcao_cliente' ||
      s === 'agendado' ||
      s === 'postado' ||
      s === 'falha_publicacao';
    for (const status of POST_STATUS_ORDER) {
      expect(isVisibleToClient(status)).toBe(legacy(status));
    }
  });
});
