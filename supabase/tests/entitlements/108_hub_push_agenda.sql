\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Push do app do cliente (migration 20261217000001), Agenda: (1) agenda_cliente_enfileirar
-- grava um evento agenda_event por chamada do ramo do cliente (convite, alteracao, cancelamento,
-- remarcacao_aceita), nunca no ramo do convidado, e a fila de e-mail segue igual; (2)
-- hub_push_enqueue_agenda_reminders insere os lembretes de 24 horas (dia inteiro: inicio + 9 h),
-- uma vez por (ocorrencia, inicio), sem tocar em agenda_respostas_cliente.lembrado_inicio;
-- (3) uma falha do outbox nunca derruba a escrita da Agenda.
-- now() é fixo na transação: a chave do agenda_event usa clock_timestamp().

begin;
update plans set feature_agenda = true;
select et_grant_hosted_parity(array['agenda_eventos','agenda_ocorrencias','agenda_participantes','agenda_respostas',
  'agenda_respostas_cliente','agenda_remarcacoes','agenda_emails_cliente',
  'agenda_convidados','agenda_respostas_convidado','agenda_convidados_bloqueio',
  'hub_push_devices','hub_push_prefs','hub_client_events']);
revoke all on public.agenda_eventos, public.agenda_ocorrencias, public.agenda_participantes, public.agenda_respostas from anon, authenticated;
grant select on public.agenda_eventos, public.agenda_ocorrencias, public.agenda_participantes, public.agenda_respostas to authenticated;
grant all on public.agenda_eventos, public.agenda_ocorrencias, public.agenda_participantes, public.agenda_respostas to service_role;

-- 'YYYY-MM-DD"T"HH:MI:SS' for current_date + p_dias at p_hora
create or replace function pg_temp.dia(p_dias int, p_hora text default '14:00:00') returns text language sql as $f$
  select to_char(current_date + p_dias, 'YYYY-MM-DD') || 'T' || p_hora;
$f$;
-- the instant of that wall clock in Sao Paulo
create or replace function pg_temp.ts(p_dias int, p_hora text default '14:00:00') returns timestamptz language sql as $f$
  select pg_temp.dia(p_dias, p_hora)::timestamp at time zone 'America/Sao_Paulo';
$f$;
-- base create payload merged with overrides
create or replace function pg_temp.p(p jsonb default '{}') returns jsonb language sql as $f$
  select jsonb_build_object(
    'titulo', 'Gravação', 'descricao', null, 'local', null, 'link_reuniao', null,
    'tipo', 'gravacao', 'cor', null, 'cliente_id', null, 'privado', false, 'dia_inteiro', false,
    'tz', 'America/Sao_Paulo', 'inicio_local', pg_temp.dia(5), 'fim_local', pg_temp.dia(5, '15:00:00'),
    'lembretes', jsonb_build_array(), 'regra', null) || p;
$f$;
-- daily series of p_n occurrences starting at current_date + p_dias, 14:00-15:00
create or replace function pg_temp.diaria(p_dias int, p_n int, p jsonb default '{}') returns jsonb language sql as $f$
  select pg_temp.p(jsonb_build_object(
    'inicio_local', pg_temp.dia(p_dias), 'fim_local', pg_temp.dia(p_dias, '15:00:00'),
    'regra', jsonb_build_object('freq','daily','intervalo',1,'dias_semana',null,'mensal_modo',null,
                                'mensal_ordinal',null,'ate',null,'contagem',p_n)) || p);
$f$;
create or replace function pg_temp.sem_claims() returns void language sql as $f$
  select set_config('request.jwt.claims', '', true);
$f$;
-- create an event as p_user; returns its first occurrence id
create or replace function pg_temp.criar(p_user uuid, p jsonb, parts uuid[] default '{}') returns bigint language plpgsql as $f$
declare v bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select c.ocorrencia_id into v from public.agenda_evento_criar(p, parts) c;
  execute 'reset role';
  perform pg_temp.sem_claims();
  return v;
end $f$;
-- the p_n-th (1-based) occurrence of the series that holds p_oc
create or replace function pg_temp.nth(p_oc bigint, p_n int) returns bigint language sql as $f$
  select o.id from agenda_ocorrencias o
   where o.evento_id = (select evento_id from agenda_ocorrencias where id = p_oc)
   order by o.data_original offset p_n - 1 limit 1;
$f$;
create or replace function pg_temp.ev(p_oc bigint) returns bigint language sql as $f$
  select evento_id from agenda_ocorrencias where id = p_oc;
$f$;
create or replace function pg_temp.ini(p_oc bigint) returns timestamptz language sql as $f$
  select inicio from agenda_ocorrencias where id = p_oc;
$f$;
-- runs p_sql as p_user (authenticated); 'SQLSTATE:message' of the error, or NULL on success
create or replace function pg_temp.erro(p_user uuid, p_sql text) returns text language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  perform pg_temp.sem_claims();
  return null;
exception when others then
  perform pg_temp.sem_claims();
  return sqlstate || ':' || sqlerrm;
end $f$;
-- runs p_sql (one jsonb value) as service_role; an error comes back as {"erro": "SQLSTATE:message"}
create or replace function pg_temp.svc(p_sql text) returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  execute p_sql into v;
  execute 'reset role';
  perform pg_temp.sem_claims();
  return v;
exception when others then
  perform pg_temp.sem_claims();
  return jsonb_build_object('erro', sqlstate || ':' || sqlerrm);
end $f$;
create or replace function pg_temp.remarcar(c uuid, cl bigint, oc bigint, d date, h time, m text) returns jsonb language sql as $f$
  select pg_temp.svc(format('select public.agenda_hub_remarcar(%L::uuid, %s, %s, %L::date, %L::time, %L)', c, cl, oc, d, h, m));
$f$;
-- the queue items of (cliente, evento), oldest first
create or replace function pg_temp.fila(p_cliente bigint, p_evento bigint) returns setof agenda_emails_cliente language sql as $f$
  select * from agenda_emails_cliente where cliente_id = p_cliente and evento_id = p_evento order by id;
$f$;
-- agenda_event rows of a series, oldest first
create or replace function pg_temp.eventos(p_evento bigint) returns setof hub_client_events language sql as $f$
  select * from hub_client_events where type = 'agenda_event' and ref_id = p_evento::text order by id;
$f$;
create or replace function pg_temp.ultimo(p_evento bigint) returns hub_client_events language sql as $f$
  select * from hub_client_events where type = 'agenda_event' and ref_id = p_evento::text order by id desc limit 1;
$f$;
-- agenda_reminder rows of an occurrence
create or replace function pg_temp.lembretes(p_oc bigint) returns int language sql as $f$
  select count(*)::int from hub_client_events where type = 'agenda_reminder' and ref_id = p_oc::text;
$f$;
-- moves one occurrence to inicio p_t (one hour long), straight in the table
create or replace function pg_temp.mover(p_oc bigint, p_t timestamptz) returns void language sql as $f$
  update agenda_ocorrencias set inicio = p_t, fim = p_t + interval '1 hour' where id = p_oc;
$f$;
-- runs the reminder RPC as service_role; its return value (or the error jsonb, which fails the cast)
create or replace function pg_temp.rodar(p_now timestamptz) returns int language plpgsql as $f$
declare v jsonb;
begin
  v := pg_temp.svc(format('select to_jsonb(public.hub_push_enqueue_agenda_reminders(%L::timestamptz))', p_now));
  if jsonb_typeof(v) <> 'number' then raise exception 'reminder RPC: %', v; end if;
  return v::text::int;
end $f$;
-- fixture: ws (max) with owner O and clientes A, B
create or replace function pg_temp.fx() returns jsonb language plpgsql as $f$
declare
  v_ws uuid := et_make_workspace('max');
  v_o uuid := gen_random_uuid();
  v_ca bigint; v_cb bigint;
begin
  perform pg_temp.sem_claims();
  perform set_config('app.agenda_hoje', current_date::text, true);
  insert into auth.users (id) values (v_o);
  insert into workspace_members (user_id, workspace_id, role) values (v_o, v_ws, 'owner');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_o;
  insert into clientes (user_id, conta_id, nome, sigla, cor, email) values (v_o, v_ws, 'Clínica A', 'CA', '#000', 'a@example.com') returning id into v_ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, email) values (v_o, v_ws, 'Clínica B', 'CB', '#000', 'b@example.com') returning id into v_cb;
  return jsonb_build_object('ws', v_ws, 'o', v_o, 'ca', v_ca, 'cb', v_cb);
end $f$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ============ block 1: agenda_event from agenda_cliente_enfileirar ============
do $$
declare
  f jsonb := pg_temp.fx();
  v_ws uuid := (f->>'ws')::uuid;
  v_o uuid := (f->>'o')::uuid;
  v_ca bigint := (f->>'ca')::bigint;
  v_s1 bigint; v_s2 bigint; v_s3 bigint; v_ev bigint; v_g bigint; v_gev bigint; v_m bigint; v_mev bigint; v_r bigint;
  e hub_client_events; q agenda_emails_cliente;
  v jsonb; v_err text; v_n int; v_occs jsonb;
begin
  -- sharing a series with the client: one convite, earliest occurrence
  v_s1 := pg_temp.criar(v_o, pg_temp.diaria(5, 3, jsonb_build_object('titulo', 'Convite', 'cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_s2 := pg_temp.nth(v_s1, 2); v_s3 := pg_temp.nth(v_s1, 3);
  v_ev := pg_temp.ev(v_s1);
  select count(*) into v_n from pg_temp.eventos(v_ev);
  assert v_n = 1, format('criar wrote %s agenda_event rows', v_n);
  e := pg_temp.ultimo(v_ev);
  assert e.conta_id = v_ws and e.cliente_id = v_ca and e.dedupe_key like 'agenda:' || v_ev || ':%' and e.pushed_at is null,
    format('convite row: %s', to_jsonb(e));
  assert (select array_agg(k order by k) from jsonb_object_keys(e.payload) k) = array['inicio','ocorrencia_id','tipo','titulo'],
    format('payload keys: %s', e.payload);
  assert e.payload->>'tipo' = 'convite' and (e.payload->>'ocorrencia_id')::bigint = v_s1
     and e.payload->>'titulo' = 'Convite' and (e.payload->>'inicio')::timestamptz = pg_temp.ts(5),
    format('convite payload: %s', e.payload);

  -- the e-mail queue as before (99_agenda_hub merge assertion): two edits inside the 60-second
  -- window still merge into one item, and each one writes its own agenda_event
  v_err := pg_temp.erro(v_o, format('select public.agenda_evento_editar(%s, %L, %L::jsonb)', v_s1, 'todas', '{"titulo":"Convite novo"}'));
  assert v_err is null, format('editar todas: %s', v_err);
  select count(*) into v_n from pg_temp.fila(v_ca, v_ev);
  assert v_n = 1, format('merge created %s items', v_n);
  select * into q from pg_temp.fila(v_ca, v_ev);
  assert q.versao = 2 and q.tipo = 'convite' and q.ocorrencias->0->>'titulo' = 'Convite novo'
     and (q.ocorrencias->0->>'sequencia')::int = 2 and jsonb_array_length(q.ocorrencias) = 3, format('merged item: %s', to_jsonb(q));
  e := pg_temp.ultimo(v_ev);
  assert e.payload->>'tipo' = 'alteracao' and e.payload->>'titulo' = 'Convite novo' and (e.payload->>'ocorrencia_id')::bigint = v_s1,
    format('alteracao payload: %s', e.payload);
  v_err := pg_temp.erro(v_o, format('select public.agenda_evento_editar(%s, %L, %L::jsonb)', v_s1, 'todas', '{"titulo":"Convite 3"}'));
  assert v_err is null, format('editar todas (2): %s', v_err);
  select count(*) into v_n from pg_temp.fila(v_ca, v_ev);
  assert v_n = 1, format('second merge created %s items', v_n);
  select count(*) into v_n from pg_temp.eventos(v_ev);
  assert v_n = 3, format('two merged edits: %s agenda_event rows (expected 3)', v_n);
  -- a change the client does not see touches neither the queue nor the outbox
  v_err := pg_temp.erro(v_o, format('select public.agenda_evento_editar(%s, %L, %L::jsonb)', v_s1, 'todas', '{"cor":"rosa"}'));
  assert v_err is null, format('editar cor: %s', v_err);
  select count(*) into v_n from pg_temp.eventos(v_ev);
  assert v_n = 3, format('colour change wrote an agenda_event (%s rows)', v_n);

  -- cancelling one occurrence
  v_err := pg_temp.erro(v_o, format('select public.agenda_evento_excluir(%s, %L)', v_s2, 'esta'));
  assert v_err is null, format('excluir esta: %s', v_err);
  e := pg_temp.ultimo(v_ev);
  assert e.payload->>'tipo' = 'cancelamento' and (e.payload->>'ocorrencia_id')::bigint = v_s2,
    format('cancelamento payload: %s', e.payload);
  select count(*) into v_n from pg_temp.eventos(v_ev);
  assert v_n = 4, format('after the cancel: %s agenda_event rows (expected 4)', v_n);

  -- accepted reschedule (the GUC rewrite alteracao -> remarcacao_aceita), exactly one row
  v := pg_temp.remarcar(v_ws, v_ca, v_s3, current_date + 10, '10:00', null);
  v_r := (v->'remarcacao'->>'id')::bigint;
  assert v_r is not null, format('remarcar: %s', v);
  v_err := pg_temp.erro(v_o, format('select public.agenda_remarcacao_resolver(%s, true)', v_r));
  assert v_err is null, format('aceitar: %s', v_err);
  select count(*) into v_n from pg_temp.eventos(v_ev);
  assert v_n = 5, format('after the accepted reschedule: %s agenda_event rows (expected 5)', v_n);
  e := pg_temp.ultimo(v_ev);
  assert e.payload->>'tipo' = 'remarcacao_aceita' and (e.payload->>'ocorrencia_id')::bigint = v_s3
     and (e.payload->>'inicio')::timestamptz = pg_temp.ts(10, '10:00:00'),
    format('remarcacao_aceita payload: %s', e.payload);

  -- guest-only event: the guest e-mail is queued, no agenda_event
  v_g := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('titulo', 'Só convidado',
    'convidados', jsonb_build_array(jsonb_build_object('email', 'ana@ext.com', 'nome', 'Ana')))));
  v_gev := pg_temp.ev(v_g);
  assert exists (select 1 from agenda_emails_cliente where evento_id = v_gev and convidado_id is not null),
    'guest e-mail was not queued (the guest branch did not run)';
  select count(*) into v_n from pg_temp.eventos(v_gev);
  assert v_n = 0, format('guest-only enqueue wrote %s agenda_event rows', v_n);

  -- client + guest on one event: only the client branch writes
  v_m := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('titulo', 'Misto', 'cliente_id', v_ca, 'compartilhado_cliente', true,
    'convidados', jsonb_build_array(jsonb_build_object('email', 'bia@ext.com', 'nome', 'Bia')))));
  v_mev := pg_temp.ev(v_m);
  assert exists (select 1 from agenda_emails_cliente where evento_id = v_mev and convidado_id is not null), 'mixed: guest e-mail missing';
  select count(*) into v_n from pg_temp.eventos(v_mev);
  assert v_n = 1, format('client + guest: %s agenda_event rows (expected 1)', v_n);

  -- not shared: nothing (the write RPC does not enqueue for the client)
  v_g := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('titulo', 'Interno', 'cliente_id', v_ca)));
  select count(*) into v_n from pg_temp.eventos(pg_temp.ev(v_g));
  assert v_n = 0, format('internal event wrote %s agenda_event rows', v_n);

  -- the occurrence in the payload: the earliest ACTIVE one, unless the type is cancelamento.
  -- Direct call as service_role; the earliest entry is cancelled and second in the array.
  v_occs := jsonb_build_array(
    jsonb_build_object('ocorrencia_id', 990001, 'titulo', 'Ativa', 'estado', 'ativa',
                       'inicio', pg_temp.ts(7), 'fim', pg_temp.ts(7, '15:00:00')),
    jsonb_build_object('ocorrencia_id', 990002, 'titulo', 'Cancelada', 'estado', 'cancelada',
                       'inicio', pg_temp.ts(6), 'fim', pg_temp.ts(6, '15:00:00')));
  v := pg_temp.svc(format('select to_jsonb(''ok''::text) from (select public.agenda_cliente_enfileirar(%L::uuid, %s, %s, %L, %L::jsonb)) s',
    v_ws, v_ca, v_mev, 'alteracao', v_occs));
  assert v = '"ok"'::jsonb, format('enfileirar alteracao: %s', v);
  e := pg_temp.ultimo(v_mev);
  assert e.payload->>'tipo' = 'alteracao' and (e.payload->>'ocorrencia_id')::bigint = 990001 and e.payload->>'titulo' = 'Ativa',
    format('alteracao picks the earliest active occurrence: %s', e.payload);
  v := pg_temp.svc(format('select to_jsonb(''ok''::text) from (select public.agenda_cliente_enfileirar(%L::uuid, %s, %s, %L, %L::jsonb)) s',
    v_ws, v_ca, v_mev, 'cancelamento', v_occs));
  assert v = '"ok"'::jsonb, format('enfileirar cancelamento: %s', v);
  e := pg_temp.ultimo(v_mev);
  assert e.payload->>'tipo' = 'cancelamento' and (e.payload->>'ocorrencia_id')::bigint = 990002,
    format('cancelamento picks the earliest occurrence: %s', e.payload);
  -- no active entry at all: falls back to the earliest one
  v := pg_temp.svc(format('select to_jsonb(''ok''::text) from (select public.agenda_cliente_enfileirar(%L::uuid, %s, %s, %L, %L::jsonb)) s',
    v_ws, v_ca, v_mev, 'alteracao', jsonb_build_array(v_occs->1)));
  assert v = '"ok"'::jsonb, format('enfileirar alteracao (no active): %s', v);
  e := pg_temp.ultimo(v_mev);
  assert (e.payload->>'ocorrencia_id')::bigint = 990002, format('fallback to any entry: %s', e.payload);

  raise notice 'PASS 108_hub_push_agenda (agenda_event)';
end $$;

-- ============ block 2: hub_push_enqueue_agenda_reminders ============
do $$
declare
  f jsonb := pg_temp.fx();
  v_ws uuid := (f->>'ws')::uuid;
  v_o uuid := (f->>'o')::uuid;
  v_ca bigint := (f->>'ca')::bigint;
  -- far from any other fixture in the database, so the global count is ours alone
  v_now timestamptz := '2031-03-10 12:00:00+00';
  v_ok bigint; v_cedo bigint; v_tarde bigint; v_limite23 bigint; v_limite24 bigint; v_canc bigint; v_priv bigint;
  v_nshare bigint; v_semcli bigint; v_resp bigint; v_dia_ok bigint; v_dia_nao bigint;
  e hub_client_events; v_n int; v_err text; v_lembrado timestamptz := '2031-01-01 00:00:00+00';
begin
  v_ok := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('titulo', 'Reunião', 'cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_cedo := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_tarde := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_limite23 := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_limite24 := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_canc := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_priv := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'privado', true)));
  v_nshare := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca)));
  v_semcli := pg_temp.criar(v_o, pg_temp.p('{}'));
  v_resp := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true)));
  v_dia_ok := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('titulo', 'Dia todo', 'cliente_id', v_ca, 'compartilhado_cliente', true,
    'dia_inteiro', true, 'inicio_local', pg_temp.dia(7, '00:00:00'), 'fim_local', pg_temp.dia(8, '00:00:00'))));
  v_dia_nao := pg_temp.criar(v_o, pg_temp.p(jsonb_build_object('cliente_id', v_ca, 'compartilhado_cliente', true,
    'dia_inteiro', true, 'inicio_local', pg_temp.dia(7, '00:00:00'), 'fim_local', pg_temp.dia(8, '00:00:00'))));

  perform pg_temp.mover(v_ok, v_now + interval '23 hours 30 minutes');
  perform pg_temp.mover(v_cedo, v_now + interval '22 hours 59 minutes');
  perform pg_temp.mover(v_tarde, v_now + interval '24 hours 1 minute');
  perform pg_temp.mover(v_limite23, v_now + interval '23 hours');
  perform pg_temp.mover(v_limite24, v_now + interval '24 hours');
  perform pg_temp.mover(v_canc, v_now + interval '23 hours 30 minutes');
  update agenda_ocorrencias set cancelada = true where id = v_canc;
  perform pg_temp.mover(v_priv, v_now + interval '23 hours 30 minutes');
  -- private and shared at once cannot exist (CHECK agenda_eventos_compartilhado_ck): the private
  -- fixture is private with a cliente, and the RPC's "not privado" filter is defence in depth
  assert (select privado and not compartilhado_cliente from agenda_eventos where id = pg_temp.ev(v_priv)), 'private fixture';
  perform pg_temp.mover(v_nshare, v_now + interval '23 hours 30 minutes');
  perform pg_temp.mover(v_semcli, v_now + interval '23 hours 30 minutes');
  perform pg_temp.mover(v_resp, v_now + interval '23 hours 30 minutes');
  insert into agenda_respostas_cliente (ocorrencia_id, conta_id, cliente_id, resposta, respondido_em, inicio_respondido, lembrado_inicio)
  values (v_resp, v_ws, v_ca, 'sim', now(), v_now + interval '23 hours 30 minutes', v_lembrado);
  -- occurrence title override wins over the series title
  update agenda_ocorrencias set titulo = 'Reunião (sala 2)' where id = v_ok;
  perform pg_temp.mover(v_dia_ok, v_now + interval '14 hours 30 minutes');
  perform pg_temp.mover(v_dia_nao, v_now + interval '23 hours 30 minutes');

  v_n := pg_temp.rodar(v_now);
  assert v_n = 4, format('first run inserted %s rows (expected 4: ok, limite24, respondida, dia inteiro)', v_n);
  assert pg_temp.lembretes(v_ok) = 1, 'in-window occurrence not inserted';
  assert pg_temp.lembretes(v_limite24) = 1, 'exactly +24h not inserted';
  assert pg_temp.lembretes(v_resp) = 1, 'answered occurrence not inserted';
  assert pg_temp.lembretes(v_dia_ok) = 1, 'all-day occurrence at +14h30 (+9h = +23h30) not inserted';
  assert pg_temp.lembretes(v_cedo) = 0, '+22h59 inserted';
  assert pg_temp.lembretes(v_tarde) = 0, '+24h01 inserted';
  assert pg_temp.lembretes(v_limite23) = 0, 'exactly +23h inserted';
  assert pg_temp.lembretes(v_canc) = 0, 'cancelled occurrence inserted';
  assert pg_temp.lembretes(v_priv) = 0, 'private event inserted';
  assert pg_temp.lembretes(v_nshare) = 0, 'not-shared event inserted';
  assert pg_temp.lembretes(v_semcli) = 0, 'client-less event inserted';
  assert pg_temp.lembretes(v_dia_nao) = 0, 'all-day occurrence at +23h30 (+9h = +32h30) inserted';

  select * into e from hub_client_events where type = 'agenda_reminder' and ref_id = v_ok::text;
  assert e.conta_id = v_ws and e.cliente_id = v_ca and e.pushed_at is null
     and e.dedupe_key = 'agenda_reminder:' || v_ok || ':' || extract(epoch from v_now + interval '23 hours 30 minutes')::bigint,
    format('reminder row: %s', to_jsonb(e));
  -- the key does not depend on the session TimeZone: a run under another zone inserts nothing
  set local timezone = 'America/Sao_Paulo';
  v_n := pg_temp.rodar(v_now);
  set local timezone = 'UTC';
  assert v_n = 0, format('run under another TimeZone inserted %s rows', v_n);
  assert (select array_agg(k order by k) from jsonb_object_keys(e.payload) k) = array['dia_inteiro','inicio','ocorrencia_id','titulo','tz'],
    format('reminder payload keys: %s', e.payload);
  assert (e.payload->>'ocorrencia_id')::bigint = v_ok and e.payload->>'titulo' = 'Reunião (sala 2)'
     and (e.payload->>'inicio')::timestamptz = v_now + interval '23 hours 30 minutes'
     and e.payload->>'tz' = 'America/Sao_Paulo' and e.payload->'dia_inteiro' = 'false'::jsonb,
    format('reminder payload: %s', e.payload);
  select * into e from hub_client_events where type = 'agenda_reminder' and ref_id = v_dia_ok::text;
  assert e.payload->>'titulo' = 'Dia todo' and e.payload->'dia_inteiro' = 'true'::jsonb
     and (e.payload->>'inicio')::timestamptz = v_now + interval '14 hours 30 minutes',
    format('all-day reminder payload: %s', e.payload);

  -- repeat: nothing new
  v_n := pg_temp.rodar(v_now);
  assert v_n = 0, format('second run inserted %s rows', v_n);
  v_n := pg_temp.rodar(v_now + interval '30 seconds');
  assert v_n = 0, format('later run inserted %s rows', v_n);

  -- moved to another in-window instant: a new reminder
  perform pg_temp.mover(v_ok, v_now + interval '23 hours 45 minutes');
  v_n := pg_temp.rodar(v_now);
  assert v_n = 1, format('moved occurrence: %s rows (expected 1)', v_n);
  assert pg_temp.lembretes(v_ok) = 2, format('moved occurrence has %s reminders', pg_temp.lembretes(v_ok));

  -- the e-mail digest marker is untouched
  assert (select lembrado_inicio from agenda_respostas_cliente where ocorrencia_id = v_resp) = v_lembrado,
    'lembrado_inicio changed';

  -- grants: only service_role
  v_err := pg_temp.erro(v_o, format('select public.hub_push_enqueue_agenda_reminders(%L::timestamptz)', v_now));
  assert v_err like '42501:%', format('authenticated ran the reminder RPC: %s', coalesce(v_err, 'succeeded'));
  assert not has_function_privilege('anon', 'public.hub_push_enqueue_agenda_reminders(timestamptz)', 'EXECUTE'), 'anon can execute';
  assert has_function_privilege('service_role', 'public.hub_push_enqueue_agenda_reminders(timestamptz)', 'EXECUTE'), 'service_role cannot execute';
  assert (select prosecdef and proconfig @> array['search_path=public, pg_temp']
            from pg_proc where oid = 'public.hub_push_enqueue_agenda_reminders(timestamptz)'::regprocedure),
    'reminder RPC is not SECURITY DEFINER with search_path public, pg_temp';
  -- agenda_cliente_enfileirar keeps its grants
  assert not has_function_privilege('authenticated', 'public.agenda_cliente_enfileirar(uuid, bigint, bigint, text, jsonb, jsonb, bigint)', 'EXECUTE'),
    'authenticated can execute agenda_cliente_enfileirar';
  assert has_function_privilege('service_role', 'public.agenda_cliente_enfileirar(uuid, bigint, bigint, text, jsonb, jsonb, bigint)', 'EXECUTE'),
    'service_role lost agenda_cliente_enfileirar';

  raise notice 'PASS 108_hub_push_agenda (reminders)';
end $$;

-- ============ block 3: a failing outbox insert never fails the agenda write ============
do $$
declare
  f jsonb := pg_temp.fx();
  v_o uuid := (f->>'o')::uuid;
  v_ca bigint := (f->>'ca')::bigint;
  v_err text; v_n int;
begin
  alter table hub_client_events add constraint hub_push_agenda_test_boom check (type <> 'agenda_event') not valid;
  v_err := pg_temp.erro(v_o, format('select public.agenda_evento_criar(%L::jsonb, %L::uuid[])',
    pg_temp.p(jsonb_build_object('titulo', 'Falha no outbox', 'cliente_id', v_ca, 'compartilhado_cliente', true)), '{}'));
  assert v_err is null, format('agenda write failed with the outbox broken: %s', v_err);
  select count(*) into v_n from agenda_eventos e where e.titulo = 'Falha no outbox' and e.cliente_id = v_ca;
  assert v_n = 1, format('event rows after a broken outbox: %s', v_n);
  assert exists (select 1 from agenda_emails_cliente q join agenda_eventos e on e.id = q.evento_id
                  where e.titulo = 'Falha no outbox' and q.cliente_id = v_ca), 'e-mail item missing after a broken outbox';
  alter table hub_client_events drop constraint hub_push_agenda_test_boom;
  raise notice 'PASS 108_hub_push_agenda (best effort)';
end $$;

rollback;
