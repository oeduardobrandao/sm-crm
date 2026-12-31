import type { ContentFormat, VideoOrientacao } from '@mesaas/platforms';
import { supabase, getContaId, getUserId } from './core';
import { extractMentionsFromDoc } from '@/components/mentions/mentionTokens';
import { syncMentions } from './mentions';
import { fetchAllPaged, fetchAllPagedByIds } from './paging';
import { isMissingRelationError } from './missingRelation';
import { sortByPlatformOrder, type PostTargetSummary } from './postTargets';
import type { Workflow, WorkflowEtapa } from './workflows';

/**
 * Ascending by scheduled_at, nulls last -- replicates the `.order('scheduled_at',
 * {ascending: true, nullsFirst: false})` a single query used to express at the
 * DB level. Once a result merges two separate queries (a post's wired-workflow
 * arm and its avulso arm -- see the getClientePosts/getScheduledPosts/
 * getActivePosts/getAwaitingClientePosts doc comments), no single ORDER BY can
 * cover both, so the final order is re-established here, client-side, after
 * the merge.
 *
 * Ties (same date, or both undated) break by id, i.e. creation order. Without
 * it the stable sort preserves the concat order of the two arms, and every
 * undated avulso sinks below every undated wired post -- the Publicações
 * board would render avulsos as a segregated block at the bottom of each
 * column instead of interleaving the two kinds.
 */
export function compareScheduledAtAscNullsLast(
  a: { scheduled_at: string | null; id: number },
  b: { scheduled_at: string | null; id: number },
): number {
  if (a.scheduled_at == null && b.scheduled_at == null) return a.id - b.id;
  if (a.scheduled_at == null) return 1;
  if (b.scheduled_at == null) return -1;
  if (a.scheduled_at < b.scheduled_at) return -1;
  if (a.scheduled_at > b.scheduled_at) return 1;
  return a.id - b.id;
}

/** Ascending by created_at -- the merge comparator for the two functions that
 * order by created_at instead of scheduled_at (getAssignedPendingPosts,
 * getAwaitingClientePosts). Both select created_at only for this sort; it is
 * never part of the returned shape. */
function compareCreatedAtAsc(a: { created_at: string }, b: { created_at: string }): number {
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
}

/** Derivado de post_targets pelo banco (migration 20261010100002):
 *  instagram+tiktok -> both; 'other' = nenhum destino Instagram/TikTok (ex.: só Geral).
 *  'stories' nunca tem destino TikTok. */
export type PostPlatform = 'instagram' | 'tiktok' | 'both' | 'other';

// =============================================
// WORKFLOW POSTS (Sub-tasks / Content pieces)
// =============================================
export interface WorkflowPost {
  id?: number;
  /** NULL = post avulso (fora de fluxo). Requires migration 20260830000001
   * deployed before the frontend that reads/writes it -- see the comment on
   * POST_CONTEXT_COLUMNS below for the deploy-order note. */
  workflow_id: number | null;
  conta_id?: string; // uuid stored as string in JS
  /** Always present at the DB level (NOT NULL since 20260830000001). When
   * workflow_id is set, the DB trigger (sync_workflow_post_cliente) derives
   * and enforces this from the workflow's own cliente_id -- callers never set
   * it themselves for a flow-attached post (see addWorkflowPost's Omit,
   * which still excludes it). Only createAvulsoPost sets it explicitly. */
  cliente_id: number;
  titulo: string;
  conteudo: Record<string, unknown> | null;
  conteudo_plain: string;
  tipo: ContentFormat;
  /** Só vale em tipo 'reels' (o banco força 'vertical' nos outros); ausente = vertical. */
  video_orientacao?: VideoOrientacao;
  ordem: number;
  status:
    | 'rascunho'
    | 'revisao_interna'
    | 'aprovado_interno'
    | 'enviado_cliente'
    | 'aprovado_cliente'
    | 'correcao_cliente'
    | 'agendado'
    | 'postado'
    | 'falha_publicacao';
  /** Workspace-defined custom status (post_status_definitions). When set, the
   * z1 DB trigger forces `status` to the definition's behaves_as value, and
   * clears this pointer whenever `status` moves away from it. */
  custom_status_id?: string | null;
  responsavel_id?: number | null;
  scheduled_at?: string | null;
  ig_caption?: string | null;
  instagram_permalink?: string | null;
  published_at?: string | null;
  publish_error?: string | null;
  publish_error_code?: string | null;
  publish_retry_count?: number;
  instagram_container_id?: string | null;
  instagram_media_id?: string | null;
  /** Plataforma(s) do post; derivada de post_targets pelo banco. Ver PostPlatform. */
  platform?: PostPlatform;
  tiktok_publish_id?: string | null;
  tiktok_post_id?: string | null;
  tiktok_post_url?: string | null;
  tiktok_publish_status?: 'initiated' | 'processing' | 'published' | 'failed' | null;
  tiktok_publish_error?: string | null;
  tiktok_publish_retry_count?: number;
  /** Lock of an in-flight TikTok publish (P4: post_targets.processing_at via the adapter). */
  tiktok_publish_processing_at?: string | null;
  tiktok_caption?: string | null;
  tiktok_title?: string | null;
  tiktok_settings?: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
  created_via?: 'human' | 'agent' | 'linha_editorial';
  /** Set by the storage auto-clean when the post's media was deleted after
   * publication (spec 2026-08-10). Distinguishes "cleaned" from "never had
   * media" so the gallery can render the removal placeholder. */
  media_autocleaned_at?: string | null;
  /** Post Express marker. hub-approve skips the min-future date check and
   * self-schedules on approval when the client's auto-publish is on. */
  is_express?: boolean;
  /** Reel de teste (Instagram trial reel). NULL/undefined = post normal.
   * 'auto' = SS_PERFORMANCE (graduação automática), 'manual' = graduação no
   * app. Só válido em tipo 'reels' mirando Instagram; o trigger
   * workflow_posts_z5_clear_ig_trial limpa fora disso. */
  ig_trial_strategy?: 'manual' | 'auto' | null;
  /** Colaboradores do Instagram (usernames minúsculos, sem @, máx. 3). Só vale em
   * feed/reels/carrossel mirando Instagram; ausente/NULL = []. */
  ig_collaborators?: string[];
  /** Subconjunto de ig_collaborators que o Instagram recusou na última falha.
   * Só chega pelo select('*') do editor: nunca entra em lista explícita de colunas. */
  ig_collaborators_refused?: string[];
  /** Menções do Stories (Graph `user_tags` sem sticker; usernames minúsculos, sem @,
   * máx. 10). Só vale em stories mirando Instagram; ausente/NULL = []. */
  ig_user_tags?: string[];
}

export interface ClientePost {
  id: number;
  /** NULL = post avulso (fora de fluxo). */
  workflow_id: number | null;
  titulo: string;
  tipo: WorkflowPost['tipo'];
  video_orientacao?: VideoOrientacao;
  status: WorkflowPost['status'];
  custom_status_id: string | null;
  scheduled_at: string | null;
  ordem: number;
  /** NULL for a post avulso (no workflow to name). */
  workflow_titulo: string | null;
  /** Target platform; absent on legacy rows (treat as 'instagram', the DB default). */
  platform?: WorkflowPost['platform'];
  ig_trial_strategy?: 'manual' | 'auto' | null;
  ig_collaborators?: string[];
}

const CLIENTE_POST_COLUMNS =
  'id, workflow_id, titulo, tipo, video_orientacao, status, custom_status_id, scheduled_at, ordem, platform, ig_trial_strategy, ig_collaborators';

function mapClientePostRow(row: any): ClientePost {
  return {
    id: row.id,
    workflow_id: row.workflow_id ?? null,
    titulo: row.titulo,
    tipo: row.tipo,
    video_orientacao: row.video_orientacao ?? 'vertical',
    status: row.status,
    custom_status_id: row.custom_status_id ?? null,
    scheduled_at: row.scheduled_at,
    ordem: row.ordem,
    workflow_titulo: row.workflows?.titulo ?? null,
    platform: row.platform ?? undefined,
    ig_trial_strategy: row.ig_trial_strategy ?? null,
    ig_collaborators: row.ig_collaborators ?? [],
  };
}

/**
 * Every post of the client's active workflows PLUS every avulso post of that
 * client, merged client-side (a PostgREST `.eq` on an embedded column such as
 * `workflows.cliente_id` filters the embed, not the parent rows -- it cannot
 * be reused to also match rows with no workflow at all, so wired and avulso
 * posts are fetched as two separate queries and merged here). "Ativo" for an
 * avulso post means simply "exists" -- there is no workflow status to gate on.
 */
export async function getClientePosts(clienteId: number): Promise<ClientePost[]> {
  const [wired, avulso] = await Promise.all([
    supabase
      .from('workflow_posts')
      .select(`${CLIENTE_POST_COLUMNS}, workflows!inner(titulo, status)`)
      .eq('workflows.cliente_id', clienteId)
      .eq('workflows.status', 'ativo')
      .order('scheduled_at', { ascending: true, nullsFirst: false }),
    supabase
      .from('workflow_posts')
      .select(CLIENTE_POST_COLUMNS)
      .eq('cliente_id', clienteId)
      .is('workflow_id', null)
      .order('scheduled_at', { ascending: true, nullsFirst: false }),
  ]);
  if (wired.error) throw wired.error;
  if (avulso.error) throw avulso.error;
  return [...(wired.data ?? []), ...(avulso.data ?? [])]
    .map(mapClientePostRow)
    .sort(compareScheduledAtAscNullsLast);
}

export interface PostPreview {
  conteudo_plain: string;
  responsavel_id: number | null;
  ig_caption: string | null;
  published_at: string | null;
  instagram_permalink: string | null;
}

/**
 * Detail fields for a single post, lazy-loaded by the calendar detail panel.
 * RLS scopes by conta_id; no explicit conta filter needed (mirrors updateWorkflowPost).
 */
export async function getPostPreview(postId: number): Promise<PostPreview> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .select('conteudo_plain, responsavel_id, ig_caption, published_at, instagram_permalink')
    .eq('id', postId)
    .single();
  if (error) throw error;
  return {
    conteudo_plain: data.conteudo_plain ?? '',
    responsavel_id: data.responsavel_id ?? null,
    ig_caption: data.ig_caption ?? null,
    published_at: data.published_at ?? null,
    instagram_permalink: data.instagram_permalink ?? null,
  };
}

export interface MentionPostResult {
  id: number;
  titulo: string;
  /** NULL for a post avulso -- mentionHref.ts already renders such a mention
   * unlinked when parentId is absent, so no consumer change is needed here. */
  workflow_id: number | null;
}

// Escapes the three characters that are special inside a Postgres ILIKE pattern
// ('%', '_') plus the escape character itself ('\') so a user's raw search term
// can't widen or break the wrapping `%term%` pattern below.
function escapeIlikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

/**
 * Post search backing the @-mention dropdown (Task 4 of the at-mentions spec).
 * RLS scopes workflow_posts by conta_id -- no explicit conta filter needed.
 */
export async function searchPostsForMention(term: string): Promise<MentionPostResult[]> {
  const trimmed = term.trim();
  if (!trimmed) return [];
  const { data, error } = await supabase
    .from('workflow_posts')
    .select('id, titulo, workflow_id')
    .ilike('titulo', `%${escapeIlikeTerm(trimmed)}%`)
    .limit(5);
  if (error) throw error;
  return data ?? [];
}

export interface ScheduledPost {
  id: number;
  /** NULL = post avulso (fora de fluxo). */
  workflow_id: number | null;
  cliente_id: number | null;
  cliente_nome: string;
  /** NULL for a post avulso (no workflow to name). */
  workflow_titulo: string | null;
  titulo: string;
  tipo: WorkflowPost['tipo'];
  video_orientacao?: VideoOrientacao;
  status: WorkflowPost['status'];
  custom_status_id: string | null;
  scheduled_at: string; // non-null (range-filtered)
  published_at: string | null;
  ig_caption: string | null;
  instagram_permalink: string | null;
  publish_error: string | null;
  publish_error_code: string | null;
  ordem: number;
  responsavel_id: number | null;
  /** Which platform(s) this post targets; DB defaults to 'instagram' (see WorkflowPost). */
  platform: NonNullable<WorkflowPost['platform']>;
  tiktok_publish_status: WorkflowPost['tiktok_publish_status'];
  tiktok_publish_error: string | null;
  tiktok_post_url: string | null;
  instagram_media_id: string | null;
  ig_trial_strategy: 'manual' | 'auto' | null;
  /** Colaboradores do Instagram; linha antiga/cache sem o campo = []. */
  ig_collaborators?: string[];
  /** Manual board rank for the Publicações kanban ("manual" column sort).
   * NULL = never manually positioned; sorts after every ranked post in that
   * column, in automatic order. */
  board_ordem: number | null;
  /** Destinos do post (embed post_targets). Só getActivePosts preenche: o card do
   *  quadro de Publicações mostra um chip por destino com feature_multiplatform. */
  targets?: PostTargetSummary[];
}

/**
 * P4: TikTok publish state lives on the post's TikTok destination (post_targets). Loaders embed
 * it under this alias (no clash with getActivePosts' `post_targets(platform, status)` chips
 * embed) and project it onto the legacy tiktok_* field names, so components, postLabels and
 * polling keep their vocabulary. The workflow_posts.tiktok_* publish columns are frozen:
 * `select('*')` still returns them, and the adapter overwrites every one.
 */
export const TIKTOK_TARGET_STATE_EMBED =
  'targets_state:post_targets(platform,status,error,permalink,external_id,retry_count,processing_at)';

interface TikTokTargetStateRow {
  platform: string;
  status: string;
  error: string | null;
  permalink: string | null;
  external_id: string | null;
  retry_count: number | null;
  processing_at: string | null;
}

/** Destination status -> legacy tiktok_publish_status (spec §1). */
const TIKTOK_LEGACY_STATUS: Record<string, WorkflowPost['tiktok_publish_status']> = {
  pendente: null,
  agendado: null,
  processando: 'processing',
  publicado: 'published',
  falha: 'failed',
};

export interface TikTokLegacyState {
  tiktok_publish_status: WorkflowPost['tiktok_publish_status'];
  tiktok_publish_error: string | null;
  tiktok_post_url: string | null;
  tiktok_post_id: string | null;
  tiktok_publish_retry_count: number;
  tiktok_publish_processing_at: string | null;
  /** Frozen column; nothing reads it after P4. Nulled so a stale value never surfaces. */
  tiktok_publish_id: null;
}

/** Legacy tiktok_* fields from the `targets_state` embed; all null when there is no TikTok row. */
export function tiktokLegacyState(targets: unknown): TikTokLegacyState {
  const row = Array.isArray(targets)
    ? (targets as TikTokTargetStateRow[]).find((t) => t?.platform === 'tiktok')
    : undefined;
  return {
    tiktok_publish_status: row ? (TIKTOK_LEGACY_STATUS[row.status] ?? null) : null,
    tiktok_publish_error: row?.error ?? null,
    tiktok_post_url: row?.permalink ?? null,
    tiktok_post_id: row?.external_id ?? null,
    tiktok_publish_retry_count: row?.retry_count ?? 0,
    tiktok_publish_processing_at: row?.processing_at ?? null,
    tiktok_publish_id: null,
  };
}

/** Strips the `targets_state` embed and overwrites the frozen tiktok_* columns with it. */
export function applyTikTokTargetState<T extends object>(
  row: T,
): Omit<T, 'targets_state'> & TikTokLegacyState {
  const { targets_state, ...rest } = row as T & { targets_state?: unknown };
  return { ...(rest as Omit<T, 'targets_state'>), ...tiktokLegacyState(targets_state) };
}

/**
 * All posts (across active workflows / all clients) whose scheduled_at falls in
 * [startISO, endISO). workflow_posts has only workflow_id as an FK, so the client
 * name is reached through a nested workflows -> clientes join (mirrors
 * getAllActiveEtapas in store/workflows.ts). RLS enforces conta_id.
 *
 * Includes platform/tiktok_* fields so callers (e.g. PublicacoesPanel) can route
 * schedule/cancel/retry to the correct platform service instead of assuming
 * Instagram for every post (see toWorkflowPost in PublicacoesPanel.tsx).
 *
 * video_orientacao: same rule, migration 20261231000001 must be applied first.
 *
 * cliente_id: selecting this column requires migration 20260830000001 already
 * deployed (workflow_posts.cliente_id) -- querying it against an undeployed
 * database is a runtime PostgREST error, not a type error. This branch deploys
 * migrations before the frontend, so by the time this code ships the column
 * already exists; do not reorder that deploy sequence.
 */
export const POST_CONTEXT_COLUMNS = `id, workflow_id, cliente_id, titulo, tipo, video_orientacao, status, custom_status_id, scheduled_at, published_at, ig_caption, instagram_permalink, publish_error, publish_error_code, ordem, responsavel_id, platform, instagram_media_id, ig_trial_strategy, ig_collaborators, board_ordem, ${TIKTOK_TARGET_STATE_EMBED}`;

// Exported for store/postProcesses.ts, which embeds a workflow_posts row (avulso arm shape).
/**
 * Maps a workflow_posts row that may come from either arm of a wired/avulso
 * merge: `row.workflows` is present only for the wired arm (left- or
 * inner-joined), and the avulso arm selects `cliente_id` and a top-level
 * `clientes(nome)` embed directly off the post row instead.
 */
export function mapPostContextRow(row: any): ActivePost {
  const tiktok = tiktokLegacyState(row.targets_state);
  return {
    id: row.id,
    workflow_id: row.workflow_id ?? null,
    cliente_id: row.workflows?.cliente_id ?? row.cliente_id,
    cliente_nome: row.workflows?.clientes?.nome ?? row.clientes?.nome ?? '',
    workflow_titulo: row.workflows?.titulo ?? null,
    titulo: row.titulo,
    tipo: row.tipo,
    video_orientacao: row.video_orientacao ?? 'vertical',
    status: row.status,
    custom_status_id: row.custom_status_id ?? null,
    scheduled_at: row.scheduled_at ?? null,
    published_at: row.published_at ?? null,
    ig_caption: row.ig_caption ?? null,
    instagram_permalink: row.instagram_permalink ?? null,
    publish_error: row.publish_error ?? null,
    publish_error_code: row.publish_error_code ?? null,
    ordem: row.ordem,
    responsavel_id: row.responsavel_id ?? null,
    platform: row.platform ?? 'instagram',
    tiktok_publish_status: tiktok.tiktok_publish_status,
    tiktok_publish_error: tiktok.tiktok_publish_error,
    tiktok_post_url: tiktok.tiktok_post_url,
    instagram_media_id: row.instagram_media_id ?? null,
    ig_trial_strategy: row.ig_trial_strategy ?? null,
    ig_collaborators: row.ig_collaborators ?? [],
    board_ordem: row.board_ordem ?? null,
    targets: Array.isArray(row.post_targets) ? sortByPlatformOrder(row.post_targets) : undefined,
  };
}

/**
 * Every post (across active workflows, plus every avulso post of every
 * client) whose scheduled_at falls in [startISO, endISO). Wired and avulso
 * posts are fetched as two separate queries and merged here -- see the
 * merge-pattern note on getClientePosts. "Ativo" for an avulso post means
 * simply "exists".
 */
export async function getScheduledPosts(
  startISO: string,
  endISO: string,
): Promise<ScheduledPost[]> {
  const [wired, avulso] = await Promise.all([
    supabase
      .from('workflow_posts')
      .select(
        `${POST_CONTEXT_COLUMNS}, workflows!inner(titulo, cliente_id, status, clientes!inner(nome))`,
      )
      .eq('workflows.status', 'ativo')
      .not('scheduled_at', 'is', null)
      .gte('scheduled_at', startISO)
      .lt('scheduled_at', endISO)
      .order('scheduled_at', { ascending: true }),
    supabase
      .from('workflow_posts')
      .select(`${POST_CONTEXT_COLUMNS}, clientes!inner(nome)`)
      .is('workflow_id', null)
      .not('scheduled_at', 'is', null)
      .gte('scheduled_at', startISO)
      .lt('scheduled_at', endISO)
      .order('scheduled_at', { ascending: true }),
  ]);
  if (wired.error) throw wired.error;
  if (avulso.error) throw avulso.error;
  // The scheduled_at range filter (both arms) guarantees non-null, narrowing
  // ActivePost to ScheduledPost.
  return [...(wired.data ?? []), ...(avulso.data ?? [])]
    .map(mapPostContextRow)
    .sort(compareScheduledAtAscNullsLast) as ScheduledPost[];
}

/** Same shape as ScheduledPost, but scheduled_at may be null (no range filter). */
export type ActivePost = Omit<ScheduledPost, 'scheduled_at'> & { scheduled_at: string | null };

/**
 * Every post of every active workflow, scheduled or not, PLUS every avulso
 * post of every client -- the data source for the Entregas Kanban/Lista
 * "Publicações" modes. "Ativo" for an avulso post means simply "exists": there
 * is no workflow status to gate on, so every avulso post is always included
 * regardless of its own `status`.
 *
 * A PostgREST `.eq` on an embedded column (`workflows.status`) filters the
 * embed's parent rows only when the embed is present -- it has no way to also
 * match a row with no workflow at all, so wired and avulso posts are fetched
 * as two separate queries (`Promise.all`) and merged client-side, then
 * re-sorted with `compareScheduledAtAscNullsLast` since no single ORDER BY
 * spans both result sets. Unlike getScheduledPosts, the wired arm's `clientes`
 * is a LEFT join so posts of client-less workflows still appear (cliente_nome
 * ''); RLS enforces conta_id on both queries.
 */
export async function getActivePosts(): Promise<ActivePost[]> {
  const [wired, avulso] = await Promise.all([
    supabase
      .from('workflow_posts')
      .select(
        `${POST_CONTEXT_COLUMNS}, post_targets(platform, status), workflows!inner(titulo, cliente_id, status, clientes(nome))`,
      )
      .eq('workflows.status', 'ativo')
      .order('scheduled_at', { ascending: true, nullsFirst: false }),
    supabase
      .from('workflow_posts')
      .select(`${POST_CONTEXT_COLUMNS}, post_targets(platform, status), clientes(nome)`)
      .is('workflow_id', null)
      .order('scheduled_at', { ascending: true, nullsFirst: false }),
  ]);
  if (wired.error) throw wired.error;
  if (avulso.error) throw avulso.error;
  return [...(wired.data ?? []), ...(avulso.data ?? [])]
    .map(mapPostContextRow)
    .sort(compareScheduledAtAscNullsLast);
}

export type ThumbnailSource = 'auto' | 'frame' | 'image';

export interface PostMedia {
  id: number;
  post_id: number;
  conta_id: string;
  r2_key: string;
  thumbnail_r2_key: string | null;
  /** Video: the moment (ms) the thumbnail was captured from, which TikTok publishes as the
   * cover; null when the thumbnail is an uploaded image or unknown (files from before the
   * column). Optional because responses from an older post-media-manage omit it. */
  thumbnail_frame_ms?: number | null;
  /** Video: where the thumbnail came from (files.thumbnail_source): the frame generated at
   * upload, a frame the user picked, or an image; null = unknown (files from before it). */
  thumbnail_source?: ThumbnailSource | null;
  kind: 'image' | 'video';
  mime_type: string;
  size_bytes: number;
  original_filename: string;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  is_cover: boolean;
  sort_order: number;
  /** 'design' = an Estúdio-rendered link (T4.1/T4.5 — the design owns it, not user-editable);
   * optional because responses cached before the post-media-manage redeploy omit it. */
  origin?: 'manual' | 'design';
  uploaded_by: string | null;
  created_at: string;
  blur_data_url?: string | null;
  // Populated only on hydrated responses
  url?: string;
  thumbnail_url?: string | null;
  /** ISO timestamp when this file was permanently lost (Aug 2026 R2 incident and any
   * future reconciliation); null when the file is fine. Optional only because a
   * response cached before this field shipped omits the key — check the value,
   * never key presence. */
  media_lost_at?: string | null;
  /** Cloudflare Stream HLS manifest, when the video has one. Optional — cached
   * pre-deploy responses omit it, same convention as `origin`. */
  playback?: { hls: string; expires_at: string } | null;
}

export interface PostApproval {
  id: number;
  post_id: number;
  token: string;
  action: 'aprovado' | 'correcao' | 'mensagem';
  comentario: string | null;
  is_workspace_user: boolean;
  /** Autor da mensagem da equipe; null para respostas do cliente (via Hub). */
  author_user_id: string | null;
  /** Nome de quem entrou no Hub e respondeu (login do cliente); null/ausente = cliente anônimo. */
  hub_person_nome?: string | null;
  /** Notas de mídia (post_media_notes) enviadas junto com esta resposta. */
  media_note_ids: number[];
  created_at: string;
}

export interface PostStatusEvent {
  id: number;
  post_id: number;
  from_status: WorkflowPost['status'] | null;
  to_status: WorkflowPost['status'];
  source: 'workspace_user' | 'client' | 'system';
  actor_user_id: string | null;
  actor_name: string | null;
  post_approval_id: number | null;
  from_custom_status_id: string | null;
  to_custom_status_id: string | null;
  /** Label snapshots taken at event time — survive rename/deletion of the definition. */
  from_custom_nome: string | null;
  to_custom_nome: string | null;
  created_at: string;
}

export interface PostContentVersion {
  id: number;
  post_id: number;
  conteudo: Record<string, unknown> | null;
  conteudo_plain: string | null;
  ig_caption: string | null;
  tiktok_caption: string | null;
  /** Caption of the post's Geral destination at this version. `''` = the Geral row existed with an
   *  empty caption; NULL = no Geral row, or a version recorded before the column existed
   *  ("not recorded", never "deleted"). */
  geral_caption: string | null;
  changed_fields: string[];
  source: 'workspace_user' | 'client' | 'system';
  actor_user_id: string | null;
  actor_name: string | null;
  suggestion_id: number | null;
  created_at: string;
  last_touched_at: string;
}

// =============================================
// CUSTOM PROPERTIES
// =============================================

export type PropertyType =
  | 'text'
  | 'number'
  | 'select'
  | 'multiselect'
  | 'status'
  | 'date'
  | 'person'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone'
  | 'created_time';

export interface SelectOption {
  id: string; // stable uuid string
  label: string;
  color: string; // hex color e.g. '#E1306C'
}

export interface TemplatePropertyDefinition {
  id?: number;
  template_id: number;
  conta_id?: string;
  name: string;
  type: PropertyType;
  config: Record<string, unknown>; // shape varies by type — see spec
  portal_visible: boolean;
  display_order: number;
  created_at?: string;
}

export interface PostPropertyValue {
  id?: number;
  post_id: number;
  property_definition_id: number;
  value: unknown;
  definition: TemplatePropertyDefinition;
}

export interface WorkflowSelectOption {
  id?: number;
  workflow_id: number;
  property_definition_id: number;
  conta_id?: string;
  option_id: string; // uuid string
  label: string;
  color: string;
  created_at?: string;
}

export async function getPropertyDefinitions(
  templateId: number,
): Promise<TemplatePropertyDefinition[]> {
  const { data, error } = await supabase
    .from('template_property_definitions')
    .select('*')
    .eq('template_id', templateId)
    .order('display_order', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function getWorkflowPosts(workflowId: number): Promise<WorkflowPost[]> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .select(`*, ${TIKTOK_TARGET_STATE_EMBED}`)
    .eq('workflow_id', workflowId)
    .order('ordem', { ascending: true });
  if (error) throw error;
  return (data || []).map((row: WorkflowPost) => applyTikTokTargetState(row)) as WorkflowPost[];
}

/**
 * Post statuses where the content work is still with the team, i.e. the
 * assignee has an action: writing, in internal review, client asked for
 * fixes, or the publish failed. Waiting states (aprovado_interno,
 * enviado_cliente, aprovado_cliente) and terminal ones (agendado, postado)
 * are not "pending" for the assignee.
 */
export const ASSIGNEE_PENDING_POST_STATUSES = [
  'rascunho',
  'revisao_interna',
  'correcao_cliente',
  'falha_publicacao',
] as const;

export interface AssignedPendingPost {
  id: number;
  /** NULL = post avulso (fora de fluxo). */
  workflow_id: number | null;
  titulo: string;
  status: WorkflowPost['status'];
  custom_status_id: string | null;
  /** NULL for a post avulso (no workflow to name). */
  workflow_titulo: string | null;
  cliente_nome: string;
}

// created_at is selected only to re-sort the wired/avulso merge below; it is
// never part of the returned AssignedPendingPost shape.
const ASSIGNED_PENDING_POST_COLUMNS =
  'id, workflow_id, titulo, status, custom_status_id, created_at';

function mapAssignedPendingPostRow(row: any): AssignedPendingPost {
  return {
    id: row.id,
    workflow_id: row.workflow_id ?? null,
    titulo: row.titulo,
    status: row.status,
    custom_status_id: row.custom_status_id ?? null,
    workflow_titulo: row.workflows?.titulo ?? null,
    cliente_nome: row.workflows?.clientes?.nome ?? row.clientes?.nome ?? '',
  };
}

/** Pending posts assigned to a membro across active workflows, PLUS their
 * avulso posts (an avulso post has no workflow to gate "ativo" on, so every
 * pending avulso post assigned to the membro is included). Wired and avulso
 * posts are fetched as two separate queries and merged/re-sorted here -- see
 * the merge-pattern note on getClientePosts. (Agent dashboard.) */
export async function getAssignedPendingPosts(membroId: number): Promise<AssignedPendingPost[]> {
  const [wired, avulso] = await Promise.all([
    supabase
      .from('workflow_posts')
      .select(
        `${ASSIGNED_PENDING_POST_COLUMNS}, workflows!inner(titulo, status, clientes!inner(nome))`,
      )
      .eq('workflows.status', 'ativo')
      .eq('responsavel_id', membroId)
      .in('status', ASSIGNEE_PENDING_POST_STATUSES as unknown as string[])
      .order('created_at', { ascending: true }),
    supabase
      .from('workflow_posts')
      .select(`${ASSIGNED_PENDING_POST_COLUMNS}, clientes!inner(nome)`)
      .is('workflow_id', null)
      .eq('responsavel_id', membroId)
      .in('status', ASSIGNEE_PENDING_POST_STATUSES as unknown as string[])
      .order('created_at', { ascending: true }),
  ]);
  if (wired.error) throw wired.error;
  if (avulso.error) throw avulso.error;
  const rows = [...(wired.data ?? []), ...(avulso.data ?? [])] as Array<{ created_at: string }>;
  rows.sort(compareCreatedAtAsc);
  return rows.map(mapAssignedPendingPostRow);
}

export interface AwaitingClientePost extends ActivePost {
  /** ISO timestamp of the latest transition into enviado_cliente, or null when
   * no status event recorded it (legacy rows). */
  waiting_since: string | null;
}

/**
 * Posts of active workflows currently waiting on the client (enviado_cliente),
 * PLUS avulso posts in the same status, with the moment they entered that
 * status. `waiting_since` comes from post_status_events, NOT updated_at
 * (which moves on every edit), so it reliably means "waiting since". Wired
 * and avulso posts are fetched as two separate queries and merged/re-sorted
 * here -- see the merge-pattern note on getClientePosts. Dashboard "Hoje"
 * follow-up signal.
 */
export async function getAwaitingClientePosts(): Promise<AwaitingClientePost[]> {
  // created_at is selected only to re-sort the wired/avulso merge below (the
  // original single-query version could order by it without selecting it);
  // it never reaches mapPostContextRow's output.
  const [wired, avulso] = await Promise.all([
    supabase
      .from('workflow_posts')
      .select(
        `${POST_CONTEXT_COLUMNS}, created_at, workflows!inner(titulo, cliente_id, status, clientes(nome))`,
      )
      .eq('workflows.status', 'ativo')
      .eq('status', 'enviado_cliente')
      .order('created_at', { ascending: true }),
    supabase
      .from('workflow_posts')
      .select(`${POST_CONTEXT_COLUMNS}, created_at, clientes(nome)`)
      .is('workflow_id', null)
      .eq('status', 'enviado_cliente')
      .order('created_at', { ascending: true }),
  ]);
  if (wired.error) throw wired.error;
  if (avulso.error) throw avulso.error;
  const rows = [...(wired.data ?? []), ...(avulso.data ?? [])] as Array<{ created_at: string }>;
  rows.sort(compareCreatedAtAsc);
  const posts = rows.map(mapPostContextRow);
  if (posts.length === 0) return [];

  const { data: events, error: evError } = await supabase
    .from('post_status_events')
    .select('post_id, created_at')
    .in(
      'post_id',
      posts.map((p) => p.id),
    )
    .eq('to_status', 'enviado_cliente')
    .order('created_at', { ascending: false });
  if (evError) throw evError;
  const latest = new Map<number, string>();
  for (const ev of (events ?? []) as { post_id: number; created_at: string }[]) {
    if (!latest.has(ev.post_id)) latest.set(ev.post_id, ev.created_at);
  }
  return posts.map((p) => ({ ...p, waiting_since: latest.get(p.id) ?? null }));
}

export async function getAllWorkflowPosts(): Promise<WorkflowPost[]> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .select(`*, ${TIKTOK_TARGET_STATE_EMBED}`)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row: WorkflowPost) => applyTikTokTargetState(row)) as WorkflowPost[];
}

export async function getWorkflowPostsWithProperties(
  workflowId: number,
): Promise<(WorkflowPost & { property_values: PostPropertyValue[]; has_media: boolean })[]> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .select(
      `
      *,
      ${TIKTOK_TARGET_STATE_EMBED},
      post_property_values (
        id,
        property_definition_id,
        value,
        template_property_definitions (
          id, template_id, conta_id, name, type, config, portal_visible, display_order, created_at
        )
      ),
      post_file_links (id)
    `,
    )
    .eq('workflow_id', workflowId)
    .order('ordem', { ascending: true });
  if (error) throw error;
  return (data || []).map((post: any) => {
    const { post_property_values: rawPvs, post_file_links: rawMedia, ...rest } = post;
    return {
      ...applyTikTokTargetState(rest as WorkflowPost),
      has_media: Array.isArray(rawMedia) && rawMedia.length > 0,
      property_values: (rawPvs || []).map((pv: any) => ({
        id: pv.id,
        post_id: post.id,
        property_definition_id: pv.property_definition_id,
        value: pv.value,
        definition: pv.template_property_definitions,
      })),
    };
  });
}

export async function getWorkflowPostsCounts(workflowIds: number[]): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (workflowIds.length === 0) return counts;
  // Chunked + paged: a single unpaged select is silently capped at 1000 rows,
  // which undercounts once the workflows add up to more than 1000 posts.
  const rows = await fetchAllPagedByIds(workflowIds, async (chunk, from, to) => {
    const { data, error } = await supabase
      .from('workflow_posts')
      .select('workflow_id')
      .in('workflow_id', chunk)
      .order('id', { ascending: true })
      .range(from, to);
    if (error) throw error;
    return (data ?? []) as { workflow_id: number }[];
  });
  for (const row of rows) {
    counts.set(row.workflow_id, (counts.get(row.workflow_id) ?? 0) + 1);
  }
  return counts;
}

export type PostStatusCounts = Partial<Record<WorkflowPost['status'], number>>;

/** Contagem de posts do fluxo por status, agregada no cliente (paginada). */
export async function getWorkflowPostStatusCounts(workflowId: number): Promise<PostStatusCounts> {
  const rows = await fetchAllPaged(async (from, to) => {
    const { data, error } = await supabase
      .from('workflow_posts')
      .select('status')
      .eq('workflow_id', workflowId)
      .order('id', { ascending: true })
      .range(from, to);
    if (error) throw error;
    return (data ?? []) as { status: WorkflowPost['status'] }[];
  });
  const counts: PostStatusCounts = {};
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return counts;
}

/**
 * Post statuses that mean the post has cleared client approval — either the
 * client approved it (`aprovado_cliente`) or it moved further down the pipeline
 * (scheduled / posted / publish-failed, all of which happen only after client
 * approval). Used to decide when a client-approval etapa is fully cleared, so a
 * workflow whose posts are already scheduled/posted still counts as approved.
 * get_workflow_post_stats (migration 20261002000010) repeats this list in its
 * cleared_cliente column: change both together.
 */
export const CLIENT_CLEARED_STATUSES = [
  'aprovado_cliente',
  'agendado',
  'postado',
  'falha_publicacao',
] as const;

/** Per-workflow post counts for the Entregas board, from one RPC. Each map
 *  only holds workflows with at least one matching post (or, for
 *  `responsaveis`, at least one assigned post): a missing key means zero. */
export interface WorkflowPostStats {
  total: Map<number, number>;
  aprovadoCliente: Map<number, number>;
  /** status in CLIENT_CLEARED_STATUSES. */
  clearedCliente: Map<number, number>;
  enviadoCliente: Map<number, number>;
  revisaoInterna: Map<number, number>;
  /** Distinct post responsavel_ids, ascending. */
  responsaveis: Map<number, number[]>;
}

interface WorkflowPostStatsRow {
  workflow_id: number;
  total: number;
  aprovado_cliente: number;
  cleared_cliente: number;
  enviado_cliente: number;
  revisao_interna: number;
  responsavel_ids: number[] | null;
}

// The RPC returns at most one row per workflow, so 1000 ids per call keeps
// every response under PostgREST's silent 1000-row cap.
const POST_STATS_CHUNK = 1000;

export async function getWorkflowPostStats(workflowIds: number[]): Promise<WorkflowPostStats> {
  const stats: WorkflowPostStats = {
    total: new Map(),
    aprovadoCliente: new Map(),
    clearedCliente: new Map(),
    enviadoCliente: new Map(),
    revisaoInterna: new Map(),
    responsaveis: new Map(),
  };
  const ids = [...new Set(workflowIds)];
  if (ids.length === 0) return stats;
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += POST_STATS_CHUNK) {
    chunks.push(ids.slice(i, i + POST_STATS_CHUNK));
  }
  const pages = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabase.rpc('get_workflow_post_stats', {
        p_workflow_ids: chunk,
      });
      if (error) throw error;
      return (data ?? []) as WorkflowPostStatsRow[];
    }),
  );
  const setCount = (map: Map<number, number>, id: number, n: number) => {
    if (n > 0) map.set(id, n);
  };
  for (const row of pages.flat()) {
    const id = row.workflow_id;
    setCount(stats.total, id, row.total);
    setCount(stats.aprovadoCliente, id, row.aprovado_cliente);
    setCount(stats.clearedCliente, id, row.cleared_cliente);
    setCount(stats.enviadoCliente, id, row.enviado_cliente);
    setCount(stats.revisaoInterna, id, row.revisao_interna);
    if (row.responsavel_ids?.length) stats.responsaveis.set(id, row.responsavel_ids);
  }
  return stats;
}

/**
 * Adds a post to an existing workflow. `cliente_id` is deliberately excluded
 * from the input: the DB trigger (sync_workflow_post_cliente) derives and
 * enforces it from the target workflow's own cliente_id, so no caller has ever
 * needed to set it, before or after posts avulsos. For a post with no
 * workflow, use createAvulsoPost instead, which sets cliente_id explicitly
 * (there is no workflow for the trigger to derive it from).
 */
export async function addWorkflowPost(
  p: Omit<WorkflowPost, 'id' | 'conta_id' | 'cliente_id' | 'created_at' | 'updated_at'>,
): Promise<WorkflowPost> {
  const conta_id = await getContaId();
  const { data, error } = await supabase
    .from('workflow_posts')
    .insert({ ...p, conta_id })
    .select()
    .single();
  if (error) throw error;
  if (p.conteudo != null) {
    const membroIds = extractMentionsFromDoc(p.conteudo)
      .filter((ref) => ref.entityType === 'membro')
      .map((ref) => ref.id);
    await syncMentions('workflow_post', data.id, membroIds);
  }
  return data;
}

/**
 * Patches a post's own fields. `workflow_id` and `cliente_id` stay excluded
 * from the patch shape: the DB trigger (post_a0_sync_cliente) rejects any
 * direct UPDATE that changes either outside the dedicated RPCs
 * (detachPostsFromWorkflow / attachPostToWorkflow below), so a plain
 * updateWorkflowPost call was never a way to move a post between flows and
 * still isn't -- moving is now a first-class, explicitly-named operation.
 */
export async function updateWorkflowPost(
  id: number,
  p: Partial<
    Omit<
      WorkflowPost,
      'id' | 'conta_id' | 'workflow_id' | 'cliente_id' | 'created_at' | 'updated_at'
    >
  >,
): Promise<WorkflowPost> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .update(p)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  if ('conteudo' in p) {
    const membroIds = extractMentionsFromDoc(p.conteudo)
      .filter((ref) => ref.entityType === 'membro')
      .map((ref) => ref.id);
    await syncMentions('workflow_post', id, membroIds);
  }
  return data;
}

export async function removeWorkflowPost(id: number): Promise<void> {
  const { error } = await supabase.from('workflow_posts').delete().eq('id', id);
  if (error) throw error;
}

/**
 * Duplica um post (RPC duplicate_post, 20261002000020). A cópia fica logo
 * depois do original, com a mesma mídia (mesmos arquivos), propriedades e
 * data. `toRascunho` põe a cópia em rascunho; sem ele o status é mantido,
 * exceto agendado/postado/falha_publicacao, que viram aprovado_cliente.
 * Devolve o id do post novo; o erro da RPC sobe cru (plan_limit_exceeded:*,
 * not_found, permission_denied).
 */
export async function clonePost(postId: number, toRascunho: boolean): Promise<number> {
  const { data, error } = await supabase.rpc('duplicate_post', {
    p_post_id: postId,
    p_to_rascunho: toRascunho,
  });
  if (error) throw error;
  return data as number;
}

// =============================================
// POSTS AVULSOS (fora de fluxo)
// =============================================

/**
 * Creates a post with no workflow (`workflow_id: null`). Mirrors
 * addWorkflowPost's insert shape but sets `cliente_id` explicitly, since there
 * is no workflow for the DB trigger to derive it from. `conteudo`/
 * `conteudo_plain` start empty (same "blank post" defaults addWorkflowPost's
 * callers pass today), `ordem: 0` (an avulso post has no siblings to order
 * against), `status: 'rascunho'`.
 */
export async function createAvulsoPost(p: {
  cliente_id: number;
  titulo: string;
  tipo: WorkflowPost['tipo'];
  video_orientacao?: VideoOrientacao;
  is_express?: boolean;
}): Promise<WorkflowPost> {
  const conta_id = await getContaId();
  const { data, error } = await supabase
    .from('workflow_posts')
    .insert({
      cliente_id: p.cliente_id,
      titulo: p.titulo,
      tipo: p.tipo,
      video_orientacao: p.video_orientacao ?? 'vertical',
      is_express: p.is_express ?? false,
      workflow_id: null,
      status: 'rascunho',
      ordem: 0,
      conteudo: null,
      conteudo_plain: '',
      conta_id,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Postgres deadlock SQLSTATE. detach_posts_from_flow/attach_posts_to_flow can
 * rarely deadlock against the (unrelated, pre-existing) workflow-client-move
 * trigger path -- a documented, self-recovering residual case (see the
 * migration's header comment) -- so both RPC wrappers retry exactly once.
 *
 * Retry semantics for callers: the SAME closure is re-invoked, so every value
 * it captured (post ids, fingerprint, and for detach_posts_keeping_process the
 * `p_request_id`) is resent unchanged. That is what makes the fase-2 batch
 * idempotency work: generate the request id OUTSIDE the closure (spec §9.4)
 * and the retry is recognized server-side as the same attempt. Never generate
 * an id inside `invoke`. */
const POSTGRES_DEADLOCK_ERRCODE = '40P01';

export async function callRpcWithDeadlockRetry<T>(
  invoke: () => PromiseLike<{ data: T | null; error: { code?: string } | null }>,
): Promise<T> {
  let { data, error } = await invoke();
  if (error?.code === POSTGRES_DEADLOCK_ERRCODE) {
    ({ data, error } = await invoke());
  }
  if (error) throw error;
  return data as T;
}

export interface DetachPostsResult {
  ok: boolean;
  detached: number;
  archived_workflow_ids: number[];
}

/**
 * Detaches posts from their workflow (workflow_id -> NULL) via the dedicated
 * detach_posts_from_flow RPC -- the only sanctioned way to move a post out of
 * a flow (see updateWorkflowPost's doc comment). When `archiveEmptyFlow` is
 * true, any source workflow left with zero posts by this exact batch is
 * archived as part of the same call.
 */
export async function detachPostsFromWorkflow(
  postIds: number[],
  archiveEmptyFlow = false,
): Promise<DetachPostsResult> {
  return callRpcWithDeadlockRetry<DetachPostsResult>(() =>
    supabase.rpc('detach_posts_from_flow', {
      p_post_ids: postIds,
      p_archive_empty_flow: archiveEmptyFlow,
    }),
  );
}

export interface AttachPostResult {
  ok: boolean;
  attached: number;
}

/**
 * Attaches an avulso post to an active workflow (workflow_id -> workflowId)
 * via the dedicated attach_posts_to_flow RPC. The RPC itself takes a batch
 * (`p_post_ids bigint[]`); this wrapper always sends a single-element array
 * since every current caller attaches one post at a time.
 */
export async function attachPostToWorkflow(
  postId: number,
  workflowId: number,
): Promise<AttachPostResult> {
  return callRpcWithDeadlockRetry<AttachPostResult>(() =>
    supabase.rpc('attach_posts_to_flow', {
      p_post_ids: [postId],
      p_workflow_id: workflowId,
    }),
  );
}

export interface MovePostsResult {
  ok: boolean;
  moved: number;
  target_workflow_id: number;
  archived_workflow_ids: number[];
  /** New-flow path only, and only once migration 20260901120000 is applied:
   *  the freshly created workflow row and its cloned etapas, so the UI can
   *  open the destination drawer immediately instead of waiting for the
   *  board's workflows + all-active-etapas refetch cascade. Treat as
   *  optional -- an older DB simply omits them. */
  workflow?: Workflow;
  etapas?: WorkflowEtapa[];
}

/**
 * Moves posts from their current workflow into a brand-new one cloned from it
 * (etapas copied; the ones before `startOrdem` land as concluded, `startOrdem`
 * becomes the active etapa) via the move_posts_to_new_flow RPC -- part of the
 * same sanctioned-move family as detach/attach (see updateWorkflowPost's doc
 * comment). `sourceWorkflowId` is the flow the whole batch must still belong
 * to; a stale selection fails with post_not_in_source_flow instead of acting
 * on the wrong flow.
 */
export async function movePostsToNewFlow(
  postIds: number[],
  sourceWorkflowId: number,
  opts: { titulo: string; startOrdem: number; archiveEmptyFlow?: boolean },
): Promise<MovePostsResult> {
  return callRpcWithDeadlockRetry<MovePostsResult>(() =>
    supabase.rpc('move_posts_to_new_flow', {
      p_post_ids: postIds,
      p_source_workflow_id: sourceWorkflowId,
      p_titulo: opts.titulo,
      p_start_ordem: opts.startOrdem,
      p_archive_empty_flow: opts.archiveEmptyFlow ?? false,
    }),
  );
}

/**
 * Moves posts straight from one workflow into another active workflow of the
 * same client AND same template (never transiently avulso) via the
 * move_posts_to_existing_flow RPC. Same declared-source contract as
 * movePostsToNewFlow.
 */
export async function movePostsToExistingFlow(
  postIds: number[],
  sourceWorkflowId: number,
  targetWorkflowId: number,
  archiveEmptyFlow = false,
): Promise<MovePostsResult> {
  return callRpcWithDeadlockRetry<MovePostsResult>(() =>
    supabase.rpc('move_posts_to_existing_flow', {
      p_post_ids: postIds,
      p_source_workflow_id: sourceWorkflowId,
      p_target_workflow_id: targetWorkflowId,
      p_archive_empty_flow: archiveEmptyFlow,
    }),
  );
}

export interface StandalonePost extends WorkflowPost {
  cliente_nome: string;
}

/**
 * A single post plus its client's name, for the StandalonePostDrawer (Task 14)
 * -- the avulso equivalent of opening a post inside its WorkflowDrawer.
 * `maybeSingle` (not `single`): a deep link to a post deleted in another tab
 * should resolve to `null`, not throw.
 */
export async function getStandalonePost(postId: number): Promise<StandalonePost | null> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .select(`*, clientes(nome), ${TIKTOK_TARGET_STATE_EMBED}`)
    .eq('id', postId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { clientes, ...rest } = data as WorkflowPost & {
    clientes: { nome: string } | null;
    targets_state?: unknown;
  };
  return {
    ...(applyTikTokTargetState(rest) as WorkflowPost),
    cliente_nome: clientes?.nome ?? '',
  };
}

/** Grava a ordem dos posts de um fluxo numa transacao so via RPC: se algo
 *  falha, nada muda (antes eram N UPDATEs soltos e uma falha deixava ordens
 *  repetidas). Escopo por cliente e posse conferidos no servidor. */
export async function reorderWorkflowPosts(
  updates: { id: number; ordem: number }[],
): Promise<void> {
  if (updates.length === 0) return;
  const { error } = await supabase.rpc('reorder_workflow_posts', {
    p_post_ids: updates.map((u) => u.id),
    p_ordens: updates.map((u) => u.ordem),
  });
  if (error) throw error;
}

/** Grava a ordem manual do board de Publicacoes em lote via RPC (posse
 *  all-or-nothing no servidor). board_ordem null limpa o rank. */
export async function reorderBoardPosts(
  updates: { id: number; board_ordem: number | null }[],
): Promise<void> {
  if (updates.length === 0) return;
  const { error } = await supabase.rpc('reorder_board_posts', {
    p_post_ids: updates.map((u) => u.id),
    p_ordens: updates.map((u) => u.board_ordem),
  });
  if (error) throw error;
}

export async function createPropertyDefinition(
  templateId: number,
  payload: Omit<TemplatePropertyDefinition, 'id' | 'template_id' | 'conta_id' | 'created_at'>,
): Promise<TemplatePropertyDefinition> {
  const conta_id = await getContaId();
  const { data, error } = await supabase
    .from('template_property_definitions')
    .insert({ ...payload, template_id: templateId, conta_id })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updatePropertyDefinition(
  id: number,
  payload: Partial<
    Omit<TemplatePropertyDefinition, 'id' | 'template_id' | 'conta_id' | 'created_at'>
  >,
): Promise<TemplatePropertyDefinition> {
  const conta_id = await getContaId();
  const { data, error } = await supabase
    .from('template_property_definitions')
    .update(payload)
    .eq('id', id)
    .eq('conta_id', conta_id)
    .select()
    .single();
  if (error) throw error;
  if (!data) throw new Error('Property definition not found');
  return data;
}

export async function deletePropertyDefinition(id: number): Promise<void> {
  const conta_id = await getContaId();
  const { error } = await supabase
    .from('template_property_definitions')
    .delete()
    .eq('id', id)
    .eq('conta_id', conta_id);
  if (error) throw error;
}

export async function upsertPostPropertyValue(
  postId: number,
  definitionId: number,
  value: unknown,
): Promise<void> {
  const { error } = await supabase.from('post_property_values').upsert(
    {
      post_id: postId,
      property_definition_id: definitionId,
      value,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'post_id,property_definition_id' },
  );
  if (error) throw error;
}

export async function createWorkflowSelectOption(
  workflowId: number,
  definitionId: number,
  label: string,
  color: string,
): Promise<WorkflowSelectOption> {
  const conta_id = await getContaId();
  const { data, error } = await supabase
    .from('workflow_select_options')
    .insert({
      workflow_id: workflowId,
      property_definition_id: definitionId,
      label,
      color,
      conta_id,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getWorkflowSelectOptions(
  workflowId: number,
  definitionId: number,
): Promise<WorkflowSelectOption[]> {
  const { data, error } = await supabase
    .from('workflow_select_options')
    .select('*')
    .eq('workflow_id', workflowId)
    .eq('property_definition_id', definitionId);
  if (error) throw error;
  return data || [];
}

/** Batch-send all internally-approved posts to the client */
export async function sendPostsToCliente(workflowId: number): Promise<void> {
  const { error } = await supabase
    .from('workflow_posts')
    .update({ status: 'enviado_cliente' })
    .eq('workflow_id', workflowId)
    .eq('status', 'aprovado_interno');
  if (error) throw error;
}

/**
 * Statuses a selection send leaves alone: already in the portal, already
 * approved by the client (re-sending would silently drop that approval) or
 * owned by the publish pipeline.
 */
export const SELECTION_SEND_SKIPPED_STATUSES = [
  'enviado_cliente',
  'aprovado_cliente',
  'agendado',
  'postado',
  'falha_publicacao',
] as const satisfies readonly WorkflowPost['status'][];

export function isSendableFromSelection(status: WorkflowPost['status']): boolean {
  return !(SELECTION_SEND_SKIPPED_STATUSES as readonly string[]).includes(status);
}

/**
 * Sends the SELECTED posts of a fluxo to the client portal from any team-owned
 * status (rascunho, revisão, aprovado interno, correção). Unlike
 * `sendPostsToCliente` it does not require `aprovado_interno`. Clears
 * `custom_status_id` like the status picker does: a custom status must behave
 * as the canonical one it points at. Returns how many posts actually moved.
 */
export async function sendSelectedPostsToCliente(
  workflowId: number,
  postIds: number[],
): Promise<number> {
  if (postIds.length === 0) return 0;
  const { data, error } = await supabase
    .from('workflow_posts')
    .update({ status: 'enviado_cliente', custom_status_id: null })
    .eq('workflow_id', workflowId)
    .in('id', postIds)
    .not('status', 'in', `(${SELECTION_SEND_SKIPPED_STATUSES.join(',')})`)
    .select('id');
  if (error) throw error;
  return data?.length ?? 0;
}

/**
 * Sends ONE post to the client portal from whatever status the caller saw
 * (`fromStatus`), so a draft can go straight to the client. The UPDATE is
 * conditional on that status: a zero-row result means it already moved --
 * treated as stale by the caller.
 */
export async function sendPostToCliente(
  postId: number,
  fromStatus: string,
): Promise<WorkflowPost | null> {
  const { data, error } = await supabase
    .from('workflow_posts')
    .update({ status: 'enviado_cliente' })
    .eq('id', postId)
    .eq('status', fromStatus)
    .select()
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function getPostApprovals(postIds: number[]): Promise<PostApproval[]> {
  if (postIds.length === 0) return [];
  const read = (columns: string) =>
    supabase
      .from('post_approvals')
      .select(columns)
      .in('post_id', postIds)
      .order('created_at', { ascending: true });
  let { data, error } = await read('*, post_approval_media_notes(note_id)');
  // Frontend deployed before migration 20261026000001: keep the conversation, no notes.
  if (error && isMissingRelationError(error, 'post_approval_media_notes')) {
    ({ data, error } = await read('*'));
  }
  if (error) throw error;
  type ApprovalRow = Omit<PostApproval, 'media_note_ids'> & {
    post_approval_media_notes?: { note_id: number }[] | null;
  };
  return ((data || []) as unknown as ApprovalRow[]).map(
    ({ post_approval_media_notes, ...approval }) => ({
      ...approval,
      media_note_ids: (post_approval_media_notes ?? []).map((link) => link.note_id),
    }),
  );
}

export async function getPostStatusEvents(postIds: number[]): Promise<PostStatusEvent[]> {
  if (postIds.length === 0) return [];
  const { data, error } = await supabase
    .from('post_status_events')
    .select(
      'id, post_id, from_status, to_status, source, actor_user_id, actor_name, post_approval_id, from_custom_status_id, to_custom_status_id, from_custom_nome, to_custom_nome, created_at',
    )
    .in('post_id', postIds)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

/** Lazy, per-post fetch (only called when the version-history sheet opens) --
 *  unlike getPostStatusEvents, deliberately NOT batch-prefetched for every post
 *  in a workflow, since a row carries a full `conteudo` jsonb snapshot.
 *  Ordered/anchored on last_touched_at (when a coalesced group was last
 *  touched), not created_at -- see PostVersionHistorySheet. */
export async function getPostContentVersions(postIds: number[]): Promise<PostContentVersion[]> {
  if (postIds.length === 0) return [];
  const { data, error } = await supabase
    .from('post_content_versions')
    .select(
      'id, post_id, conteudo, conteudo_plain, ig_caption, tiktok_caption, geral_caption, changed_fields, source, actor_user_id, actor_name, suggestion_id, created_at, last_touched_at',
    )
    .in('post_id', postIds)
    .order('last_touched_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function replyToPostApproval(
  postId: number,
  /** Unused: post_approvals keys on post_id alone, so replying to a post
   *  avulso (workflow_id null) works the same way. Kept as a parameter for
   *  callers that still pass the post's workflow context along. */
  _workflowId: number | null,
  comentario: string,
): Promise<void> {
  const author_user_id = await getUserId();
  const { error } = await supabase.from('post_approvals').insert({
    post_id: postId,
    token: null,
    action: 'mensagem',
    comentario,
    is_workspace_user: true,
    author_user_id,
  });
  if (error) throw error;
}

// =============================================
// POST EDIT SUGGESTIONS
// =============================================

/**
 * The logical fields of an edit suggestion. `changed_fields` keeps storing the column names:
 *   texto          -> conteudo + conteudo_plain (always together)
 *   legenda        -> ig_caption
 *   legenda_tiktok -> tiktok_caption (workflow_posts)
 *   legenda_geral  -> geral_caption (post_targets.caption of the `geral` row)
 */
export type SuggestionField = 'texto' | 'legenda' | 'legenda_tiktok' | 'legenda_geral';

export interface PostEditSuggestion {
  id: number;
  post_id: number;
  suggested_conteudo: Record<string, unknown> | null;
  suggested_conteudo_plain: string;
  suggested_ig_caption: string | null;
  suggested_tiktok_caption: string | null;
  suggested_geral_caption: string | null;
  /** Per-field base: what the client started from. NULL on rows created before the base was kept. */
  original_conteudo: Record<string, unknown> | null;
  original_conteudo_plain: string | null;
  original_ig_caption: string | null;
  original_tiktok_caption: string | null;
  original_geral_caption: string | null;
  /** `post_targets.id` of the Geral row when `geral_caption` entered `changed_fields`. A live row
   *  with another id was removed and re-added: the suggestion no longer applies to it. */
  geral_target_id: number | null;
  /** `tiktok_caption` was NULL (TikTok following Instagram) when `ig_caption` entered
   *  `changed_fields`. */
  tiktok_followed_ig: boolean | null;
  changed_fields: string[];
  status: 'pending' | 'accepted' | 'rejected' | 'superseded';
  updated_at: string;
}

export async function getPostEditSuggestions(postIds: number[]): Promise<PostEditSuggestion[]> {
  if (postIds.length === 0) return [];
  const { data, error } = await supabase
    .from('post_edit_suggestions')
    .select(
      'id, post_id, suggested_conteudo, suggested_conteudo_plain, suggested_ig_caption, suggested_tiktok_caption, suggested_geral_caption, original_conteudo, original_conteudo_plain, original_ig_caption, original_tiktok_caption, original_geral_caption, geral_target_id, tiktok_followed_ig, changed_fields, status, updated_at',
    )
    .in('post_id', postIds)
    .eq('status', 'pending');
  if (error) throw error;
  return data || [];
}

/**
 * Whether the post has a client edit suggestion nobody reviewed yet. Head count, so no row
 * travels. Only `pending` counts: `accepted`, `rejected` and `superseded` are closed.
 */
export async function hasPendingEditSuggestion(postId: number): Promise<boolean> {
  const { count, error } = await supabase
    .from('post_edit_suggestions')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId)
    .eq('status', 'pending');
  if (error) throw error;
  return (count ?? 0) > 0;
}

/**
 * Posts the "aprovar todos" of `advance_workflow_from_approval` moves to `aprovado_cliente`:
 * every post of the fluxo outside these statuses (the RPC's own NOT IN list,
 * 20261023000001). Keep both lists together.
 */
const APPROVE_ALL_SKIPPED_STATUSES = [
  'aprovado_cliente',
  'agendado',
  'postado',
  'falha_publicacao',
];

/**
 * How many posts the bulk approval is about to move that still carry a pending client
 * suggestion, for the count line in the approval-exit dialog.
 */
export async function countPendingEditSuggestionsInWorkflow(workflowId: number): Promise<number> {
  const { count, error } = await supabase
    .from('post_edit_suggestions')
    .select('id, workflow_posts!inner(workflow_id, status)', { count: 'exact', head: true })
    .eq('status', 'pending')
    .eq('workflow_posts.workflow_id', workflowId)
    .not('workflow_posts.status', 'in', `(${APPROVE_ALL_SKIPPED_STATUSES.join(',')})`);
  if (error) throw error;
  return count ?? 0;
}

/**
 * How many of `postIds` still carry a pending client suggestion, for the count line in the
 * batch-schedule dialog (moving a post to `agendado` closes the suggestion as superseded).
 */
export async function countPendingEditSuggestionsForPosts(postIds: number[]): Promise<number> {
  if (postIds.length === 0) return 0;
  const { count, error } = await supabase
    .from('post_edit_suggestions')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending')
    .in('post_id', postIds);
  if (error) throw error;
  return count ?? 0;
}

/**
 * `expectedUpdatedAt` is the `updated_at` of the version the team reviewed. The client can
 * keep editing a pending suggestion, so the RPC refuses with `suggestion_changed` when the
 * row moved on since then instead of applying a version nobody on the team has seen.
 * `fields` is what to apply: a field left out keeps the live value. The RPC raises
 * `suggestion_conflict` when it is NULL and a changed field was also edited by the team, so the
 * CRM always passes it. `acknowledged` is the subset of `fields` the team saw in conflict and
 * chose to take from the client ("Usar a versão do cliente"); the RPC re-checks conflicts on the
 * live post and raises `suggestion_conflict` for any field in `fields` that conflicts there and
 * is not acknowledged, so a stale drawer can never overwrite a team edit. No conflict on screen:
 * pass `[]`.
 */
export async function acceptEditSuggestion(
  id: number,
  expectedUpdatedAt: string | undefined,
  fields: SuggestionField[],
  acknowledged: SuggestionField[],
): Promise<void> {
  const { error } = await supabase.rpc('accept_edit_suggestion', {
    p_suggestion_id: id,
    p_expected_updated_at: expectedUpdatedAt ?? null,
    p_fields: fields,
    p_acknowledged: acknowledged,
  });
  if (error) throw error;
}

export async function rejectEditSuggestion(id: number): Promise<void> {
  const { error } = await supabase.rpc('reject_edit_suggestion', { p_suggestion_id: id });
  if (error) throw error;
}
