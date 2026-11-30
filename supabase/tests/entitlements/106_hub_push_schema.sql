\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Push do app do cliente (migration 20261217000001, parte de esquema): tabelas só do service
-- role, dispositivos presos à sessão por FK, outbox por cliente, hub_login_cleanup() e o
-- helper _hub_client_event.

begin;
select et_grant_hosted_parity(array['hub_client_people', 'hub_client_settings', 'hub_login_codes', 'hub_sessions', 'hub_app_login_codes', 'hub_push_devices', 'hub_push_prefs', 'hub_client_events']);

create or replace function pg_temp.svc(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role service_role';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $f$;

create or replace function pg_temp.as_role(p_role text, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v;
  exception when insufficient_privilege then
    v := 'denied';
  end;
  execute 'reset role';
  return v;
end $f$;

create or replace function pg_temp.as_user(p_user uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

do $$
declare
  v_ws uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  ca bigint; cb bigint; cc bigint;
  h1 text := repeat('1', 64);
  h2 text := repeat('2', 64);
  h3 text := repeat('3', 64);
  h4 text := repeat('4', 64);
  h5 text := repeat('5', 64);
  h6 text := repeat('6', 64);
  v_pa uuid; v_pb uuid; v_pc uuid;
  t text;
begin
  insert into auth.users (id, email, email_confirmed_at) values
    (v_owner, 'owner@ag.com', now()), (v_staff, 'staff@ag.com', now());
  insert into workspace_members (user_id, workspace_id, role) values
    (v_owner, v_ws, 'owner'), (v_staff, v_ws, 'agent');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id in (v_owner, v_staff);

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'A', 'A', '#111', 'ativo') returning id into ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'B', 'B', '#222', 'ativo') returning id into cb;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'C', 'C', '#333', 'ativo') returning id into cc;
  perform set_config('request.jwt.claims', '', true);

  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (ca, v_ws, 'Ana', 'ana@x.com'), (cb, v_ws, 'Ana', 'ana@x.com'),
    (cc, v_ws, 'Bia', 'bia@x.com');
  select id into v_pa from hub_client_people where cliente_id = ca and email = 'ana@x.com';
  select id into v_pb from hub_client_people where cliente_id = cb and email = 'ana@x.com';
  select id into v_pc from hub_client_people where cliente_id = cc and email = 'bia@x.com';

  insert into hub_sessions (token_hash, email, expires_at) values
    (h1, 'ana@x.com', now() + interval '1 day'),
    (h2, 'bia@x.com', now() + interval '1 day'),
    (h3, 'staff@ag.com', now() + interval '1 day'),
    (h4, 'orphan@x.com', now() + interval '1 day');
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values
    (h5, 'staff@ag.com', now() - interval '1 hour', true),
    (h6, 'staff@ag.com', now() - interval '8 days', true);

  -- ===== ACL: só service role =====
  foreach t in array array['hub_push_devices', 'hub_push_prefs', 'hub_client_events'] loop
    assert pg_temp.as_role('anon', format('select count(*)::text from %I', t)) = 'denied', 'anon select ' || t;
    assert pg_temp.as_role('authenticated', format('select count(*)::text from %I', t)) = 'denied', 'authenticated select ' || t;
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'rls on ' || t;
  end loop;
  assert pg_temp.as_role('anon', $q$insert into hub_push_prefs (email, type, enabled) values ('a@x.com','message',true)$q$) = 'denied', 'anon insert prefs';
  assert pg_temp.as_role('authenticated', $q$insert into hub_push_prefs (email, type, enabled) values ('a@x.com','message',true)$q$) = 'denied', 'authenticated insert prefs';
  assert pg_temp.as_role('authenticated', format($q$insert into hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key) values (%L, %s, 'message', '1', 'k-auth')$q$, v_ws, ca)) = 'denied', 'authenticated insert events';
  assert pg_temp.as_role('anon', format($q$insert into hub_push_devices (session_hash, email, token, platform, environment) values (%L, 'ana@x.com', 'tok-anon', 'ios', 'sandbox')$q$, h1)) = 'denied', 'anon insert devices';
  assert pg_temp.as_role('authenticated', format($q$insert into hub_push_devices (session_hash, email, token, platform, environment) values (%L, 'ana@x.com', 'tok-auth', 'ios', 'sandbox')$q$, h1)) = 'denied', 'authenticated insert devices';

  perform pg_temp.svc(format($q$insert into hub_push_devices (session_hash, email, token, platform, environment) values (%L, 'ana@x.com', 'tok-ana', 'ios', 'sandbox') returning 'x'$q$, h1));
  perform pg_temp.svc(format($q$insert into hub_push_devices (session_hash, email, token, platform, environment) values (%L, 'bia@x.com', 'tok-bia', 'ios', 'production') returning 'x'$q$, h2));
  perform pg_temp.svc($q$insert into hub_push_prefs (email, type, enabled) values ('ana@x.com', '__all__', false) returning 'x'$q$);
  assert (select count(*) from hub_push_devices) = 2, 'service_role writes devices';

  -- checks
  begin
    insert into hub_push_devices (session_hash, email, token, platform, environment) values (h1, 'ana@x.com', 'tok-ana', 'ios', 'sandbox');
    raise exception 'token unique not enforced';
  exception when unique_violation then null; end;
  begin
    insert into hub_push_devices (session_hash, email, token, platform, environment) values (h1, 'ana@x.com', 'x', 'web', 'sandbox');
    raise exception 'platform check not enforced';
  exception when check_violation then null; end;
  begin
    insert into hub_push_devices (session_hash, email, token, platform, environment) values (h1, 'ana@x.com', repeat('t', 513), 'ios', 'sandbox');
    raise exception 'token length check not enforced';
  exception when check_violation then null; end;
  begin
    insert into hub_push_prefs (email, type, enabled) values ('ana@x.com', 'nope', true);
    raise exception 'pref type check not enforced';
  exception when check_violation then null; end;
  begin
    insert into hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key) values (v_ws, ca, 'nope', '1', 'k-bad');
    raise exception 'event type check not enforced';
  exception when check_violation then null; end;
  foreach t in array array['post_approval','post_published','linha_sent','message','material_request','briefing_question','agenda_event','agenda_reminder','report_ready'] loop
    insert into hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key) values (v_ws, ca, t, '1', 'type-' || t);
  end loop;
  delete from hub_client_events;

  -- ===== helper e dedupe =====
  perform pg_temp.svc(format($q$select public._hub_client_event(%L, %s, 'message', '7', 'dk-1', '{"a":1}'::jsonb)::text$q$, v_ws, ca));
  perform pg_temp.svc(format($q$select public._hub_client_event(%L, %s, 'message', '7', 'dk-1', '{"a":2}'::jsonb)::text$q$, v_ws, ca));
  assert (select count(*) from hub_client_events where dedupe_key = 'dk-1') = 1, 'dedupe: second call is a no-op';
  assert (select payload->>'a' from hub_client_events where dedupe_key = 'dk-1') = '1', 'dedupe: first payload kept';
  assert (select pushed_at is null from hub_client_events where dedupe_key = 'dk-1'), 'event starts unpushed';
  assert not has_function_privilege('authenticated', 'public._hub_client_event(uuid,bigint,text,text,text,jsonb)', 'execute')
     and not has_function_privilege('anon', 'public._hub_client_event(uuid,bigint,text,text,text,jsonb)', 'execute')
     and has_function_privilege('service_role', 'public._hub_client_event(uuid,bigint,text,text,text,jsonb)', 'execute'), 'acl: helper';

  -- ===== sessao apagada leva o dispositivo =====
  delete from hub_sessions where token_hash = h2;
  assert not exists (select 1 from hub_push_devices where token = 'tok-bia'), 'session delete cascades to device';
  assert exists (select 1 from hub_push_devices where token = 'tok-ana'), 'other device kept';

  -- ===== hub_people_remove =====
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pa));
  assert exists (select 1 from hub_sessions where token_hash = h1), 'remove from one of two clients keeps session';
  assert exists (select 1 from hub_push_devices where token = 'tok-ana'), 'remove from one of two clients keeps device';
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pb));
  assert not exists (select 1 from hub_sessions where token_hash = h1), 'remove from last client ends session';
  assert not exists (select 1 from hub_push_devices where token = 'tok-ana'), 'remove from last client deletes device';

  -- ===== cliente apagado leva os eventos =====
  perform pg_temp.svc(format($q$select public._hub_client_event(%L, %s, 'message', '9', 'dk-cb', '{}'::jsonb)::text$q$, v_ws, cb));
  assert exists (select 1 from hub_client_events where cliente_id = cb), 'event for cb exists';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  delete from clientes where id = cb;
  perform set_config('request.jwt.claims', '', true);
  assert not exists (select 1 from hub_client_events where cliente_id = cb), 'cliente delete cascades to events';

  -- ===== hub_login_cleanup =====
  delete from hub_client_events;
  insert into hub_client_events (conta_id, cliente_id, type, ref_id, dedupe_key, created_at) values
    (v_ws, ca, 'message', '1', 'old', now() - interval '8 days'),
    (v_ws, ca, 'message', '2', 'recent', now() - interval '6 days');
  insert into hub_push_prefs (email, type, enabled) values ('bia@x.com', 'message', false), ('gone@x.com', 'message', false);
  perform pg_temp.svc('select public.hub_login_cleanup()::text');
  assert not exists (select 1 from hub_client_events where dedupe_key = 'old'), 'cleanup deletes 8-day-old event';
  assert exists (select 1 from hub_client_events where dedupe_key = 'recent'), 'cleanup keeps 6-day-old event';
  assert not exists (select 1 from hub_push_prefs where email = 'gone@x.com'), 'cleanup deletes pref of e-mail on no list';
  assert not exists (select 1 from hub_push_prefs where email = 'ana@x.com'), 'cleanup deletes ana pref (removed everywhere)';
  assert exists (select 1 from hub_push_prefs where email = 'bia@x.com'), 'cleanup keeps pref of listed e-mail';
  -- regras de equipe preservadas
  assert exists (select 1 from hub_sessions where token_hash = h5), 'cleanup keeps staff_only expired under 7 days';
  assert not exists (select 1 from hub_sessions where token_hash = h6), 'cleanup deletes staff_only expired over 7 days';
  assert not exists (select 1 from hub_sessions where token_hash = h4), 'cleanup deletes orphan ordinary session';
  assert exists (select 1 from hub_sessions where token_hash = h3), 'cleanup spares staff e-mail session (orphan rule)';
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values (repeat('7', 64), 'nobody@x.com', now() + interval '1 hour', true);
  perform pg_temp.svc('select public.hub_login_cleanup()::text');
  assert exists (select 1 from hub_sessions where token_hash = repeat('7', 64)), 'orphan rule spares staff_only';
  assert not has_function_privilege('authenticated', 'public.hub_login_cleanup()', 'execute'), 'acl: cleanup closed';
end $$;

rollback;
select 'ok 106_hub_push_schema' as result;
