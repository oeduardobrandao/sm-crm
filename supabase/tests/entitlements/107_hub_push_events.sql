\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Push do app do cliente (migration 20261217000001, gatilhos de evento): cada tabela de origem
-- escreve uma linha no outbox hub_client_events, sempre no melhor esforço (uma falha do helper
-- nunca derruba a escrita do negócio). now() é fixo na transação: as chaves de post usam
-- clock_timestamp() e as demais empurram a coluna datada para o passado antes de repetir.

begin;
select et_grant_hosted_parity(array['hub_push_devices', 'hub_push_prefs', 'hub_client_events']);

create or replace function pg_temp.ev(p_type text, p_ref text) returns int language sql as $$
  select count(*)::int from hub_client_events where type = p_type and ref_id = p_ref;
$$;
create or replace function pg_temp.ev_one(p_type text, p_ref text) returns hub_client_events language sql as $$
  select * from hub_client_events where type = p_type and ref_id = p_ref order by id limit 1;
$$;
create or replace function pg_temp.total() returns int language sql as $$
  select count(*)::int from hub_client_events;
$$;

do $$
declare
  v_ws uuid := et_make_workspace('max');
  v_usr uuid := gen_random_uuid();
  v_cli bigint; v_cli2 bigint; v_wf bigint;
  v_p bigint; v_p2 bigint; v_p3 bigint; v_p4 bigint; v_p5 bigint;
  v_e hub_client_events;
  v_n int; v_t int;
  v_l uuid; v_l2 uuid;
  v_msg bigint; v_appr bigint; v_note_c bigint; v_note_i bigint; v_rep bigint;
  v_req bigint; v_rep2 bigint; v_q uuid; v_r bigint; v_r2 bigint;
  v_res jsonb;
  v_sd uuid; v_p7 bigint;
begin
  insert into auth.users (id) values (v_usr);
  insert into workspace_members (user_id, workspace_id, role) values (v_usr, v_ws, 'owner');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_usr;
  insert into workspace_plan_overrides (workspace_id, feature_overrides) values (v_ws, '{"feature_linha_editorial": true, "feature_mensagens": true}');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into clientes (user_id, conta_id, nome, sigla, cor) values (v_usr, v_ws, 'Cli', 'C', '#000') returning id into v_cli;
  insert into clientes (user_id, conta_id, nome, sigla, cor) values (v_usr, v_ws, 'Cli2', 'C2', '#000') returning id into v_cli2;
  insert into workflows (user_id, conta_id, cliente_id, titulo, status) values (v_usr, v_ws, v_cli, 'WF', 'ativo') returning id into v_wf;

  -- ===== post: envio, correcao, reenvio; insert nunca notifica =====
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P1', 'enviado_cliente') returning id into v_p;
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P1b', 'postado') returning id into v_p2;
  assert pg_temp.total() = 0, 'insert de post nunca escreve evento';

  update workflow_posts set status = 'rascunho' where id = v_p;
  assert pg_temp.total() = 0, 'sair de enviado_cliente nao escreve';
  update workflow_posts set status = 'enviado_cliente' where id = v_p;
  assert pg_temp.ev('post_approval', v_p::text) = 1, 'post_approval ao enviar';
  v_e := pg_temp.ev_one('post_approval', v_p::text);
  assert v_e.cliente_id = v_cli and v_e.conta_id = v_ws, 'post_approval cliente e conta';
  assert v_e.dedupe_key like 'post_approval:' || v_p || ':%', 'post_approval dedupe: ' || v_e.dedupe_key;
  assert v_e.payload = jsonb_build_object('post_id', v_p, 'title', 'P1'), 'post_approval payload: ' || v_e.payload;
  assert v_e.pushed_at is null, 'nasce sem pushed_at';

  -- enviado -> correcao -> enviado dentro de uma transacao: dois eventos
  update workflow_posts set status = 'correcao_cliente' where id = v_p;
  assert pg_temp.ev('post_approval', v_p::text) = 1, 'correcao nao escreve';
  update workflow_posts set status = 'enviado_cliente' where id = v_p;
  assert pg_temp.ev('post_approval', v_p::text) = 2, 'reenvio escreve de novo na mesma transacao';
  -- update que nao muda o status nao escreve
  update workflow_posts set titulo = 'P1 novo' where id = v_p;
  update workflow_posts set status = 'enviado_cliente' where id = v_p;
  assert pg_temp.ev('post_approval', v_p::text) = 2, 'mesmo status nao escreve';

  -- post publicado: so a publicacao real (as RPCs de publicacao passam por record_post_status_change,
  -- que grava app.event_source) escreve; marcar como postado a mao no CRM (UPDATE direto) nao
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P3m', 'agendado') returning id into v_p4;
  update workflow_posts set status = 'postado' where id = v_p4;
  assert pg_temp.ev('post_published', v_p4::text) = 0,
    'postado marcado a mao nao escreve: ' || pg_temp.ev('post_published', v_p4::text);
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P3', 'agendado') returning id into v_p3;
  perform public.record_post_status_change(v_p3, 'postado', 'system', null, null,
    jsonb_build_object('published_at', now()));
  assert pg_temp.ev('post_published', v_p3::text) = 1, 'post_published';
  v_e := pg_temp.ev_one('post_published', v_p3::text);
  assert v_e.cliente_id = v_cli and v_e.dedupe_key like 'post_published:' || v_p3 || ':%'
    and v_e.payload = jsonb_build_object('post_id', v_p3, 'title', 'P3'), 'post_published forma';
  -- publicacao real com data de tres dias atras (republicacao, atraso): nada
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P4', 'agendado') returning id into v_p4;
  perform public.record_post_status_change(v_p4, 'postado', 'system', null, null,
    jsonb_build_object('published_at', now() - interval '3 days'));
  assert pg_temp.ev('post_published', v_p4::text) = 0, 'postado antigo nao escreve';
  -- pela porta real de publicacao (mark_platform_published -> recompute -> record_post_status_change)
  insert into workflow_posts (workflow_id, conta_id, titulo, status, platform) values (v_wf, v_ws, 'P5', 'agendado', 'instagram') returning id into v_p4;
  perform public.mark_platform_published(v_p4, 'instagram', 'system', null,
    jsonb_build_object('instagram_media_id', 'm-1', 'published_at', now()));
  assert (select status from workflow_posts where id = v_p4) = 'postado', 'setup: mark_platform_published publica';
  assert pg_temp.ev('post_published', v_p4::text) = 1,
    'mark_platform_published escreve: ' || pg_temp.ev('post_published', v_p4::text);
  -- fonte client (aprovacao pelo Hub) nunca conta como publicacao
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P6', 'agendado') returning id into v_p4;
  perform set_config('app.event_source', 'client', true);
  update workflow_posts set status = 'postado' where id = v_p4;
  assert pg_temp.ev('post_published', v_p4::text) = 0, 'fonte client nao escreve';
  -- a marca da RPC e local a transacao: limpa para o resto da suite voltar a ser escrita direta
  perform set_config('app.event_source', '', true);
  perform set_config('app.actor_id', '', true);

  -- status personalizado que se comporta como enviado_cliente: o CRM manda so custom_status_id e o
  -- gatilho BEFORE reconcile_post_custom_status reescreve status; o evento tem que sair igual
  insert into post_status_definitions (conta_id, nome, behaves_as)
    values (v_ws, 'Com o cliente', 'enviado_cliente') returning id into v_sd;
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P7', 'rascunho') returning id into v_p7;
  update workflow_posts set custom_status_id = v_sd where id = v_p7;
  assert (select status from workflow_posts where id = v_p7) = 'enviado_cliente', 'setup: status segue behaves_as';
  assert pg_temp.ev('post_approval', v_p7::text) = 1,
    'status personalizado enviado_cliente escreve post_approval: ' || pg_temp.ev('post_approval', v_p7::text);

  -- (um status personalizado nao pode se comportar como postado: o CHECK de behaves_as recusa)

  -- ===== linha editorial: enviar, recolher, enviar =====
  perform set_config('request.jwt.claims', json_build_object('sub', v_usr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_l := public.linha_editorial_criar(v_cli, date '2026-11-01');
  insert into linha_editorial_itens (linha_id, conta_id, data, tipo, titulo, ordem)
    values (v_l, v_ws, '2026-11-03', 'reels', 'Reels A', 0);
  perform public.linha_editorial_enviar(v_l);
  reset role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  assert pg_temp.ev('linha_sent', v_l::text) = 1, 'linha_sent na primeira rodada';
  v_e := pg_temp.ev_one('linha_sent', v_l::text);
  assert v_e.cliente_id = v_cli and v_e.dedupe_key = 'linha:' || v_l || ':1', 'linha dedupe: ' || v_e.dedupe_key;
  assert v_e.payload = jsonb_build_object('periodo', '2026-11-01', 'titulo', (select titulo from linhas_editoriais where id = v_l)),
    'linha payload: ' || v_e.payload;
  perform set_config('request.jwt.claims', json_build_object('sub', v_usr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.linha_editorial_recolher(v_l);
  reset role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  assert pg_temp.ev('linha_sent', v_l::text) = 1, 'recolher nao escreve';
  perform set_config('request.jwt.claims', json_build_object('sub', v_usr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.linha_editorial_enviar(v_l);
  reset role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  assert pg_temp.ev('linha_sent', v_l::text) = 2, 'segunda rodada escreve de novo';
  assert exists (select 1 from hub_client_events where dedupe_key = 'linha:' || v_l || ':2'), 'dedupe da rodada 2';

  -- ===== mensagens =====
  insert into mensagens (conta_id, cliente_id, content, is_workspace_user) values (v_ws, v_cli, 'do cliente', false);
  assert pg_temp.total() = (select count(*)::int from hub_client_events where type <> 'message') , 'mensagem do cliente nao escreve';
  insert into mensagens (conta_id, cliente_id, content, is_workspace_user) values (v_ws, v_cli, 'da equipe', true) returning id into v_msg;
  assert pg_temp.ev('message', v_msg::text) = 1, 'mensagem da equipe escreve';
  v_e := pg_temp.ev_one('message', v_msg::text);
  assert v_e.cliente_id = v_cli and v_e.dedupe_key = 'msg:mensagens:' || v_msg
    and v_e.payload = '{"source":"mensagens"}'::jsonb, 'mensagem forma: ' || v_e.dedupe_key || v_e.payload;

  -- ===== post_approvals =====
  insert into post_approvals (post_id, action, is_workspace_user) values (v_p, 'aprovado', false);
  select count(*) into v_n from hub_client_events where dedupe_key like 'msg:post_approvals:%';
  assert v_n = 0, 'aprovacao do cliente nao escreve';
  insert into post_approvals (post_id, action, is_workspace_user) values (v_p, 'mensagem', true) returning id into v_appr;
  assert pg_temp.ev('message', v_appr::text) >= 1 and exists (select 1 from hub_client_events where dedupe_key = 'msg:post_approvals:' || v_appr), 'post_approvals da equipe escreve';
  select * into v_e from hub_client_events where dedupe_key = 'msg:post_approvals:' || v_appr;
  assert v_e.cliente_id = v_cli and v_e.conta_id = v_ws
    and v_e.payload = jsonb_build_object('source', 'post_approvals', 'post_id', v_p), 'post_approvals forma: ' || v_e.payload;

  -- ===== respostas de nota de midia =====
  insert into post_media_notes (conta_id, post_id, slide_index_at_creation, media_kind, visibility, author_kind, hub_token, body)
    values (v_ws, v_p, 0, 'image', 'client', 'client', 'tok', 'nota') returning id into v_note_c;
  insert into post_media_notes (conta_id, post_id, slide_index_at_creation, media_kind, visibility, author_kind, author_user_id, body)
    values (v_ws, v_p, 0, 'image', 'internal', 'team', v_usr, 'interna') returning id into v_note_i;
  insert into post_media_note_replies (note_id, conta_id, author_kind, hub_token, body) values (v_note_c, v_ws, 'client', 'tok', 'r');
  insert into post_media_note_replies (note_id, conta_id, author_kind, author_user_id, body) values (v_note_i, v_ws, 'team', v_usr, 'r');
  select count(*) into v_n from hub_client_events where dedupe_key like 'msg:post_media_note_replies:%';
  assert v_n = 0, 'resposta do cliente e resposta em nota interna nao escrevem';
  insert into post_media_note_replies (note_id, conta_id, author_kind, author_user_id, body) values (v_note_c, v_ws, 'team', v_usr, 'r') returning id into v_rep;
  select * into v_e from hub_client_events where dedupe_key = 'msg:post_media_note_replies:' || v_rep;
  assert v_e.id is not null and v_e.type = 'message' and v_e.cliente_id = v_cli and v_e.ref_id = v_rep::text
    and v_e.payload = jsonb_build_object('source', 'post_media_note_replies', 'post_id', v_p), 'reply da equipe em nota do cliente escreve';

  -- ===== pedido de material =====
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P5', 'rascunho') returning id into v_p5;
  v_res := post_material_request_save(v_ws, v_p5, v_usr, true, '[{"label":"Item 1"}]'::jsonb);
  assert pg_temp.ev('material_request', v_p5::text) = 1, 'abrir pedido escreve';
  select * into v_e from hub_client_events where type = 'material_request' and ref_id = v_p5::text;
  assert v_e.cliente_id = v_cli and v_e.payload = jsonb_build_object('post_id', v_p5, 'title', 'P5')
    and v_e.dedupe_key = 'material:' || v_p5 || ':' || (select opened_at from post_material_requests where post_id = v_p5), 'material forma: ' || v_e.dedupe_key;
  -- salvar so itens nao escreve
  v_res := post_material_request_save(v_ws, v_p5, v_usr, true, '[{"label":"Item 1"},{"label":"Item 2"}]'::jsonb);
  assert pg_temp.ev('material_request', v_p5::text) = 1, 'salvar so itens nao escreve';
  -- cancelar, empurrar opened_at, reabrir a partir de cancelado
  v_res := post_material_request_save(v_ws, v_p5, v_usr, false, '[]'::jsonb);
  assert (select status from post_material_requests where post_id = v_p5) = 'cancelado', 'pedido cancelado';
  update post_material_requests set opened_at = now() - interval '1 hour' where post_id = v_p5;
  assert pg_temp.ev('material_request', v_p5::text) = 1, 'empurrar opened_at de pedido cancelado nao escreve';
  -- now() é fixo na transação: a chave da reabertura repetiria a da abertura, então a primeira é renomeada
  update hub_client_events set dedupe_key = dedupe_key || '/1' where type = 'material_request' and ref_id = v_p5::text;
  v_res := post_material_request_save(v_ws, v_p5, v_usr, true, '[{"label":"Item 1"}]'::jsonb);
  assert pg_temp.ev('material_request', v_p5::text) = 2, 'reabrir de cancelado escreve de novo';
  -- reabrir a partir de concluido (outro pedido)
  insert into workflow_posts (workflow_id, conta_id, titulo, status) values (v_wf, v_ws, 'P6', 'rascunho') returning id into v_r;
  v_res := post_material_request_save(v_ws, v_r, v_usr, true, '[{"label":"Item 1"}]'::jsonb);
  update post_material_requests set status = 'concluido', closed_by = 'client', closed_at = now(), opened_at = now() - interval '1 hour' where post_id = v_r;
  assert pg_temp.ev('material_request', v_r::text) = 1, 'concluir nao escreve';
  update hub_client_events set dedupe_key = dedupe_key || '/1' where type = 'material_request' and ref_id = v_r::text;
  v_res := post_material_request_save(v_ws, v_r, v_usr, true, '[{"label":"Item 1"},{"label":"Item novo"}]'::jsonb);
  assert (select status from post_material_requests where post_id = v_r) = 'aberto', 'pedido reaberto de concluido';
  assert pg_temp.ev('material_request', v_r::text) = 2, 'reabrir de concluido escreve de novo';

  -- ===== pergunta de briefing =====
  insert into hub_briefing_questions (cliente_id, conta_id, question) values (v_cli, v_ws, 'Qual o tom?') returning id into v_q;
  assert pg_temp.ev('briefing_question', v_q::text) = 1, 'pergunta de briefing escreve';
  v_e := pg_temp.ev_one('briefing_question', v_q::text);
  assert v_e.cliente_id = v_cli and v_e.dedupe_key = 'briefing:' || v_q and v_e.payload = '{}'::jsonb, 'briefing forma';

  -- ===== relatorio pronto =====
  insert into analytics_reports (conta_id, client_id, report_month) values (v_ws, v_cli, '2026-10') returning id into v_r2;
  insert into analytics_reports (conta_id, client_id, report_month) values (v_ws, null, '2026-10') returning id into v_rep2;
  update analytics_reports set last_emailed_at = now() - interval '2 hours' where id = v_r2;
  select count(*) into v_n from hub_client_events where type = 'report_ready' and ref_id = v_r2::text;
  assert v_n = 1, 'update como service_role escreve report_ready';
  select * into v_e from hub_client_events where type = 'report_ready' and ref_id = v_r2::text;
  assert v_e.cliente_id = v_cli and v_e.payload = '{"month":"2026-10"}'::jsonb
    and v_e.dedupe_key = 'report:' || v_r2 || ':' || (select last_emailed_at from analytics_reports where id = v_r2), 'report forma: ' || v_e.dedupe_key;
  update analytics_reports set last_emailed_at = now() where id = v_r2;
  assert pg_temp.ev('report_ready', v_r2::text) = 2, 'segundo envio escreve de novo';
  -- como dono autenticado: nada
  perform set_config('request.jwt.claims', json_build_object('sub', v_usr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update analytics_reports set last_emailed_at = now() + interval '1 hour' where id = v_r2;
  get diagnostics v_n = row_count;
  reset role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  assert v_n = 1, 'update autenticado afetou a linha';
  assert pg_temp.ev('report_ready', v_r2::text) = 2, 'update de usuario nao escreve';
  -- sem cliente: nada
  update analytics_reports set last_emailed_at = now() where id = v_rep2;
  assert pg_temp.ev('report_ready', v_rep2::text) = 0, 'relatorio sem cliente nao escreve';

  -- ===== melhor esforco: o helper falha, a escrita do negocio segue =====
  alter table hub_client_events add constraint t_no_approval check (type <> 'post_approval') not valid;
  update workflow_posts set status = 'correcao_cliente' where id = v_p;
  update workflow_posts set status = 'enviado_cliente' where id = v_p;
  assert (select status from workflow_posts where id = v_p) = 'enviado_cliente', 'post segue atualizado com o helper falhando';
  assert pg_temp.ev('post_approval', v_p::text) = 2, 'e nenhum evento novo entrou';

  raise notice 'PASS 107_hub_push_events';
end $$;
rollback;
