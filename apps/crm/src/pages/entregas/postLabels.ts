import {
  CONTENT_FORMATS,
  DISPLAY_FORMATS,
  displayFormat,
  type ContentFormat,
  type DisplayFormat,
} from '@mesaas/platforms';
import { i18n } from '@mesaas/i18n';
import { formatPostDateFull } from '@/utils/postDate';
import type { ClientePost, WorkflowPost } from '../../store';

/**
 * A label map whose values are resolved through i18n on every read (enumerable getters
 * over a fixed key list), so it follows the UI language instead of freezing at module
 * load. Unknown keys stay `undefined`, which keeps `MAP[x] ?? fallback` working.
 */
export function lazyLabels<K extends string>(
  keys: readonly K[],
  keyFor: (k: K) => string,
): Record<K, string> {
  const o = {} as Record<K, string>;
  for (const k of keys) {
    Object.defineProperty(o, k, { enumerable: true, get: () => i18n.t(keyFor(k)) });
  }
  return o;
}

/** Rótulos neutros de formato de exibição (registro de plataformas). O valor gravado continua
 *  sendo o tipo; `video_horizontal` só existe na tela. */
export const TIPO_LABELS: Record<DisplayFormat, string> = lazyLabels(
  DISPLAY_FORMATS,
  (k) => `entregas:shared.tipo.${k}`,
);

export const TIPO_COLORS: Record<DisplayFormat, string> = {
  feed: '#eab308',
  reels: '#E1306C',
  video_horizontal: '#f97316',
  stories: '#42c8f5',
  carrossel: '#3ecf8e',
};

/** Fixed render order, so a day looks identical across refetches. */
export const FORMAT_ORDER: readonly DisplayFormat[] = DISPLAY_FORMATS;

/** Stored tipos, for pickers that write the `tipo` column. */
export const TIPO_ORDER = CONTENT_FORMATS satisfies readonly WorkflowPost['tipo'][];

export function postFormat(p: {
  tipo: ContentFormat;
  video_orientacao?: string | null;
}): DisplayFormat {
  return displayFormat(p.tipo, p.video_orientacao);
}

/** Badge pair: solid text color over a 25-alpha tint of itself. */
export const TIPO_BADGE_COLORS: Record<DisplayFormat, { bg: string; text: string }> =
  Object.fromEntries(
    FORMAT_ORDER.map((format) => [
      format,
      { bg: `${TIPO_COLORS[format]}25`, text: TIPO_COLORS[format] },
    ]),
  ) as Record<DisplayFormat, { bg: string; text: string }>;

export const PLATFORM_LABELS: Record<NonNullable<WorkflowPost['platform']>, string> = lazyLabels(
  ['instagram', 'tiktok', 'both', 'other'] as const,
  (k) => `entregas:shared.platform.${k}`,
);

/** Pipeline order of post statuses — column order for the Publicações kanban
 *  and sort order for status columns. */
export const POST_STATUS_ORDER = [
  'rascunho',
  'revisao_interna',
  'aprovado_interno',
  'enviado_cliente',
  'aprovado_cliente',
  'correcao_cliente',
  'agendado',
  'postado',
  'falha_publicacao',
] as const satisfies readonly WorkflowPost['status'][];

export const STATUS_LABELS: Record<WorkflowPost['status'], string> = lazyLabels(
  POST_STATUS_ORDER,
  (k) => `entregas:shared.status.${k}`,
);

export const STATUS_CLASS: Record<WorkflowPost['status'], string> = {
  rascunho: 'post-status--rascunho',
  revisao_interna: 'post-status--revisao',
  aprovado_interno: 'post-status--aprovado-interno',
  enviado_cliente: 'post-status--enviado',
  aprovado_cliente: 'post-status--aprovado-cliente',
  correcao_cliente: 'post-status--correcao',
  agendado: 'post-status--agendado',
  postado: 'post-status--postado',
  falha_publicacao: 'status-danger',
};

/**
 * Statuses driven entirely by machinery (the publish cron, Instagram/TikTok) —
 * once a post reaches one of these, moving it by hand in the CRM is blocked.
 * Single source for both drag guards that read it: CalendarGrid's calendar
 * drag (which re-exports these two below) and the Publicações kanban's card
 * drag/column drop guard.
 */
export const LOCKED_STATUSES = new Set<WorkflowPost['status']>([
  'agendado',
  'postado',
  'falha_publicacao',
]);

export const LOCKED_TOOLTIPS: Record<string, string> = lazyLabels(
  ['agendado', 'postado', 'falha_publicacao'] as const,
  (k) => `entregas:shared.lockedTooltip.${k}`,
);

/**
 * A presentational-only state, NOT a DB status. A post is "publicando" once it is
 * `agendado` and its scheduled time has passed — the publish cron is actively
 * working on it. Derived from existing fields (no new columns); kept out of the
 * `WorkflowPost['status']`-typed maps above so those stay aligned with the DB enum.
 */
export type PostPublishState = 'publicando' | WorkflowPost['status'];

export function getPostPublishState(p: {
  status: WorkflowPost['status'];
  scheduled_at?: string | null;
  platform?: WorkflowPost['platform'];
  tiktok_publish_status?: WorkflowPost['tiktok_publish_status'];
}): PostPublishState {
  if (p.status !== 'agendado') return p.status;
  const isDue = !!p.scheduled_at && new Date(p.scheduled_at) <= new Date();
  // Extends the original due-time-only derivation: a tiktok/both post is also
  // "publicando" once its TikTok side has been claimed by the cron (initiated/processing),
  // even if the shared scheduled_at hasn't ticked over yet on a slow poll cycle.
  const targetsTikTok = p.platform === 'tiktok' || p.platform === 'both';
  const tiktokPublishing =
    targetsTikTok &&
    (p.tiktok_publish_status === 'initiated' || p.tiktok_publish_status === 'processing');
  return isDue || tiktokPublishing ? 'publicando' : 'agendado';
}

export const PUBLISH_STATE_LABELS: Record<PostPublishState, string> = lazyLabels(
  [...POST_STATUS_ORDER, 'publicando'] as const,
  (k) => (k === 'publicando' ? 'entregas:shared.publicando' : `entregas:shared.status.${k}`),
);

export const PUBLISH_STATE_CLASS: Record<PostPublishState, string> = {
  ...STATUS_CLASS,
  publicando: 'post-status--publicando',
};

/** Key for the format dashes/dots, in FORMAT_ORDER. Consumed by DateTimePicker's legend. */
export const TIPO_LEGEND: { color: string; label: string }[] = FORMAT_ORDER.map((format) => ({
  color: TIPO_COLORS[format],
  get label() {
    return TIPO_LABELS[format];
  },
}));

export type DayMarker = { colors: string[]; label: string };

/** Local-time `yyyy-MM-dd`. Must match how CalendarGrid builds its droppable ids — a
 *  UTC-based key shifts posts to the wrong day either side of midnight. */
function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Groups scheduled posts into per-day dot markers: one dot per distinct format present that
 * day (never one per post), in FORMAT_ORDER, plus a pre-formatted tooltip with the counts.
 */
export function buildTipoDayMarkers(
  posts: Pick<ClientePost, 'id' | 'tipo' | 'video_orientacao' | 'scheduled_at'>[],
  opts?: { excludePostId?: number },
): Map<string, DayMarker> {
  const counts = new Map<string, Map<DisplayFormat, number>>();

  for (const post of posts) {
    if (!post.scheduled_at) continue;
    if (opts?.excludePostId != null && post.id === opts.excludePostId) continue;

    const key = localDayKey(new Date(post.scheduled_at));
    let byFormat = counts.get(key);
    if (!byFormat) {
      byFormat = new Map();
      counts.set(key, byFormat);
    }
    const format = postFormat(post);
    byFormat.set(format, (byFormat.get(format) ?? 0) + 1);
  }

  const markers = new Map<string, DayMarker>();
  for (const [key, byFormat] of counts) {
    const present = FORMAT_ORDER.filter((format) => byFormat.has(format));
    markers.set(key, {
      colors: present.map((format) => TIPO_COLORS[format]),
      label: present.map((format) => `${byFormat.get(format)} ${TIPO_LABELS[format]}`).join(' · '),
    });
  }
  return markers;
}

/**
 * Who actually writes each status.
 *
 * Only the `equipe` set is a decision someone makes in the CRM. The rest arrive
 * on their own — the client acting in the Hub, or the publish cron — and a flat
 * list of nine equally-pickable options hid that completely. The picker groups
 * by this and the chip explains it.
 *
 * Client- and system-owned statuses stay selectable on purpose: publishing
 * outside Mesaas and then marking a post `postado` by hand is a legitimate
 * correction, so this labels ownership rather than enforcing it.
 */
export type StatusOwner = 'equipe' | 'cliente' | 'sistema';

export const STATUS_OWNER: Record<WorkflowPost['status'], StatusOwner> = {
  rascunho: 'equipe',
  revisao_interna: 'equipe',
  aprovado_interno: 'equipe',
  enviado_cliente: 'equipe',
  agendado: 'equipe',
  aprovado_cliente: 'cliente',
  correcao_cliente: 'cliente',
  postado: 'sistema',
  falha_publicacao: 'sistema',
};

/** Group order for the status picker. */
export const STATUS_OWNER_ORDER = [
  'equipe',
  'cliente',
  'sistema',
] as const satisfies readonly StatusOwner[];

/** `<optgroup label>` copy — reads as "who puts a post in this status". */
export const STATUS_OWNER_LABELS: Record<StatusOwner, string> = lazyLabels(
  STATUS_OWNER_ORDER,
  (k) => `entregas:shared.statusOwner.${k}`,
);

/**
 * What happens to this post on its own, in one sentence, or null when nothing
 * automatic is pending and the post is simply waiting on a person.
 *
 * Rendered as the status chip's tooltip and as help text under the picker, so
 * the automatic transitions stop being folklore. Keep these claims true — each
 * one describes real behaviour:
 *  - `agendado`   → the publish cron fires at `scheduled_at`; date, tipo, platform
 *                   and caption are locked while it is armed (see `isScheduleLocked`).
 *  - `publicando` → derived state, the cron has the post in hand right now.
 *  - `enviado_cliente` → visible in the Hub; the client's verdict writes the status.
 *  - `falha_publicacao` → retried automatically while `publish_retry_count < 3`,
 *                   except for errors classified as non-retryable.
 */
export function getStatusAutomationHint(p: {
  status: WorkflowPost['status'];
  scheduled_at?: string | null;
  platform?: WorkflowPost['platform'];
  tiktok_publish_status?: WorkflowPost['tiktok_publish_status'];
}): string | null {
  const state = getPostPublishState(p);
  switch (state) {
    case 'publicando':
    case 'enviado_cliente':
    case 'aprovado_cliente':
    case 'correcao_cliente':
    case 'falha_publicacao':
      return i18n.t(`entregas:shared.automationHint.${state}`);
    case 'agendado':
      return p.scheduled_at
        ? i18n.t('entregas:shared.automationHint.agendadoAt', {
            date: formatPostDateFull(p.scheduled_at),
          })
        : i18n.t('entregas:shared.automationHint.agendado');
    default:
      return null;
  }
}

/**
 * Whether a post in this status is visible to the client in the Hub.
 *
 * This is the rule that used to live inline in WorkflowDrawer as
 * `isExternallyVisible`, and it is the single most consequential thing the
 * status column decides — picking "Enviado ao cliente" publishes the post to
 * the client's portal. It was only ever surfaced as a banner *inside* an
 * already-expanded post, i.e. after the fact. Exported so the row badge, the
 * status picker and the explainer all read the same source.
 *
 * Visibility is sticky: once a post reaches `enviado_cliente` every later
 * status keeps it visible, including `falha_publicacao`.
 */
export const STATUS_CLIENT_VISIBILITY: Record<WorkflowPost['status'], boolean> = {
  rascunho: false,
  revisao_interna: false,
  aprovado_interno: false,
  enviado_cliente: true,
  aprovado_cliente: true,
  correcao_cliente: true,
  agendado: true,
  postado: true,
  falha_publicacao: true,
};

export function isVisibleToClient(status: WorkflowPost['status']): boolean {
  return STATUS_CLIENT_VISIBILITY[status] ?? false;
}

/**
 * Short suffix for the status picker's options. Carries the emoji because a
 * native `<option>` renders text only — an SVG icon is impossible there.
 * Anywhere a real icon can be drawn, use VISIBILITY_TEXT_LABEL with a lucide
 * icon instead, or the line ends up with two icons saying the same thing.
 */
export const VISIBILITY_OPTION_SUFFIX: { readonly visible: string; readonly internal: string } =
  lazyLabels(['visible', 'internal'] as const, (k) => `entregas:shared.visibilityOption.${k}`);

/** Same two labels, icon-free, for use alongside a real icon. */
export const VISIBILITY_TEXT_LABEL: { readonly visible: string; readonly internal: string } =
  lazyLabels(['visible', 'internal'] as const, (k) => `entregas:shared.visibilityText.${k}`);

/** Row-badge copy — the tooltip carries the sentence the badge cannot. */
export const VISIBILITY_BADGE_LABEL: { readonly visible: string; readonly internal: string } =
  lazyLabels(['visible', 'internal'] as const, (k) => `entregas:shared.visibilityBadge.${k}`);
