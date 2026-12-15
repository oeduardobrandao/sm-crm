import { useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { AuthContext } from '../context/AuthContext';

export interface ResourceLimits {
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
  rate_instagram_syncs_per_day: number | null;
  rate_ai_analyses_per_month: number | null;
  rate_report_generations_per_month: number | null;
}

export interface FeatureFlags {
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
  /** Processos individuais de produção (spec 2026-09-10). The workspace-limits
   *  edge function already returns it (FEATURE_COLUMNS in _shared/entitlements.ts). */
  feature_post_processes: boolean;
  /** Agenda de eventos da equipe (spec 2026-10-05). Sem ela o /calendario é a página de antes da Agenda. */
  feature_agenda: boolean;
  /** Plataformas por fluxo/cliente (spec 2026-09-29-platform-agnostic-posts). Off =
   *  seletores de plataforma escondidos e todo quadro {instagram}. */
  feature_multiplatform: boolean;
  /** Identidade visual "Pauta" do Hub (spec 2026-10-08-hub-identidade-pauta). Optional:
   *  read it as `features?.feature_hub_pauta === true`, never through hasFeature
   *  (which treats a missing key as on). */
  feature_hub_pauta?: boolean;
  /** Rollout flag for the desktop Vidro shell. Optional on purpose: read only as
   *  `features?.feature_crm_vidro === true`. */
  feature_crm_vidro?: boolean;
  /** Linha editorial (spec 2026-10-26-linha-editorial). Optional: read it only as
   *  `features?.feature_linha_editorial === true`, never through hasFeature. */
  feature_linha_editorial?: boolean;
  /** Acesso por cliente (membros restritos a clientes atribuídos). Optional: read it only as
   *  `features?.feature_acesso_por_cliente === true`, never through hasFeature. */
  feature_acesso_por_cliente?: boolean;
  /** Rollout flag for Financeiro v2 (rentabilidade por cliente). Optional on purpose:
   *  read only as `features?.feature_financeiro_v2 === true` (fail-closed). */
  feature_financeiro_v2?: boolean;
  /** Chat de equipe (spec 2026-09-02-team-group-chats). Optional: read it as
   *  `features?.feature_team_chat === true` (fail-closed while workspace-limits
   *  has not been redeployed with the column). */
  feature_team_chat?: boolean;
  /** YouTube (spec 2026-10-29-youtube-google-meu-negocio). Optional: read it only as
   *  `features?.feature_youtube === true`, never through hasFeature. */
  feature_youtube?: boolean;
  /** Google Meu Negócio (same spec). Optional: read it only as
   *  `features?.feature_google_business === true`, never through hasFeature. */
  feature_google_business?: boolean;
  /** Comentários do Instagram com leitura por IA. Optional: read it only as
   *  `features?.feature_instagram_comments_ai === true`, never through hasFeature. */
  feature_instagram_comments_ai?: boolean;
  /** Gatilho "Responder a um story" nas automações. Optional: read it only as
   *  `features?.feature_instagram_story_automation === true` (storyUiOn in
   *  pages/automacoes/automationTrigger.ts), never through hasFeature. */
  feature_instagram_story_automation?: boolean;
}

interface WorkspaceLimitsResponse {
  plan_name: string | null;
  limits: ResourceLimits | null;
  features: FeatureFlags | null;
}

async function fetchWorkspaceLimits(): Promise<WorkspaceLimitsResponse> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const res = await fetch(`${url}/functions/v1/workspace-limits`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  });

  if (!res.ok) throw new Error('Failed to fetch workspace limits');
  return res.json();
}

export function useWorkspaceLimits() {
  // Scope the cache to the active workspace so switching accounts/workspaces
  // never serves a previous plan's entitlements (which would wrongly gate the UI).
  // Read the context directly (not useAuth) so the hook stays usable — keyed by a
  // null workspace — outside an AuthProvider (e.g. in isolated component tests).
  const auth = useContext(AuthContext);
  const workspaceId = auth?.profile?.conta_id ?? null;
  // Signed out, there is nothing to fetch (the call would only throw "Not authenticated").
  // It also matters for sign-out itself: in the iOS app the Keychain delete is async, so
  // React renders with `user: null` before AuthContext's `queryClient.clear()`. A fetch
  // started in that window was dropped from the cache mid-flight and ProtectedRoute's
  // observer kept reading `isLoading` forever: a skeleton instead of /login. Disabled,
  // the query reports not-loading and ProtectedRoute redirects. No AuthProvider (isolated
  // component tests) keeps the old behaviour.
  const signedIn = auth ? auth.user !== null : true;
  const { data, isLoading, isSuccess } = useQuery({
    queryKey: ['workspace-limits', workspaceId],
    queryFn: fetchWorkspaceLimits,
    enabled: signedIn,
    staleTime: 5 * 60 * 1000,
    retry: 2,
  });

  return {
    limits: data?.limits ?? null,
    features: data?.features ?? null,
    planName: data?.plan_name ?? null,
    isLoading,
    isSuccess,
    isUnlimited: !isLoading && data?.limits === null,
  };
}
