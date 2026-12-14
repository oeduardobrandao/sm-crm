-- Automação de resposta a story -> DM: flag de plano e trava de alvo.
-- Spec: docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md
--
-- 1. plans.feature_instagram_story_automation: nasce false em todos os planos e liga por
--    workspace em workspace_plan_overrides.feature_overrides
--    ({"feature_instagram_story_automation": true}); effective_plan_feature() lê como
--    qualquer outra flag. Um envio de story exige esta E feature_instagram_automation.
-- 2. Gate no INSERT de automação trigger_kind = 'story_reply' (comentário não passa por ele).
-- 3. CHECK: automação de story não aponta para post interno.
--
-- Ordem de deploy: conferir que `select count(*) from instagram_webhook_events where
-- comment_id is null` dá 0 -> migrations 20261221000001 a 20261221000003 ->
-- `instagram-automation-cron` -> `instagram-webhook` -> `instagram-integration` -> cada
-- function que empacota _shared/entitlements.ts (FEATURE_COLUMNS ganha a chave; o
-- platform-admin a grava no insert/update de planos, então a coluna precisa existir antes):
-- automation-media, data-import, equipe-chat-media, mcp-keys, mcp-oauth-consent,
-- paywall-report, platform-admin, workspace-limits e mcp-admin (indireta, pelo
-- platform-admin/workspace-detail.ts) -> merge (o frontend sai com o merge) -> override
-- por workspace.

-- plans e instagram_comment_automations: ACCESS EXCLUSIVE por instantes. Estourou, rode de novo.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS feature_instagram_story_automation boolean NOT NULL DEFAULT false;

-- Gate INSERT-only, como trg_feature_instagram_automation (20260815000002): sem a flag as
-- automações existentes seguem editáveis e apagáveis, e o envio é barrado no executeSend.
-- trigger_kind é imutável, então um UPDATE não contorna o gate; e nenhum trigger BEFORE
-- INSERT da tabela escreve em trigger_kind (resolve_ica_workflow_post_target e
-- enforce_ig_dm_media_finalized só mexem no alvo e na mídia).
CREATE TRIGGER trg_feature_instagram_story_automation
  BEFORE INSERT ON public.instagram_comment_automations
  FOR EACH ROW
  WHEN (NEW.trigger_kind = 'story_reply')
  EXECUTE FUNCTION enforce_plan_feature('feature_instagram_story_automation', 'direct', 'conta_id');

-- Ligar uma automação de story a um post agendado ainda não existe. Sem esta trava, uma
-- automação de story apontada para um post de feed faria a publicação gravar ig_media_id
-- nela (link_pending_instagram_automations), violar ica_story_shape_chk e abortar o UPDATE
-- de publicação do post. A migration que criar esse vínculo derruba este CHECK.
ALTER TABLE public.instagram_comment_automations
  ADD CONSTRAINT ica_story_no_workflow_post_chk
  CHECK (trigger_kind <> 'story_reply' OR workflow_post_id IS NULL);
