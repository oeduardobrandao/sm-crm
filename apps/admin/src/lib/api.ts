import { supabase } from './supabase';
import type { SubscriptionInfo, SubscriptionSummary, WorkspaceStatusGroup } from './subscription';
import type {
  BlogMetricsResponse,
  BlogPostDetail,
  BlogPostMetricsResponse,
  BlogPostRow,
  BlogTab,
  EditableField,
  FilePostRow,
} from '../pages/blog/blog-view';

import type { AcquisitionChannel } from './acquisition-channels';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;

// ─── Types ────────────────────────────────────────────────────

export interface WorkspaceSummary {
  id: string;
  name: string;
  logo_url: string | null;
  created_at: string;
  /** Newest audited action in the workspace; null when nothing has ever been logged. */
  last_activity_at: string | null;
  owner: { name: string; email: string; telefone: string | null; marketing_opt_in: boolean } | null;
  member_count: number;
  client_count: number;
  plan_name: string | null;
  /** 'manual' (comp), 'demo' and 'trial' (teste sem cartão) get a badge in the plan cell. */
  plan_source: string | null;
  /** Reverse trial end (admin_list_workspaces); absent on an older payload. */
  reverse_trial_ends_at?: string | null;
  /** converted | downgraded | ended_by_admin once the reverse trial ended. */
  reverse_trial_outcome?: string | null;
  has_overrides: boolean;
  /** Acquisition channel (admin_list_workspaces); absent on an older payload, read as no_data. */
  acquisition_channel?: AcquisitionChannel;
  subscription: SubscriptionSummary | null;
}

export interface WorkspaceDetail {
  workspace: {
    id: string;
    name: string;
    logo_url: string | null;
    created_at: string;
    plan_source?: string;
    /** `workspaces.billing_currency`; absent until platform-admin is redeployed (read as brl). */
    billing_currency?: 'brl' | 'usd';
    /** Set when the Admin created the workspace as a demo account. */
    demo_created_at?: string | null;
    /** Reverse trial (14 dias do Pro sem cartão); absent until platform-admin is redeployed. */
    reverse_trial_started_at?: string | null;
    reverse_trial_ends_at?: string | null;
    reverse_trial_ended_at?: string | null;
    reverse_trial_outcome?: string | null;
    reverse_trial_card_added_at?: string | null;
    reverse_trial_first_paid_at?: string | null;
  };
  affiliate?: { id: string; name: string; code: string } | null;
  /** Where the signup came from; null = no capture and not a demo; absent on an older payload. */
  acquisition?: {
    channel: AcquisitionChannel;
    campaign: string | null;
    captured: boolean;
    first_touch: Record<string, unknown> | null;
    last_touch: Record<string, unknown> | null;
  } | null;
  owner: MemberInfo | null;
  members: MemberInfo[];
  plan: { id: string; name: string } | null;
  override: {
    resource_overrides: Record<string, number> | null;
    feature_overrides: Record<string, boolean> | null;
    notes: string | null;
  } | null;
  resolved_limits: Record<string, number | null> | null;
  resolved_features: Record<string, boolean> | null;
  subscription: SubscriptionInfo | null;
  usage: {
    client_count: number;
    member_count: number;
    integration_count: number;
    /** Absent until platform-admin is redeployed with the brand metrics; render as '—'. */
    instagram_account_count?: number;
    instagram_account_count_active?: number;
    storage_used_bytes?: number;
  };
}

export interface MemberInfo {
  user_id: string;
  name: string;
  email: string;
  telefone: string | null;
  marketing_opt_in: boolean;
  role: string;
  joined_at: string;
}

export interface Plan {
  id: string;
  name: string;
  price_brl: number | null;
  price_brl_annual: number | null;
  /** USD catalog prices in cents; absent on an older payload, null = not set. */
  price_usd?: number | null;
  price_usd_annual?: number | null;
  stripe_product_id: string | null;
  stripe_price_id: string | null;
  stripe_price_id_annual: string | null;
  pagarme_12x_enabled: boolean;
  pagarme_plan_id_annual: string | null;
  pagarme_installment_cents: number | null;
  max_clients: number | null;
  max_team_members: number | null;
  max_workflow_templates: number | null;
  max_active_workflows_per_client: number | null;
  max_instagram_accounts: number | null;
  max_leads: number | null;
  max_hub_tokens: number | null;
  storage_quota_bytes: number | null;
  max_custom_properties_per_template: number | null;
  max_posts_per_workflow: number | null;
  max_workspaces_per_user: number | null;
  max_mcp_keys: number | null;
  feature_instagram: boolean;
  feature_instagram_ai: boolean;
  feature_analytics_reports: boolean;
  feature_best_times: boolean;
  feature_audience_demographics: boolean;
  feature_hub_portal: boolean;
  feature_leads: boolean;
  feature_financial: boolean;
  feature_contracts: boolean;
  feature_ideas: boolean;
  feature_workflow_gantt: boolean;
  feature_workflow_recurrence: boolean;
  feature_csv_import: boolean;
  feature_custom_properties: boolean;
  feature_post_scheduling: boolean;
  feature_auto_sync_cron: boolean;
  feature_post_tagging: boolean;
  feature_brand_customization: boolean;
  feature_mcp: boolean;
  feature_tiktok: boolean;
  feature_mensagens: boolean;
  feature_instagram_automation: boolean;
  feature_briefing_audio: boolean;
  feature_post_processes: boolean;
  feature_agenda: boolean;
  feature_multiplatform: boolean;
  feature_hub_pauta: boolean;
  feature_crm_vidro: boolean;
  feature_financeiro_v2: boolean;
  feature_team_chat: boolean;
  feature_linha_editorial: boolean;
  feature_youtube: boolean;
  feature_google_business: boolean;
  feature_instagram_comments_ai: boolean;
  feature_acesso_por_cliente: boolean;
  feature_instagram_story_automation: boolean;
  rate_instagram_syncs_per_day: number | null;
  rate_ai_analyses_per_month: number | null;
  rate_report_generations_per_month: number | null;
  sort_order: number;
  is_active: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
  workspace_count: number;
  /** Workspaces no teste reverso deste plano (fora de workspace_count). */
  trial_workspace_count?: number;
}

export interface PlatformAdmin {
  id: string;
  user_id: string;
  email: string;
  invited_by: string | null;
  invited_by_email: string | null;
  created_at: string;
}

export interface GlobalBanner {
  id: string;
  type: 'info' | 'warning' | 'critical';
  content: string;
  link: string | null;
  custom_color: string | null;
  target_mode: 'all' | 'plan' | 'workspace';
  target_plan_ids: string[] | null;
  target_workspace_ids: string[] | null;
  dismissible: boolean;
  starts_at: string | null;
  ends_at: string | null;
  status: 'draft' | 'active' | 'archived';
  created_by: string | null;
  created_at: string;
  updated_at: string;
  dismissal_count: number;
}

export type WorkspaceActivityBucket = '7d' | '30d' | 'dormente' | 'nunca';
export type WorkspaceSortKey =
  | 'name'
  | 'plan'
  | 'client_count'
  | 'member_count'
  | 'created_at'
  | 'last_activity_at';
export type SortDir = 'asc' | 'desc';

// A `type` literal (not `interface`) so it keeps the implicit string index signature
// TS grants object-type literals -- adminApi()'s `params` parameter needs that to accept it.
// This matches every other multi-field adminApi() params shape in this file (see
// setWorkspaceOverrides below): none of them are declared as `interface`.
export type ListWorkspacesParams = {
  search?: string;
  /** One plan id or a comma-separated list (OR); see admin_list_workspaces v9. */
  plan_id?: string;
  offset?: number;
  limit?: number;
  /** Freezes the filtered set to how it looked at this instant (ISO), for multi-call exports. */
  as_of?: string;
  /**
   * One subscription status group (WorkspaceStatusGroup) or a comma-separated list of them
   * (OR); mirrors the arms on p_status in admin_list_workspaces v9.
   */
  status?: WorkspaceStatusGroup | (string & {});
  has_overrides?: boolean;
  /** One WorkspaceActivityBucket or a comma-separated list of them (OR). */
  activity?: WorkspaceActivityBucket | (string & {});
  /** ISO timestamp; created_at >= created_since. */
  created_since?: string;
  /** One AcquisitionChannel or a comma-separated list of them (OR). */
  channels?: string;
  sort?: WorkspaceSortKey;
  dir?: SortDir;
};

export interface ListWorkspacesResponse {
  workspaces: WorkspaceSummary[];
  total: number;
  /** Membership count across the whole filtered set, not just the returned page. */
  total_members: number;
  /** Client count across the whole filtered set, not just the returned page. */
  total_clients: number;
  /** Workspaces with plan overrides across the whole filtered set, not just the page. */
  total_with_overrides: number;
  /**
   * Connected Instagram accounts across the whole filtered set. Counts every link, including
   * revoked/expired ones — they still occupy a plan slot until removed. Optional: an admin
   * deployed against a database still on admin_list_workspaces v6 gets no such key.
   */
  total_instagram_accounts?: number;
  /** Subset of total_instagram_accounts whose authorization is still valid. */
  total_instagram_accounts_active?: number;
}

// ─── Column definitions ─────────────────────────────────────

export const RESOURCE_LIMIT_KEYS = [
  'max_clients',
  'max_team_members',
  'max_workflow_templates',
  'max_active_workflows_per_client',
  'max_instagram_accounts',
  'max_leads',
  'max_hub_tokens',
  'storage_quota_bytes',
  'max_custom_properties_per_template',
  'max_posts_per_workflow',
  'max_workspaces_per_user',
  'max_mcp_keys',
] as const;

export const RESOURCE_LIMIT_LABELS: Record<string, string> = {
  max_clients: 'Máx. de clientes',
  max_team_members: 'Máx. de membros da equipe',
  max_workflow_templates: 'Máx. de modelos de fluxo',
  max_active_workflows_per_client: 'Máx. de fluxos por cliente',
  max_instagram_accounts: 'Máx. de contas Instagram',
  max_leads: 'Máx. de leads',
  max_hub_tokens: 'Máx. de tokens do Hub',
  storage_quota_bytes: 'Armazenamento (GB)',
  max_custom_properties_per_template: 'Máx. de propriedades por modelo',
  max_posts_per_workflow: 'Máx. de posts por fluxo',
  max_workspaces_per_user: 'Máx. de workspaces por usuário',
  max_mcp_keys: 'Máx. de chaves MCP',
};

export const FEATURE_FLAG_KEYS = [
  'feature_instagram',
  'feature_instagram_ai',
  'feature_analytics_reports',
  'feature_best_times',
  'feature_audience_demographics',
  'feature_hub_portal',
  'feature_leads',
  'feature_financial',
  'feature_contracts',
  'feature_ideas',
  'feature_workflow_gantt',
  'feature_workflow_recurrence',
  'feature_csv_import',
  'feature_custom_properties',
  'feature_post_scheduling',
  'feature_auto_sync_cron',
  'feature_post_tagging',
  'feature_brand_customization',
  'feature_mcp',
  'feature_tiktok',
  'feature_mensagens',
  'feature_instagram_automation',
  'feature_briefing_audio',
  'feature_post_processes',
  'feature_agenda',
  'feature_multiplatform',
  'feature_hub_pauta',
  'feature_crm_vidro',
  'feature_financeiro_v2',
  'feature_team_chat',
  'feature_linha_editorial',
  'feature_youtube',
  'feature_google_business',
  'feature_instagram_comments_ai',
  'feature_acesso_por_cliente',
  'feature_instagram_story_automation',
] as const;

export const FEATURE_FLAG_LABELS: Record<string, string> = {
  feature_instagram: 'Instagram',
  feature_instagram_ai: 'IA do Instagram',
  feature_analytics_reports: 'Relatórios de analytics',
  feature_best_times: 'Melhores horários',
  feature_audience_demographics: 'Demografia do público',
  feature_hub_portal: 'Portal do Hub',
  feature_leads: 'Leads',
  feature_financial: 'Financeiro',
  feature_contracts: 'Contratos',
  feature_ideas: 'Ideias',
  feature_workflow_gantt: 'Gantt de fluxos',
  feature_workflow_recurrence: 'Recorrência de fluxos',
  feature_csv_import: 'Importação CSV',
  feature_custom_properties: 'Propriedades personalizadas',
  feature_post_scheduling: 'Agendamento de posts',
  feature_auto_sync_cron: 'Sincronização automática',
  feature_post_tagging: 'Marcação de posts',
  feature_brand_customization: 'Personalização de marca',
  feature_mcp: 'MCP (Claude)',
  feature_tiktok: 'TikTok',
  feature_mensagens: 'Mensagens',
  feature_instagram_automation: 'Automação do Instagram',
  feature_briefing_audio: 'Gravação de áudio',
  feature_post_processes: 'Processos individuais (Entregas)',
  feature_agenda: 'Agenda',
  feature_multiplatform: 'Plataformas por fluxo',
  feature_hub_pauta: 'Hub: visual Pauta',
  feature_crm_vidro: 'Visual vidro (CRM desktop)',
  feature_financeiro_v2: 'Financeiro v2 (rentabilidade)',
  feature_team_chat: 'Chat da equipe',
  feature_linha_editorial: 'Linha editorial',
  feature_youtube: 'YouTube',
  feature_google_business: 'Google Meu Negócio',
  feature_instagram_comments_ai: 'Comentários com IA',
  feature_acesso_por_cliente: 'Acesso por cliente',
  feature_instagram_story_automation: 'Automação de resposta a story',
};

export const RATE_LIMIT_KEYS = [
  'rate_instagram_syncs_per_day',
  'rate_ai_analyses_per_month',
  'rate_report_generations_per_month',
] as const;

export const RATE_LIMIT_LABELS: Record<string, string> = {
  rate_instagram_syncs_per_day: 'Sincronizações do Instagram por dia',
  rate_ai_analyses_per_month: 'Análises de IA por mês',
  rate_report_generations_per_month: 'Relatórios gerados por mês',
};

// ─── API Call ─────────────────────────────────────────────────

export interface AdminApiError extends Error {
  body?: Record<string, unknown>;
  status?: number;
}

async function adminApi<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const res = await fetch(`${SUPABASE_URL}/functions/v1/platform-admin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ action, ...params }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unknown error' }));
    const error = new Error(err.error || `API error: ${res.status}`) as AdminApiError;
    // Keep the whole payload: structured errors (e.g. the cross-workspace
    // confirmation gate) carry fields the caller needs, not just a message.
    error.body = err;
    error.status = res.status;
    throw error;
  }

  return res.json();
}

// ─── Exported Functions ───────────────────────────────────────

export function verifyAdmin() {
  return adminApi<{ is_admin: boolean }>('verify-admin');
}

export interface AcquisitionChannelTotals {
  signups: number;
  ever_paid: number;
  paying_now: number;
  /** MRR per currency; never summed across currencies. */
  mrr_cents: { brl: number; usd: number };
}

export interface AcquisitionChannelRow extends AcquisitionChannelTotals {
  /** A classifier value, or 'unknown' | 'demo' | 'no_data'. */
  channel: AcquisitionChannel | (string & {});
  campaigns: ({ campaign: string | null } & AcquisitionChannelTotals)[];
}

/** Signups by acquisition channel for the signup months from_month..to_month (YYYY-MM). */
export function getAcquisitionChannels(from_month: string, to_month: string) {
  return adminApi<{ channels: AcquisitionChannelRow[] }>('get-acquisition-channels', {
    from_month,
    to_month,
  });
}

export function listWorkspaces(params?: ListWorkspacesParams) {
  return adminApi<ListWorkspacesResponse>('list-workspaces', params || {});
}

export function getWorkspace(workspace_id: string) {
  return adminApi<WorkspaceDetail>('get-workspace', { workspace_id });
}

export function listPlans() {
  return adminApi<{ plans: Plan[] }>('list-plans');
}

// ─── Depósitos (admin Métricas page) ──────────────────────────
// Mirror of supabase/functions/platform-admin/deposits-logic.ts. Keep the two in sync by hand.

export type DepositProvider = 'stripe' | 'pagarme';

export interface DepositDayRow {
  /** Day the funds become available at the provider (YYYY-MM-DD). */
  date: string;
  /** Projected day the money reaches the bank account (YYYY-MM-DD). */
  deposit_on: string;
  net_cents: number;
  gross_cents: number;
  fee_cents: number;
  count: number;
  kind: 'payout' | 'projected';
  manual_withdrawal?: boolean;
}

export interface DepositMonthRow {
  /** YYYY-MM */
  month: string;
  net_cents: number;
  gross_cents: number;
  fee_cents: number;
  count: number;
}

export interface ProviderDeposits {
  configured: boolean;
  ok: boolean;
  error?: 'unavailable';
  /** Pagination hit its cap: `upcoming` is incomplete. */
  truncated: boolean;
  balance: { available_cents: number; pending_cents: number; currency: 'brl' | 'usd' } | null;
  meta: Record<string, string | number | boolean | null>;
  upcoming: { next30: DepositDayRow[]; byMonth: DepositMonthRow[] };
  in_transit: { id: string; amount_cents: number; expected_on: string | null; status: string }[];
  recent: { id: string; date: string; amount_cents: number; status: string }[];
}

export interface DepositsResponse {
  generated_at: string;
  currency: 'brl';
  summary: {
    next: { date: string; amount_cents: number; provider: DepositProvider } | null;
    next_30d_cents: number;
    waiting_cents: number;
    /** A configured provider failed: the totals only cover the one that answered. */
    partial: boolean;
  };
  stripe: ProviderDeposits;
  /** Stripe USD money, never summed with BRL; null when there is none. */
  stripe_usd?: ProviderDeposits | null;
  pagarme: ProviderDeposits;
}

export function getDeposits() {
  return adminApi<DepositsResponse>('get-deposits');
}

// ─── Métricas: histórico (sub-projeto B) ─────────────────────

export interface MetricsMovements {
  new: number;
  expansion: number;
  contraction: number;
  past_due: number;
  recovered: number;
  churn: number;
  switch: number;
}

export interface MetricsChurn {
  logos: number;
  lost_cents: number;
  base_logos: number;
  base_cents: number;
  logo_pct: number | null;
  revenue_pct: number | null;
}

export interface MetricsMonth {
  month: string;
  missing: boolean;
  close_date: string | null;
  closed: boolean;
  source: 'cron' | 'backfill' | null;
  mrr_cents: number | null;
  arr_cents: number | null;
  paying_count: number | null;
  by_provider: { stripe: number; pagarme: number } | null;
  by_plan: { plan_id: string | null; name: string; mrr_cents: number }[] | null;
  movements_since: string | null;
  movements: MetricsMovements | null;
  churn: MetricsChurn | null;
}

export interface MetricsHistoryResponse {
  generated_at: string;
  first_month: string | null;
  months: MetricsMonth[];
  /** Same shape for USD subscriptions; absent on an older payload. */
  months_usd?: MetricsMonth[];
}

export interface BackfillReport {
  months_written: number;
  months_kept_cron: number;
  rows_written: number;
  skipped: { stripe_unmapped: number; pagarme_unmapped: number; pagarme_divergent: number };
}

export function getMetricsHistory() {
  return adminApi<MetricsHistoryResponse>('get-metrics-history');
}

export function backfillMetrics() {
  return adminApi<BackfillReport>('backfill-metrics');
}

export interface PayingWorkspace {
  workspace_id: string;
  name: string;
  plan_name: string | null;
  status: string | null;
  /** Billing interval ("month" | "year"). */
  interval: string | null;
  /** Currency of monthly_cents; absent on an older payload (brl). */
  currency?: string;
  /** This workspace's monthly contribution to MRR, in centavos. */
  monthly_cents: number;
  /** Coupon/discount label when the live Stripe amount is discounted. */
  discount_label: string | null;
  /** Whether monthly_cents came from live Stripe or the plan's catalog price. */
  amount_source: 'stripe' | 'pagarme' | 'catalog' | null;
  /** Subscription start (YYYY-MM-DD, São Paulo), trial included; absent on an older payload. */
  subscription_started_on?: string | null;
  owner_name: string | null;
  owner_email: string | null;
  owner_telefone: string | null;
  owner_marketing_opt_in: boolean;
  /** When the workspace was created; feeds describeActivity's "never acted" branch. */
  created_at: string | null;
  /** Newest human work artifact (admin_workspace_last_activity RPC); null = never. */
  last_activity_at: string | null;
}

export interface MrrSummary {
  /** Monthly recurring revenue in centavos (annual subs normalized to monthly). */
  mrr_cents: number;
  /** Number of paid subscriptions counted (status 'active' only — past_due/failed payments are excluded). */
  paying_count: number;
  currency: string;
  /** Per-workspace breakdown, highest monthly contribution first. Sums to mrr_cents (BRL) + usd.mrr_cents. */
  workspaces: PayingWorkspace[];
  /** USD subscriptions, never summed into the BRL headline above. */
  usd?: { mrr_cents: number; paying_count: number };
}

export function getMrr() {
  return adminApi<MrrSummary>('get-mrr');
}

export interface TrialWorkspace {
  workspace_id: string;
  name: string;
  plan_name: string | null;
  /** Billing interval that will apply once the trial converts ("month" | "year"). */
  interval: string | null;
  /** Trial-end date (ISO string), i.e. the subscription's current_period_end. Null if unknown. */
  trial_ends_at: string | null;
  /** Expected monthly contribution once converted (catalog price, annual→monthly). Null if unpriced. */
  monthly_cents: number | null;
  /** Currency of monthly_cents; absent on an older payload (brl). */
  currency?: string;
  owner_name: string | null;
  owner_email: string | null;
  owner_telefone: string | null;
  owner_marketing_opt_in: boolean;
  /** When the workspace was created; feeds describeActivity's "never acted" branch. */
  created_at: string | null;
  /** Newest human work artifact (admin_workspace_last_activity RPC); null = never. */
  last_activity_at: string | null;
}

export interface TrialsSummary {
  trials: TrialWorkspace[];
  trial_count: number;
  /** Sum of the trials' expected monthly contributions, in centavos. */
  trial_mrr_cents: number;
  currency: string;
  /** USD trials. `trials` lists both currencies: headline counts come from these fields. */
  usd?: { trial_mrr_cents: number; trial_count: number };
}

export function getTrials() {
  return adminApi<TrialsSummary>('get-trials');
}

/**
 * churn: paid at least one day, then left. trial_expired: had a trial, never paid.
 * unknown: canceled before the daily snapshots began (2026-09-25), no evidence either way.
 */
export type EndedKind = 'churn' | 'trial_expired' | 'unknown';

export interface EndedWorkspace {
  workspace_id: string;
  name: string;
  plan_name: string | null;
  kind: EndedKind;
  /** When the subscription row last changed, i.e. the cancel. */
  ended_at: string;
  /** Last paid monthly amount, in centavos; null unless kind is 'churn'. */
  monthly_cents: number | null;
  /** Currency of monthly_cents; absent on an older payload (brl). */
  currency?: string;
  created_at: string | null;
  last_activity_at: string | null;
  owner_name: string | null;
  owner_email: string | null;
  owner_telefone: string | null;
  owner_marketing_opt_in: boolean;
}

export interface ChurnedSummary {
  /** Ended in the last `window_days`, newest first. */
  workspaces: EndedWorkspace[];
  churn_count: number;
  trial_expired_count: number;
  lost_mrr_cents: number;
  window_days: number;
  currency: string;
  usd?: { lost_mrr_cents: number; churn_count: number };
}

export function getChurned() {
  return adminApi<ChurnedSummary>('get-churned');
}

export function createPlan(params: Record<string, unknown>) {
  return adminApi<{ plan: Plan }>('create-plan', params);
}

export function updatePlan(params: Record<string, unknown>) {
  return adminApi<{ plan: Plan }>('update-plan', params);
}

export function deletePlan(plan_id: string) {
  return adminApi<{ message: string }>('delete-plan', { plan_id });
}

/**
 * 409 `currency_locked` once the workspace reached a provider: currency locked at checkout
 * (Stripe or Pagar.me, backfilled for existing subscribers) or a Stripe/Pagar.me customer or
 * subscription id on its workspace_subscriptions row.
 */
export function setWorkspaceCurrency(workspace_id: string, currency: 'brl' | 'usd') {
  return adminApi<{ ok: true }>('set-workspace-currency', { workspace_id, currency });
}

export function setWorkspacePlan(workspace_id: string, plan_id: string) {
  return adminApi<{ message: string }>('set-workspace-plan', { workspace_id, plan_id });
}

export function unsetWorkspacePlan(workspace_id: string) {
  return adminApi<{ message: string; plan_source: string }>('unset-workspace-plan', {
    workspace_id,
  });
}

/** Moves the reverse trial end. Only while plan_source = 'trial'; 409 not_in_trial otherwise. */
export function extendReverseTrial(workspace_id: string, ends_at: string) {
  return adminApi<{ message: string; ends_at: string }>('extend-reverse-trial', {
    workspace_id,
    ends_at,
  });
}

/** Ends the reverse trial now (outcome ended_by_admin, no Hub pause). */
export function endReverseTrial(workspace_id: string) {
  return adminApi<{ message: string }>('end-reverse-trial', { workspace_id });
}

/** Dashboard funnel of the reverse trial, read from the reverse_trial_* columns. */
export interface ReverseTrialFunnel {
  started: number;
  /** Still in the trial right now. */
  running: number;
  /** Started at least 7 days ago. */
  matured_d7: number;
  /** At least one client and one post within 7 days of the start. */
  activated_d7: number;
  card_added: number;
  /** Paid after the first charge. */
  paid: number;
  downgraded: number;
  ended_by_admin: number;
}

export function getReverseTrialFunnel() {
  return adminApi<ReverseTrialFunnel>('get-reverse-trial-funnel');
}

export function createDemoWorkspace(p: {
  email: string;
  plan_id: string;
  nome?: string;
  empresa?: string;
  ref_code?: string;
}) {
  return adminApi<{ workspace_id: string; email: string; email_sent: boolean }>(
    'create-demo-workspace',
    p,
  );
}

export function resendDemoAccess(workspaceId: string) {
  return adminApi<{ message: string }>('resend-demo-access', { workspace_id: workspaceId });
}

/** The word the admin types to confirm a workspace delete. Same constant on the server
 *  (supabase/functions/platform-admin/workspace-delete.ts DELETE_CONFIRM_WORD). */
export const DELETE_WORKSPACE_CONFIRM_WORD = 'delete';

export interface DeleteWorkspacePreview {
  workspace: { id: string; name: string };
  counts: { clientes: number; posts: number; arquivos: number; membros: number };
  members: Array<{
    user_id: string;
    role: string;
    email: string | null;
    name: string | null;
    /** No membership or data in another workspace and not a platform admin: the login is
     *  deleted too (re-checked after the delete, so it can only turn into a kept login). */
    login_deleted: boolean;
  }>;
  /** Why the delete is refused right now (active or unverifiable subscription), or null. */
  blocker: { reason: 'active_subscription' | 'billing_unverified'; message: string } | null;
}

export interface DeleteWorkspaceResult {
  workspace_id: string;
  workspace_name: string;
  logins_deleted: number;
  /** Joined another workspace between the preview and the delete: login kept. */
  logins_kept: string[];
  /** Delete failed after the workspace was gone (audited server-side). */
  logins_failed: string[];
}

export function previewDeleteWorkspace(workspaceId: string) {
  return adminApi<DeleteWorkspacePreview>('delete-workspace-preview', {
    workspace_id: workspaceId,
  });
}

export function deleteWorkspace(workspaceId: string, confirm: string) {
  return adminApi<DeleteWorkspaceResult>('delete-workspace', {
    workspace_id: workspaceId,
    confirm,
  });
}

export function setWorkspaceAffiliate(workspaceId: string, refCode: string | null) {
  return adminApi<{ affiliate: { id: string; name: string; code: string } | null }>(
    'set-workspace-affiliate',
    { workspace_id: workspaceId, ref_code: refCode },
  );
}

export function setWorkspaceOverrides(params: {
  workspace_id: string;
  resource_overrides?: Record<string, number>;
  feature_overrides?: Record<string, boolean>;
  notes?: string;
}) {
  return adminApi<{ message: string }>('set-workspace-overrides', params);
}

/** Nota do admin sobre um workspace. Todo admin vê todas; só o autor apaga (`is_mine`). */
export interface WorkspaceNote {
  id: string;
  body: string;
  created_at: string;
  /** null na nota migrada do campo de texto antigo (autor desconhecido). */
  author_email: string | null;
  is_mine: boolean;
}

export function listWorkspaceNotes(workspace_id: string) {
  return adminApi<{ notes: WorkspaceNote[] }>('list-workspace-notes', { workspace_id });
}

export function addWorkspaceNote(workspace_id: string, body: string) {
  return adminApi<{ note: WorkspaceNote }>('add-workspace-note', { workspace_id, body });
}

export function deleteWorkspaceNote(note_id: string) {
  return adminApi<{ message: string }>('delete-workspace-note', { note_id });
}

export function clearWorkspaceOverrides(workspace_id: string) {
  return adminApi<{ message: string }>('clear-workspace-overrides', { workspace_id });
}

export interface McpKeyRow {
  id: string;
  name: string;
  token_suffix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function listWorkspaceMcpKeys(workspace_id: string) {
  return adminApi<{ keys: McpKeyRow[] }>('list-workspace-mcp-keys', { workspace_id });
}

export function revokeMcpKey(workspace_id: string, key_id: string) {
  return adminApi<{ message: string }>('revoke-mcp-key', { workspace_id, key_id });
}

export function revokeAllMcpKeys(workspace_id: string) {
  return adminApi<{ message: string; count: number }>('revoke-all-mcp-keys', { workspace_id });
}

export interface OAuthGrantRow {
  id: string;
  client_id: string;
  scopes: string[];
  created_at: string;
  revoked_at: string | null;
  connected_by: string | null;
}

export function listWorkspaceOAuthGrants(workspace_id: string) {
  return adminApi<{ grants: OAuthGrantRow[] }>('list-workspace-oauth-grants', { workspace_id });
}

export function revokeOAuthGrant(workspace_id: string, grant_id: string) {
  return adminApi<{ message: string }>('revoke-oauth-grant', { workspace_id, grant_id });
}

export function revokeAllOAuthGrants(workspace_id: string) {
  return adminApi<{ message: string; count: number }>('revoke-all-oauth-grants', { workspace_id });
}

export interface InviteAuthState {
  user_id: string;
  email_confirmed: boolean;
  confirmation_sent_at: string | null;
  invited_at: string | null;
  last_sign_in_at: string | null;
  has_password: boolean | null;
  onboarding_complete: boolean;
  is_member: boolean;
}

export interface InviteInfo {
  id: string;
  email: string;
  role: string;
  status: 'pending' | 'accepted' | 'expired';
  created_at: string;
  accepted_at: string | null;
  expires_at: string | null;
  invited_by: string | null;
  silent_add: boolean;
  link_expired: boolean;
  auth_state: InviteAuthState | null;
}

export function getWorkspaceInvites(workspace_id: string) {
  return adminApi<{ invites: InviteInfo[]; total: number }>('get-workspace-invites', {
    workspace_id,
  });
}

export function adminCancelInvite(workspace_id: string, invite_id: string) {
  return adminApi<{ success: boolean; deleted_user: boolean }>('admin-cancel-invite', {
    workspace_id,
    invite_id,
  });
}

export function adminResendInvite(
  workspace_id: string,
  invite_id: string,
  confirm_cross_workspace = false,
) {
  return adminApi<{ success?: boolean; route?: string; message?: string }>('admin-resend-invite', {
    workspace_id,
    invite_id,
    confirm_cross_workspace,
  });
}

export function adminCreateInvite(
  workspace_id: string,
  email: string,
  role: 'admin' | 'agent',
  confirm_cross_workspace = false,
) {
  return adminApi<{ success?: boolean; route?: string; message?: string }>('admin-create-invite', {
    workspace_id,
    email,
    role,
    confirm_cross_workspace,
  });
}

export function listAdmins() {
  return adminApi<{ admins: PlatformAdmin[] }>('list-admins');
}

export function inviteAdmin(email: string) {
  return adminApi<{ admin: PlatformAdmin }>('invite-admin', { email });
}

export function removeAdmin(admin_id: string) {
  return adminApi<{ message: string }>('remove-admin', { admin_id });
}

export function listBanners(params?: { status?: string }) {
  return adminApi<{ banners: GlobalBanner[] }>('list-banners', params || {});
}

export function createBanner(params: Record<string, unknown>) {
  return adminApi<{ banner: GlobalBanner }>('create-banner', params);
}

export function updateBanner(params: Record<string, unknown>) {
  return adminApi<{ banner: GlobalBanner }>('update-banner', params);
}

export function deleteBanner(banner_id: string) {
  return adminApi<{ message: string }>('delete-banner', { banner_id });
}

// ─── Popups ─────────────────────────────────────────────────

export type PopupTrigger = 'payment_pending' | 'trial_ending' | 'plan_downgraded';
export type PopupFrequency = 'once' | 'until_cta' | 'daily';

export interface PopupPage {
  title: string;
  eyebrow: string | null;
  body: string;
  image_key: string | null;
  cta_label?: string | null;
  cta_url?: string | null;
}

export interface GlobalPopup {
  id: string;
  pages: PopupPage[];
  cta_label: string | null;
  cta_url: string | null;
  cta_style: 'ink' | 'brand';
  secondary_label: string | null;
  frequency: PopupFrequency;
  require_ack: boolean;
  /** Gatilho por situação de cobrança (spec 2026-09-06). Nulo = popup comum. */
  trigger: PopupTrigger | null;
  /** Só com trial_ending: dias antes do fim do teste (1 a 60). */
  trigger_days: number | null;
  target_mode: 'all' | 'plan' | 'workspace';
  target_plan_ids: string[] | null;
  target_workspace_ids: string[] | null;
  starts_at: string | null;
  ends_at: string | null;
  status: 'draft' | 'active' | 'archived';
  created_by: string | null;
  created_at: string;
  updated_at: string;
  counts: { seen: number; closed: number; cta: number; ack: number };
}

export function listPopups(params?: { status?: string }) {
  return adminApi<{ popups: GlobalPopup[] }>('list-popups', params || {});
}

export function createPopup(params: Record<string, unknown>) {
  return adminApi<{ popup: GlobalPopup }>('create-popup', params);
}

export function updatePopup(params: Record<string, unknown>) {
  return adminApi<{ popup: GlobalPopup }>('update-popup', params);
}

export function deletePopup(popup_id: string) {
  return adminApi<{ message: string }>('delete-popup', { popup_id });
}

// ─── Workspace Events ───────────────────────────────────────

export interface WorkspaceEvent {
  id: number;
  created_at: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  metadata: Record<string, unknown> | null;
}

export function listWorkspaceEvents(params: {
  workspace_id: string;
  offset?: number;
  limit?: number;
  event_types?: string[];
}) {
  return adminApi<{ events: WorkspaceEvent[]; total: number }>('list-workspace-events', params);
}

// ─── KB Articles ─────────────────────────────────────────────

export interface KbArticle {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: Record<string, unknown> | null;
  content_plain: string;
  cover_image_url: string | null;
  category: string;
  tags: string[];
  status: 'draft' | 'published';
  display_order: number;
  author_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface KbContextLink {
  id: string;
  route_pattern: string;
  article_id: string;
  label: string | null;
  display_order: number;
}

export function listKbArticles(params?: { category?: string; status?: string }) {
  return adminApi<{ articles: KbArticle[] }>('list-kb-articles', params || {});
}

export function getKbArticle(article_id: string) {
  return adminApi<{ article: KbArticle }>('get-kb-article', { article_id });
}

export function createKbArticle(params: Record<string, unknown>) {
  return adminApi<{ article: KbArticle }>('create-kb-article', params);
}

export function updateKbArticle(params: Record<string, unknown>) {
  return adminApi<{ article: KbArticle }>('update-kb-article', params);
}

export function deleteKbArticle(article_id: string) {
  return adminApi<{ message: string }>('delete-kb-article', { article_id });
}

export function reorderKbArticles(items: Array<{ id: string; display_order: number }>) {
  return adminApi<{ message: string }>('reorder-kb-articles', { items });
}

export function listKbContextLinks(article_id: string) {
  return adminApi<{ links: KbContextLink[] }>('list-kb-context-links', { article_id });
}

export function upsertKbContextLink(params: Record<string, unknown>) {
  return adminApi<{ link_id: string }>('upsert-kb-context-link', params);
}

export function deleteKbContextLink(link_id: string) {
  return adminApi<{ message: string }>('delete-kb-context-link', { link_id });
}

// ─── KB Vídeos (tutoriais da Central de Ajuda) ──────────────────

export type KbVideoStreamStatus = 'pending' | 'ready' | 'error';

export interface KbVideoSeries {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  display_order: number;
  status: 'draft' | 'published';
  created_at: string;
  updated_at: string;
}

export interface KbVideo {
  id: number;
  series_id: string;
  title: string;
  slug: string;
  description: string | null;
  article_id: string | null;
  display_order: number;
  status: 'draft' | 'published';
  stream_uid: string | null;
  stream_status: KbVideoStreamStatus;
  stream_upload_expires_at: string | null;
  duration_seconds: number | null;
  hls_url: string | null;
  thumbnail_url: string | null;
  created_at: string;
  updated_at: string;
}

export function listKbVideoSeries() {
  return adminApi<{ series: KbVideoSeries[] }>('list-kb-video-series');
}

export function upsertKbVideoSeries(params: Record<string, unknown>) {
  return adminApi<{ series: KbVideoSeries }>('upsert-kb-video-series', params);
}

export function deleteKbVideoSeries(series_id: string) {
  return adminApi<{ message: string }>('delete-kb-video-series', { series_id });
}

export function listKbVideos() {
  return adminApi<{ videos: KbVideo[] }>('list-kb-videos');
}

export function getKbVideo(video_id: number) {
  return adminApi<{ video: KbVideo }>('get-kb-video', { video_id });
}

export function upsertKbVideo(params: Record<string, unknown>) {
  return adminApi<{ video: KbVideo }>('upsert-kb-video', params);
}

export function deleteKbVideo(video_id: number) {
  return adminApi<{ message: string }>('delete-kb-video', { video_id });
}

export function createKbVideoUpload(video_id: number) {
  return adminApi<{ uploadURL: string; video: KbVideo }>('create-kb-video-upload', { video_id });
}

export function refreshKbVideo(video_id: number) {
  return adminApi<{ video: KbVideo }>('refresh-kb-video', { video_id });
}

export function cancelKbVideoUpload(video_id: number, stream_uid: string) {
  return adminApi<{ video: KbVideo }>('cancel-kb-video-upload', { video_id, stream_uid });
}

export function reorderKbVideos(items: Array<{ id: number; display_order: number }>) {
  return adminApi<{ message: string }>('reorder-kb-videos', { items });
}

export interface KbViewStatsEntry {
  views_30d: number;
  users_30d: number;
  views_total: number;
  users_total: number;
  /** Videos only. */
  completed?: number;
}

export interface KbViewStatsResponse {
  /** Keyed by article uuid. Items with no views are absent. */
  articles: Record<string, KbViewStatsEntry>;
  /** Keyed by String(video id). */
  videos: Record<string, KbViewStatsEntry>;
}

export function getKbViewStats() {
  return adminApi<KbViewStatsResponse>('kb-view-stats');
}

// ─── MCP do Admin (conector platform-admin) ────────────────────

export interface AdminMcpGrant {
  id: string;
  user_id: string;
  email: string | null;
  client_id: string;
  scopes: string[];
  created_at: string;
  revoked_at: string | null;
}

export function listAdminMcpGrants() {
  return adminApi<{ grants: AdminMcpGrant[] }>('list-admin-mcp-grants');
}

export function revokeAdminMcpGrant(grantId: string) {
  return adminApi<{ ok: true }>('revoke-admin-mcp-grant', { grant_id: grantId });
}

// ─── Programa de afiliados ─────────────────────────────────────

export interface AffiliateSummary {
  referrals_count: number;
  trialing_count: number;
  paying_count: number;
  pending_cents: number;
  available_cents: number;
  paid_out_cents: number;
  lifetime_cents: number;
}

export interface AffiliateStripeFields {
  stripe_account_id: string | null;
  stripe_details_submitted: boolean;
  stripe_transfers_active: boolean;
}

export interface AffiliateListItem extends AffiliateStripeFields {
  id: string;
  code: string;
  nome: string;
  email: string;
  status: 'active' | 'suspended';
  created_at: string;
  summary: AffiliateSummary;
}

export interface AffiliateCommissionRuleRow {
  plan_id: string;
  plan_name: string;
  price_brl: number | null;
  rate_bps: number;
  months: number;
  /** false = plano pago sem regra (não gera comissão). */
  configured: boolean;
}

export interface AffiliateDetail {
  affiliate: AffiliateStripeFields & {
    id: string;
    code: string;
    nome: string;
    email: string;
    telefone: string | null;
    status: 'active' | 'suspended';
    stripe_status_checked_at: string | null;
    terms_accepted_at: string;
    created_at: string;
  };
  summary: AffiliateSummary;
  referrals: Array<{
    workspace_id: string;
    workspace_name: string | null;
    created_at: string;
    provider: string | null;
    status: string | null;
    plan_id: string | null;
    billing_interval: string | null;
  }>;
  commissions: Array<{
    id: string;
    workspace_id: string | null;
    workspace_name: string | null;
    stripe_invoice_id: string;
    invoice_amount_cents: number;
    plan_id: string | null;
    billing_reason: string | null;
    commissionable_cents: number;
    covered_months: number;
    rate_bps: number;
    commission_cents: number;
    refunded_amount_cents: number;
    disputed: boolean;
    net_cents: number;
    paid_at: string;
    available_at: string;
  }>;
  payouts: Array<{
    id: string;
    amount_cents: number;
    status: 'pending' | 'paid' | 'failed';
    stripe_account_id: string;
    stripe_transfer_id: string | null;
    failure_code: string | null;
    created_at: string;
    paid_at: string | null;
  }>;
}

export type UpdateAffiliateCommissionRuleParams = {
  plan_id: string;
  rate_bps: number;
  months: number;
};

export function listAffiliates() {
  return adminApi<{ affiliates: AffiliateListItem[]; rules: AffiliateCommissionRuleRow[] }>(
    'list-affiliates',
  );
}

export function getAffiliate(affiliateId: string) {
  return adminApi<AffiliateDetail>('get-affiliate', { affiliate_id: affiliateId });
}

export function updateAffiliateStatus(affiliateId: string, status: 'active' | 'suspended') {
  return adminApi<{ affiliate: { id: string; status: string } }>('update-affiliate', {
    affiliate_id: affiliateId,
    status,
  });
}

export function updateAffiliateCommissionRule(params: UpdateAffiliateCommissionRuleParams) {
  return adminApi<{ rule: { plan_id: string; rate_bps: number; months: number } }>(
    'update-affiliate-commission-rule',
    params,
  );
}

// ─── Blog (spec 2026-10-23-blog-automatico §6-§7) ─────────────
// Row shapes live in pages/blog/blog-view.ts. Mutations return the list columns (no body_md);
// callers refetch get-blog-post for the full row. expected_revision is always sent where the
// server accepts it, so a save or a note never lands on a draft the Routine has rewritten.

type BlogFields = Partial<Record<EditableField, string>>;

export function listBlogPosts(tab: BlogTab) {
  return adminApi<{
    posts: BlogPostRow[];
    last_draft_at: string | null;
    file_posts: FilePostRow[];
  }>('list-blog-posts', {
    tab,
  });
}

export function getBlogMetrics() {
  return adminApi<BlogMetricsResponse>('blog-metrics');
}

export function getBlogPostMetrics(slug: string, days?: number) {
  return adminApi<BlogPostMetricsResponse>('blog-post-metrics', { slug, days });
}

export function getBlogPost(id: string) {
  return adminApi<{ post: BlogPostDetail }>('get-blog-post', { id });
}

export function updateBlogPost(id: string, fields: BlogFields, expectedRevision: number) {
  return adminApi<{ post: BlogPostRow }>('update-blog-post', {
    id,
    fields,
    expected_revision: expectedRevision,
  });
}

export function approveBlogPost(id: string, expectedRevision: number) {
  return adminApi<{ post: BlogPostRow }>('approve-blog-post', {
    id,
    expected_revision: expectedRevision,
  });
}

export function requestBlogChanges(id: string, note: string, expectedRevision: number) {
  return adminApi<{ post: BlogPostRow }>('request-blog-changes', {
    id,
    note,
    expected_revision: expectedRevision,
  });
}

export function rejectBlogPost(id: string, reason?: string) {
  return adminApi<{ post: BlogPostRow }>('reject-blog-post', reason ? { id, reason } : { id });
}

export function unpublishBlogPost(id: string) {
  return adminApi<{ post: BlogPostRow }>('unpublish-blog-post', { id });
}

export function republishBlogPost(id: string) {
  return adminApi<{ post: BlogPostRow }>('republish-blog-post', { id });
}

export function retryBlogPublish(id: string) {
  return adminApi<{ post: BlogPostRow }>('retry-blog-publish', { id });
}

export interface EmailCounts {
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  delayed: number;
  pending: number;
  not_sent: number;
}

export interface EmailMetricsByType extends EmailCounts {
  category: string;
  type: string;
}

export interface EmailMetricsDaily {
  day: string;
  sent: number;
  delivered: number;
  bounced: number;
  other: number;
}

export interface EmailMetricsRecent {
  sent_at: string;
  category: string;
  type: string;
  last_event: string;
  bounce_type: string | null;
  bounce_message: string | null;
  recipient_masked: string | null;
  subject: string | null;
}

export interface EmailMetricsResponse {
  coverage_start: string | null;
  by_type: EmailMetricsByType[];
  daily: EmailMetricsDaily[];
  recent: EmailMetricsRecent[];
}

export interface EmailBackfillResult {
  inserted: number;
  scanned: number;
  nextCursor: string | null;
  /** ISO timestamp of the oldest email reached in this call, or null. */
  oldestReached: string | null;
  done: boolean;
}

export function getEmailMetrics(start: string, end: string) {
  return adminApi<EmailMetricsResponse>('email-metrics', { start, end });
}

export function runEmailBackfill(cursor: string | null) {
  return adminApi<EmailBackfillResult>('email-backfill', { cursor });
}

export interface EmailListCursor {
  sent_at: string;
  email_id: string;
}

export interface EmailListParams {
  start: string;
  end: string;
  categories?: string[];
  types?: string[];
  events?: string[];
  cursor?: EmailListCursor | null;
  limit?: number;
}

export interface EmailListItem {
  email_id: string;
  sent_at: string;
  category: string;
  type: string;
  last_event: string;
  source: string;
  bounce_type: string | null;
  bounce_message: string | null;
  recipient_masked: string | null;
  subject: string | null;
}

export interface EmailListResponse {
  items: EmailListItem[];
  next_cursor: EmailListCursor | null;
  /** Only on the first page. */
  types: { category: string; type: string }[] | null;
}

export function getEmailList(params: EmailListParams) {
  return adminApi<EmailListResponse>('email-list', { ...params });
}
