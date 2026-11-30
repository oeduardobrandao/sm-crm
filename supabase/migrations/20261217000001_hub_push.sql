-- Mesaas Hub app, PR 2: push do app do cliente (backend).
-- Dispositivos presos à sessão (FK em cascata: toda forma de a sessão acabar encerra o push),
-- chaves por pessoa, outbox de eventos do cliente escrita por gatilhos e o helper de insert.
--
-- Ordem de deploy (a mesma do CLAUDE.md): esta migration -> functions hub-push-cron e hub-auth
-- (ambas com --no-verify-jwt) e data-import -> migration de agendamento 20261217000002 -> merge.
-- db push aplica tudo o que estiver pendente: suba esta de um checkout descartável sem a ...02.
-- Gatilhos e RPCs das tasks seguintes entram neste mesmo arquivo, depois desta parte.

-- ===== Dispositivos =====
CREATE TABLE public.hub_push_devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_hash text NOT NULL REFERENCES public.hub_sessions(token_hash) ON DELETE CASCADE,
  email        text NOT NULL,
  token        text NOT NULL UNIQUE CHECK (length(token) BETWEEN 1 AND 512),
  platform     text NOT NULL CHECK (platform IN ('ios', 'android')),
  environment  text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  app_version  text CHECK (app_version IS NULL OR length(app_version) <= 32),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  disabled_at  timestamptz
);
CREATE INDEX hub_push_devices_email_idx ON public.hub_push_devices (email) WHERE disabled_at IS NULL;
CREATE INDEX hub_push_devices_session_idx ON public.hub_push_devices (session_hash);

-- ===== Chaves por pessoa (e-mail) e tipo; '__all__' desliga tudo =====
CREATE TABLE public.hub_push_prefs (
  email      text NOT NULL,
  type       text NOT NULL CHECK (type IN (
    'post_approval', 'post_published', 'linha_sent', 'message', 'material_request',
    'briefing_question', 'agenda_event', 'agenda_reminder', 'report_ready', '__all__')),
  enabled    boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, type)
);

-- ===== Outbox de eventos do cliente =====
CREATE TABLE public.hub_client_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conta_id   uuid NOT NULL,
  cliente_id bigint NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN (
    'post_approval', 'post_published', 'linha_sent', 'message', 'material_request',
    'briefing_question', 'agenda_event', 'agenda_reminder', 'report_ready')),
  ref_id     text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  payload    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  pushed_at  timestamptz
);
CREATE INDEX hub_client_events_unpushed_idx ON public.hub_client_events (created_at) WHERE pushed_at IS NULL;

-- Só service role: RLS ligada e uma policy FOR ALL.
ALTER TABLE public.hub_push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_push_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_client_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY hub_push_devices_service ON public.hub_push_devices FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY hub_push_prefs_service ON public.hub_push_prefs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY hub_client_events_service ON public.hub_client_events FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE ALL ON public.hub_push_devices FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.hub_push_prefs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.hub_client_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.hub_push_devices TO service_role;
GRANT ALL ON public.hub_push_prefs TO service_role;
GRANT ALL ON public.hub_client_events TO service_role;

-- ===== Helper único de insert no outbox (quem chama envolve em begin/exception) =====
CREATE OR REPLACE FUNCTION public._hub_client_event(
  p_conta uuid, p_cliente bigint, p_type text, p_ref text, p_dedupe text, p_payload jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key, payload)
  VALUES (p_conta, p_cliente, p_type, p_ref, p_dedupe, coalesce(p_payload, '{}'::jsonb))
  ON CONFLICT (dedupe_key) DO NOTHING;
$$;

REVOKE ALL ON FUNCTION public._hub_client_event(uuid, bigint, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._hub_client_event(uuid, bigint, text, text, text, jsonb) TO service_role;

-- ===== hub_login_cleanup: corpo de 20261215000001 + eventos e chaves órfãs =====
CREATE OR REPLACE FUNCTION public.hub_login_cleanup()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM hub_login_codes WHERE expires_at < now() - interval '1 day';
  DELETE FROM hub_app_login_codes WHERE expires_at < now() - interval '1 day';
  DELETE FROM hub_sessions WHERE expires_at < now() AND NOT staff_only;
  -- staff_only vencida fica 7 dias: o hub_access_context a responde como recusada (staff_denied)
  -- em vez de visita anônima.
  DELETE FROM hub_sessions WHERE staff_only AND expires_at < now() - interval '7 days';
  -- Órfãs: só sessões comuns. Uma staff_only nunca sai antes do prazo acima, mesmo que o dono
  -- deixe de ser da equipe: viva ou vencida ela responde staff_denied, e apagada viraria visita
  -- anônima, com escrita, num Hub sem "Exigir login".
  DELETE FROM hub_sessions s
   WHERE NOT s.staff_only
     AND NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.email = s.email)
     AND public._hub_staff_user(s.email) IS NULL;
  -- Push: o outbox guarda 7 dias; chave de quem saiu de todas as listas não tem mais dono.
  DELETE FROM hub_client_events WHERE created_at < now() - interval '7 days';
  DELETE FROM hub_push_prefs pr
   WHERE NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.email = pr.email);
$$;

REVOKE ALL ON FUNCTION public.hub_login_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_login_cleanup() TO service_role;

-- ===== Gatilhos de evento (melhor esforço: uma falha vira WARNING e nunca derruba a escrita) =====
-- Todos SECURITY DEFINER (a escrita de origem vem do CRM como authenticated), sem EXECUTE para
-- ninguém: só o gatilho os chama.

-- Post enviado ao cliente / publicado. Só UPDATE OF status: insert nunca notifica. A chave usa
-- clock_timestamp(): reenviar o mesmo post na mesma transação continua sendo um pedido novo.
-- post_published só sai de publicação real: toda RPC de publicação (mark_platform_published,
-- mark_target_published, recompute_post_publish_status, o fallback de story) passa por
-- record_post_status_change, que grava app.event_source local à transação. Marcar como postado
-- à mão no CRM é um UPDATE direto, sem essa marca, e não avisa o cliente (um lote de posts antigos
-- marcado de uma vez não vira "N posts publicados").
-- A fonte 'client' (aprovação pelo Hub) nunca publica. O fallback defensivo de story sem media id
-- do instagram-publish-cron é um UPDATE direto e também não avisa (ramo dado como impossível lá).
CREATE OR REPLACE FUNCTION public.hub_event_workflow_posts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    IF new.status = 'enviado_cliente' THEN
      PERFORM public._hub_client_event(
        new.conta_id, new.cliente_id, 'post_approval', new.id::text,
        'post_approval:' || new.id || ':' || clock_timestamp()::text,
        jsonb_build_object('post_id', new.id, 'title', new.titulo));
    ELSIF new.status = 'postado'
      AND current_setting('app.event_source', true) IN ('system', 'workspace_user')
      AND (new.published_at IS NULL OR new.published_at > now() - interval '24 hours') THEN
      PERFORM public._hub_client_event(
        new.conta_id, new.cliente_id, 'post_published', new.id::text,
        'post_published:' || new.id || ':' || clock_timestamp()::text,
        jsonb_build_object('post_id', new.id, 'title', new.titulo));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_workflow_posts failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_workflow_posts() FROM PUBLIC, anon, authenticated;

-- Nome com zz9: roda depois dos demais gatilhos AFTER da tabela. UPDATE OF status, custom_status_id
-- (como workflow_posts_status_event): escolher um status personalizado manda só custom_status_id e o
-- gatilho BEFORE reconcile_post_custom_status reescreve status, e um gatilho por coluna só dispara
-- quando a coluna está no SET do comando.
DROP TRIGGER IF EXISTS workflow_posts_zz9_hub_event ON public.workflow_posts;
CREATE TRIGGER workflow_posts_zz9_hub_event
  AFTER UPDATE OF status, custom_status_id ON public.workflow_posts
  FOR EACH ROW
  WHEN (new.status IS DISTINCT FROM old.status AND new.status IN ('enviado_cliente', 'postado'))
  EXECUTE FUNCTION public.hub_event_workflow_posts();

-- Linha editorial enviada (cada rodada nova).
CREATE OR REPLACE FUNCTION public.hub_event_linhas_editoriais()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM public._hub_client_event(
      new.conta_id, new.cliente_id, 'linha_sent', new.id::text,
      'linha:' || new.id || ':' || new.rodada,
      jsonb_build_object('periodo', new.periodo, 'titulo', new.titulo));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_linhas_editoriais failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_linhas_editoriais() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS linhas_editoriais_hub_event ON public.linhas_editoriais;
CREATE TRIGGER linhas_editoriais_hub_event
  AFTER UPDATE OF rodada ON public.linhas_editoriais
  FOR EACH ROW
  WHEN (new.rodada > old.rodada AND new.status = 'enviada')
  EXECUTE FUNCTION public.hub_event_linhas_editoriais();

-- Mensagem da equipe (o texto nunca vai no evento).
CREATE OR REPLACE FUNCTION public.hub_event_mensagens()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM public._hub_client_event(
      new.conta_id, new.cliente_id, 'message', new.id::text,
      'msg:mensagens:' || new.id,
      jsonb_build_object('source', 'mensagens'));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_mensagens failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_mensagens() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mensagens_hub_event ON public.mensagens;
CREATE TRIGGER mensagens_hub_event
  AFTER INSERT ON public.mensagens
  FOR EACH ROW
  WHEN (new.is_workspace_user)
  EXECUTE FUNCTION public.hub_event_mensagens();

-- Comentário da equipe numa aprovação de post.
CREATE OR REPLACE FUNCTION public.hub_event_post_approvals()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conta uuid;
  v_cliente bigint;
BEGIN
  BEGIN
    SELECT conta_id, cliente_id INTO v_conta, v_cliente FROM workflow_posts WHERE id = new.post_id;
    IF v_conta IS NOT NULL AND v_cliente IS NOT NULL THEN
      PERFORM public._hub_client_event(
        v_conta, v_cliente, 'message', new.id::text,
        'msg:post_approvals:' || new.id,
        jsonb_build_object('source', 'post_approvals', 'post_id', new.post_id));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_post_approvals failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_post_approvals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS post_approvals_hub_event ON public.post_approvals;
CREATE TRIGGER post_approvals_hub_event
  AFTER INSERT ON public.post_approvals
  FOR EACH ROW
  WHEN (new.is_workspace_user)
  EXECUTE FUNCTION public.hub_event_post_approvals();

-- Resposta da equipe numa nota de mídia visível ao cliente (a interna nunca sai).
CREATE OR REPLACE FUNCTION public.hub_event_post_media_note_replies()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_post bigint;
  v_conta uuid;
  v_cliente bigint;
BEGIN
  BEGIN
    SELECT n.post_id, p.conta_id, p.cliente_id INTO v_post, v_conta, v_cliente
      FROM post_media_notes n
      JOIN workflow_posts p ON p.id = n.post_id
     WHERE n.id = new.note_id AND n.visibility = 'client';
    IF v_post IS NOT NULL AND v_cliente IS NOT NULL THEN
      PERFORM public._hub_client_event(
        v_conta, v_cliente, 'message', new.id::text,
        'msg:post_media_note_replies:' || new.id,
        jsonb_build_object('source', 'post_media_note_replies', 'post_id', v_post));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_post_media_note_replies failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_post_media_note_replies() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS post_media_note_replies_hub_event ON public.post_media_note_replies;
CREATE TRIGGER post_media_note_replies_hub_event
  AFTER INSERT ON public.post_media_note_replies
  FOR EACH ROW
  WHEN (new.author_kind = 'team')
  EXECUTE FUNCTION public.hub_event_post_media_note_replies();

-- Pedido de material aberto ou reaberto (as duas reaberturas reescrevem opened_at).
CREATE OR REPLACE FUNCTION public.hub_event_post_material_requests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cliente bigint;
  v_titulo text;
BEGIN
  BEGIN
    -- OLD não existe no WHEN de um gatilho INSERT OR UPDATE: a comparação fica aqui.
    IF tg_op = 'UPDATE' AND new.opened_at IS NOT DISTINCT FROM old.opened_at THEN
      RETURN new;
    END IF;
    SELECT cliente_id, titulo INTO v_cliente, v_titulo FROM workflow_posts WHERE id = new.post_id;
    IF v_cliente IS NOT NULL THEN
      PERFORM public._hub_client_event(
        new.conta_id, v_cliente, 'material_request', new.post_id::text,
        'material:' || new.post_id || ':' || new.opened_at::text,
        jsonb_build_object('post_id', new.post_id, 'title', v_titulo));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_post_material_requests failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_post_material_requests() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS post_material_requests_hub_event ON public.post_material_requests;
CREATE TRIGGER post_material_requests_hub_event
  AFTER INSERT OR UPDATE OF opened_at ON public.post_material_requests
  FOR EACH ROW
  WHEN (new.status = 'aberto')
  EXECUTE FUNCTION public.hub_event_post_material_requests();

-- Pergunta nova do briefing.
CREATE OR REPLACE FUNCTION public.hub_event_hub_briefing_questions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM public._hub_client_event(
      new.conta_id, new.cliente_id, 'briefing_question', new.id::text,
      'briefing:' || new.id, '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_hub_briefing_questions failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_hub_briefing_questions() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hub_briefing_questions_hub_event ON public.hub_briefing_questions;
CREATE TRIGGER hub_briefing_questions_hub_event
  AFTER INSERT ON public.hub_briefing_questions
  FOR EACH ROW
  EXECUTE FUNCTION public.hub_event_hub_briefing_questions();

-- Relatório enviado por e-mail ao cliente. Só o envio dos geradores (service role, auth.uid()
-- nulo) conta: um UPDATE de usuário na mesma coluna não é aviso ao cliente.
CREATE OR REPLACE FUNCTION public.hub_event_analytics_reports()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    IF auth.uid() IS NULL THEN
      PERFORM public._hub_client_event(
        new.conta_id, new.client_id, 'report_ready', new.id::text,
        'report:' || new.id || ':' || new.last_emailed_at::text,
        jsonb_build_object('month', new.report_month));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'hub_event_analytics_reports failed: % %', sqlerrm, sqlstate;
  END;
  RETURN new;
END;
$$;
REVOKE ALL ON FUNCTION public.hub_event_analytics_reports() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS analytics_reports_hub_event ON public.analytics_reports;
CREATE TRIGGER analytics_reports_hub_event
  AFTER UPDATE OF last_emailed_at ON public.analytics_reports
  FOR EACH ROW
  WHEN (new.last_emailed_at IS NOT NULL
        AND new.last_emailed_at IS DISTINCT FROM old.last_emailed_at
        AND new.client_id IS NOT NULL)
  EXECUTE FUNCTION public.hub_event_analytics_reports();

-- ===== Agenda: evento do cliente na fila de e-mail e lembrete de 24 horas =====
-- agenda_cliente_enfileirar: corpo de 20261008000002_agenda_convidados.sql, idêntico, mais um bloco
-- [hub push] no ramo do cliente, logo depois da reescrita alteracao -> remarcacao_aceita e antes da
-- primeira leitura de agenda_emails_cliente (o merge abaixo pode sair cedo). As chaves de e-mail
-- (send_event_email, clientes.email vazio, descadastro) valem só na leitura da fila de e-mail, então
-- o push não depende delas. A chave usa clock_timestamp(): duas edições na mesma janela de 60 s do
-- e-mail são dois eventos (o cron do push agrupa).
CREATE OR REPLACE FUNCTION public.agenda_cliente_enfileirar(
  p_conta uuid, p_cliente bigint, p_evento bigint, p_tipo text, p_ocorrencias jsonb, p_remarcacao jsonb DEFAULT NULL,
  p_convidado bigint DEFAULT NULL)  -- [convidados]
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tipo text := p_tipo;
  v_rem jsonb := p_remarcacao;
  v_guc text;
  v_ids bigint[];
  v_novas jsonb;
  v_nunca bigint[] := '{}';
  v_lista jsonb;
  v_item public.agenda_emails_cliente;
  r public.agenda_emails_cliente;
  v_email text;                     -- [convidados] the guest's address
  v_irmaos bigint[] := '{}';        -- [convidados] every row of the guest's token
BEGIN
  IF p_tipo IS NULL OR p_tipo NOT IN ('convite', 'alteracao', 'cancelamento', 'remarcacao_aceita', 'remarcacao_recusada') THEN
    RAISE EXCEPTION 'agenda_cliente_enfileirar: tipo inválido %', p_tipo;
  END IF;
  -- [convidados] exactly one recipient
  IF p_cliente IS NOT NULL AND p_convidado IS NOT NULL THEN
    RAISE EXCEPTION 'agenda_cliente_enfileirar: cliente e convidado juntos';
  END IF;
  IF p_convidado IS NOT NULL AND p_tipo NOT IN ('convite', 'alteracao', 'cancelamento') THEN
    RAISE EXCEPTION 'agenda_cliente_enfileirar: tipo inválido para convidado %', p_tipo;
  END IF;
  IF p_conta IS NULL OR (p_cliente IS NULL AND p_convidado IS NULL) OR p_evento IS NULL OR p_ocorrencias IS NULL
     OR jsonb_typeof(p_ocorrencias) <> 'array' OR jsonb_array_length(p_ocorrencias) = 0 THEN
    RETURN;
  END IF;
  IF p_convidado IS NOT NULL THEN
    SELECT g.email INTO v_email FROM public.agenda_convidados g WHERE g.id = p_convidado AND g.conta_id = p_conta;
    IF NOT FOUND THEN RAISE EXCEPTION 'agenda_cliente_enfileirar: convidado % não encontrado', p_convidado; END IF;
    v_irmaos := ARRAY(SELECT g2.id FROM public.agenda_convidados g
                        JOIN public.agenda_convidados g2 ON g2.token = g.token AND g2.conta_id = g.conta_id
                       WHERE g.id = p_convidado);
  END IF;

  v_guc := NULLIF(current_setting('agenda.remarcacao', true), '');
  IF v_guc IS NOT NULL AND v_tipo = 'alteracao' AND p_convidado IS NULL THEN  -- [convidados] cliente only
    v_tipo := 'remarcacao_aceita';
    SELECT jsonb_build_object('remarcacao_id', rm.id, 'inicio_sugerido', rm.inicio_sugerido,
                              'fim_sugerido', rm.fim_sugerido, 'mensagem', rm.mensagem,
                              'resposta_equipe', rm.resposta_equipe)
      INTO v_rem FROM public.agenda_remarcacoes rm WHERE rm.id = v_guc::bigint;
  END IF;

  -- [hub push] client branch only: one agenda_event per call, whether the e-mail item below is
  -- inserted or merged (collapse is the push cron's job). Best effort: a failure here is a
  -- WARNING and never fails the agenda write. v_tipo is already the effective type. The payload
  -- names the earliest active entry (any entry for a cancelamento, or when none is active).
  IF p_convidado IS NULL THEN
    DECLARE
      v_primeira jsonb;
    BEGIN
      SELECT x INTO v_primeira FROM jsonb_array_elements(p_ocorrencias) x
       ORDER BY CASE WHEN v_tipo <> 'cancelamento' AND x->>'estado' = 'ativa' THEN 0 ELSE 1 END,
                (x->>'inicio')::timestamptz, (x->>'ocorrencia_id')::bigint
       LIMIT 1;
      PERFORM public._hub_client_event(
        p_conta, p_cliente, 'agenda_event', p_evento::text,
        'agenda:' || p_evento || ':' || clock_timestamp()::text,
        jsonb_build_object('tipo', v_tipo,
                           'ocorrencia_id', (v_primeira->>'ocorrencia_id')::bigint,
                           'titulo', v_primeira->>'titulo',
                           'inicio', v_primeira->'inicio'));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'agenda_cliente_enfileirar hub event failed: % %', sqlerrm, sqlstate;
    END;
  END IF;

  -- [convidados] the entries as given (the write RPC bumped and patched them)
  v_ids := ARRAY(SELECT DISTINCT (x->>'ocorrencia_id')::bigint FROM jsonb_array_elements(p_ocorrencias) x);
  v_novas := p_ocorrencias;

  -- one live entry per occurrence per recipient
  FOR r IN
    SELECT q.* FROM public.agenda_emails_cliente q
     WHERE (CASE WHEN p_convidado IS NULL THEN q.cliente_id = p_cliente
                 ELSE q.convidado_id = ANY (v_irmaos) END)  -- [convidados]
       AND q.status = 'pendente' AND q.lease_ate IS NULL AND q.enviar_apos > now()
       AND q.tipo NOT IN ('remarcacao_aceita', 'remarcacao_recusada')
       AND (v_tipo IN ('remarcacao_aceita', 'remarcacao_recusada') OR q.evento_id <> p_evento
            OR q.convidado_id IS DISTINCT FROM p_convidado)  -- [convidados] another row of the token
       -- a reschedule outcome never steals the occurrence from an unsent
       -- invite: the client must get "Novo evento" first
       AND NOT (v_tipo IN ('remarcacao_aceita', 'remarcacao_recusada') AND q.tipo = 'convite')
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(q.ocorrencias) y WHERE (y->>'ocorrencia_id')::bigint = ANY (v_ids))
     ORDER BY q.id
     FOR UPDATE
  LOOP
    IF r.tipo = 'convite' THEN
      v_nunca := v_nunca || ARRAY(SELECT (y->>'ocorrencia_id')::bigint FROM jsonb_array_elements(r.ocorrencias) y
                                   WHERE (y->>'ocorrencia_id')::bigint = ANY (v_ids));
    END IF;
    SELECT coalesce(jsonb_agg(y ORDER BY (y->>'inicio')::timestamptz, (y->>'ocorrencia_id')::bigint), '[]'::jsonb) INTO v_lista
      FROM jsonb_array_elements(r.ocorrencias) y WHERE NOT ((y->>'ocorrencia_id')::bigint = ANY (v_ids));
    UPDATE public.agenda_emails_cliente q
       SET ocorrencias = v_lista, versao = q.versao + 1,
           status = CASE WHEN jsonb_array_length(v_lista) = 0 THEN 'descartado' ELSE q.status END
     WHERE q.id = r.id;
  END LOOP;

  IF v_tipo NOT IN ('remarcacao_aceita', 'remarcacao_recusada') THEN
    SELECT q.* INTO v_item FROM public.agenda_emails_cliente q
     WHERE (CASE WHEN p_convidado IS NULL THEN q.cliente_id = p_cliente
                 ELSE q.convidado_id = p_convidado END)  -- [convidados]
       AND q.evento_id = p_evento
       AND q.status = 'pendente' AND q.lease_ate IS NULL AND q.enviar_apos > now()
       AND q.tipo NOT IN ('remarcacao_aceita', 'remarcacao_recusada')
     ORDER BY q.id DESC LIMIT 1
     FOR UPDATE;
  END IF;

  IF v_item.id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(z.e ORDER BY (z.e->>'inicio')::timestamptz, (z.e->>'ocorrencia_id')::bigint), '[]'::jsonb) INTO v_lista
      FROM (
        SELECT u.e FROM (
          SELECT y AS e FROM jsonb_array_elements(v_item.ocorrencias) y
           WHERE NOT ((y->>'ocorrencia_id')::bigint = ANY (v_ids))
          UNION ALL
          SELECT n FROM jsonb_array_elements(v_novas) n
           WHERE NOT (n->>'estado' = 'cancelada'
                      AND (v_item.tipo = 'convite' OR (n->>'ocorrencia_id')::bigint = ANY (v_nunca)))
        ) u
        ORDER BY (u.e->>'inicio')::timestamptz, (u.e->>'ocorrencia_id')::bigint
        LIMIT 50
      ) z;
    UPDATE public.agenda_emails_cliente q
       SET ocorrencias = v_lista,
           versao = q.versao + 1,
           tipo = CASE WHEN q.tipo = 'convite' THEN 'convite'
                       WHEN q.tipo = 'cancelamento' AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_lista) y WHERE y->>'estado' = 'ativa')
                         THEN 'alteracao'
                       ELSE q.tipo END,
           status = CASE WHEN jsonb_array_length(v_lista) = 0 THEN 'descartado' ELSE q.status END
     WHERE q.id = v_item.id;
    RETURN;
  END IF;

  SELECT coalesce(jsonb_agg(z.n ORDER BY (z.n->>'inicio')::timestamptz, (z.n->>'ocorrencia_id')::bigint), '[]'::jsonb) INTO v_lista
    FROM (
      SELECT n FROM jsonb_array_elements(v_novas) n
       WHERE NOT (n->>'estado' = 'cancelada' AND (n->>'ocorrencia_id')::bigint = ANY (v_nunca))
       ORDER BY (n->>'inicio')::timestamptz, (n->>'ocorrencia_id')::bigint
       LIMIT 50
    ) z;
  IF jsonb_array_length(v_lista) = 0 THEN RETURN; END IF;

  INSERT INTO public.agenda_emails_cliente (conta_id, cliente_id, convidado_id, convidado_email,  -- [convidados]
                                            evento_id, tipo, ocorrencias, remarcacao, enviar_apos)
  VALUES (p_conta, p_cliente, p_convidado, v_email, p_evento, v_tipo, v_lista,
          CASE WHEN v_tipo IN ('remarcacao_aceita', 'remarcacao_recusada') THEN v_rem END,
          now() + interval '60 seconds');
END $$;
REVOKE ALL ON FUNCTION public.agenda_cliente_enfileirar(uuid, bigint, bigint, text, jsonb, jsonb, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agenda_cliente_enfileirar(uuid, bigint, bigint, text, jsonb, jsonb, bigint) TO service_role;

-- Lembrete de 24 horas, chamado pelo hub-push-cron a cada minuto. Janela (p_now + 23 h, p_now + 24 h]
-- sobre o início; evento de dia inteiro começa à meia-noite local, então conta inicio + 9 h (por
-- volta das 9 h da véspera). Uma linha por (ocorrência, início): remarcar para outro horário gera
-- outro lembrete. Nunca lê nem grava agenda_respostas_cliente.lembrado_inicio (é do e-mail).
-- A chave usa o início em segundos epoch: não depende do TimeZone da sessão.
-- Devolve as linhas inseridas de fato: repetir a chamada devolve 0.
CREATE INDEX IF NOT EXISTS agenda_ocorrencias_inicio_ativas_idx ON public.agenda_ocorrencias (inicio) WHERE NOT cancelada;

CREATE OR REPLACE FUNCTION public.hub_push_enqueue_agenda_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH ins AS (
    INSERT INTO hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key, payload)
    SELECT e.conta_id, e.cliente_id, 'agenda_reminder', o.id::text,
           'agenda_reminder:' || o.id || ':' || extract(epoch FROM o.inicio)::bigint,
           jsonb_build_object('ocorrencia_id', o.id, 'titulo', coalesce(o.titulo, e.titulo),
                              'inicio', o.inicio, 'tz', e.tz, 'dia_inteiro', e.dia_inteiro)
      FROM agenda_ocorrencias o
      JOIN agenda_eventos e ON e.id = o.evento_id
     WHERE e.cliente_id IS NOT NULL
       AND e.compartilhado_cliente
       AND NOT e.privado
       AND NOT o.cancelada
       -- união das duas janelas sobre o.inicio (usa o índice), depois a janela exata de cada tipo
       AND o.inicio > p_now + interval '14 hours'
       AND o.inicio <= p_now + interval '24 hours'
       AND (CASE WHEN e.dia_inteiro THEN o.inicio + interval '9 hours' ELSE o.inicio END) > p_now + interval '23 hours'
       AND (CASE WHEN e.dia_inteiro THEN o.inicio + interval '9 hours' ELSE o.inicio END) <= p_now + interval '24 hours'
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer FROM ins;
$$;

REVOKE ALL ON FUNCTION public.hub_push_enqueue_agenda_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_push_enqueue_agenda_reminders(timestamptz) TO service_role;

-- ===== Claim do hub-push-cron =====
-- Carimba pushed_at em todo evento assentado da janela (30 s; 90 s para agenda_event, que o e-mail
-- da agenda agrupa em 60 s) e devolve uma linha por evento só para os que passam nas portas, com os
-- destinatários resolvidos agora em devices (array de {token, environment}, tokens distintos): uma
-- linha por evento mantém a resposta abaixo do teto de linhas do PostgREST mesmo com muitos
-- aparelhos. Evento que falha uma porta ou fica sem
-- destinatário segue carimbado e nunca volta (como o claim_notification_pushes).
-- Portas: cliente ativo, Hub ligado com slug, link ativo (a mesma leitura do hub_app_hubs),
-- workspace não pausado, portal e o recurso do tipo no plano; mensagem que aponta para um post só
-- se o post é do cliente do evento e o cliente já o viu (regra de hub-posts/em-producao.ts);
-- post_approval, post_published (post do cliente, ainda postado), material_request (post do
-- cliente) e linha_sent só se ainda atuais. O aparelho só conta com a sessão viva do mesmo e-mail. ref_id e post_id são lidos por CASE com regex: valor malformado vira NULL e
-- reprova a porta, nunca um erro (um erro envenenaria o lote todo).
-- As portas de workspace rodam uma vez por evento (CTE materializada), não por dispositivo.
CREATE OR REPLACE FUNCTION public.claim_hub_client_pushes(p_after timestamptz, p_limit int)
RETURNS TABLE (
  event_id bigint, conta_id uuid, cliente_id bigint, client_name text, type text, ref_id text,
  payload jsonb, created_at timestamptz, devices jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH claimed AS (
    UPDATE hub_client_events ev
       SET pushed_at = now()
     WHERE ev.id IN (
       SELECT e2.id FROM hub_client_events e2
        WHERE e2.pushed_at IS NULL
          AND e2.created_at >= p_after
          AND e2.created_at <= now() - CASE WHEN e2.type = 'agenda_event'
                                            THEN interval '90 seconds'
                                            ELSE interval '30 seconds' END
        ORDER BY e2.created_at, e2.id
        LIMIT p_limit
        FOR UPDATE SKIP LOCKED
     )
    RETURNING ev.id, ev.conta_id, ev.cliente_id, ev.type, ev.ref_id, ev.payload, ev.created_at
  ),
  parsed AS MATERIALIZED (
    SELECT c.*,
           CASE WHEN c.type IN ('post_approval', 'post_published', 'material_request') AND c.ref_id ~ '^[0-9]{1,18}$'
                THEN c.ref_id::bigint END AS ref_post,
           CASE WHEN c.type = 'linha_sent'
                 AND c.ref_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN c.ref_id::uuid END AS ref_linha,
           CASE WHEN c.type = 'message' AND (c.payload ->> 'post_id') ~ '^[0-9]{1,18}$'
                THEN (c.payload ->> 'post_id')::bigint END AS msg_post
      FROM claimed c
  ),
  gated AS MATERIALIZED (
    SELECT p.id, p.conta_id, p.cliente_id, cl.nome AS client_name, p.type, p.ref_id, p.payload, p.created_at
      FROM parsed p
      JOIN clientes cl ON cl.id = p.cliente_id AND cl.conta_id = p.conta_id
      JOIN workspaces w ON w.id = p.conta_id
     WHERE cl.status = 'ativo'
       AND w.hub_enabled
       AND w.slug IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM client_hub_tokens h
          WHERE h.cliente_id = p.cliente_id AND h.is_active AND h.expires_at > now()
       )
       AND NOT public.hub_workspace_paused(p.conta_id)
       AND public.effective_plan_feature(p.conta_id, 'feature_hub_portal')
       AND CASE p.type
             WHEN 'message' THEN
               public.effective_plan_feature(p.conta_id, 'feature_mensagens')
               AND CASE
                     WHEN NOT (p.payload ? 'post_id') THEN true
                     WHEN p.msg_post IS NULL THEN false
                     ELSE EXISTS (
                       SELECT 1 FROM workflow_posts wp
                        WHERE wp.id = p.msg_post
                          AND wp.cliente_id = p.cliente_id
                          AND (wp.status IN ('enviado_cliente', 'aprovado_cliente', 'correcao_cliente',
                                             'agendado', 'postado', 'falha_publicacao')
                               OR EXISTS (SELECT 1 FROM post_status_events se
                                           WHERE se.post_id = wp.id AND se.to_status = 'enviado_cliente')))
                   END
             WHEN 'agenda_event' THEN public.effective_plan_feature(p.conta_id, 'feature_agenda')
             WHEN 'agenda_reminder' THEN public.effective_plan_feature(p.conta_id, 'feature_agenda')
             WHEN 'linha_sent' THEN
               public.effective_plan_feature(p.conta_id, 'feature_linha_editorial')
               AND EXISTS (SELECT 1 FROM linhas_editoriais le
                            WHERE le.id = p.ref_linha AND le.status = 'enviada')
             WHEN 'report_ready' THEN public.effective_plan_feature(p.conta_id, 'feature_analytics_reports')
             WHEN 'post_approval' THEN
               EXISTS (SELECT 1 FROM workflow_posts wp
                        WHERE wp.id = p.ref_post AND wp.cliente_id = p.cliente_id
                          AND wp.status = 'enviado_cliente')
             WHEN 'post_published' THEN
               EXISTS (SELECT 1 FROM workflow_posts wp
                        WHERE wp.id = p.ref_post AND wp.cliente_id = p.cliente_id
                          AND wp.status = 'postado')
             WHEN 'material_request' THEN
               EXISTS (SELECT 1 FROM post_material_requests mr
                          JOIN workflow_posts wp ON wp.id = mr.post_id
                        WHERE mr.post_id = p.ref_post AND mr.status = 'aberto'
                          AND wp.cliente_id = p.cliente_id)
             ELSE true
           END
  )
  SELECT g.id, g.conta_id, g.cliente_id, g.client_name, g.type, g.ref_id, g.payload, g.created_at,
         r.devices
    FROM gated g
    JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('token', x.token, 'environment', x.environment) ORDER BY x.token) AS devices
        FROM (
          SELECT DISTINCT ON (d.token) d.token, d.environment
            FROM hub_client_people hp
            JOIN hub_push_devices d ON d.email = hp.email AND d.disabled_at IS NULL AND d.platform = 'ios'
            JOIN hub_sessions s ON s.token_hash = d.session_hash AND s.email = d.email
                               AND NOT s.staff_only AND s.expires_at > now()
           WHERE hp.cliente_id = g.cliente_id
             AND NOT EXISTS (
               SELECT 1 FROM hub_push_prefs pr
                WHERE pr.email = hp.email AND pr.enabled = false AND pr.type IN (g.type, '__all__')
             )
           ORDER BY d.token
        ) x
    ) r ON r.devices IS NOT NULL
   ORDER BY g.created_at, g.id;
$$;

REVOKE ALL ON FUNCTION public.claim_hub_client_pushes(timestamptz, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_hub_client_pushes(timestamptz, int) TO service_role;

-- ===== Task 5: dispositivos e chaves do app (sessão resolvida aqui, pelo hash) =====
CREATE OR REPLACE FUNCTION public.hub_push_register_device(
  p_session_hash text, p_token text, p_platform text, p_environment text, p_app_version text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text;
  v_staff boolean;
BEGIN
  -- FOR SHARE: um logout entre esta leitura e o insert esperaria o commit (ou a leitura já não
  -- acharia a sessão), em vez de o insert falhar na FK com 23503.
  SELECT s.email, s.staff_only INTO v_email, v_staff
    FROM hub_sessions s
   WHERE s.token_hash = p_session_hash AND s.expires_at > now()
     FOR SHARE;
  IF NOT FOUND THEN RETURN 'no_session'; END IF;
  IF v_staff THEN RETURN 'staff'; END IF;

  -- O mesmo aparelho em outra pessoa: a linha muda de sessão e de e-mail (a antiga deixa de casar).
  INSERT INTO hub_push_devices (session_hash, email, token, platform, environment, app_version)
  VALUES (p_session_hash, v_email, p_token, p_platform, p_environment, p_app_version)
  ON CONFLICT (token) DO UPDATE
     SET session_hash = EXCLUDED.session_hash,
         email = EXCLUDED.email,
         platform = EXCLUDED.platform,
         environment = EXCLUDED.environment,
         app_version = EXCLUDED.app_version,
         last_seen_at = now(),
         disabled_at = NULL;
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_push_unregister_device(p_session_hash text, p_token text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM hub_push_devices WHERE token = p_token AND session_hash = p_session_hash;
$$;

CREATE OR REPLACE FUNCTION public.hub_push_prefs_get(p_session_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT s.email INTO v_email
    FROM hub_sessions s
   WHERE s.token_hash = p_session_hash AND s.expires_at > now();
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('prefs', coalesce(
    (SELECT jsonb_object_agg(p.type, p.enabled) FROM hub_push_prefs p WHERE p.email = v_email),
    '{}'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_push_pref_set(p_session_hash text, p_type text, p_enabled boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text;
  v_staff boolean;
BEGIN
  -- FOR SHARE: um logout entre esta leitura e o insert esperaria o commit (ou a leitura já não
  -- acharia a sessão), em vez de o insert falhar na FK com 23503.
  SELECT s.email, s.staff_only INTO v_email, v_staff
    FROM hub_sessions s
   WHERE s.token_hash = p_session_hash AND s.expires_at > now()
     FOR SHARE;
  IF NOT FOUND THEN RETURN 'no_session'; END IF;
  IF v_staff THEN RETURN 'staff'; END IF;
  IF p_type IS NULL OR p_enabled IS NULL OR p_type NOT IN (
    'post_approval', 'post_published', 'linha_sent', 'message', 'material_request',
    'briefing_question', 'agenda_event', 'agenda_reminder', 'report_ready', '__all__') THEN
    RETURN 'bad_type';
  END IF;
  INSERT INTO hub_push_prefs (email, type, enabled)
  VALUES (v_email, p_type, p_enabled)
  ON CONFLICT (email, type) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now();
  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.hub_push_register_device(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_push_unregister_device(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_push_prefs_get(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_push_pref_set(text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_push_register_device(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_push_unregister_device(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_push_prefs_get(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_push_pref_set(text, text, boolean) TO service_role;
