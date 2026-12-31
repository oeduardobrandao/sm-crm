import type { TFunction } from 'i18next';
import {
  CONTENT_FORMAT_LABELS,
  PLATFORM_DEFS,
  PLATFORM_IDS,
  type PlatformId,
  DISPLAY_FORMAT_LABELS,
  displayFormat,
  type ContentFormat,
} from '@mesaas/platforms';
import type {
  EmProducaoReason,
  HubPost,
  HubPostMedia,
  PendingEditSuggestion,
  SuggestionField,
} from '../types';
import type { StatusToneKey } from '../theme';

export type { EmProducaoReason };

/** Statuses a client is allowed to see in the Hub (mirrors PostagensPage). */
export const VISIBLE_STATUSES = new Set<HubPost['status']>([
  'enviado_cliente',
  'aprovado_cliente',
  'correcao_cliente',
  'agendado',
  'postado',
  'falha_publicacao',
]);

export function isClientVisible(status: HubPost['status']): boolean {
  return VISIBLE_STATUSES.has(status);
}

/** Statuses the agency works in; hidden from the client unless the post is em produção. */
export const INTERNAL_STATUSES = new Set<HubPost['status']>([
  'rascunho',
  'revisao_interna',
  'aprovado_interno',
]);

type ProductionFields = { status: HubPost['status']; em_producao?: EmProducaoReason | null };

/** The client already saw this post and the agency is working on it again. */
export function isInProduction(p: ProductionFields): boolean {
  return !!p.em_producao && INTERNAL_STATUSES.has(p.status);
}

/** Post-level visibility: the status set plus in-production posts (read-only). */
export function isPostClientVisible(p: ProductionFields): boolean {
  return VISIBLE_STATUSES.has(p.status) || isInProduction(p);
}

/** Status key for labels: 'em_producao' for in-production posts, the DB status otherwise. */
export function clientStatusOf(p: ProductionFields): string {
  return isInProduction(p) ? 'em_producao' : p.status;
}

/**
 * Whether a post counts as "com mídia" for the Postagens media filter. A published post whose
 * files were swept (`media_autocleaned_at`) had media and still reads as a media post, so it
 * stays out of the text-only bucket.
 */
export function postHasMedia(post: Pick<HubPost, 'media' | 'media_autocleaned_at'>): boolean {
  return (post.media?.length ?? 0) > 0 || Boolean(post.media_autocleaned_at);
}

/** Media-first card selection, identical to the Postagens/Aprovações lists. */
export function pickPostCardKind(post: HubPost): 'instagram' | 'story' | 'text' {
  if ((post.media?.length ?? 0) === 0) return 'text';
  return post.tipo === 'stories' ? 'story' : 'instagram';
}

/** Client-facing labels shared by the post cards and the Mensagens hover preview.
 * (PostagensPage keeps a local copy with colors; these are the plain-text halves.) */
export const CLIENT_STATUS_LABELS: Record<string, string> = {
  enviado_cliente: 'Aguardando aprovação',
  aprovado_cliente: 'Aprovado',
  correcao_cliente: 'Correção solicitada',
  agendado: 'Agendado',
  publicando: 'Publicando…',
  postado: 'Publicado',
  falha_publicacao: 'Falha na publicação',
  em_producao: 'Em produção',
};

export const TIPO_LABELS: Record<HubPost['tipo'], string> = CONTENT_FORMAT_LABELS;

/** Translated equivalent of `CLIENT_STATUS_LABELS` — takes the caller's `t` (from
 * `useTranslation('hubPostCard')` or the `@mesaas/i18n` singleton) instead of a hook of
 * its own, so it works from both components and plain modules. */
export function getClientStatusLabel(t: TFunction, status: string): string {
  const labels: Record<string, string> = {
    enviado_cliente: t('hubPostCard:status.enviado_cliente', 'Aguardando aprovação'),
    aprovado_cliente: t('hubPostCard:status.aprovado_cliente', 'Aprovado'),
    correcao_cliente: t('hubPostCard:status.correcao_cliente', 'Correção solicitada'),
    agendado: t('hubPostCard:status.agendado', 'Agendado'),
    publicando: t('hubPostCard:status.publicando', 'Publicando…'),
    postado: t('hubPostCard:status.postado', 'Publicado'),
    falha_publicacao: t('hubPostCard:status.falha_publicacao', 'Falha na publicação'),
    em_producao: t('hubPostCard:status.em_producao', 'Em produção'),
  };
  return labels[status] ?? status;
}

/** Translated equivalent of `TIPO_LABELS` — see `getClientStatusLabel`. */
export function getTipoLabel(t: TFunction, tipo: string, orientacao?: string | null): string {
  const labels: Record<string, string> = {
    feed: t('hubPostCard:tipo.feed', CONTENT_FORMAT_LABELS.feed),
    reels: t('hubPostCard:tipo.reels', CONTENT_FORMAT_LABELS.reels),
    stories: t('hubPostCard:tipo.stories', CONTENT_FORMAT_LABELS.stories),
    carrossel: t('hubPostCard:tipo.carrossel', CONTENT_FORMAT_LABELS.carrossel),
    video_horizontal: t(
      'hubPostCard:tipo.video_horizontal',
      DISPLAY_FORMAT_LABELS.video_horizontal,
    ),
  };
  const format = displayFormat(tipo as ContentFormat, orientacao);
  return labels[format] ?? tipo;
}

/** Status colours shared by the tile pill and the dialog header (moved from PostagensPage). */
export const STATUS_COLORS: Record<string, string> = {
  enviado_cliente: '#f5a342',
  aprovado_cliente: '#3ecf8e',
  correcao_cliente: '#f55a42',
  agendado: '#42c8f5',
  publicando: '#E1306C',
  postado: '#525252',
  falha_publicacao: '#f55a42',
  em_producao: '#8b5cf6',
};

const STATUS_TONES: Record<string, StatusToneKey> = {
  enviado_cliente: 'wait',
  correcao_cliente: 'fix',
  falha_publicacao: 'fix',
  aprovado_cliente: 'ok',
  agendado: 'sched',
  publicando: 'sched',
  em_producao: 'prod',
  postado: 'done',
};

/** Pauta status tone (spec table "Status"). STATUS_COLORS keeps serving classic. */
export function statusTone(status: string): StatusToneKey {
  return STATUS_TONES[status] ?? 'done';
}

/**
 * Presentational-only state (not a DB status): an `agendado` post whose scheduled
 * time already passed is being published right now.
 */
export function getPostPublishState(p: {
  status: HubPost['status'];
  scheduled_at: string | null;
  em_producao?: EmProducaoReason | null;
}): string {
  if (isInProduction(p)) return 'em_producao';
  return p.status === 'agendado' && !!p.scheduled_at && new Date(p.scheduled_at) <= new Date()
    ? 'publicando'
    : p.status;
}

/**
 * Tile/strip image: the first slide by sort_order, which is what Instagram shows
 * in the feed. `cover_media` is only a fallback for payloads without `media`;
 * the legacy is_cover flag goes stale when slides are reordered.
 */
export function getPostCover(post: HubPost): HubPostMedia | null {
  return post.media?.[0] ?? post.cover_media ?? null;
}

/**
 * The caption the client actually sees: the explicit caption when non-empty,
 * otherwise the text after "LEGENDA" in `conteudo_plain`, otherwise the whole
 * `conteudo_plain`. Same rule the old cards used, kept in one place.
 */
export function deriveCaption(post: HubPost, igCaption: string | null): string {
  if (igCaption) return igCaption;
  const rawText = post.conteudo_plain ?? '';
  const legendaIdx = rawText.toUpperCase().indexOf('LEGENDA');
  return legendaIdx !== -1
    ? rawText
        .slice(legendaIdx + 'LEGENDA'.length)
        .replace(/^[:\s\n]+/, '')
        .trim()
    : rawText;
}

/**
 * The caption to show/edit while a suggestion may be pending. A suggestion's own caption wins
 * even when it is '' (the client cleared it): `deriveCaption` treats '' as missing and would
 * fall back to LEGENDA-derived body text, which a re-save would then submit as the caption.
 *
 * It wins only when the suggestion actually changed the caption (`ig_caption` in
 * `changed_fields`). Otherwise its stored caption is just the one the client saw when saving,
 * possibly stale after a team edit, and the live post is the truth.
 */
export function suggestionAwareCaption(
  post: HubPost,
  suggestion: PendingEditSuggestion | null,
): string {
  if (
    suggestion &&
    suggestion.suggested_ig_caption !== null &&
    suggestion.changed_fields?.includes('ig_caption')
  )
    return suggestion.suggested_ig_caption;
  return deriveCaption(post, post.ig_caption);
}

/**
 * A media post's full text is worth its own tab only when it says more than the caption
 * the Legenda tab already shows.
 */
export function hasDistinctPostText(post: HubPost): boolean {
  const body = (post.conteudo_plain ?? '').trim();
  if (!body) return false;
  // When the caption is derived from a LEGENDA marker inside the body itself (no explicit
  // ig_caption), the body-vs-caption comparison below always differs by construction — the
  // marker line alone is never part of the caption slice. In that case the tab is only worth
  // showing when there is real text before the marker; otherwise the body is just the caption
  // wearing a label, and the derived-caption comparison would wrongly call it distinct.
  if (!post.ig_caption) {
    const rawText = post.conteudo_plain ?? '';
    const legendaIdx = rawText.toUpperCase().indexOf('LEGENDA');
    if (legendaIdx !== -1) return rawText.slice(0, legendaIdx).trim() !== '';
  }
  return body !== deriveCaption(post, post.ig_caption).trim();
}

/**
 * The post's destinations in PLATFORM_IDS order. Old payloads without `targets` derive them
 * from the legacy `platform` column.
 */
export function postDestinations(post: Pick<HubPost, 'targets' | 'platform'>): PlatformId[] {
  if (post.targets) return PLATFORM_IDS.filter((id) => post.targets!.includes(id));
  const legacy: Record<NonNullable<HubPost['platform']>, PlatformId[]> = {
    instagram: ['instagram'],
    tiktok: ['tiktok'],
    both: ['instagram', 'tiktok'],
    other: ['geral'],
  };
  return legacy[post.platform ?? 'instagram'];
}

/** The destinations that publish on their own once the post is scheduled (not Geral). */
export function autoPublishDestinations(post: Pick<HubPost, 'targets' | 'platform'>): PlatformId[] {
  return postDestinations(post).filter((id) => PLATFORM_DEFS[id].autoPublish);
}

/**
 * The destinations whose captions the Hub shows, or null when the post should keep today's
 * single caption block: no destinations at all, or a payload too old to carry the Geral caption.
 */
export function resolvePostTargets(post: HubPost): PlatformId[] | null {
  const targets = postDestinations(post);
  if (targets.length === 0) return null;
  if (targets.includes('geral') && post.geral_caption === undefined) return null;
  return targets;
}

export interface DestinationCaption {
  platform: PlatformId;
  text: string;
}

export interface CaptionGroup {
  platforms: PlatformId[];
  text: string;
}

/**
 * The caption each destination shows (spec 2026-10-30-hub-captions-per-platform-design.md):
 * - Instagram: `igShown`, the caption the dialog already shows (LEGENDA fallback or pending
 *   suggestion included);
 * - TikTok: its own caption, else the raw Instagram one (`igRaw`), else '' — the publisher's
 *   rule (`tiktok_caption ?? ig_caption ?? ''`), so the client sees what TikTok posts;
 * - Geral: the destination's own caption, else ''.
 */
export function destinationCaptions(
  post: HubPost,
  targets: PlatformId[],
  igShown: string,
  igRaw: string | null,
): DestinationCaption[] {
  return targets.map((platform) => {
    if (platform === 'instagram') return { platform, text: igShown };
    if (platform === 'tiktok') return { platform, text: post.tiktok_caption ?? igRaw ?? '' };
    return { platform, text: post.geral_caption ?? '' };
  });
}

/** Destinations with the exact same caption share one group, in PLATFORM_IDS order. */
export function groupCaptions(captions: DestinationCaption[]): CaptionGroup[] {
  const groups: CaptionGroup[] = [];
  for (const { platform, text } of captions) {
    const group = groups.find((g) => g.text === text);
    if (group) group.platforms.push(platform);
    else groups.push({ platforms: [platform], text });
  }
  return groups;
}

/**
 * The raw TikTok and Geral captions the suggestion-aware view shows: the suggested value when
 * the suggestion changed that column (`changed_fields`), else the live post's. Same gating as
 * `suggestionAwareCaption`: a column the suggestion did not change holds a stale copy.
 */
export function suggestionAwareRawCaptions(
  post: HubPost,
  suggestion: PendingEditSuggestion | null,
): Pick<HubPost, 'tiktok_caption' | 'geral_caption'> {
  const changed = suggestion?.changed_fields ?? [];
  const pick = (
    column: 'tiktok_caption' | 'geral_caption',
    suggested: string | null | undefined,
  ): string | null | undefined =>
    changed.includes(column) && suggested != null ? suggested : post[column];
  return {
    tiktok_caption: pick('tiktok_caption', suggestion?.suggested_tiktok_caption),
    geral_caption: pick('geral_caption', suggestion?.suggested_geral_caption),
  };
}

/** The logical fields a suggestion changed, from its `changed_fields`, in display order. */
export function changedSuggestionFields(changedFields: string[] | undefined): SuggestionField[] {
  const changed = changedFields ?? [];
  const fields: SuggestionField[] = [];
  if (changed.includes('conteudo') || changed.includes('conteudo_plain')) fields.push('texto');
  if (changed.includes('ig_caption')) fields.push('legenda');
  if (changed.includes('tiktok_caption')) fields.push('legenda_tiktok');
  if (changed.includes('geral_caption')) fields.push('legenda_geral');
  return fields;
}

/** A caption group in the edit panel, with the suggestion fields saving it touches. */
export interface EditCaptionGroup extends CaptionGroup {
  fields: SuggestionField[];
}

/**
 * The fields each caption group writes (spec 2026-10-30, PR 2 "Hub"): Instagram is `legenda`,
 * Geral is `legenda_geral`, TikTok is `legenda_tiktok` except when its raw caption is null and
 * it shares the Instagram group: it keeps following the Instagram caption and is not touched.
 * TikTok alone with a null raw caption IS touched (null base). `rawTiktok` is the raw value the
 * editor opened with (the suggestion's when it changed it, else the post's).
 */
export function editCaptionGroups(
  groups: CaptionGroup[],
  rawTiktok: string | null | undefined,
): EditCaptionGroup[] {
  return groups.map((group) => {
    const fields: SuggestionField[] = [];
    for (const platform of group.platforms) {
      if (platform === 'instagram') fields.push('legenda');
      else if (platform === 'geral') fields.push('legenda_geral');
      else if (!(rawTiktok == null && group.platforms.includes('instagram')))
        fields.push('legenda_tiktok');
    }
    return { ...group, platforms: [...group.platforms], fields };
  });
}

export type PostSortDirection = 'asc' | 'desc';

/**
 * 'asc' is scheduled_at ascending, unscheduled last, `ordem` as the tiebreaker. 'desc' is the
 * exact reverse of that list, so unscheduled posts come first. Returns a copy.
 */
export function sortPostsByScheduled(posts: HubPost[], direction: PostSortDirection): HubPost[] {
  const asc = [...posts].sort((a, b) => {
    if (!a.scheduled_at && !b.scheduled_at) return a.ordem - b.ordem;
    if (!a.scheduled_at) return 1;
    if (!b.scheduled_at) return -1;
    return a.scheduled_at.localeCompare(b.scheduled_at) || a.ordem - b.ordem;
  });
  return direction === 'asc' ? asc : asc.reverse();
}

/** scheduled_at ascending, unscheduled last, `ordem` as the tiebreaker. Returns a copy. */
export function sortPostsChronologically(posts: HubPost[]): HubPost[] {
  return sortPostsByScheduled(posts, 'asc');
}

/**
 * scheduled_at descending (newest first), unscheduled last, `ordem` as the tiebreaker, so the
 * grid reads in the same order as the month dropdown (newest month first, "Sem data" last).
 * Returns a copy.
 */
export function sortPostsNewestFirst(posts: HubPost[]): HubPost[] {
  const scheduled = sortPostsByScheduled(
    posts.filter((p) => p.scheduled_at),
    'desc',
  );
  const unscheduled = sortPostsByScheduled(
    posts.filter((p) => !p.scheduled_at),
    'asc',
  );
  return [...scheduled, ...unscheduled];
}

/** Filter value meaning "no month filter". Never collides with a `YYYY-MM` key or `none`. */
export const ALL_MONTHS = 'all';
/** Bucket key for posts without a usable date. */
export const NO_MONTH = 'none';

/**
 * `YYYY-MM` of the date the Hub shows on the post (`scheduled_at`, the same field the tile
 * and dialog chips format), or `none`. Read in the viewer's local timezone because that is
 * what `formatDate` (toLocaleDateString without a timeZone) renders, so a post shown as
 * "30 de abr." is never filed under May just because its UTC instant crossed midnight.
 */
export function getPostMonthKey(post: { scheduled_at: string | null }): string {
  if (!post.scheduled_at) return NO_MONTH;
  const d = new Date(post.scheduled_at);
  if (Number.isNaN(d.getTime())) return NO_MONTH;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function countPostsByMonth(posts: { scheduled_at: string | null }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of posts) {
    const key = getPostMonthKey(p);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export interface PostMonthGroup {
  key: string;
  count: number;
}

/** One group per month with a post, newest month first; the dateless bucket goes last. */
export function groupPostsByMonth(posts: { scheduled_at: string | null }[]): PostMonthGroup[] {
  return [...countPostsByMonth(posts)]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => {
      if (a.key === NO_MONTH) return 1;
      if (b.key === NO_MONTH) return -1;
      return b.key.localeCompare(a.key);
    });
}

/** "Setembro de 2026" for `2026-09`: localized long month + year, first letter capitalized. */
export function formatMonthKey(key: string, lang: string): string {
  const [year, month] = key.split('-').map(Number);
  const label = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  );
  return label.charAt(0).toLocaleUpperCase(lang) + label.slice(1);
}

/** The local calendar month [first instant, first instant of next month), as ISO strings:
 * the same local-day bucketing PostCalendar uses to place posts. */
export function localMonthRange(year: number, month: number): { from: string; to: string } {
  return {
    from: new Date(year, month, 1).toISOString(),
    to: new Date(year, month + 1, 1).toISOString(),
  };
}

export type PostGlyph = 'carousel' | 'video' | 'story' | null;

/** Which type glyph a post tile shows (carousel, reel/video, story), or none. */
export function postGlyph(post: HubPost): PostGlyph {
  if (post.tipo === 'carrossel' || (post.media?.length ?? 0) > 1) return 'carousel';
  if (post.tipo === 'reels' || post.media?.[0]?.kind === 'video') return 'video';
  if (post.tipo === 'stories') return 'story';
  return null;
}
