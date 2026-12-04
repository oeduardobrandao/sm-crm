// Rewind snapshot contract, v1. Source of truth for both sides:
// backend mirrors it in supabase/functions/_shared/rewind/types.ts,
// frontend in packages/rewind/src/types.ts. Change it in the spec first.
//
// Rules:
// - The backend stores RAW numbers. All copy, number formatting, comparisons
//   ("81 dias seguidos") and slide order live in the frontend.
// - A block that is absent or null means "no data": the frontend skips the slide.
//   The backend never sends zero-filled placeholders.
// - `since` (ISO date) on a block means the data does not cover the whole year;
//   the slide shows "desde <mês>".
// - Months are 12 numbers, January first. A month before `since` is null.

export type RewindScope = 'workspace' | 'cliente';
export type PostTipo = 'feed' | 'reels' | 'stories' | 'carrossel';
export type PersonaId =
  // cliente
  | 'educador' | 'conversador' | 'viral' | 'constante'
  // workspace
  | 'maquina_de_reels' | 'carrossel_lovers' | 'ritmo_constante' | 'aprovacao_relampago';

export interface RewindSnapshot {
  v: 1;
  scope: RewindScope;
  year: number;
  generated_at: string;          // ISO timestamp
  data_through: string;          // ISO date, last day counted (inclusive)
  subject: {
    name: string;                // workspace or client name
    initials: string;            // 1-2 letters
    agency_name?: string;        // cliente scope only
    brand_color?: string | null; // workspaces.brand_color, hex
    logo_url?: string | null;
    agency_logo_url?: string | null; // cliente scope only: workspaces.logo_url
  };
  posts: {                               // always present; total < 12 never produces a rewind
    total: number;
    by_month: (number | null)[];
    busiest_month: number;                 // 0-11
    by_tipo: Partial<Record<PostTipo, number>>;
    longest_week_streak: number;           // consecutive ISO weeks with >=1 post
    since?: string;
  };
  views?: { total: number; best_post_views?: number; avg_per_post?: number } | null;
  followers?: {
    start: number; end: number; gained: number; pct: number; // pct can be negative
    by_month: (number | null)[];           // month-end follower count
    best_month: number;
    since?: string;
  } | null;
  watch?: {
    minutes: number;                       // total, all sources
    sources: ('reels' | 'youtube')[];
    since?: string;
  } | null;
  top_post?: {
    title: string;                         // caption start or post title, <= 80 chars
    tipo: PostTipo;
    thumbnail_url?: string | null;
    permalink?: string | null;
    views: number; likes: number; saves: number;
    multiple_of_avg?: number;              // views / average views
    cliente_name?: string;                 // workspace scope only
    posted_at: string;
  } | null;
  engagement?: { likes: number; comments: number; saves: number; shares: number } | null;
  best_time?: { weekday: number; hour: number; lift: number } | null; // weekday 0=dom, São Paulo; lift = x average reach
  gbp?: { direction_requests: number; calls: number; rating?: number; new_reviews?: number; since?: string } | null;
  approvals?: {
    approved: number;                      // posts approved by the client
    first_pass_pct?: number;               // 0-100
    median_minutes?: number;               // sent -> approved
    fastest_minutes?: number;              // workspace scope
    favourite_hour?: number;               // cliente scope, 0-23 São Paulo
    since?: string;                        // from get_workflow_analytics.horizonte
  } | null;
  persona?: { id: PersonaId; traits: { key: string; value: number | string }[] } | null;

  // workspace scope only
  clients_growth?: { name: string; pct: number }[] | null;      // top 5, Instagram followers
  team?: { name: string; posts: number; on_time_pct?: number }[] | null; // audience: team
  portfolio?: { active: number; new_in_year: number; over_6_months: number } | null; // audience: owner
}

// Slide ids, in play order. `hidden_slides` in the rewinds row uses these.
export const WORKSPACE_SLIDES = [
  'intro', 'posts', 'formats', 'views', 'watch', 'followers', 'clients_growth',
  'approvals', 'top_post', 'team', 'portfolio', 'persona', 'summary',
] as const;
export const CLIENTE_SLIDES = [
  'intro', 'posts', 'followers', 'views', 'watch', 'top_post', 'engagement',
  'gbp', 'best_time', 'approvals', 'persona', 'summary',
] as const;
