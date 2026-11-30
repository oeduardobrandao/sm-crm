\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Push do app do cliente (migration 20261217000001, claim_hub_client_pushes): o claim carimba
-- pushed_at em todo evento assentado da janela e devolve uma linha por evento (devices: array de
-- {token, environment}) só
-- para os que passam nas portas (cliente ativo, Hub ligado, link ativo, workspace não pausado,
-- recursos do plano, post visível, evento ainda atual) e têm destinatário (pessoa listada ->
-- dispositivo iOS ativo -> sessão comum viva -> menos as chaves desligadas). now() é fixo na
-- transação: os eventos entram com created_at no passado e a conta do assentamento é exata.

begin;
select et_grant_hosted_parity(array['hub_push_devices', 'hub_push_prefs', 'hub_client_events', 'hub_client_people', 'hub_sessions']);

-- Evento com idade p_age (dedupe aleatório).
create or replace function pg_temp.ev(p_conta uuid, p_cli bigint, p_type text, p_ref text, p_age interval, p_payload jsonb default '{}')
returns bigint language sql as $$
  insert into hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key, payload, created_at)
  values (p_conta, p_cli, p_type, p_ref, 't:' || gen_random_uuid(), p_payload, now() - p_age)
  returning id;
$$;

-- Resultado do último claim (uma linha por evento).
create temp table cr (
  event_id bigint, conta_id uuid, cliente_id bigint, client_name text, type text, ref_id text,
  payload jsonb, created_at timestamptz, devices jsonb
) on commit drop;

create or replace function pg_temp.run(p_limit int default 200) returns int language plpgsql as $f$
declare v int;
begin
  delete from cr;
  insert into cr select * from public.claim_hub_client_pushes(now() - interval '15 minutes', p_limit);
  get diagnostics v = row_count;
  return v;
end $f$;

-- Tokens devolvidos para um evento, em ordem.
create or replace function pg_temp.toks(p_ev bigint) returns text language sql as $$
  select coalesce(string_agg(d ->> 'token', ',' order by d ->> 'token'), '')
    from cr, jsonb_array_elements(cr.devices) d where cr.event_id = p_ev;
$$;

create or replace function pg_temp.stamped(p_ev bigint) returns boolean language sql as $$
  select pushed_at is not null from hub_client_events where id = p_ev;
$$;

-- Roda p_sql como o usuário autenticado p_user.
create or replace function pg_temp.as_user(p_user uuid, p_sql text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $f$;

do $$
declare
  v_ws uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  ca bigint; cb bigint; v_wf bigint;
  p_env bigint; p_draft bigint; p_mat bigint; p_del bigint;
  v_l uuid; v_res jsonb; v_pid uuid;
  e bigint; e2 bigint; e3 bigint; e4 bigint;
  v_n int;
  v_ok boolean;
begin
  insert into auth.users (id, email) values (v_owner, 'owner@hpc.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_ws, 'owner', null);
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_owner;
  update workspaces set slug = 'hpc-' || substr(md5(v_ws::text), 1, 8), hub_enabled = true where id = v_ws;
  insert into workspace_plan_overrides (workspace_id, feature_overrides) values (v_ws,
    '{"feature_hub_portal": true, "feature_mensagens": true, "feature_agenda": true, "feature_linha_editorial": true, "feature_analytics_reports": true}');

  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'Cliente A', 'A', '#000', 'ativo') returning id into ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'Cliente B', 'B', '#000', 'ativo') returning id into cb;
  insert into client_hub_tokens (cliente_id, conta_id) values (ca, v_ws), (cb, v_ws);

  -- ana em A e B; bia só em A; os demais em A, cada um com um defeito no aparelho ou na sessão.
  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (ca, v_ws, 'Ana', 'ana@hpc.test'), (cb, v_ws, 'Ana', 'ana@hpc.test'),
    (ca, v_ws, 'Bia', 'bia@hpc.test'),
    (ca, v_ws, 'Caio', 'caio@hpc.test'), (ca, v_ws, 'Davi', 'davi@hpc.test'),
    (ca, v_ws, 'Eva', 'eva@hpc.test'), (ca, v_ws, 'Fabi', 'fabi@hpc.test');
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values
    (encode(sha256('h-ana'::bytea), 'hex'), 'ana@hpc.test', now() + interval '30 days', false),
    (encode(sha256('h-bia'::bytea), 'hex'), 'bia@hpc.test', now() + interval '30 days', false),
    (encode(sha256('h-caio'::bytea), 'hex'), 'caio@hpc.test', now() + interval '30 days', false),
    (encode(sha256('h-davi'::bytea), 'hex'), 'davi@hpc.test', now() + interval '30 days', false),
    (encode(sha256('h-eva'::bytea), 'hex'), 'eva@hpc.test', now() - interval '1 minute', false),
    (encode(sha256('h-fabi'::bytea), 'hex'), 'fabi@hpc.test', now() + interval '12 hours', true);
  insert into hub_push_devices (session_hash, email, token, platform, environment, disabled_at) values
    (encode(sha256('h-ana'::bytea), 'hex'), 'ana@hpc.test', 'tok-ana', 'ios', 'production', null),
    (encode(sha256('h-bia'::bytea), 'hex'), 'bia@hpc.test', 'tok-bia', 'ios', 'sandbox', null),
    (encode(sha256('h-caio'::bytea), 'hex'), 'caio@hpc.test', 'tok-caio', 'ios', 'production', now()),
    (encode(sha256('h-davi'::bytea), 'hex'), 'davi@hpc.test', 'tok-davi', 'android', 'production', null),
    (encode(sha256('h-eva'::bytea), 'hex'), 'eva@hpc.test', 'tok-eva', 'ios', 'production', null),
    (encode(sha256('h-fabi'::bytea), 'hex'), 'fabi@hpc.test', 'tok-fabi', 'ios', 'production', null);

  insert into workflows (user_id, conta_id, cliente_id, titulo, status) values (v_owner, v_ws, ca, 'WF', 'ativo') returning id into v_wf;
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'Enviado', 'enviado_cliente') returning id into p_env;
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'Rascunho', 'rascunho') returning id into p_draft;
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'Material', 'rascunho') returning id into p_mat;
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'Apagado', 'enviado_cliente') returning id into p_del;

  -- ===== assentamento =====
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'q1', interval '10 seconds');
  e2 := pg_temp.ev(v_ws, ca, 'briefing_question', 'q2', interval '31 seconds');
  e3 := pg_temp.ev(v_ws, ca, 'agenda_event', 'ag1', interval '60 seconds');
  e4 := pg_temp.ev(v_ws, ca, 'agenda_event', 'ag2', interval '91 seconds');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and not pg_temp.stamped(e), 'evento de 10 s nao assentou';
  assert pg_temp.toks(e2) = 'tok-ana,tok-bia' and pg_temp.stamped(e2), 'evento de 31 s: ' || pg_temp.toks(e2);
  assert pg_temp.toks(e3) = '' and not pg_temp.stamped(e3), 'agenda_event de 60 s nao assentou';
  assert pg_temp.toks(e4) = 'tok-ana,tok-bia' and pg_temp.stamped(e4), 'agenda_event de 91 s: ' || pg_temp.toks(e4);
  delete from hub_client_events where id in (e, e3);

  -- forma da linha: uma por evento, os dispositivos num array
  assert (select count(*) from cr where event_id = e2) = 1, 'uma linha por evento';
  assert exists (select 1 from cr where event_id = e2
                 and devices = '[{"token":"tok-ana","environment":"production"},{"token":"tok-bia","environment":"sandbox"}]'::jsonb
                 and conta_id = v_ws and cliente_id = ca and client_name = 'Cliente A' and type = 'briefing_question'
                 and ref_id = 'q2' and payload = '{}'::jsonb
                 and created_at = now() - interval '31 seconds'), 'forma da linha: ' || (select devices::text from cr where event_id = e2);

  -- ===== segunda chamada nao devolve nada =====
  v_n := pg_temp.run();
  assert v_n = 0, 'segunda chamada devolveu ' || v_n;

  -- ===== p_limit: so os mais antigos sao carimbados e devolvidos =====
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'lim1', interval '2 minutes');
  e2 := pg_temp.ev(v_ws, ca, 'briefing_question', 'lim2', interval '1 minute');
  v_n := pg_temp.run(1);
  assert v_n = 1 and pg_temp.toks(e) = 'tok-ana,tok-bia' and pg_temp.stamped(e), 'p_limit 1: o mais antigo sai';
  assert pg_temp.toks(e2) = '' and not pg_temp.stamped(e2), 'p_limit 1: o mais novo fica para depois';
  v_n := pg_temp.run();
  assert v_n = 1 and pg_temp.toks(e2) = 'tok-ana,tok-bia', 'o mais novo sai na chamada seguinte';

  -- ===== sessao de outro e-mail: o aparelho nao casa =====
  -- gil esta na lista de A, mas o aparelho dele aponta para a sessao de bia
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (ca, v_ws, 'Gil', 'gil@hpc.test');
  insert into hub_push_devices (session_hash, email, token, platform, environment) values
    (encode(sha256('h-bia'::bytea), 'hex'), 'gil@hpc.test', 'tok-gil', 'ios', 'production');
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'gil', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana,tok-bia', 'sessao de outro e-mail: ' || pg_temp.toks(e);
  delete from hub_push_devices where token = 'tok-gil';
  delete from hub_client_people where email = 'gil@hpc.test';

  -- ===== janela de 15 minutos =====
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'old', interval '16 minutes');
  v_n := pg_temp.run();
  assert v_n = 0 and not pg_temp.stamped(e), 'evento fora da janela foi tocado';
  delete from hub_client_events where id = e;

  -- ===== destinatarios =====
  -- aparelho desligado, android, sessao vencida e staff_only ficam de fora (acima: so ana e bia em A)
  e := pg_temp.ev(v_ws, cb, 'briefing_question', 'qb', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana', 'B so para ana: ' || pg_temp.toks(e);
  assert (select client_name from cr where event_id = e) = 'Cliente B', 'nome do cliente B';

  -- ana sai de A (segue em B): recebe B e nada de A; o aparelho dela continua
  select id into v_pid from hub_client_people where cliente_id = ca and email = 'ana@hpc.test';
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pid));
  assert exists (select 1 from hub_push_devices where token = 'tok-ana'), 'aparelho de ana segue existindo';
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'qa2', interval '1 minute');
  e2 := pg_temp.ev(v_ws, cb, 'briefing_question', 'qb2', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-bia', 'A depois de remover ana: ' || pg_temp.toks(e);
  assert pg_temp.toks(e2) = 'tok-ana', 'B depois de remover ana de A: ' || pg_temp.toks(e2);
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (ca, v_ws, 'Ana', 'ana@hpc.test');

  -- ===== chaves por pessoa =====
  insert into hub_push_prefs (email, type, enabled) values ('bia@hpc.test', 'briefing_question', false),
                                                           ('ana@hpc.test', 'briefing_question', true),
                                                           ('ana@hpc.test', '__all__', true);
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'qp', interval '1 minute');
  e2 := pg_temp.ev(v_ws, ca, 'agenda_reminder', 'rp', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana', 'chave do tipo desligada tira bia: ' || pg_temp.toks(e);
  assert pg_temp.toks(e2) = 'tok-ana,tok-bia', 'chave de outro tipo nao muda nada: ' || pg_temp.toks(e2);
  insert into hub_push_prefs (email, type, enabled) values ('bia@hpc.test', '__all__', false);
  e := pg_temp.ev(v_ws, ca, 'agenda_reminder', 'rp2', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana', '__all__ desligado tira bia de tudo: ' || pg_temp.toks(e);
  delete from hub_push_prefs;

  -- ===== evento sem destinatario: carimbado, sem linha =====
  delete from hub_client_people where cliente_id = cb;
  e := pg_temp.ev(v_ws, cb, 'briefing_question', 'none', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'sem destinatario';
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (cb, v_ws, 'Ana', 'ana@hpc.test');

  -- ===== portas, uma de cada vez =====
  -- cliente pausado
  update clientes set status = 'pausado' where id = ca;
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'g1', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: cliente pausado';
  update clientes set status = 'ativo' where id = ca;

  -- Hub desligado
  update workspaces set hub_enabled = false where id = v_ws;
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'g2', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: hub_enabled';
  update workspaces set hub_enabled = true where id = v_ws;

  -- sem link ativo (inativo, depois vencido)
  update client_hub_tokens set is_active = false where cliente_id = ca;
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'g3', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: link inativo';
  update client_hub_tokens set is_active = true, expires_at = now() - interval '1 minute' where cliente_id = ca;
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'g3b', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: link vencido';
  update client_hub_tokens set expires_at = now() + interval '365 days' where cliente_id = ca;

  -- workspace pausado (fim do teste reverso ha 8 dias, portal mantido pelo override)
  update workspaces set plan_id = null, plan_source = 'system', reverse_trial_outcome = 'downgraded',
         reverse_trial_ended_at = now() - interval '8 days' where id = v_ws;
  assert public.hub_workspace_paused(v_ws), 'setup: workspace nao pausado';
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'g4', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: workspace pausado';
  update workspaces set plan_id = 'max', plan_source = 'manual', reverse_trial_outcome = null,
         reverse_trial_ended_at = null where id = v_ws;
  assert not public.hub_workspace_paused(v_ws), 'setup: workspace segue pausado';

  -- portal fora do plano
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_hub_portal": false}' where workspace_id = v_ws;
  e := pg_temp.ev(v_ws, ca, 'briefing_question', 'g5', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: feature_hub_portal';
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_hub_portal": true}' where workspace_id = v_ws;

  -- post_approval de post de outro cliente: carimbado, sem linha
  e := pg_temp.ev(v_ws, cb, 'post_approval', p_env::text, interval '1 minute', jsonb_build_object('post_id', p_env, 'title', 'Enviado'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: post_approval de post de outro cliente';

  -- mensagens fora do plano; um post_approval na mesma chamada sai
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_mensagens": false}' where workspace_id = v_ws;
  e := pg_temp.ev(v_ws, ca, 'message', '901', interval '1 minute', '{"source":"mensagens"}');
  e2 := pg_temp.ev(v_ws, ca, 'post_approval', p_env::text, interval '1 minute', jsonb_build_object('post_id', p_env, 'title', 'Enviado'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: feature_mensagens';
  assert pg_temp.toks(e2) = 'tok-ana,tok-bia', 'post_approval sai com mensagens desligado: ' || pg_temp.toks(e2);
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_mensagens": true}' where workspace_id = v_ws;

  -- agenda fora do plano (evento e lembrete)
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_agenda": false}' where workspace_id = v_ws;
  e := pg_temp.ev(v_ws, ca, 'agenda_event', 'ag3', interval '2 minutes');
  e2 := pg_temp.ev(v_ws, ca, 'agenda_reminder', 'ar3', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: feature_agenda (evento)';
  assert pg_temp.toks(e2) = '' and pg_temp.stamped(e2), 'porta: feature_agenda (lembrete)';
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_agenda": true}' where workspace_id = v_ws;

  -- linha editorial: enviada passa; fora do plano nao; recolhida nao
  insert into linhas_editoriais (conta_id, cliente_id, periodo, status, rodada) values (v_ws, ca, date '2026-12-01', 'enviada', 1) returning id into v_l;
  e := pg_temp.ev(v_ws, ca, 'linha_sent', v_l::text, interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana,tok-bia', 'linha enviada sai: ' || pg_temp.toks(e);
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_linha_editorial": false}' where workspace_id = v_ws;
  e := pg_temp.ev(v_ws, ca, 'linha_sent', v_l::text, interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: feature_linha_editorial';
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_linha_editorial": true}' where workspace_id = v_ws;
  update linhas_editoriais set status = 'rascunho' where id = v_l;
  e := pg_temp.ev(v_ws, ca, 'linha_sent', v_l::text, interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: linha recolhida';

  -- relatorios fora do plano
  e2 := pg_temp.ev(v_ws, ca, 'report_ready', '77', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e2) = 'tok-ana,tok-bia', 'report_ready sai com o recurso';
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_analytics_reports": false}' where workspace_id = v_ws;
  e := pg_temp.ev(v_ws, ca, 'report_ready', '78', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'porta: feature_analytics_reports';
  update workspace_plan_overrides set feature_overrides = feature_overrides || '{"feature_analytics_reports": true}' where workspace_id = v_ws;

  -- ===== visibilidade do post numa mensagem =====
  e := pg_temp.ev(v_ws, ca, 'message', '902', interval '1 minute', jsonb_build_object('source', 'post_approvals', 'post_id', p_draft));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'mensagem de post em rascunho nunca enviado';
  insert into post_status_events (post_id, conta_id, from_status, to_status, source) values (p_draft, v_ws, 'rascunho', 'enviado_cliente', 'workspace_user');
  e := pg_temp.ev(v_ws, ca, 'message', '903', interval '1 minute', jsonb_build_object('source', 'post_approvals', 'post_id', p_draft));
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana,tok-bia', 'mensagem de post que o cliente ja viu: ' || pg_temp.toks(e);
  e := pg_temp.ev(v_ws, ca, 'message', '904', interval '1 minute', '{"source":"mensagens"}');
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana,tok-bia', 'mensagem sem post sai';

  -- ===== ainda atual =====
  -- post_approval de post de volta ao rascunho
  update workflow_posts set status = 'rascunho' where id = p_env;
  e := pg_temp.ev(v_ws, ca, 'post_approval', p_env::text, interval '1 minute', jsonb_build_object('post_id', p_env, 'title', 'Enviado'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: post_approval de post recolhido';

  -- pedido de material: aberto sai, cancelado nao
  v_res := post_material_request_save(v_ws, p_mat, v_owner, true, '[{"label":"Item 1"}]'::jsonb);
  e := pg_temp.ev(v_ws, ca, 'material_request', p_mat::text, interval '1 minute', jsonb_build_object('post_id', p_mat, 'title', 'Material'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana,tok-bia', 'material aberto sai: ' || pg_temp.toks(e);
  e := pg_temp.ev(v_ws, cb, 'material_request', p_mat::text, interval '1 minute', jsonb_build_object('post_id', p_mat, 'title', 'Material'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: material de post de outro cliente';
  update post_material_requests set status = 'cancelado', closed_by = 'team', closed_at = now() where post_id = p_mat;
  e := pg_temp.ev(v_ws, ca, 'material_request', p_mat::text, interval '1 minute', jsonb_build_object('post_id', p_mat, 'title', 'Material'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: material cancelado';

  -- post apagado: post_approval e mensagem que apontava para ele
  delete from workflow_posts where id = p_del;
  e := pg_temp.ev(v_ws, ca, 'post_approval', p_del::text, interval '1 minute', jsonb_build_object('post_id', p_del, 'title', 'Apagado'));
  e2 := pg_temp.ev(v_ws, ca, 'message', '905', interval '1 minute', jsonb_build_object('source', 'post_approvals', 'post_id', p_del));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: post apagado (post_approval)';
  assert pg_temp.toks(e2) = '' and pg_temp.stamped(e2), 'visibilidade: post apagado (mensagem)';

  -- post_published: postado sai; fora de postado nao; apagado nao; de outro cliente nao
  update workflow_posts set status = 'postado' where id = p_draft;
  e := pg_temp.ev(v_ws, ca, 'post_published', p_draft::text, interval '1 minute', jsonb_build_object('post_id', p_draft, 'title', 'Rascunho'));
  e2 := pg_temp.ev(v_ws, cb, 'post_published', p_draft::text, interval '1 minute', jsonb_build_object('post_id', p_draft, 'title', 'Rascunho'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = 'tok-ana,tok-bia', 'post_published sai: ' || pg_temp.toks(e);
  assert pg_temp.toks(e2) = '' and pg_temp.stamped(e2), 'atual: post_published de post de outro cliente';
  update workflow_posts set status = 'falha_publicacao' where id = p_draft;
  e := pg_temp.ev(v_ws, ca, 'post_published', p_draft::text, interval '1 minute', jsonb_build_object('post_id', p_draft, 'title', 'Rascunho'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: post_published fora de postado';
  e := pg_temp.ev(v_ws, ca, 'post_published', p_del::text, interval '1 minute', jsonb_build_object('post_id', p_del, 'title', 'Apagado'));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'atual: post_published de post apagado';

  -- mensagem que aponta para post visivel de outro cliente
  e := pg_temp.ev(v_ws, cb, 'message', '907', interval '1 minute', jsonb_build_object('source', 'post_approvals', 'post_id', p_draft));
  e2 := pg_temp.ev(v_ws, ca, 'message', '908', interval '1 minute', jsonb_build_object('source', 'post_approvals', 'post_id', p_draft));
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'visibilidade: post de outro cliente';
  assert pg_temp.toks(e2) = 'tok-ana,tok-bia', 'visibilidade: post do proprio cliente segue saindo: ' || pg_temp.toks(e2);

  -- ===== evento malformado: carimbado, sem linha, sem erro =====
  e := pg_temp.ev(v_ws, ca, 'post_approval', 'abc', interval '1 minute', '{}');
  e2 := pg_temp.ev(v_ws, ca, 'message', '906', interval '1 minute', '{"source":"post_approvals","post_id":"x1"}');
  e3 := pg_temp.ev(v_ws, ca, 'linha_sent', 'nao-e-uuid', interval '1 minute');
  e4 := pg_temp.ev(v_ws, ca, 'material_request', '99999999999999999999999', interval '1 minute');
  perform pg_temp.run();
  assert pg_temp.toks(e) = '' and pg_temp.stamped(e), 'malformado: post_approval ref abc';
  assert pg_temp.toks(e2) = '' and pg_temp.stamped(e2), 'malformado: mensagem post_id texto';
  assert pg_temp.toks(e3) = '' and pg_temp.stamped(e3), 'malformado: linha_sent ref nao uuid';
  assert pg_temp.toks(e4) = '' and pg_temp.stamped(e4), 'malformado: material ref fora de bigint';

  -- ===== ACL =====
  begin
    set local role authenticated;
    perform public.claim_hub_client_pushes(now() - interval '15 minutes', 1);
    v_ok := true;
  exception when insufficient_privilege then v_ok := false;
  end;
  reset role;
  assert not v_ok, 'authenticated executou o claim';
  begin
    set local role anon;
    perform public.claim_hub_client_pushes(now() - interval '15 minutes', 1);
    v_ok := true;
  exception when insufficient_privilege then v_ok := false;
  end;
  reset role;
  assert not v_ok, 'anon executou o claim';
  assert has_function_privilege('service_role', 'public.claim_hub_client_pushes(timestamptz, int)', 'EXECUTE'), 'service_role sem EXECUTE';

  raise notice 'PASS 109_hub_push_claim';
end $$;
rollback;
