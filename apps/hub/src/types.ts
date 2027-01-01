import type { ContentFormat, PlatformId, VideoOrientacao } from '@mesaas/platforms';
export interface WorkspaceInfo {
  name: string;
  logo_url: string | null;
  brand_color: string;
}

/** Body of the 401 `login_required` answer: what the login screen needs to brand itself. */
export type HubLoginPayload = {
  workspace: {
    name: string;
    logo_url: string | null;
    brand_color: string;
    /** Workspace language. Absent on an older function = Portuguese. */
    language?: 'pt' | 'en';
  };
  hub_theme: HubBootstrap['hub_theme'];
};

export interface HubThemeInfo {
  customized: boolean;
  surface: string;
  font_display: string;
  font_body: string;
  radius: string;
  card_style: string;
  logo_style: string; // 'round' | 'wordmark'
  logo_dark_url: string | null;
  hide_branding: boolean;
  default_appearance: string; // 'light' | 'dark'
}

/** Who is looking at the Hub: a team member (read only) or the client. Absent on an older function = client. */
export type HubViewer = { kind: 'staff'; nome: string } | { kind: 'client' };

export interface HubBootstrap {
  viewer?: HubViewer;
  /** Workspace language the portal opens in (an explicit toggle wins). Absent on an older function = Portuguese. */
  language?: 'pt' | 'en';
  workspace: WorkspaceInfo;
  cliente_nome: string;
  /** The client's connected Instagram avatar; null when no account is linked. */
  cliente_foto_url: string | null;
  is_active: boolean;
  cliente_id: number;
  feature_mensagens: boolean;
  /**
   * Gravação de áudio no briefing (planos Pro e Max). Optional porque um bundle
   * novo pode falar com um hub-bootstrap ainda antigo: ausente = desligado.
   */
  feature_briefing_audio?: boolean;
  /**
   * Agenda compartilhada com o cliente (plano com feature_agenda). Optional for the same
   * reason: a hub-bootstrap deployed before the Agenda omits it, which means off.
   */
  feature_agenda?: boolean;
  /**
   * Identidade visual "Pauta" (feature_hub_pauta). Optional for the same reason as
   * feature_agenda: absent = classic look.
   */
  feature_hub_pauta?: boolean;
  /**
   * Linha editorial (feature_linha_editorial). Optional for the same reason as
   * feature_agenda: absent = off.
   */
  feature_linha_editorial?: boolean;
  /** Absent on a stale/pre-migration bootstrap response — treat as neutral (no customization). */
  hub_theme?: HubThemeInfo;
  /** Who is logged in (client login); null when anonymous. Absent on an older function. */
  person?: { nome: string; email: string } | null;
  /** The workspace asks its clients to log in. Absent on an older function = off. */
  require_login?: boolean;
}

export interface HubPostMedia {
  id: number;
  post_id: number;
  kind: 'image' | 'video';
  mime_type: string;
  url: string | null;
  thumbnail_url: string | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  is_cover: boolean;
  sort_order: number;
  blur_data_url?: string | null;
  playback?: { hls: string; expires_at: string } | null;
  /** ISO timestamp when this file was permanently lost (Aug 2026 R2 incident and any
   * future reconciliation); null when the file is fine. Optional only because a
   * response cached before this field shipped omits the key — check the value,
   * never key presence. */
  media_lost_at?: string | null;
}

/** Why a post the client already saw is back with the agency (Hub-only, never stored). */
export type EmProducaoReason = 'proxima_aprovacao' | 'correcao' | 'ajuste';

export interface HubPost {
  id: number;
  titulo: string;
  tipo: ContentFormat;
  /** Which of the two video formats a `reels` post is. Absent on payloads from an older
   * function: read as vertical. */
  video_orientacao?: VideoOrientacao;
  /** Target platform(s) for publishing. Absent on stale/pre-migration cached payloads —
   * treat as 'instagram' (mirrors the DB default). */
  platform?: 'instagram' | 'tiktok' | 'both' | 'other';
  /** Reel de teste (Instagram trial reel): publicado só para não-seguidores até
   * a graduação. Absent em payloads antigos em cache — tratar como null. */
  ig_trial_strategy?: 'manual' | 'auto' | null;
  /** Instagram collaborators (collab post), lowercase usernames without `@`. Absent em
   * payloads antigos em cache — tratar como []. */
  ig_collaborators?: string[];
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
  ordem: number;
  conteudo: Record<string, unknown> | null;
  conteudo_plain: string;
  scheduled_at: string | null;
  ig_caption: string | null;
  instagram_permalink: string | null;
  tiktok_post_url?: string | null;
  /** Destinations (post_targets rows) in PLATFORM_IDS order. Absent on stale cached payloads
   * and before the hub-posts deploy: derive from `platform` (see resolvePostTargets). */
  targets?: PlatformId[];
  /** Own TikTok caption. Null = TikTok publishes the Instagram caption. Absent on old payloads. */
  tiktok_caption?: string | null;
  /** Caption of the Geral destination (post_targets.caption). Null when the row has none or
   * there is no Geral destination; absent (undefined) on old payloads. */
  geral_caption?: string | null;
  published_at: string | null;
  publish_error: string | null;
  /** Set when the storage auto-clean removed this post's media after
   * publication — an empty media list then means "removed", not "none yet". */
  media_autocleaned_at?: string | null;
  /** Null for a post created outside any fluxo ("avulso") — arrives paired with a null
   * workflow_titulo/workflow_created_at, including for clients with zero fluxos. */
  workflow_id: number | null;
  workflow_titulo: string | null;
  workflow_created_at: string | null;
  media: HubPostMedia[];
  cover_media: HubPostMedia | null;
  pending_suggestion: PendingEditSuggestion | null;
  suggestion_rejected_at: string | null;
  /** Set by hub-posts when the post is back in an internal status after the client
   * saw it. Absent on stale cached payloads and before the function deploy: treat
   * as null (not in production). */
  em_producao?: EmProducaoReason | null;
}

/** A reply on a media note. Mirrors HubMediaNoteReplyDTO (supabase/functions/_shared). */
export interface HubMediaNoteReply {
  id: number;
  author: 'client' | 'team';
  author_name: string | null;
  body: string;
  created_at: string;
}

/**
 * A note pinned to a carousel slide, a video moment and/or a spot on post media.
 * Mirrors HubMediaNoteDTO. `link_id` is the current `HubPostMedia.id`, null when the
 * note belongs to a previous version of the media (`is_previous_version`).
 */
export interface HubMediaNote {
  id: number;
  post_id: number;
  media_kind: 'image' | 'video';
  link_id: number | null;
  /** 0-based. */
  slide_index: number;
  is_previous_version: boolean;
  t_seconds: number | null;
  /** Both or neither, each 0..1. */
  x: number | null;
  y: number | null;
  author: 'client' | 'team';
  author_name: string | null;
  body: string;
  status: 'open' | 'resolved';
  resolved_at: string | null;
  created_at: string;
  replies: HubMediaNoteReply[];
}

export interface HubPostProperty {
  post_id: number;
  value: unknown;
  template_property_definitions: {
    name: string;
    type: string;
    config: { options?: { id: string; label: string; color: string }[] };
    portal_visible: boolean;
    display_order: number;
  };
}

export interface HubSelectOption {
  workflow_id: number;
  property_definition_id: number;
  option_id: string;
  label: string;
  color: string;
}

/**
 * The logical fields a client edit suggestion can touch: `texto` = conteudo + conteudo_plain,
 * `legenda` = ig_caption, `legenda_tiktok` = tiktok_caption, `legenda_geral` = the Geral
 * destination's caption (post_targets.caption).
 */
export type SuggestionField = 'texto' | 'legenda' | 'legenda_tiktok' | 'legenda_geral';

/**
 * The values the client started editing from, per touched field (texto: `conteudo` +
 * `conteudo_plain`; legenda: `ig_caption`). The server compares them with the live post to
 * detect a team edit made in between. A touched field's keys are always present, `null`
 * included: the RPC tests key presence, and JSON.stringify drops `undefined`.
 */
export interface SuggestionBases {
  conteudo?: Record<string, unknown> | null;
  conteudo_plain?: string | null;
  ig_caption?: string | null;
  /** Raw `tiktok_caption` (null = TikTok was following the Instagram caption). */
  tiktok_caption?: string | null;
  /** Raw Geral caption (post_targets.caption of the geral row). */
  geral_caption?: string | null;
}

export interface PendingEditSuggestion {
  id: number;
  suggested_conteudo: Record<string, unknown> | null;
  suggested_conteudo_plain: string;
  suggested_ig_caption: string | null;
  /** Absent on cached payloads and before the hub-posts deploy. Read only when
   * `tiktok_caption` is in `changed_fields`. */
  suggested_tiktok_caption?: string | null;
  /** Same, for `geral_caption`. */
  suggested_geral_caption?: string | null;
  changed_fields: string[];
  updated_at: string;
}

export interface PostApproval {
  id: number;
  post_id: number;
  action: 'aprovado' | 'correcao' | 'mensagem';
  comentario: string | null;
  is_workspace_user: boolean;
  created_at: string;
  motivo?: CorrectionReason | null;
  /** Name of the logged-in client person who acted (client login); absent on an older function. */
  hub_person_nome?: string | null;
  /** True when the logged-in session person wrote this row (decided by the function); absent on an older function. */
  is_mine?: boolean;
}

export type CorrectionReason = 'midia' | 'texto' | 'legenda' | 'outro';

/** hub-post-history DTO. Sanitized server-side: no from_status, no actor names, no TipTap JSON. */
export interface PostHistoryEvent {
  id: number;
  to_status:
    | 'enviado_cliente'
    | 'aprovado_cliente'
    | 'correcao_cliente'
    | 'agendado'
    | 'postado'
    | 'falha_publicacao';
  source: 'client' | 'team' | 'system';
  created_at: string;
  post_approval_id: number | null;
  /** Present only on enviado_cliente events: the text the client saw on that send. */
  snapshot: { conteudo_plain: string | null; ig_caption: string | null } | null;
}

export interface PostHistoryApproval {
  id: number;
  action: 'aprovado' | 'correcao' | 'mensagem';
  comentario: string | null;
  motivo: CorrectionReason | null;
  is_workspace_user: boolean;
  created_at: string;
  /** Client-visible media notes that were open when this decision was sent. Absent on
   * stale cached payloads and before the function deploy: treat as 0. */
  open_note_count?: number;
  /** Name of the logged-in client person who acted (client login); absent on an older function. */
  hub_person_nome?: string | null;
  /** True when the logged-in session person wrote this row (decided by the function); absent on an older function. */
  is_mine?: boolean;
}

export interface PostHistoryResponse {
  events: PostHistoryEvent[];
  approvals: PostHistoryApproval[];
  /** Client-visible media notes of the post, present once it has been sent to the client.
   * Absent on stale cached payloads and before the function deploy: treat as []. */
  media_notes?: HubMediaNote[];
}

export interface HubBrand {
  id: string;
  cliente_id: number;
  logo_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  font_primary: string | null;
  font_secondary: string | null;
}

export interface HubBrandFile {
  id: string;
  cliente_id: number;
  name: string;
  file_url: string;
  file_type: string;
  display_order: number;
}

export interface HubPage {
  id: string;
  title: string;
  display_order: number;
  created_at: string;
}

export interface HubPageFull extends HubPage {
  content: HubContentBlock[];
}

export interface HubLegacyBlock {
  type: 'paragraph' | 'heading' | 'image' | 'link' | 'markdown';
  content: string;
  href?: string;
  level?: 1 | 2 | 3;
}

export interface HubRichTextBlock {
  type: 'richtext';
  /** Documento ProseMirror do TipTap. Lido por `RichTextContent`. */
  doc: Record<string, unknown>;
}

export type HubContentBlock = HubLegacyBlock | HubRichTextBlock;

export interface HubAudio {
  url: string;
  mime: string;
  duration_seconds: number | null;
  transcription_status: 'pending' | 'done' | 'failed' | null;
  recorded_at: string | null;
}
export type BriefingAudio = HubAudio;

export interface BriefingQuestion {
  id: string;
  question: string;
  answer: string | null;
  section: string | null;
  display_order: number;
  audio: BriefingAudio | null;
}

export interface BriefingAudioResponse {
  ok: boolean;
  answer: string | null;
  transcript: string | null;
  audio: BriefingAudio | null;
}

export interface IdeiaAudioResponse {
  ok: boolean;
  transcript: string | null;
  audio: HubAudio | null;
}

export interface Briefing {
  id: string;
  title: string;
  display_order: number;
  questions: BriefingQuestion[];
}

export interface IdeiaReaction {
  id: string;
  membro_id: number;
  emoji: string;
  membros: { nome: string };
}

export interface IdeiaImage {
  id: number;
  file_id: number;
  url: string;
  thumbnail_url: string | null;
  blur_data_url: string | null;
  width: number | null;
  height: number | null;
  sort_order: number;
}

export interface HubIdeia {
  id: string;
  titulo: string;
  // Optional: an ideia can be conveyed entirely through its audio recording instead.
  descricao: string | null;
  links: string[];
  tipo: 'ideia' | 'solicitacao';
  status: 'nova' | 'em_analise' | 'aprovada' | 'descartada' | 'convertida' | 'concluida';
  comentario_agencia: string | null;
  comentario_autor_id: number | null;
  comentario_at: string | null;
  comentario_autor: { nome: string } | null;
  created_at: string;
  updated_at: string;
  ideia_reactions: IdeiaReaction[];
  images: IdeiaImage[];
  origem: 'cliente' | 'agencia';
  audio: (HubAudio & { transcript: string | null }) | null;
}

export interface InstagramProfile {
  username: string | null;
  profilePictureUrl: string | null;
}

export interface InstagramFeedProfile extends InstagramProfile {
  followerCount: number;
  followingCount: number;
  mediaCount: number;
}

export interface InstagramFeedPost {
  id: string;
  thumbnailUrl: string | null;
  mediaType: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';
  permalink: string;
  postedAt: string;
  impressions: number;
}

export interface InstagramFeedData {
  profile: InstagramFeedProfile;
  recentPosts: InstagramFeedPost[];
}

export interface HubPostsResponse {
  posts: HubPost[];
  postApprovals: PostApproval[];
  /** Client-visible media notes for the posts in this response. Absent on stale cached
   * payloads: treat as []. */
  mediaNotes?: HubMediaNote[];
  propertyValues: HubPostProperty[];
  workflowSelectOptions: HubSelectOption[];
  instagramProfile: InstagramProfile | null;
  autoPublishOnApproval?: boolean;
  /** Workflows mid dual-approval: a later client-approval etapa is still open,
   * so approving now will NOT auto-schedule (mirrors hub-approve's guard). */
  autoPublishSuspendedWorkflowIds?: number[];
  /** Posts avulsos com processo individual que ainda tem outra etapa de
   * aprovação adiante: aprovar agora NÃO autoagenda (espelha hub-approve). */
  autoPublishSuspendedPostIds?: number[];
  /** Shell only: present when published posts older than the 90-day window exist. Opaque;
   * pass it back as `before`. Absent from older backends, which return everything. */
  olderCursor?: string | null;
  /** Shell only: the window's start (ISO). Calendar months starting before it need a range fetch. */
  historyCutoff?: string | null;
  /** History pages only: the next page's cursor, null on the last page. */
  nextCursor?: string | null;
}

export interface DashboardTopPost {
  id: string;
  thumbnailUrl: string | null;
  mediaType: string;
  permalink: string;
  postedAt: string;
  likes: number;
  comments: number;
  reach: number;
  impressions: number;
  saved: number;
  shares: number;
  engagementRate: number;
}

export interface DashboardFollowerEntry {
  date: string;
  followerCount: number;
}

export interface DashboardReachEntry {
  date: string;
  reach: number;
  impressions: number;
}

export interface DashboardAccount {
  followerCount: number;
  followingCount: number;
  mediaCount: number;
  reach28d: number;
  impressions28d: number;
  lastSyncedAt: string | null;
}

export type DashboardPlatform = 'instagram' | 'tiktok';

export type HubAccountState = 'connected' | 'needs_reconnect';

/** Fixed 30-day window. */
export interface FollowersDelta {
  value: number;
  since: string;
  fullWindow: boolean;
}

export interface HubAccountSummary {
  platform: DashboardPlatform;
  state: HubAccountState;
  username: string | null;
  followerCount: number | null;
  /** null with fewer than two usable points. */
  followersDelta: FollowersDelta | null;
  lastSyncedAt: string | null;
  /** Present for the matching platform only. */
  instagram?: { reach28d: number | null; impressions28d: number | null; mediaCount: number | null };
  tiktok?: { views30d: number; likesTotal: number | null; videoCount: number | null };
}

export interface DashboardTopVideo {
  id: string;
  coverUrl: string | null;
  shareUrl: string | null;
  postedAt: string | null;
  durationSeconds: number | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  /** One decimal; null when the video has no views. */
  engagementRate: number | null;
}

export interface DashboardViewsEntry {
  date: string;
  views: number;
}

export interface HubDashboardResponse {
  topPosts: DashboardTopPost[];
  followerHistory: DashboardFollowerEntry[];
  reachHistory: DashboardReachEntry[];
  account: DashboardAccount | null;
  period: number;
  // The three below are optional: an older function may answer during the deploy window.
  /** The platform the detail in this response is for. */
  platform?: DashboardPlatform;
  /** Only the accounts that get a card, Instagram first. */
  accounts?: HubAccountSummary[];
  /** Only when the resolved platform is tiktok and its account has a card. */
  tiktok?: {
    topVideos: DashboardTopVideo[];
    followerHistory: DashboardFollowerEntry[];
    viewsHistory: DashboardViewsEntry[];
  };
}

export interface MensagemFeedItem {
  source: 'post_feedback' | 'edit_suggestion' | 'mensagem' | 'media_note' | 'media_note_reply';
  item_id: number;
  cliente_id: number;
  cliente_nome: string;
  post_id: number | null;
  workflow_id: number | null;
  post_titulo: string | null;
  action: string | null;
  content: string | null;
  is_workspace_user: boolean;
  author_user_id: string | null;
  author_name: string | null;
  author_avatar_url: string | null;
  /** Name of the logged-in client person who wrote it (client login); absent on an older function. */
  client_person_name?: string | null;
  /** True when the logged-in session person wrote this row (decided by the function); absent on an older function. */
  is_mine?: boolean;
  created_at: string;
}

export interface HubMensagensResponse {
  items: MensagemFeedItem[];
  unread: number;
}

export interface MensagensCursor {
  before: string;
  beforeSource: MensagemFeedItem['source'];
  beforeItemId: number;
}

/** A pending reschedule request the client made for one occurrence. */
export interface HubAgendaRemarcacao {
  id: number;
  inicio_sugerido: string;
  fim_sugerido: string;
  mensagem: string | null;
  criado_em: string;
}

/**
 * The fields every Agenda card shows: an occurrence as hub-agenda returns it, minus the
 * client-only reschedule request. The guest invite page (agenda-convite) returns exactly this.
 */
export interface AgendaItemBase {
  ocorrencia_id: number;
  sequencia: number;
  inicio: string;
  fim: string;
  dia_inteiro: boolean;
  /** YYYY-MM-DD in `tz`. */
  data_inicio_local: string;
  /** YYYY-MM-DD in `tz`; exclusive for all-day occurrences. */
  data_fim_local: string;
  tz: string;
  titulo: string;
  descricao: string | null;
  local: string | null;
  link_reuniao: string | null;
  /** Effective answer: null = waiting (never answered, or the start moved since). */
  resposta: 'sim' | 'nao' | null;
}

/** One shared occurrence, as hub-agenda returns it (`Item` in the Agenda Hub plan). */
export interface HubAgendaItem extends AgendaItemBase {
  remarcacao: HubAgendaRemarcacao | null;
}

/** Keyset cursor for the next page (`apos_inicio` / `apos_id`). */
export interface HubAgendaCursor {
  inicio: string;
  id: number;
}

export interface HubAgendaResponse {
  itens: HubAgendaItem[];
  proximo: HubAgendaCursor | null;
}

// ── Guest invite (agenda-convite) ───────────────────────────────────────────

/** One occurrence on the guest invite page: `Item` without `remarcacao`; `resposta` is the guest's. */
export type ConviteItem = AgendaItemBase;

/** GET agenda-convite?token=T */
export interface ConviteResponse {
  workspace: { nome: string; brand_color: string | null; logo_url: string | null };
  /** null when the organizer is no longer a member. */
  organizador_nome: string | null;
  titulo: string;
  itens: ConviteItem[];
}

// ── Linha editorial (hub-linha-editorial) ───────────────────────────────────

export type HubLinhaStatus = 'enviada' | 'ajustes' | 'aprovada';
/** The `acao` of a stored resposta. */
export type HubLinhaAcao = 'comentario' | 'aprovado' | 'ajustes';
/** The `acao` a POST may carry: `pendente` undoes a row decision (needs `item_id`). */
export type HubLinhaAcaoEnvio = HubLinhaAcao | 'pendente';
/** The client's decision on one row; null = pending. */
export type HubLinhaItemAprovacao = 'aprovado' | 'ajustes' | null;
export type HubLinhaFormato = 'feed' | 'carrossel' | 'reels' | 'stories';

export interface HubLinhaItem {
  id: string;
  /** YYYY-MM-DD, null = "sem data". */
  data: string | null;
  tipo: HubLinhaFormato;
  /** Read only when `tipo` is `reels`; absent means vertical. */
  video_orientacao?: VideoOrientacao;
  titulo: string;
  direcao: string;
  /** `{ [coluna_id]: value }`, only keys of the visible columns. */
  valores: Record<string, unknown>;
  aprovacao: HubLinhaItemAprovacao;
}

export interface HubLinhaColuna {
  id: string;
  nome: string;
  /** text, number, select, multiselect, date, person, checkbox or url. */
  tipo: string;
  config: { options?: { id: string; label: string; color?: string }[] };
  ordem: number;
}

export interface HubLinhaResposta {
  id: string;
  /** null = a comment on the whole linha. */
  item_id: string | null;
  acao: HubLinhaAcao;
  comentario: string | null;
  is_workspace_user: boolean;
  created_at: string;
}

export interface HubLinha {
  id: string;
  /** First day of the month, YYYY-MM-DD. */
  periodo: string;
  status: HubLinhaStatus;
  enviada_at: string | null;
  decidida_at: string | null;
  rodada: number;
  /** Custom title set by the agency (null: "Linha editorial de {mês}"). */
  titulo: string | null;
  itens: HubLinhaItem[];
  colunas: HubLinhaColuna[];
  /** Current rodada only. */
  respostas: HubLinhaResposta[];
}

export interface HubLinhasResponse {
  linhas: HubLinha[];
}

export interface HubLinhaAcaoBody {
  linha_id: string;
  acao: HubLinhaAcaoEnvio;
  item_id?: string;
  comentario?: string;
}

/** One Hub in the link-less login list (hub-auth app_hubs). `token` only on `open` entries. */
export interface HubAccountHub {
  cliente_id: number;
  client_name: string;
  workspace_name: string;
  workspace_slug: string | null;
  brand_color: string | null;
  logo_url: string | null;
  state: 'open' | 'paused' | 'unavailable';
  role: 'client' | 'staff';
  token?: string;
}

export interface HubAccountHubs {
  person_email: string;
  staff: boolean;
  hubs: HubAccountHub[];
}
