// Rows the Rewind compute modules take. The loader (supabase/functions/rewind/load.ts) fetches
// them already scoped to the workspace (and the client, for a client rewind); the compute
// modules filter by date themselves, so the loader may over-fetch around the year's edges.

export interface PostRow {
  id: number;
  tipo: string;
  status: string;
  published_at: string | null;
  scheduled_at: string | null;
  cliente_id: number;
  responsavel_id: number | null;
  /** null for a post outside any workflow (post avulso). */
  workflow_id?: number | null;
}

/** A step owner of a workflow (`workflow_etapas.responsavel_id`): credited on the team screen. */
export interface StepOwnerRow {
  workflow_id: number;
  responsavel_id: number;
}

export interface IgMediaRow {
  cliente_id: number;
  caption: string | null;
  media_type: string | null;
  media_product_type: string | null;
  permalink: string | null;
  thumbnail_url: string | null;
  posted_at: string | null;
  likes: number | null;
  comments: number | null;
  reach: number | null;
  /** Holds Graph `views` (see _shared/instagram-metrics.ts). */
  impressions: number | null;
  saved: number | null;
  shares: number | null;
}

export interface TikTokVideoRow {
  cliente_id: number;
  posted_at: string | null;
  views: number | null;
}

export interface FollowerRow {
  cliente_id: number;
  /** YYYY-MM-DD */
  date: string;
  follower_count: number;
}

/** youtube_channel_daily rows with content_type = 'all'. */
export interface YoutubeDayRow {
  day: string;
  estimated_minutes_watched: number | null;
}

export interface GbpMetricRow {
  location_name: string;
  day: string;
  call_clicks: number | null;
  business_direction_requests: number | null;
}

export interface GbpRatingRow {
  location_name: string;
  day: string;
  average_rating: number | null;
  total_review_count: number | null;
}

export interface GbpReviewRow {
  create_time: string | null;
}

/** post_approvals with action = 'aprovado' and is_workspace_user = false. */
export interface ApprovalRow {
  post_id: number;
  created_at: string;
}

/** post_status_events of the subject's posts, from the start of the year, unbounded after. */
export interface StatusEventRow {
  id: number;
  post_id: number;
  created_at: string;
  from_status: string | null;
  to_status: string | null;
  source: string | null;
  post_approval_id: number | null;
}

export interface TaskRow {
  responsavel_id: number | null;
  data_limite: string | null;
  concluida_em: string | null;
}

export interface MemberRow {
  id: number;
  nome: string;
}

export interface ClienteRow {
  id: number;
  nome: string;
  status: string | null;
  created_at: string | null;
}

/** Data horizons (ISO instants) of the subject: the workspace, or the client for a client rewind. */
export interface Horizons {
  /** Earliest post_status_events.created_at of the subject (same source as
   * get_workflow_analytics' horizonte.post_events_since, which the service role cannot call). */
  postEventsSince: string | null;
  /** Earliest post_approvals.created_at over the subject's posts. */
  approvalsSince: string | null;
}

export interface CommonInput {
  year: number;
  generatedAt: string;
  /** SP date, inclusive. */
  dataThrough: string;
  /** When the subject (client or workspace) was created in Mesaas. */
  subjectCreatedAt: string | null;
  posts: PostRow[];
  igMedia: IgMediaRow[];
  tiktok: TikTokVideoRow[];
  followers: FollowerRow[];
  youtube: YoutubeDayRow[];
  approvals: ApprovalRow[];
  statusEvents: StatusEventRow[];
  horizons: Horizons;
}

export interface ClienteInput extends CommonInput {
  cliente: { nome: string; sigla: string | null; foto_url: string | null };
  agency: { name: string; brand_color: string | null; logo_url: string | null };
  gbp: { metrics: GbpMetricRow[]; ratings: GbpRatingRow[]; reviews: GbpReviewRow[] };
}

export interface WorkspaceInput extends CommonInput {
  workspace: { name: string; brand_color: string | null; logo_url: string | null };
  clientes: ClienteRow[];
  members: MemberRow[];
  tasks: TaskRow[];
  /** Step owners of the workflows of the counted posts (workspace scope only). */
  stepOwners: StepOwnerRow[];
}
