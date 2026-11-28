\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Equipe no Hub (migration 20261215000001): identidade de equipe por e-mail confirmado,
-- escopo por cliente (can_access_cliente), hub_access_context com staff/staff_denied.

begin;
select et_grant_hosted_parity(array['hub_client_people', 'hub_client_settings', 'hub_login_codes', 'hub_sessions', 'hub_app_login_codes']);

create or replace function pg_temp.svc(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role service_role';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $f$;

-- Roda p_sql como anon ou authenticated e devolve 'denied' se faltar permissão.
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

do $$
declare
  v_ws  uuid := et_make_workspace('max');
  v_wsb uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  v_todos uuid := gen_random_uuid();
  v_restr uuid := gen_random_uuid();
  v_unconf uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_del uuid := gen_random_uuid();
  v_ban uuid := gen_random_uuid();
  v_nomem uuid := gen_random_uuid();
  ca bigint; cb bigint; cx bigint;
  h1 text := repeat('1', 64);
  h2 text := repeat('2', 64);
  h3 text := repeat('3', 64);
  h4 text := repeat('4', 64);
  r jsonb;
  fn text;
begin
  insert into auth.users (id, email, email_confirmed_at) values
    (v_owner, 'owner@ag.com', now()), (v_todos, 'todos@ag.com', now()),
    (v_restr, 'restr@ag.com', now()), (v_other, 'other@bg.com', now());
  insert into auth.users (id, email) values (v_unconf, 'unconfirmed@ag.com');
  insert into auth.users (id, email, email_confirmed_at, deleted_at) values (v_del, 'deleted@ag.com', now(), now());
  insert into auth.users (id, email, email_confirmed_at, banned_until) values (v_ban, 'banned@ag.com', now(), now() + interval '1 day');
  insert into auth.users (id, email, email_confirmed_at) values (v_nomem, 'nomember@ag.com', now());
  -- signup creates a workspace and a membership for every user: this one must have none
  delete from workspace_members where user_id = v_nomem;
  insert into workspace_members (user_id, workspace_id, role) values
    (v_owner, v_ws, 'owner'), (v_todos, v_ws, 'agent'), (v_restr, v_ws, 'agent'),
    (v_unconf, v_ws, 'agent'), (v_other, v_wsb, 'owner'), (v_del, v_ws, 'agent'), (v_ban, v_ws, 'agent');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id in (v_owner, v_todos, v_restr, v_unconf);
  update profiles set conta_id = v_wsb, active_workspace_id = v_wsb where id = v_other;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'A', 'A', '#111', 'ativo') returning id into ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'B', 'B', '#222', 'ativo') returning id into cb;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_other, v_wsb, 'X', 'X', '#333', 'ativo') returning id into cx;
  update workspace_members set client_scope = 'atribuidos' where workspace_id = v_ws and user_id = v_restr;
  insert into workspace_member_clientes (workspace_id, user_id, cliente_id) values (v_ws, v_restr, ca);
  perform set_config('request.jwt.claims', '', true);

  -- names: membros.nome for todos, profiles.nome for owner, nothing for restr
  -- a membros row of ANOTHER workspace for the same user, created first so it has the lower id
  insert into membros (user_id, conta_id, nome, crm_user_id) values (v_other, v_wsb, 'Outro Nome', v_todos);
  insert into membros (user_id, conta_id, nome, crm_user_id) values (v_owner, v_ws, 'Todos Membro', v_todos);
  update profiles set nome = 'Dono Perfil' where id = v_owner;
  update profiles set nome = null where id = v_restr;

  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (ca, v_ws, 'Dono Pessoa', 'owner@ag.com'),
    (cx, v_wsb, 'Dona', 'dona@x.com');
  insert into hub_sessions (token_hash, email, expires_at) values
    (h1, 'owner@ag.com', now() + interval '1 day'),
    (h2, 'restr@ag.com', now() + interval '1 day'),
    (h3, 'dona@x.com', now() + interval '1 day'),
    (h4, 'todos@ag.com', now() - interval '1 minute');

  -- _hub_staff_user
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is not null', 'owner@ag.com')) = 'true', 'staff_user owner';
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is not null', '  OWNER@AG.com ')) = 'true', 'staff_user normalised';
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is null', 'unconfirmed@ag.com')) = 'true', 'staff_user unconfirmed';
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is null', 'nobody@x.com')) = 'true', 'staff_user nobody';
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is null', 'deleted@ag.com')) = 'true', 'staff_user deleted_at set';
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is null', 'banned@ag.com')) = 'true', 'staff_user banned in the future';
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is null', 'nomember@ag.com')) = 'true', 'staff_user confirmed without membership';
  update auth.users set banned_until = now() - interval '1 minute' where id = v_ban;
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is not null', 'banned@ag.com')) = 'true', 'staff_user ban expired';
  update auth.users set banned_until = now() + interval '1 day' where id = v_ban;
  assert pg_temp.svc(format('select public._hub_staff_user(%L) is null', null::text)) = 'true', 'staff_user null';

  -- _hub_staff_is_member
  assert pg_temp.svc(format('select public._hub_staff_is_member(%L, %L)', 'owner@ag.com', v_ws)) = 'true', 'is_member own ws';
  assert pg_temp.svc(format('select public._hub_staff_is_member(%L, %L)', 'owner@ag.com', v_wsb)) = 'false', 'is_member other ws';
  assert pg_temp.svc(format('select public._hub_staff_is_member(%L, %L)', 'unconfirmed@ag.com', v_ws)) = 'false', 'is_member unconfirmed';

  -- _hub_staff_can_view
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) ->> %L', 'owner@ag.com', ca, 'user_id')) = v_owner::text, 'can_view owner A';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is not null', 'owner@ag.com', cb)) = 'true', 'can_view owner B';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is not null', 'todos@ag.com', cb)) = 'true', 'can_view todos B';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is not null', 'restr@ag.com', ca)) = 'true', 'can_view restr assigned';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is null', 'restr@ag.com', cb)) = 'true', 'can_view restr unassigned';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is null', 'owner@ag.com', cx)) = 'true', 'can_view other workspace';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is null', 'unconfirmed@ag.com', ca)) = 'true', 'can_view unconfirmed';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) is null', 'owner@ag.com', -1)) = 'true', 'can_view unknown client';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) ->> %L', 'todos@ag.com', ca, 'nome')) = 'Todos Membro', 'nome membros';
  -- the name comes from the client's workspace, not from the other workspace's membros row
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) ->> %L', 'todos@ag.com', ca, 'nome')) = 'Todos Membro', 'nome membros of the client workspace';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) ->> %L', 'owner@ag.com', ca, 'nome')) = 'Dono Perfil', 'nome profiles';
  assert pg_temp.svc(format('select public._hub_staff_can_view(%L, %s) ->> %L', 'restr@ag.com', ca, 'nome')) = 'Equipe', 'nome fallback';

  -- hub_access_context, staff_only = false
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h1))::jsonb;
  assert r -> 'person' ->> 'nome' = 'Dono Pessoa' and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'ctx person on A: ' || r;
  assert (r ->> 'require_login') = 'false', 'ctx require_login A';
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, h1))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' ->> 'user_id' = v_owner::text and (r ->> 'staff_denied') = 'false', 'ctx staff on B: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, h2))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'ctx restr on B denied: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h2))::jsonb;
  assert r -> 'staff' ->> 'user_id' = v_restr::text and (r ->> 'staff_denied') = 'false', 'ctx restr on A: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h3))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'ctx non-member person elsewhere: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cx, h3))::jsonb;
  assert r -> 'person' ->> 'nome' = 'Dona' and (r ->> 'staff_denied') = 'false', 'ctx person on own client: ' || r;
  -- owner of another workspace's session on a client that is not theirs: member of no workspace there
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cx, h1))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'ctx member of other workspace: ' || r;

  -- no session / expired
  r := pg_temp.svc(format('select public.hub_access_context(%s, null)', ca))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'ctx no session: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h4))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'ctx expired: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, repeat('9', 64)))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'ctx unknown session: ' || r;

  -- require_login unchanged
  insert into hub_client_settings (cliente_id, conta_id, require_login) values (ca, v_ws, true);
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h1))::jsonb;
  assert (r ->> 'require_login') = 'true', 'ctx require_login true';

  -- staff_only = true
  update hub_sessions set staff_only = true where token_hash = h1;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h1))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' ->> 'user_id' = v_owner::text and (r ->> 'staff_denied') = 'false', 'staff_only on A: ' || r;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cx, h1))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'staff_only other workspace: ' || r;
  update hub_sessions set staff_only = true where token_hash = h2;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, h2))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'staff_only restr unassigned: ' || r;
  update hub_sessions set staff_only = true where token_hash = h3;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cx, h3))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'staff_only non-staff person: ' || r;
  -- an expired staff_only session is never an anonymous link holder: it is refused (login_required)
  update hub_sessions set staff_only = true where token_hash = h4;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h4))::jsonb;
  assert r -> 'person' = 'null'::jsonb and r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'staff_only expired: ' || r::text;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cx, h4))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'staff_only expired, any client: ' || r::text;
  -- an expired normal session still reads as no session, and an unknown hash too
  update hub_sessions set staff_only = false where token_hash = h4;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, h4))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'expired normal: ' || r::text;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, repeat('9', 64)))::jsonb;
  assert (r ->> 'staff_denied') = 'false', 'unknown hash after staff_only: ' || r::text;

  -- membership removed between two calls
  update hub_sessions set staff_only = false where token_hash = h1;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, h1))::jsonb;
  assert r -> 'staff' ->> 'user_id' = v_owner::text, 'before removal: ' || r;
  insert into hub_sessions (token_hash, email, expires_at) values (repeat('5', 64), 'todos@ag.com', now() + interval '1 day');
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, repeat('5', 64)))::jsonb;
  assert r -> 'staff' ->> 'user_id' = v_todos::text, 'todos before removal: ' || r;
  delete from workspace_members where user_id = v_todos and workspace_id = v_ws;
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, repeat('5', 64)))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'false', 'after removal: ' || r;
  update hub_sessions set staff_only = true where token_hash = repeat('5', 64);
  r := pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, repeat('5', 64)))::jsonb;
  assert r -> 'staff' = 'null'::jsonb and (r ->> 'staff_denied') = 'true', 'after removal staff_only: ' || r;

  -- ACL
  foreach fn in array array[
    'public._hub_staff_user(text)', 'public._hub_staff_is_member(text,uuid)',
    'public._hub_staff_can_view(text,bigint)', 'public.hub_access_context(bigint,text)'] loop
    assert not has_function_privilege('anon', fn, 'execute'), 'anon can execute ' || fn;
    assert not has_function_privilege('authenticated', fn, 'execute'), 'authenticated can execute ' || fn;
    assert has_function_privilege('service_role', fn, 'execute'), 'service_role cannot execute ' || fn;
  end loop;
  assert pg_temp.as_role('authenticated', format('select public._hub_staff_user(%L)::text', 'owner@ag.com')) = 'denied', 'authenticated ran helper';
  assert pg_temp.as_role('anon', format('select public._hub_staff_can_view(%L, %s)::text', 'owner@ag.com', ca)) = 'denied', 'anon ran helper';
end $$;

rollback;

-- ---------------------------------------------------------------------------
-- Parte 2: login, lista de Hubs, claim, limpeza e sessão de equipe do CRM.
-- ---------------------------------------------------------------------------
begin;
select et_grant_hosted_parity(array['hub_client_people', 'hub_client_settings', 'hub_login_codes', 'hub_sessions', 'hub_app_login_codes']);

create or replace function pg_temp.svc(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role service_role';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $f$;

-- Roda p_sql como o usuário autenticado p_user.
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

-- Como as_user, mas devolve 'SQLSTATE:mensagem' do erro, ou null quando não falhou.
create or replace function pg_temp.err_user(p_user uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    execute p_sql;
  exception when others then
    v := sqlstate || ':' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

-- Login completo de um e-mail: emite, verifica e devolve o resultado do verify.
create or replace function pg_temp.login(p_email text, p_hash text) returns jsonb language plpgsql as $f$
begin
  perform pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', p_email, '424242'));
  return pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', p_email, '424242', p_hash))::jsonb;
end $f$;

create or replace function pg_temp.entry(p_hubs jsonb, p_cliente bigint) returns jsonb language sql as $f$
  select e from jsonb_array_elements(p_hubs -> 'hubs') e where (e ->> 'cliente_id')::bigint = p_cliente;
$f$;

do $$
declare
  v_w1 uuid := et_make_workspace('max');
  v_w2 uuid := et_make_workspace('max');
  v_w3 uuid := et_make_workspace('max');
  u_own uuid := gen_random_uuid();   -- owner of w1 (creates clients)
  u_staff uuid := gen_random_uuid(); -- staff of w1, todos, on no list
  u_rest uuid := gen_random_uuid();  -- staff of w1, atribuidos (A only)
  u_both uuid := gen_random_uuid();  -- staff of w1 and listed on A
  u_multi uuid := gen_random_uuid(); -- staff of w1, address on G (w1, empty list) and on F (w3)
  u_nc uuid := gen_random_uuid();    -- staff of w1, address on H (w3)
  u_en uuid := gen_random_uuid();    -- staff of w2 (en) only
  u_mix uuid := gen_random_uuid();   -- staff of w2 (en), listed on B (w1, pt)
  u_nomem uuid := gen_random_uuid(); -- confirmed, no membership
  u_unc uuid := gen_random_uuid();   -- unconfirmed member
  u_ban uuid := gen_random_uuid();   -- banned member of w1
  u_cap uuid := gen_random_uuid();   -- staff of w1, used only by the session cap test
  ca bigint; cb bigint; cc bigint; cd bigint; cg bigint; ce bigint; cf bigint; ch bigint; ci bigint;
  v_audit bigint;
  r jsonb; e jsonb; v_lu timestamptz; v_ex timestamptz; v_msg text;
  hs text; hr text; hb text; hm text; hn text; he text; hx text;
begin
  insert into auth.users (id, email, email_confirmed_at) values
    (u_own, 'own@s2.test', now()), (u_staff, 'staff@s2.test', now()), (u_rest, 'rest@s2.test', now()),
    (u_both, 'both@s2.test', now()), (u_multi, 'multi@s2.test', now()), (u_nc, 'nc@s2.test', now()),
    (u_en, 'en@s2.test', now()), (u_mix, 'mix@s2.test', now()), (u_nomem, 'nomem@s2.test', now());
  insert into auth.users (id, email) values (u_unc, 'unc@s2.test');
  insert into auth.users (id, email, email_confirmed_at, banned_until) values (u_ban, 'ban@s2.test', now(), now() + interval '1 day');
  insert into auth.users (id, email, email_confirmed_at) values (u_cap, 'cap@s2.test', now());
  -- signup creates a workspace and a membership for every user: start from none
  delete from workspace_members where user_id in (u_own, u_staff, u_rest, u_both, u_multi, u_nc, u_en, u_mix, u_nomem, u_unc, u_ban, u_cap);
  insert into workspace_members (user_id, workspace_id, role) values
    (u_own, v_w1, 'owner'), (u_staff, v_w1, 'agent'), (u_rest, v_w1, 'agent'), (u_both, v_w1, 'agent'),
    (u_multi, v_w1, 'agent'), (u_nc, v_w1, 'agent'), (u_unc, v_w1, 'agent'), (u_ban, v_w1, 'agent'), (u_cap, v_w1, 'agent'),
    (u_en, v_w2, 'owner'), (u_mix, v_w2, 'agent');
  update profiles set conta_id = v_w1, active_workspace_id = v_w1 where id in (u_own, u_staff, u_both, u_multi, u_nc, u_unc);
  update profiles set conta_id = v_w2, active_workspace_id = v_w2 where id in (u_en, u_mix);
  update workspaces set name = 'Ag 1', slug = 's2-ag1', language = 'pt' where id = v_w1;
  update workspaces set name = 'Ag 2', slug = 's2-ag2', language = 'en' where id = v_w2;
  update workspaces set name = 'Ag 3', slug = 's2-ag3', language = 'pt' where id = v_w3;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (u_own, v_w1, 'A', 'A', '#111', 'ativo') returning id into ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (u_own, v_w1, 'B', 'B', '#111', 'ativo') returning id into cb;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (u_own, v_w1, 'C', 'C', '#111', 'ativo') returning id into cc;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (u_own, v_w1, 'D', 'D', '#111', 'pausado') returning id into cd;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email) values (u_own, v_w1, 'G', 'G', '#111', 'ativo', 'multi@s2.test') returning id into cg;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (u_en, v_w2, 'E', 'E', '#111', 'ativo') returning id into ce;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email) values (u_own, v_w3, 'F', 'F', '#111', 'ativo', 'multi@s2.test') returning id into cf;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email) values (u_own, v_w3, 'H', 'H', '#111', 'ativo', 'nc@s2.test') returning id into ch;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (u_own, v_w3, 'I', 'I', '#111', 'ativo') returning id into ci;
  update workspace_members set client_scope = 'atribuidos' where workspace_id = v_w1 and user_id = u_rest;
  insert into workspace_member_clientes (workspace_id, user_id, cliente_id) values (v_w1, u_rest, ca);
  perform set_config('request.jwt.claims', '', true);

  -- valid links for A, B, E, F, G, H; none for C (D is inactive)
  insert into client_hub_tokens (cliente_id, conta_id, token, is_active, expires_at)
    select x.id, x.w, gen_random_uuid(), true, now() + interval '30 days'
      from (values (ca, v_w1), (cb, v_w1), (cg, v_w1), (ce, v_w2), (cf, v_w3), (ch, v_w3), (ci, v_w3)) x(id, w);
  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (ca, v_w1, 'Both', 'both@s2.test'),
    (cb, v_w1, 'Mix', 'mix@s2.test'),
    (cc, v_w1, 'Someone', 'someone@x.test'),
    (cd, v_w1, 'Someone', 'someone@x.test');

  -- ===== login: a staff-only email =====
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'staff@s2.test')) = 'true', 'eligible: staff';
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', '  STAFF@s2.test ')) = 'true', 'eligible: staff normalised';
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'nomem@s2.test')) = 'false', 'eligible: confirmed without membership';
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'unc@s2.test')) = 'false', 'eligible: unconfirmed';
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'nobody@x.test')) = 'false', 'eligible: unknown';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'nomem@s2.test', '111111')) = 'false', 'issue: non-member';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'staff@s2.test', '111111')) = 'true', 'issue: staff';

  hs := repeat('a', 64);
  r := pg_temp.login('staff@s2.test', hs);
  assert (r ->> 'ok') = 'true', 'verify: staff ok: ' || r;
  assert (select staff_only from hub_sessions where token_hash = hs) = false, 'verify: session must not be staff_only';
  assert (select expires_at > now() + interval '89 days' from hub_sessions where token_hash = hs), 'verify: 90-day session';
  -- a wrong code still fails, a non-member never gets a session
  r := pg_temp.login('nomem@s2.test', repeat('b', 64));
  assert (r ->> 'ok') = 'false' and not exists (select 1 from hub_sessions where token_hash = repeat('b', 64)), 'verify: non-member';

  -- ===== hub_app_hubs: staff entries =====
  r := pg_temp.svc(format('select public.hub_app_hubs(%L)', hs))::jsonb;
  assert (r ->> 'staff') = 'true' and r ->> 'person_email' = 'staff@s2.test', 'hubs staff: header: ' || r;
  assert jsonb_array_length(r -> 'hubs') = 4, 'hubs staff: A, B, C, G expected: ' || r;
  assert not exists (select 1 from jsonb_array_elements(r -> 'hubs') x where x ->> 'role' <> 'staff'), 'hubs staff: only staff roles';
  assert pg_temp.entry(r, cd) is null and pg_temp.entry(r, ce) is null and pg_temp.entry(r, cf) is null, 'hubs staff: inactive / other workspace';
  e := pg_temp.entry(r, ca);
  assert e ->> 'state' = 'open' and e ? 'token' and e ->> 'workspace_slug' = 's2-ag1' and e ->> 'client_name' = 'A', 'hubs staff: A: ' || e;
  e := pg_temp.entry(r, cc);
  assert e ->> 'state' = 'unavailable' and not (e ? 'token') and e ->> 'role' = 'staff', 'hubs staff: C without link: ' || e;
  assert (r -> 'hubs' -> 0 ->> 'client_name') = 'A' and (r -> 'hubs' -> 3 ->> 'client_name') = 'G', 'hubs staff: order';
  assert position('someone@x.test' in r::text) = 0, 'hubs staff: leaked an email';

  -- atribuidos: only the assigned client
  insert into hub_sessions (token_hash, email, expires_at) values (repeat('c', 64), 'rest@s2.test', now() + interval '1 day');
  r := pg_temp.svc(format('select public.hub_app_hubs(%L)', repeat('c', 64)))::jsonb;
  assert jsonb_array_length(r -> 'hubs') = 1 and (r -> 'hubs' -> 0 ->> 'cliente_id')::bigint = ca, 'hubs restricted: only A: ' || r;

  -- listed on A and staff of its workspace: A once, as client; the others as staff
  hb := repeat('d', 64);
  r := pg_temp.login('both@s2.test', hb);
  assert (r ->> 'ok') = 'true', 'verify: both ok';
  r := pg_temp.svc(format('select public.hub_app_hubs(%L)', hb))::jsonb;
  assert (r ->> 'staff') = 'true' and jsonb_array_length(r -> 'hubs') = 4, 'hubs both: 4 entries: ' || r;
  assert (select count(*) from jsonb_array_elements(r -> 'hubs') x where (x ->> 'cliente_id')::bigint = ca) = 1, 'hubs both: A once';
  assert pg_temp.entry(r, ca) ->> 'role' = 'client', 'hubs both: A is client';
  assert pg_temp.entry(r, cb) ->> 'role' = 'staff' and pg_temp.entry(r, cc) ->> 'role' = 'staff' and pg_temp.entry(r, cg) ->> 'role' = 'staff', 'hubs both: others staff';
  assert (r -> 'hubs' -> 0 ->> 'role') = 'client', 'hubs both: client entries first';

  -- staff_only session of the same email: staff entries only, A included as staff
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values (repeat('e', 64), 'both@s2.test', now() + interval '1 day', true);
  r := pg_temp.svc(format('select public.hub_app_hubs(%L)', repeat('e', 64)))::jsonb;
  assert jsonb_array_length(r -> 'hubs') = 4 and not exists (select 1 from jsonb_array_elements(r -> 'hubs') x where x ->> 'role' <> 'staff'), 'hubs staff_only session: staff only: ' || r;
  assert pg_temp.entry(r, ca) ->> 'role' = 'staff', 'hubs staff_only session: A listed but staff: ' || r::text;
  -- switch off on an email + code session: where the email is a listed person the session IS that
  -- person (hub_access_context), so A is never emitted as a staff entry: it is omitted
  r := pg_temp.svc(format('select public.hub_app_hubs(%L, true)', hb))::jsonb;
  assert jsonb_array_length(r -> 'hubs') = 3 and not exists (select 1 from jsonb_array_elements(r -> 'hubs') x where x ->> 'role' <> 'staff'), 'hubs param true: staff only: ' || r::text;
  assert pg_temp.entry(r, ca) is null, 'hubs param true: listed client A omitted: ' || r::text;
  r := pg_temp.svc(format('select public.hub_app_hubs(%L, true)', repeat('e', 64)))::jsonb;
  assert pg_temp.entry(r, ca) ->> 'role' = 'staff' and jsonb_array_length(r -> 'hubs') = 4, 'hubs param true on staff_only: A as staff: ' || r::text;
  r := pg_temp.svc(format('select public.hub_app_hubs(%L, false)', hb))::jsonb;
  assert pg_temp.entry(r, ca) ->> 'role' = 'client', 'hubs param false: normal';

  -- NULL cases for staff entries only
  insert into hub_sessions (token_hash, email, expires_at) values (repeat('f', 64), 'someone@x.test', now() + interval '1 day');
  assert pg_temp.svc(format('select public.hub_app_hubs(%L, true) is null', repeat('f', 64))) = 'true', 'hubs: client-only email with true is null';
  assert pg_temp.svc(format('select public.hub_app_hubs(%L) is not null', repeat('f', 64))) = 'true', 'hubs: client-only email normal not null';
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values (repeat('1', 64), 'someone@x.test', now() + interval '1 day', true);
  assert pg_temp.svc(format('select public.hub_app_hubs(%L) is null', repeat('1', 64))) = 'true', 'hubs: staff_only session of a non-staff email is null';
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values (repeat('2', 64), 'staff@s2.test', now() - interval '1 minute', true);
  assert pg_temp.svc(format('select public.hub_app_hubs(%L) is null', repeat('2', 64))) = 'true', 'hubs: expired is null';
  assert pg_temp.svc(format('select public.hub_app_hubs(%L, true) is null', repeat('9', 64))) = 'true', 'hubs: unknown is null';
  -- an unconfirmed member is not staff: null with staff entries only
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values (repeat('3', 64), 'unc@s2.test', now() + interval '1 day', false);
  assert pg_temp.svc(format('select public.hub_app_hubs(%L, true) is null', repeat('3', 64))) = 'true', 'hubs: unconfirmed with true is null';

  -- ===== claim: the claim runs only when client entries are produced =====
  insert into hub_sessions (token_hash, email, expires_at) values (repeat('4', 64), 'nc@s2.test', now() + interval '1 day');
  r := pg_temp.svc(format('select public.hub_app_hubs(%L, true)', repeat('4', 64)))::jsonb;
  assert (r ->> 'staff') = 'true' and not exists (select 1 from hub_client_people where email = 'nc@s2.test'), 'claim: staff-only call must not claim';
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values (repeat('5', 64), 'nc@s2.test', now() + interval '1 day', true);
  perform pg_temp.svc(format('select public.hub_app_hubs(%L)', repeat('5', 64)));
  assert not exists (select 1 from hub_client_people where email = 'nc@s2.test'), 'claim: staff_only session must not claim';
  perform pg_temp.svc(format('select public.hub_app_hubs(%L)', repeat('4', 64)));
  assert exists (select 1 from hub_client_people where email = 'nc@s2.test' and cliente_id = ch), 'claim: normal call claims the other workspace client';

  -- a member's address on a client of their own workspace with an empty list is never claimed
  assert not exists (select 1 from public._hub_app_claimable('multi@s2.test') k where k.cliente_id = cg), 'claimable: G (own workspace) skipped';
  assert exists (select 1 from public._hub_app_claimable('multi@s2.test') k where k.cliente_id = cf), 'claimable: F (other workspace) kept';
  hm := repeat('6', 64);
  r := pg_temp.login('multi@s2.test', hm);
  assert (r ->> 'ok') = 'true', 'verify: multi ok: ' || r;
  assert not exists (select 1 from hub_client_people where cliente_id = cg), 'claim: no people row on G after verify';
  assert exists (select 1 from hub_client_people where cliente_id = cf and email = 'multi@s2.test' and auto_added), 'claim: F claimed at verify';
  r := pg_temp.svc(format('select public.hub_app_hubs(%L)', hm))::jsonb;
  assert not exists (select 1 from hub_client_people where cliente_id = cg), 'claim: no people row on G after hubs';
  assert pg_temp.entry(r, cf) ->> 'role' = 'client' and pg_temp.entry(r, cg) ->> 'role' = 'staff', 'claim: F client, G staff: ' || r;
  -- a member's address on an own-workspace client with an empty list is not claimable either
  update clientes set email = 'rest@s2.test' where id = cg;
  assert not exists (select 1 from public._hub_app_claimable('rest@s2.test')), 'claimable: member address on own workspace client';
  -- an unconfirmed or banned member is not staff, but is still a member: never claimed in their
  -- own workspace (the claim would make them a client person with writes), still claimable elsewhere
  update clientes set email = 'unc@s2.test' where id in (cg, ci);
  assert not exists (select 1 from public._hub_app_claimable('unc@s2.test') k where k.cliente_id = cg), 'claimable: unconfirmed member on own workspace client';
  assert exists (select 1 from public._hub_app_claimable('unc@s2.test') k where k.cliente_id = ci), 'claimable: unconfirmed member elsewhere kept';
  perform pg_temp.svc(format('select public.hub_app_claim_client_email(%L)::text', 'unc@s2.test'));
  assert not exists (select 1 from hub_client_people where cliente_id = cg), 'claim: unconfirmed member added on own workspace client';
  assert exists (select 1 from hub_client_people where cliente_id = ci and email = 'unc@s2.test' and auto_added), 'claim: unconfirmed member not claimed elsewhere';
  delete from hub_client_people where cliente_id = ci;
  update clientes set email = 'ban@s2.test' where id in (cg, ci);
  assert not exists (select 1 from public._hub_app_claimable('ban@s2.test') k where k.cliente_id = cg), 'claimable: banned member on own workspace client';
  assert exists (select 1 from public._hub_app_claimable('ban@s2.test') k where k.cliente_id = ci), 'claimable: banned member elsewhere kept';
  perform pg_temp.svc(format('select public.hub_app_claim_client_email(%L)::text', 'ban@s2.test'));
  assert not exists (select 1 from hub_client_people where cliente_id = cg), 'claim: banned member added on own workspace client';
  assert exists (select 1 from hub_client_people where cliente_id = ci and email = 'ban@s2.test' and auto_added), 'claim: banned member not claimed elsewhere';
  delete from hub_client_people where cliente_id = ci;
  update clientes set email = null where id = ci;
  update clientes set email = 'multi@s2.test' where id = cg;

  -- ===== states: paused and unavailable on staff entries =====
  update workspaces set plan_id = null, plan_source = 'system', reverse_trial_outcome = 'downgraded',
         reverse_trial_ended_at = now() - interval '8 days' where id = v_w2;
  assert public.hub_workspace_paused(v_w2), 'setup: w2 paused';
  he := repeat('7', 64);
  insert into hub_sessions (token_hash, email, expires_at) values (he, 'en@s2.test', now() + interval '1 day');
  r := pg_temp.svc(format('select public.hub_app_hubs(%L)', he))::jsonb;
  e := pg_temp.entry(r, ce);
  assert e ->> 'state' = 'paused' and e ? 'token' and e ->> 'role' = 'staff', 'state: paused staff entry: ' || e;
  update workspaces set hub_enabled = false where id = v_w2;
  e := pg_temp.entry(pg_temp.svc(format('select public.hub_app_hubs(%L)', he))::jsonb, ce);
  assert e ->> 'state' = 'unavailable' and not (e ? 'token'), 'state: hub off: ' || e;
  update workspaces set hub_enabled = true where id = v_w2;
  update client_hub_tokens set expires_at = now() - interval '1 day' where cliente_id = ce;
  update workspaces set reverse_trial_outcome = null, reverse_trial_ended_at = null where id = v_w2;
  e := pg_temp.entry(pg_temp.svc(format('select public.hub_app_hubs(%L)', he))::jsonb, ce);
  assert e ->> 'state' = 'unavailable' and not (e ? 'token'), 'state: expired link: ' || e;

  -- ===== hub_app_email_lang =====
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'en@s2.test')) = 'en', 'lang: staff of an en workspace only';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'mix@s2.test')) = 'pt', 'lang: staff of en + listed on pt';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'staff@s2.test')) = 'pt', 'lang: staff of a pt workspace';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'nobody@x.test')) = 'pt', 'lang: unknown';

  -- ===== hub_login_cleanup =====
  insert into hub_sessions (token_hash, email, expires_at) values
    (repeat('8', 64), 'ghost@x.test', now() + interval '1 day'),
    (repeat('9', 64), 'nomem@s2.test', now() + interval '1 day');
  -- expired staff_only rows stay 7 days past expires_at (so the tab reads login_required, never
  -- anonymous); expired normal rows still go at once
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values
    (repeat('0', 64), 'staff@s2.test', now() - interval '1 day', true),
    (repeat('ab', 32), 'staff@s2.test', now() - interval '8 days', true);
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values
    (repeat('ac', 32), 'staff@s2.test', now() - interval '1 minute', false);
  insert into hub_app_login_codes (email, code_hash, salt, expires_at) values ('old@x.test', 'x', 'y', now() - interval '3 days');
  insert into hub_login_codes (cliente_id, email, code_hash, salt, expires_at) values (ca, 'old@x.test', 'x', 'y', now() - interval '3 days');
  perform pg_temp.svc('select public.hub_login_cleanup()');
  assert exists (select 1 from hub_sessions where token_hash = hs), 'cleanup: staff session with no people rows kept';
  assert exists (select 1 from hub_sessions where token_hash = repeat('c', 64)), 'cleanup: restricted staff session kept';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('8', 64)), 'cleanup: neither listed nor staff removed';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('9', 64)), 'cleanup: confirmed non-member removed';
  assert exists (select 1 from hub_sessions where token_hash = repeat('0', 64)), 'cleanup: staff_only expired 1 day ago kept';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('ab', 32)), 'cleanup: staff_only expired 8 days ago removed';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('ac', 32)), 'cleanup: expired normal session removed';
  -- the kept expired staff_only row still lists nothing and still refuses
  assert pg_temp.svc(format('select public.hub_app_hubs(%L) is null', repeat('0', 64))) = 'true', 'cleanup: kept expired staff_only hubs null';
  assert pg_temp.svc(format('select public.hub_app_hubs(%L, true) is null', repeat('0', 64))) = 'true', 'cleanup: kept expired staff_only hubs(true) null';
  assert (pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, repeat('0', 64)))::jsonb ->> 'staff_denied') = 'true', 'cleanup: kept expired staff_only denied';
  assert not exists (select 1 from hub_app_login_codes where email = 'old@x.test'), 'cleanup: old app code removed';
  assert not exists (select 1 from hub_login_codes where email = 'old@x.test'), 'cleanup: old link code removed';

  -- a staff_only row is never deleted early: not by the orphan rule (owner is no longer staff),
  -- not by hub_people_remove. Deleted, the CRM tab would become an anonymous, writable visit.
  declare v_p1 uuid; v_p2 uuid;
  begin
    insert into hub_sessions (token_hash, email, expires_at, staff_only) values
      (repeat('ad', 32), 'ghost@x.test', now() + interval '1 hour', true);
    perform pg_temp.svc('select public.hub_login_cleanup()');
    assert exists (select 1 from hub_sessions where token_hash = repeat('ad', 32)), 'cleanup: live staff_only of a non-staff email kept';
    assert (pg_temp.svc(format('select public.hub_access_context(%s, %L)', ca, repeat('ad', 32)))::jsonb ->> 'staff_denied') = 'true', 'cleanup: that session is denied, not anonymous';

    insert into hub_client_people (cliente_id, conta_id, nome, email) values (cc, v_w1, 'Staff', 'staff@s2.test') returning id into v_p1;
    insert into hub_client_people (cliente_id, conta_id, nome, email) values (cc, v_w1, 'Gone', 'gone@x.test') returning id into v_p2;
    insert into hub_sessions (token_hash, email, expires_at, staff_only) values
      (repeat('ae', 32), 'staff@s2.test', now() + interval '1 hour', true),
      (repeat('af', 32), 'gone@x.test', now() + interval '1 hour', true),
      (repeat('b0', 32), 'gone@x.test', now() + interval '1 day', false);
    perform pg_temp.as_user(u_own, format('select public.hub_people_remove(%L)', v_p1));
    assert exists (select 1 from hub_sessions where token_hash = repeat('ae', 32)), 'remove: member staff_only session kept';
    assert exists (select 1 from hub_sessions where token_hash = hs), 'remove: member email+code session kept (still staff)';
    assert (pg_temp.svc(format('select public.hub_access_context(%s, %L)', cc, hs))::jsonb -> 'staff') <> 'null'::jsonb, 'remove: that session is staff on the client now';
    perform pg_temp.as_user(u_own, format('select public.hub_people_remove(%L)', v_p2));
    assert not exists (select 1 from hub_sessions where token_hash = repeat('b0', 32)), 'remove: client session of a removed person deleted';
    assert exists (select 1 from hub_sessions where token_hash = repeat('af', 32)), 'remove: staff_only row kept even for a non-staff email';
    assert (pg_temp.svc(format('select public.hub_access_context(%s, %L)', cc, repeat('af', 32)))::jsonb ->> 'staff_denied') = 'true', 'remove: and it is denied';
    delete from hub_sessions where token_hash in (repeat('ad', 32), repeat('ae', 32), repeat('af', 32));
  end;

  -- ===== hub_session_touch =====
  insert into hub_sessions (token_hash, email, expires_at, last_used_at, staff_only)
    values (repeat('a', 63) || '1', 'staff@s2.test', now() + interval '5 hours', now() - interval '3 days', true);
  perform pg_temp.svc(format('select public.hub_session_touch(%L)', repeat('a', 63) || '1'));
  select last_used_at, expires_at into v_lu, v_ex from hub_sessions where token_hash = repeat('a', 63) || '1';
  assert v_lu < now() - interval '2 days' and v_ex < now() + interval '6 hours', 'touch: staff_only session untouched';
  update hub_sessions set last_used_at = now() - interval '3 days', expires_at = now() + interval '5 hours' where token_hash = hs;
  perform pg_temp.svc(format('select public.hub_session_touch(%L)', hs));
  assert (select expires_at > now() + interval '89 days' from hub_sessions where token_hash = hs), 'touch: normal session still renewed';

  -- ===== hub_staff_session_start =====
  hx := repeat('a', 62) || 'bc';
  perform pg_temp.as_user(u_staff, format('select public.hub_staff_session_start(%L)', hx));
  select last_used_at, expires_at into v_lu, v_ex from hub_sessions where token_hash = hx;
  assert (select staff_only and email = 'staff@s2.test' from hub_sessions where token_hash = hx), 'start: staff_only session of the caller email';
  assert v_ex > now() + interval '11 hours' and v_ex <= now() + interval '12 hours', 'start: 12 hours';
  assert exists (select 1 from audit_log where action = 'hub_staff.session_start' and actor_user_id = u_staff and conta_id = v_w1), 'start: audit row';
  assert not exists (select 1 from audit_log where action = 'hub_staff.session_start' and metadata::text like '%' || hx || '%'), 'start: the hash is not logged';
  -- the session works as a staff session
  assert (pg_temp.svc(format('select public.hub_access_context(%s, %L)', cb, hx))::jsonb -> 'staff' ->> 'user_id') = u_staff::text, 'start: session grants staff context';
  -- the owner of two workspaces uses the active one; with none active, the oldest membership
  insert into workspace_members (user_id, workspace_id, role) values (u_staff, v_w3, 'agent');
  update profiles set active_workspace_id = v_w3 where id = u_staff;
  perform pg_temp.as_user(u_staff, format('select public.hub_staff_session_start(%L)', repeat('a', 62) || 'bd'));
  assert exists (select 1 from audit_log where action = 'hub_staff.session_start' and actor_user_id = u_staff and conta_id = v_w3), 'start: active workspace in audit';
  -- failures
  assert pg_temp.err_user(u_unc, format('select public.hub_staff_session_start(%L)', repeat('a', 62) || 'be')) like '42501:%', 'start: unconfirmed raises';
  assert pg_temp.err_user(u_nomem, format('select public.hub_staff_session_start(%L)', repeat('a', 62) || 'be')) like '42501:%', 'start: non-member raises';
  assert pg_temp.err_user(u_staff, format('select public.hub_staff_session_start(%L)', 'short')) like '42501:%', 'start: malformed raises';
  assert pg_temp.err_user(u_staff, format('select public.hub_staff_session_start(%L)', upper(repeat('a', 62) || 'be'))) like '42501:%', 'start: upper-case raises';
  assert pg_temp.err_user(u_staff, 'select public.hub_staff_session_start(null)') like '42501:%', 'start: null raises';
  assert pg_temp.err_user(u_staff, format('select public.hub_staff_session_start(%L)', hx)) like '23505:%', 'start: existing hash is never overwritten';
  assert (select expires_at <= now() + interval '12 hours' from hub_sessions where token_hash = hx), 'start: existing session untouched';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('a', 62) || 'be'), 'start: no session after a refusal';

  -- cap: 20 live staff_only sessions per user (by email); expired ones do not count, and the
  -- caller's rows expired more than 7 days ago are purged at the start of each call
  insert into hub_sessions (token_hash, email, expires_at, staff_only)
    select encode(sha256(convert_to('cap-live-' || i, 'UTF8')), 'hex'), 'cap@s2.test', now() + interval '6 hours', true
      from generate_series(1, 19) i;
  insert into hub_sessions (token_hash, email, expires_at, staff_only)
    select encode(sha256(convert_to('cap-recent-' || i, 'UTF8')), 'hex'), 'cap@s2.test', now() - interval '1 hour', true
      from generate_series(1, 5) i;
  insert into hub_sessions (token_hash, email, expires_at, staff_only)
    select encode(sha256(convert_to('cap-old-' || i, 'UTF8')), 'hex'), 'cap@s2.test', now() - interval '8 days', true
      from generate_series(1, 3) i;
  -- another user's live sessions never count toward this one's cap
  insert into hub_sessions (token_hash, email, expires_at, staff_only)
    select encode(sha256(convert_to('cap-other-' || i, 'UTF8')), 'hex'), 'staff@s2.test', now() + interval '6 hours', true
      from generate_series(1, 25) i;
  assert pg_temp.err_user(u_cap, format('select public.hub_staff_session_start(%L)', repeat('c', 62) || '20')) is null, 'cap: 20th live session allowed';
  assert (select count(*) from hub_sessions where email = 'cap@s2.test' and staff_only and expires_at > now()) = 20, 'cap: 20 live sessions';
  assert (select count(*) from hub_sessions where email = 'cap@s2.test' and staff_only and expires_at < now() - interval '7 days') = 0, 'cap: rows expired over 7 days purged';
  assert (select count(*) from hub_sessions where email = 'cap@s2.test' and staff_only and expires_at <= now() and expires_at > now() - interval '7 days') = 5, 'cap: recently expired rows kept';
  select count(*) into v_audit from audit_log where action = 'hub_staff.session_start' and actor_user_id = u_cap;
  v_msg := pg_temp.err_user(u_cap, format('select public.hub_staff_session_start(%L)', repeat('c', 62) || '21'));
  assert v_msg like '42501:%', 'cap: 21st live session refused: ' || coalesce(v_msg, 'null');
  assert not exists (select 1 from hub_sessions where token_hash = repeat('c', 62) || '21'), 'cap: no session for the refused hash';
  assert (select count(*) from audit_log where action = 'hub_staff.session_start' and actor_user_id = u_cap) = v_audit, 'cap: refusal wrote an audit row';
  -- once one live session expires, a new one is allowed again
  update hub_sessions set expires_at = now() - interval '1 minute' where token_hash = encode(sha256(convert_to('cap-live-1', 'UTF8')), 'hex');
  assert pg_temp.err_user(u_cap, format('select public.hub_staff_session_start(%L)', repeat('c', 62) || '22')) is null, 'cap: allowed again after one expires';

  -- ===== ACL =====
  assert not has_function_privilege('anon', 'public.hub_staff_session_start(text)', 'execute'), 'acl: anon runs start';
  assert has_function_privilege('authenticated', 'public.hub_staff_session_start(text)', 'execute'), 'acl: authenticated cannot run start';
  assert (select count(*) from pg_proc where proname = 'hub_app_hubs' and pronamespace = 'public'::regnamespace) = 1, 'acl: one hub_app_hubs overload';
  assert not has_function_privilege('authenticated', 'public.hub_app_hubs(text,boolean)', 'execute')
     and not has_function_privilege('anon', 'public.hub_app_hubs(text,boolean)', 'execute')
     and has_function_privilege('service_role', 'public.hub_app_hubs(text,boolean)', 'execute'), 'acl: hub_app_hubs';
  assert not has_function_privilege('authenticated', 'public.hub_session_touch(text)', 'execute')
     and not has_function_privilege('authenticated', 'public.hub_login_cleanup()', 'execute')
     and not has_function_privilege('anon', 'public.hub_app_login_verify(text,text,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.hub_app_email_lang(text)', 'execute')
     and not has_function_privilege('authenticated', 'public._hub_app_claimable(text)', 'execute')
     and not has_function_privilege('authenticated', 'public._hub_app_email_eligible(text)', 'execute'), 'acl: recreated functions closed';
end $$;

rollback;
select 'ok 99_hub_staff_access' as result;
