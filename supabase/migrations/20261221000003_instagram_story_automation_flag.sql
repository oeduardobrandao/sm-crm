-- Automação de resposta a story -> DM: flag de plano e trava de alvo.
-- Spec: docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md
--
-- 1. CHECK: automação de story não aponta para post interno.
-- 2. Gate no INSERT de automação trigger_kind = 'story_reply' (comentário não passa por ele).
-- 3. plans.feature_instagram_story_automation: nasce false em todos os planos e liga por
--    workspace em workspace_plan_overrides.feature_overrides
--    ({"feature_instagram_story_automation": true}); effective_plan_feature() lê como
--    qualquer outra flag. Um envio de story exige esta E feature_instagram_automation.
--
-- Locks, nesta ordem de propósito: primeiro instagram_comment_automations (CHECK e
-- trigger), por último plans. Um INSERT de cliente pega a tabela das automações e depois
-- lê plans (trigger de flag); na mesma ordem não há deadlock, e o ACCESS EXCLUSIVE de plans,
-- que trava toda checagem de plano da plataforma, fica preso só pelo instante do ADD
-- COLUMN, sem esperar outra tabela. Entre o trigger e a coluna o gate lê uma flag
-- inexistente, e effective_plan_feature() responde false (fail closed): só a criação de
-- automação de story fica barrada, o que ela já é sem a flag.
-- Cada passo pode rodar de novo (DROP ... IF EXISTS antes, ADD COLUMN IF NOT EXISTS):
-- estourou o lock_timeout, é só rodar a migration outra vez.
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

-- Na sessão, não SET LOCAL: vale também se o executor não abrir transação para o arquivo
-- (SET LOCAL fora de transação não tem efeito), como nas migrations recentes.
SET lock_timeout = '5s';

-- Ligar uma automação de story a um post agendado ainda não existe. Sem esta trava, uma
-- automação de story apontada para um post de feed faria a publicação gravar ig_media_id
-- nela (link_pending_instagram_automations), violar ica_story_shape_chk e abortar o UPDATE
-- de publicação do post. A migration que criar esse vínculo derruba este CHECK.
ALTER TABLE public.instagram_comment_automations
  DROP CONSTRAINT IF EXISTS ica_story_no_workflow_post_chk;
ALTER TABLE public.instagram_comment_automations
  ADD CONSTRAINT ica_story_no_workflow_post_chk
  CHECK (trigger_kind <> 'story_reply' OR workflow_post_id IS NULL);

-- Gate INSERT-only, como trg_feature_instagram_automation (20260815000002): sem a flag as
-- automações existentes seguem editáveis e apagáveis, e o envio é barrado no executeSend.
-- trigger_kind é imutável, então um UPDATE não contorna o gate; e nenhum trigger BEFORE
-- INSERT da tabela escreve em trigger_kind (resolve_ica_workflow_post_target e
-- enforce_ig_dm_media_finalized só mexem no alvo e na mídia).
DROP TRIGGER IF EXISTS trg_feature_instagram_story_automation ON public.instagram_comment_automations;
CREATE TRIGGER trg_feature_instagram_story_automation
  BEFORE INSERT ON public.instagram_comment_automations
  FOR EACH ROW
  WHEN (NEW.trigger_kind = 'story_reply')
  EXECUTE FUNCTION enforce_plan_feature('feature_instagram_story_automation', 'direct', 'conta_id');

ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS feature_instagram_story_automation boolean NOT NULL DEFAULT false;
