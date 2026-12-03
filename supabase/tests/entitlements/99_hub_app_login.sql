\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Login do app do Hub por e-mail, sem link (migration 20261214000001, parte de códigos):
-- só e-mail listado de cliente ativo recebe código, código de uso único com teto de
-- 5 tentativas, teto diário de 20 por e-mail respondido como código errado, sessão por
-- e-mail, ACL fechado, limpeza de códigos vencidos.

begin;
select et_grant_hosted_parity(array['hub_client_people', 'hub_client_settings', 'hub_login_codes', 'hub_sessions', 'hub_app_login_codes']);

-- Roda p_sql como service_role, sem claims.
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

do $$
declare
  v_ws  uuid := et_make_workspace('max');
  v_wsb uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  c bigint; c_off bigint; c_hub bigint; c_feat bigint;
  v_res text; v_n bigint; v_att int; v_fn text; v_ts timestamptz;
  i int;
begin
  insert into auth.users (id, email) values (v_owner, 'owner@hal.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_ws, 'owner', null);
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_owner;

  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'C1', 'C1', '#000', 'ativo') returning id into c;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'C2', 'C2', '#000', 'ativo') returning id into c_off;
  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (c, v_ws, 'Ana', 'ana@x.com'),
    (c_off, v_ws, 'Ana (outro cliente)', 'ana@x.com'),
    (c_off, v_ws, 'Bia', 'bia@x.com');

  -- listed email gets a code; unlisted does not; no row for unlisted
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'ana@x.com', '111111')) = 'true',
    'issue: listed returned false';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'nobody@x.com', '111111')) = 'false',
    'issue: unlisted returned true';
  assert (select count(*) from hub_app_login_codes where email = 'nobody@x.com') = 0, 'issue: unlisted wrote a row';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'not-an-email', '111111')) = 'false',
    'issue: invalid email returned true';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', repeat('a', 250) || '@x.com', '111111')) = 'false',
    'issue: over-long email returned true';

  -- normalisation
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', '  ANA@X.com ', '222222')) = 'true',
    'normalisation: padded upper-case email not accepted';
  -- a new code retires the old one
  assert (select count(*) from hub_app_login_codes where email = 'ana@x.com' and used_at is null) = 1,
    'retire: expected exactly one live code';

  -- wrong code: ok false and attempts + 1
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'ana@x.com', '000000', repeat('a', 64)));
  assert (v_res::jsonb ->> 'ok') = 'false', 'wrong code: ok not false';
  assert (select attempts from hub_app_login_codes where email = 'ana@x.com' and used_at is null) = 1,
    'wrong code: attempts not incremented';
  -- the retired code (111111) does not work
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'ana@x.com', '111111', repeat('a', 64)));
  assert (v_res::jsonb ->> 'ok') = 'false', 'retired code accepted';

  -- right code: ok true, session row, last_login_at on every people row of that email
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', ' Ana@X.com', '222222', repeat('a', 64)));
  assert (v_res::jsonb ->> 'ok') = 'true', 'right code: ok not true: ' || v_res;
  assert exists (select 1 from hub_sessions where token_hash = repeat('a', 64) and email = 'ana@x.com'
                   and expires_at > now() + interval '89 days'), 'right code: session row missing';
  assert (select count(*) from hub_client_people where email = 'ana@x.com' and last_login_at is not null) = 2,
    'right code: last_login_at not set on every row of the email';
  assert (select count(*) from hub_client_people where email = 'bia@x.com' and last_login_at is not null) = 0,
    'right code: last_login_at set on another email';

  -- a used code cannot be reused
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'ana@x.com', '222222', repeat('b', 64)));
  assert (v_res::jsonb ->> 'ok') = 'false', 'used code accepted again';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('b', 64)), 'used code created a session';

  -- 5 wrong attempts on one code lock that code even for the right value
  perform pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'bia@x.com', '333333'));
  for i in 1..5 loop
    v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'bia@x.com', '00000' || i, repeat('c', 64)));
    assert (v_res::jsonb ->> 'ok') = 'false', 'lock: wrong code ok';
  end loop;
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'bia@x.com', '333333', repeat('c', 64)));
  assert (v_res::jsonb ->> 'ok') = 'false', 'lock: right code accepted after 5 wrong';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('c', 64)), 'lock: session created';

  -- daily cap: after 20 attempts in 24h, issue returns false, writes nothing, verify with the right code is false
  delete from hub_app_login_codes where email = 'bia@x.com';
  perform pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'bia@x.com', '444444'));
  -- 4 earlier codes with 4 attempts each (16) plus the live one with 4 = 20
  insert into hub_app_login_codes (email, code_hash, salt, expires_at, attempts, used_at)
    select 'bia@x.com', 'x', 'y', now() + interval '10 minutes', 4, now() from generate_series(1, 4);
  update hub_app_login_codes set attempts = 4 where email = 'bia@x.com' and used_at is null;
  select count(*) into v_n from hub_app_login_codes where email = 'bia@x.com';
  assert pg_temp.svc(format('select public._hub_app_login_capped(%L)', 'bia@x.com')) = 'true', 'cap: not capped at 20';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'bia@x.com', '555555')) = 'false',
    'cap: issue returned true at cap';
  assert (select count(*) from hub_app_login_codes where email = 'bia@x.com') = v_n, 'cap: capped issue wrote a row';
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'bia@x.com', '444444', repeat('d', 64)));
  assert (v_res::jsonb ->> 'ok') = 'false', 'cap: right code accepted at cap';
  assert (select attempts from hub_app_login_codes where email = 'bia@x.com' and used_at is null) = 4,
    'cap: attempts moved at cap';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('d', 64)), 'cap: session created';
  -- attempts older than 24h do not count
  update hub_app_login_codes set created_at = now() - interval '25 hours' where email = 'bia@x.com' and used_at is not null;
  assert pg_temp.svc(format('select public._hub_app_login_capped(%L)', 'bia@x.com')) = 'false', 'cap: old attempts still count';

  -- inactive client / hub_enabled false / feature off: not listed
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'ana@x.com')) = 'true', 'listed: baseline';
  update clientes set status = 'encerrado' where id in (c, c_off);
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'ana@x.com')) = 'false', 'listed: inactive client';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'ana@x.com', '666666')) = 'false', 'issue: inactive client';
  update clientes set status = 'ativo' where id in (c, c_off);
  update workspaces set hub_enabled = false where id = v_ws;
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'ana@x.com')) = 'false', 'listed: hub_enabled false';
  update workspaces set hub_enabled = true where id = v_ws;
  insert into workspace_plan_overrides (workspace_id, feature_overrides)
    values (v_ws, '{"feature_hub_portal": false}'::jsonb)
    on conflict (workspace_id) do update set feature_overrides = '{"feature_hub_portal": false}'::jsonb;
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'ana@x.com')) = 'false', 'listed: feature off';
  delete from workspace_plan_overrides where workspace_id = v_ws;
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'ana@x.com')) = 'true', 'listed: restored';

  -- eligibility lost between issue and verify: right code, still refused
  perform pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'ana@x.com', '777777'));
  update clientes set status = 'encerrado' where id in (c, c_off);
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'ana@x.com', '777777', repeat('e', 64)));
  assert (v_res::jsonb ->> 'ok') = 'false', 'verify: right code accepted after eligibility lost';
  assert not exists (select 1 from hub_sessions where token_hash = repeat('e', 64)), 'verify: session created without eligibility';
  update clientes set status = 'ativo' where id in (c, c_off);

  -- anon and authenticated cannot execute or select
  foreach v_fn in array array[
    'public._hub_app_email_listed(text)',
    'public._hub_app_login_capped(text)',
    'public.hub_app_login_issue(text,text)',
    'public.hub_app_login_verify(text,text,text)',
    'public.hub_login_cleanup()'
  ] loop
    assert not has_function_privilege('authenticated', v_fn, 'execute')
       and not has_function_privilege('anon', v_fn, 'execute')
       and has_function_privilege('service_role', v_fn, 'execute'), 'acl_closed: ' || v_fn;
  end loop;
  assert not has_table_privilege('authenticated', 'public.hub_app_login_codes', 'select')
     and not has_table_privilege('anon', 'public.hub_app_login_codes', 'select')
     and has_table_privilege('service_role', 'public.hub_app_login_codes', 'select'), 'acl_closed: table';

  -- hub_login_cleanup() removes an app code expired 2 days ago and keeps a fresh one
  delete from hub_app_login_codes where email = 'ana@x.com';
  insert into hub_app_login_codes (email, code_hash, salt, expires_at, created_at) values
    ('ana@x.com', 'x', 'y', now() - interval '2 days', now() - interval '2 days'),
    ('ana@x.com', 'x', 'y', now() + interval '5 minutes', now());
  perform pg_temp.svc('select public.hub_login_cleanup()::text');
  assert (select count(*) from hub_app_login_codes where email = 'ana@x.com') = 1, 'cleanup: wrong row count';
  assert (select expires_at > now() from hub_app_login_codes where email = 'ana@x.com'), 'cleanup: kept the expired row';
  -- the orphan-session delete still runs
  insert into hub_sessions (token_hash, email, expires_at) values (repeat('f', 64), 'ghost@x.com', now() + interval '1 day');
  perform pg_temp.svc('select public.hub_login_cleanup()::text');
  assert not exists (select 1 from hub_sessions where token_hash = repeat('f', 64)), 'cleanup: orphan session kept';
end $$;

-- E-mail do próprio cliente (clientes.email) com a lista de pessoas vazia.
do $$
declare
  v_ws uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  c bigint; c2 bigint; c3 bigint; cbad bigint;
  v_res text; v_list jsonb; v_pid uuid; v_n int; v_ub timestamptz; v_ua uuid; v_fn text;
begin
  insert into auth.users (id, email) values (v_owner, 'owner2@hal.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_ws, 'owner', null);
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_owner;

  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, repeat('N', 120), 'CL', '#000', 'ativo', '  Clinica@C.com ') returning id into c;

  -- hub_people_list before the claim: claimable_email = the address, no people
  v_list := pg_temp.as_user(v_owner, format('select public.hub_people_list(%s)', c))::jsonb;
  assert v_list ->> 'claimable_email' = 'clinica@c.com', 'list: claimable_email before claim: ' || v_list::text;
  assert jsonb_array_length(v_list -> 'people') = 0, 'list: people before claim';

  -- eligible before any row exists; issue adds nothing
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'clinica@c.com', '333333')) = 'true',
    'claim: issue false for client email';
  assert (select count(*) from hub_client_people where email = 'clinica@c.com') = 0, 'claim: issue added a person';
  assert not exists (select 1 from hub_client_settings where cliente_id = c), 'claim: issue wrote settings';

  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'clinica@c.com', '333333', repeat('c', 64)));
  assert (v_res::jsonb ->> 'ok') = 'true', 'claim: verify not ok: ' || v_res;
  assert (select count(*) from hub_client_people where email = 'clinica@c.com' and auto_added and created_by is null
            and cliente_id = c and nome = repeat('N', 80)) = 1, 'claim: person row wrong (auto_added/created_by/nome cut to 80)';
  assert (select auto_added_email from hub_client_settings where cliente_id = c) = 'clinica@c.com', 'claim: marker missing';
  assert (select require_login from hub_client_settings where cliente_id = c) = false, 'claim: require_login changed';
  assert exists (select 1 from audit_log where action = 'hub_people.auto_add' and actor_user_id is null
                   and metadata ->> 'email' = 'clinica@c.com'), 'claim: audit_log missing';
  assert exists (select 1 from hub_sessions where token_hash = repeat('c', 64) and email = 'clinica@c.com'), 'claim: session missing';
  assert (select last_login_at is not null from hub_client_people where cliente_id = c and email = 'clinica@c.com'),
    'claim: last_login_at not set on the new person';

  -- hub_people_list after the claim
  v_list := pg_temp.as_user(v_owner, format('select public.hub_people_list(%s)', c))::jsonb;
  assert v_list -> 'claimable_email' = 'null'::jsonb, 'list: claimable_email after claim: ' || v_list::text;
  assert (v_list -> 'people' -> 0 ->> 'auto_added') = 'true', 'list: auto_added per person';

  -- the claim again adds nothing
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'clinica@c.com')) = '0', 'claim: second call added';

  -- removal sticks
  v_pid := (select id from hub_client_people where cliente_id = c and email = 'clinica@c.com');
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pid));
  assert (select count(*) from hub_client_people where cliente_id = c) = 0, 'removal: person still there';
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'clinica@c.com')) = '0', 'removal: claim added them back';
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'clinica@c.com')) = 'false', 'removal: address still eligible';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'clinica@c.com', '444444')) = 'false', 'removal: issue true';
  v_list := pg_temp.as_user(v_owner, format('select public.hub_people_list(%s)', c))::jsonb;
  assert v_list -> 'claimable_email' = 'null'::jsonb, 'removal: claimable_email not null';

  -- a changed clientes.email qualifies once for the new address
  update clientes set email = 'novo@c.com' where id = c;
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'novo@c.com')) = 'true', 'changed email: not eligible';
  -- existing settings row (require_login false, updated_by set): the marker upsert sets only auto_added_email
  update hub_client_settings set updated_by = v_owner, updated_at = now() - interval '1 day' where cliente_id = c;
  select updated_at, updated_by into v_ub, v_ua from hub_client_settings where cliente_id = c;
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'novo@c.com')) = '1', 'changed email: not claimed';
  assert (select auto_added_email from hub_client_settings where cliente_id = c) = 'novo@c.com', 'changed email: marker';
  assert (select updated_at = v_ub and updated_by = v_ua and require_login = false
            from hub_client_settings where cliente_id = c), 'marker: upsert touched more than auto_added_email';
  -- after that, novo is spent; the old address would qualify again only if the field went back to it
  delete from hub_client_people where cliente_id = c;
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'novo@c.com')) = 'false', 'novo: eligible after removal';

  -- a client with any person on its list is never touched
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, 'C2', 'C2', '#000', 'ativo', 'dois@c.com') returning id into c2;
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (c2, v_ws, 'Outra', 'outra@c.com');
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'dois@c.com')) = 'false', 'listed client: email eligible';
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'dois@c.com')) = '0', 'listed client: claimed';
  assert not exists (select 1 from hub_client_settings where cliente_id = c2), 'listed client: settings written';
  v_list := pg_temp.as_user(v_owner, format('select public.hub_people_list(%s)', c2))::jsonb;
  assert v_list -> 'claimable_email' = 'null'::jsonb, 'listed client: claimable_email';
  assert (v_list -> 'people' -> 0 ->> 'auto_added') = 'false', 'listed client: auto_added true on a manual person';

  -- free text, two addresses, empty and NULL never qualify and never get a code
  foreach v_fn in array array['a@x.com; b@x.com', 'ligar antes', 'a@x.com, b@x.com', 'a@x.com b@x.com', ''] loop
    update clientes set email = v_fn where id = c;
    assert pg_temp.svc(format('select count(*) from public._hub_app_claimable(%L)', 'a@x.com')) = '0', 'invalid field qualified a@x.com: ' || v_fn;
    assert pg_temp.svc(format('select count(*) from public._hub_app_claimable(%L)', lower(btrim(v_fn)))) = '0', 'invalid field qualified itself: ' || v_fn;
    assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', v_fn)) = '0', 'invalid field claimed: ' || v_fn;
    assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', v_fn, '555555')) = 'false', 'invalid field got a code: ' || v_fn;
    v_list := pg_temp.as_user(v_owner, format('select public.hub_people_list(%s)', c))::jsonb;
    assert v_list -> 'claimable_email' = 'null'::jsonb, 'invalid field: claimable_email set: ' || v_fn;
  end loop;
  update clientes set email = null where id = c;
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', null)) = '0', 'null: claimed';
  v_list := pg_temp.as_user(v_owner, format('select public.hub_people_list(%s)', c))::jsonb;
  assert v_list -> 'claimable_email' = 'null'::jsonb, 'null field: claimable_email';
  assert (select count(*) from hub_client_people where cliente_id = c) = 0, 'invalid: people added';

  -- inactive client / hub off / feature off: no claim
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, 'C3', 'C3', '#000', 'encerrado', 'tres@c.com') returning id into c3;
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'tres@c.com')) = '0', 'inactive: claimed';
  update clientes set status = 'ativo' where id = c3;
  update workspaces set hub_enabled = false where id = v_ws;
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'tres@c.com')) = '0', 'hub off: claimed';
  update workspaces set hub_enabled = true where id = v_ws;
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', ' TRES@c.com ')) = '1', 'normalised claim failed';

  -- two sessions are not available inside one psql file: a second call in the same transaction
  -- after the first adds nothing (the claim re-checks under the lock). The suite asserts only this
  -- same-transaction case; a two-session check was run by hand and is not recorded.
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'tres@c.com')) = '0', 'second call in same tx added';

  -- hub_people_list keeps the guard: a member of another workspace sees nothing
  declare v_other uuid := gen_random_uuid(); v_wso uuid := et_make_workspace('max'); v_err text;
  begin
    insert into auth.users (id, email) values (v_other, 'other2@hal.test');
    insert into workspace_members (user_id, workspace_id, role, role_id) values (v_other, v_wso, 'owner', null);
    update profiles set conta_id = v_wso, active_workspace_id = v_wso where id = v_other;
    begin
      perform pg_temp.as_user(v_other, format('select public.hub_people_list(%s)', c3));
      v_err := null;
    exception when others then v_err := sqlerrm; perform set_config('request.jwt.claims', '', true);
    end;
    assert v_err is not null, 'list: other workspace could read';
  end;

  -- ACL of the new functions
  foreach v_fn in array array[
    'public._hub_app_claimable(text)',
    'public._hub_app_email_eligible(text)',
    'public.hub_app_claim_client_email(text)'
  ] loop
    assert not has_function_privilege('authenticated', v_fn, 'execute')
       and not has_function_privilege('anon', v_fn, 'execute')
       and has_function_privilege('service_role', v_fn, 'execute'), 'acl_closed: ' || v_fn;
  end loop;
  assert has_function_privilege('authenticated', 'public.hub_people_list(bigint)', 'execute')
     and not has_function_privilege('anon', 'public.hub_people_list(bigint)', 'execute'), 'acl: hub_people_list';
end $$;

-- hub_app_hubs: lista de Hubs de uma sessão.
do $$
declare
  v_wa uuid := et_make_workspace('max');
  v_wb uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  ca bigint; cb bigint; cc bigint; cp bigint; v_res text;
  v_h jsonb; v_e jsonb; v_tok1 uuid; v_tok2 uuid; v_n int; v_lu timestamptz; v_ex timestamptz;
  v_hash text := repeat('7', 64);
begin
  insert into auth.users (id, email) values (v_owner, 'owner3@hal.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_wa, 'owner', null);
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_wb, 'owner', null);
  update workspaces set name = 'Agencia A', slug = 'agencia-a-hal', brand_color = '#112233', logo_url = 'https://x/a.png' where id = v_wa;
  update workspaces set name = 'Agencia B', slug = 'agencia-b-hal' where id = v_wb;

  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_wa, 'Cli A', 'CA', '#000', 'ativo') returning id into ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_wb, 'Cli B', 'CB', '#000', 'ativo') returning id into cb;
  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (ca, v_wa, 'Ana', 'ana@h.com'), (ca, v_wa, 'Outro', 'outro@h.com'), (cb, v_wb, 'Ana B', 'ana@h.com');
  insert into client_hub_tokens (cliente_id, conta_id, token, is_active, created_at, expires_at)
    values (ca, v_wa, gen_random_uuid(), true, now() - interval '2 days', now() + interval '30 days') returning token into v_tok1;
  insert into client_hub_tokens (cliente_id, conta_id, token, is_active, created_at, expires_at)
    values (ca, v_wa, gen_random_uuid(), true, now() - interval '1 day', now() + interval '30 days') returning token into v_tok2;
  insert into client_hub_tokens (cliente_id, conta_id, token, is_active, expires_at)
    values (cb, v_wb, gen_random_uuid(), true, now() + interval '30 days');

  -- unknown session
  assert pg_temp.svc(format('select public.hub_app_hubs(%L) is null', repeat('f', 64))) = 'true', 'hubs: unknown session not null';
  -- expired session
  insert into hub_sessions (token_hash, email, expires_at, last_used_at)
    values (repeat('e', 64), 'ana@h.com', now() - interval '1 hour', now() - interval '3 days');
  assert pg_temp.svc(format('select public.hub_app_hubs(%L) is null', repeat('e', 64))) = 'true', 'hubs: expired session not null';

  insert into hub_sessions (token_hash, email, expires_at, last_used_at)
    values (v_hash, 'ana@h.com', now() + interval '10 days', now() - interval '2 days');

  v_h := pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb;
  assert v_h ->> 'person_email' = 'ana@h.com', 'hubs: person_email';
  assert jsonb_array_length(v_h -> 'hubs') = 2, 'hubs: expected 2 entries: ' || v_h::text;
  v_e := v_h -> 'hubs' -> 0;
  assert v_e ->> 'workspace_name' = 'Agencia A' and (v_e ->> 'cliente_id')::bigint = ca
     and v_e ->> 'client_name' = 'Cli A' and v_e ->> 'workspace_slug' = 'agencia-a-hal'
     and v_e ->> 'state' = 'open' and v_e ->> 'brand_color' = '#112233' and v_e ->> 'logo_url' = 'https://x/a.png',
     'hubs: entry A wrong: ' || v_e::text;
  assert v_e ->> 'token' = v_tok2::text, 'hubs: not the newer token';
  assert v_tok1::text <> v_tok2::text;
  v_e := v_h -> 'hubs' -> 1;
  assert v_e ->> 'workspace_name' = 'Agencia B' and v_e ->> 'state' = 'open' and (v_e ? 'token')
     and v_e ->> 'workspace_slug' = 'agencia-b-hal'
     and v_e ->> 'brand_color' is not distinct from (select brand_color from workspaces where id = v_wb), 'hubs: entry B wrong: ' || v_e::text;
  -- no other person's email and no people id
  assert position('outro@h.com' in v_h::text) = 0, 'hubs: leaked another email';
  assert not exists (select 1 from hub_client_people p where position(p.id::text in v_h::text) > 0), 'hubs: leaked a people id';

  -- touch: last_used_at was 2 days ago, so it moved; a second call does not move it again
  select last_used_at, expires_at into v_lu, v_ex from hub_sessions where token_hash = v_hash;
  assert v_lu > now() - interval '1 minute' and v_ex > now() + interval '89 days', 'hubs: touch did not renew';
  perform pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash));
  assert (select last_used_at = v_lu and expires_at = v_ex from hub_sessions where token_hash = v_hash), 'hubs: touch moved twice in a day';

  -- B workspace paused (reverse trial lapse a week ago, back on the default plan, portal kept by override)
  update workspaces set plan_id = null, plan_source = 'system', reverse_trial_outcome = 'downgraded',
         reverse_trial_ended_at = now() - interval '8 days' where id = v_wb;
  assert public.hub_workspace_paused(v_wb), 'test setup: workspace B not paused';
  assert not effective_plan_feature(v_wb, 'feature_hub_portal'), 'test setup: Free should lack the portal';
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'paused' and (v_e ? 'token'), 'hubs: paused B wrong: ' || v_e::text;
  -- and A is untouched by B's pause
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 0;
  assert v_e ->> 'state' = 'open', 'hubs: A affected by B pause';
  -- paused workspace with the hub off is unavailable
  update workspaces set hub_enabled = false where id = v_wb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: paused + hub off';
  update workspaces set hub_enabled = true where id = v_wb;

  -- login of a listed person on a paused workspace without the feature, then a claim stays strict
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'bia@h.com')) = 'false', 'paused login: baseline';
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (cb, v_wb, 'Bia', 'bia@h.com');
  assert pg_temp.svc(format('select public._hub_app_email_listed(%L)', 'bia@h.com')) = 'true', 'paused login: not listed';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'bia@h.com', '121212')) = 'true', 'paused login: issue false';
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'bia@h.com', '121212', repeat('9', 64)));
  assert (v_res::jsonb ->> 'ok') = 'true', 'paused login: verify not ok: ' || v_res;
  delete from hub_sessions where token_hash = repeat('9', 64);
  delete from hub_client_people where email = 'bia@h.com';
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_wb, 'Cli P', 'CP', '#000', 'ativo', 'vazio@h.com') returning id into cp;
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'vazio@h.com', '343434')) = 'false', 'paused: claimable email got a code';
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'vazio@h.com')) = '0', 'paused: claimed';
  assert (select count(*) from hub_client_people where cliente_id = cp) = 0, 'paused: person added';
  delete from clientes where id = cp;

  -- B token deactivated: unavailable, key "token" absent (not null)
  update workspaces set reverse_trial_outcome = null, reverse_trial_ended_at = null where id = v_wb;
  update client_hub_tokens set is_active = false where cliente_id = cb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: deactivated token wrong: ' || v_e::text;
  update client_hub_tokens set is_active = true where cliente_id = cb;
  -- expired token: unavailable
  update client_hub_tokens set expires_at = now() - interval '1 minute' where cliente_id = cb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: expired token wrong';
  update client_hub_tokens set expires_at = now() + interval '30 days' where cliente_id = cb;
  -- client B not ativo / hub off / feature off: unavailable, A still open
  update clientes set status = 'pausado' where id = cb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: client not ativo';
  assert ((pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 0) ->> 'state' = 'open', 'hubs: A blocked by B';
  update clientes set status = null where id = cb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: NULL status';
  update clientes set status = 'ativo' where id = cb;
  update workspaces set slug = null where id = v_wb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: NULL slug';
  update workspaces set slug = 'agencia-b-hal' where id = v_wb;
  update workspaces set hub_enabled = false where id = v_wb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: hub_enabled false';
  update workspaces set hub_enabled = true where id = v_wb;
  -- feature ON by override (not paused, hub on): open; then OFF by override: unavailable, no token
  insert into workspace_plan_overrides (workspace_id, feature_overrides)
    values (v_wb, '{"feature_hub_portal": true}'::jsonb)
    on conflict (workspace_id) do update set feature_overrides = '{"feature_hub_portal": true}'::jsonb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'open' and (v_e ? 'token'), 'hubs: feature on baseline: ' || v_e::text;
  update workspace_plan_overrides set feature_overrides = '{"feature_hub_portal": false}'::jsonb where workspace_id = v_wb;
  v_e := (pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb -> 'hubs') -> 1;
  assert v_e ->> 'state' = 'unavailable' and not (v_e ? 'token'), 'hubs: feature off';
  delete from workspace_plan_overrides where workspace_id = v_wb;
  update workspaces set plan_id = 'max', plan_source = 'manual' where id = v_wb;

  -- person removed from A, kept on B: only B listed
  delete from hub_client_people where cliente_id = ca and email = 'ana@h.com';
  v_h := pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb;
  assert jsonb_array_length(v_h -> 'hubs') = 1 and (v_h -> 'hubs' -> 0 ->> 'cliente_id')::bigint = cb, 'hubs: removed from A still listed';
  assert (select count(*) from hub_client_people where cliente_id = ca and email = 'ana@h.com') = 0, 'hubs: re-added person';

  -- a client created after login whose list is empty and whose email matches appears after one call
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_wa, 'Cli C', 'CC', '#000', 'ativo', 'Ana@H.com') returning id into cc;
  insert into client_hub_tokens (cliente_id, conta_id, token, is_active, expires_at)
    values (cc, v_wa, gen_random_uuid(), true, now() + interval '30 days');
  v_h := pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash))::jsonb;
  assert exists (select 1 from jsonb_array_elements(v_h -> 'hubs') e where (e ->> 'cliente_id')::bigint = cc and e ->> 'state' = 'open'),
    'hubs: claimed client missing: ' || v_h::text;
  -- order: workspace_name, client_name
  assert (v_h -> 'hubs' -> 0 ->> 'workspace_name') = 'Agencia A' and (v_h -> 'hubs' -> 1 ->> 'workspace_name') = 'Agencia B', 'hubs: order';

  -- auto-added person removed by the agency while the session lives: [] (not NULL), nobody re-added
  delete from hub_client_people where email = 'ana@h.com';
  v_h := pg_temp.svc(format('select public.hub_app_hubs(%L)', v_hash));
  assert v_h is not null, 'hubs: NULL for a live session with no hubs';
  assert v_h::jsonb = jsonb_build_object('person_email', 'ana@h.com', 'staff', false, 'hubs', '[]'::jsonb), 'hubs: not empty list: ' || v_h;
  assert (select count(*) from hub_client_people where email = 'ana@h.com') = 0, 'hubs: re-added the removed person';

  -- ACL
  assert not has_function_privilege('authenticated', 'public.hub_app_hubs(text,boolean)', 'execute')
     and not has_function_privilege('anon', 'public.hub_app_hubs(text,boolean)', 'execute')
     and has_function_privilege('service_role', 'public.hub_app_hubs(text,boolean)', 'execute'), 'acl_closed: hub_app_hubs';
end $$;

-- hub_app_email_lang: idioma do e-mail de código do app.
do $$
declare
  v_wa uuid := et_make_workspace('max');
  v_wb uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  ca bigint; cb bigint;
begin
  insert into auth.users (id, email) values (v_owner, 'owner4@hal.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_wa, 'owner', null);
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_wb, 'owner', null);
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_wa, 'Cli L1', 'L1', '#000', 'ativo') returning id into ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_wb, 'Cli L2', 'L2', '#000', 'ativo') returning id into cb;
  insert into hub_client_people (cliente_id, conta_id, nome, email) values
    (ca, v_wa, 'Lia', 'lia@l.com'), (cb, v_wb, 'Lia B', 'lia@l.com'), (cb, v_wb, 'Leo', 'leo@l.com');

  -- default language (pt) and unknown / malformed emails: pt
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'lia@l.com')) = 'pt', 'lang: default workspaces';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'ninguem@l.com')) = 'pt', 'lang: unknown email';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'nao e email')) = 'pt', 'lang: malformed';
  assert pg_temp.svc('select public.hub_app_email_lang(null)') = 'pt', 'lang: null';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', '  LIA@L.com ')) = 'pt', 'lang: normalizes (pt)';

  -- mixed: one workspace en, the other pt -> pt
  update workspaces set language = 'en' where id = v_wa;
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'lia@l.com')) = 'pt', 'lang: mixed is pt';
  -- every workspace en -> en (case and spaces normalized)
  update workspaces set language = 'en' where id = v_wb;
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'lia@l.com')) = 'en', 'lang: all en';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', '  LIA@L.com ')) = 'en', 'lang: normalizes (en)';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'leo@l.com')) = 'en', 'lang: single en workspace';
  -- one pt workspace again -> pt
  update workspaces set language = 'pt' where id = v_wb;
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'leo@l.com')) = 'pt', 'lang: pt workspace';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'ninguem@l.com')) = 'pt', 'lang: unknown stays pt';

  -- ACL
  assert not has_function_privilege('authenticated', 'public.hub_app_email_lang(text)', 'execute')
     and not has_function_privilege('anon', 'public.hub_app_email_lang(text)', 'execute')
     and has_function_privilege('service_role', 'public.hub_app_email_lang(text)', 'execute'), 'acl_closed: hub_app_email_lang';
end $$;

-- Revisão final: remoção de quem foi adicionado à mão com o e-mail do cliente, idioma do
-- e-mail por claim, claim com a feature desligada.
do $$
declare
  v_ws  uuid := et_make_workspace('max');
  v_en  uuid := et_make_workspace('max');
  v_off uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  c1 bigint; c2 bigint; c3 bigint; ce bigint; cp bigint; cm bigint; cmp bigint; coff bigint;
  v_pid uuid; v_ub timestamptz; v_ua uuid; v_n int;
begin
  insert into auth.users (id, email) values (v_owner, 'owner5@hal.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_ws, 'owner', null);
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_owner;

  -- manual add of the client's own address, then remove: the marker keeps it removed
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, 'F1', 'F1', '#000', 'ativo', 'self@f.com') returning id into c1;
  v_pid := pg_temp.as_user(v_owner, format('select public.hub_people_add(%s, %L, %L)', c1, 'Self', 'self@f.com'))::uuid;
  assert not exists (select 1 from hub_client_settings where cliente_id = c1), 'manual add: wrote settings';
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pid));
  assert (select auto_added_email from hub_client_settings where cliente_id = c1) = 'self@f.com',
    'manual remove of own email: marker not set';
  assert (select require_login from hub_client_settings where cliente_id = c1) = false, 'manual remove: require_login changed';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'self@f.com', '101010')) = 'false',
    'manual remove: issue true for the removed own email';
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'self@f.com')) = '0', 'manual remove: claim added back';
  assert (select count(*) from hub_client_people where cliente_id = c1) = 0, 'manual remove: person re-added';

  -- removing someone else's address does not set the marker and creates no settings row
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, 'F2', 'F2', '#000', 'ativo', 'dono@f.com') returning id into c2;
  v_pid := pg_temp.as_user(v_owner, format('select public.hub_people_add(%s, %L, %L)', c2, 'Outro', 'outro@f.com'))::uuid;
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pid));
  assert not exists (select 1 from hub_client_settings where cliente_id = c2), 'other email: settings row created';
  assert pg_temp.svc(format('select public._hub_app_email_eligible(%L)', 'dono@f.com')) = 'true', 'other email: client email lost eligibility';

  -- existing settings row: the marker write touches only auto_added_email
  insert into hub_client_settings (cliente_id, conta_id, require_login, updated_by, updated_at)
    values (c2, v_ws, false, v_owner, now() - interval '3 days');
  select updated_at, updated_by into v_ub, v_ua from hub_client_settings where cliente_id = c2;
  v_pid := pg_temp.as_user(v_owner, format('select public.hub_people_add(%s, %L, %L)', c2, 'Outro', 'outro@f.com'))::uuid;
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pid));
  assert (select auto_added_email is null from hub_client_settings where cliente_id = c2), 'other email: marker set';
  v_pid := pg_temp.as_user(v_owner, format('select public.hub_people_add(%s, %L, %L)', c2, 'Dono', ' Dono@F.com '))::uuid;
  perform pg_temp.as_user(v_owner, format('select public.hub_people_remove(%L)', v_pid));
  assert (select auto_added_email from hub_client_settings where cliente_id = c2) = 'dono@f.com', 'own email: marker not set on existing row';
  assert (select updated_at = v_ub and updated_by = v_ua and require_login = false
            from hub_client_settings where cliente_id = c2), 'own email: marker touched more than auto_added_email';

  -- claim with the feature off (hub on, workspace not paused): not claimable
  insert into workspace_plan_overrides (workspace_id, feature_overrides)
    values (v_off, '{"feature_hub_portal": false}'::jsonb)
    on conflict (workspace_id) do update set feature_overrides = '{"feature_hub_portal": false}'::jsonb;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_off, 'F3', 'F3', '#000', 'ativo', 'sem@f.com') returning id into coff;
  assert (select hub_enabled from workspaces where id = v_off), 'test setup: hub_enabled';
  assert not public.hub_workspace_paused(v_off), 'test setup: workspace paused';
  assert not effective_plan_feature(v_off, 'feature_hub_portal'), 'test setup: feature on';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'sem@f.com', '202020')) = 'false', 'feature off: issue true';
  assert pg_temp.svc(format('select public.hub_app_claim_client_email(%L)', 'sem@f.com')) = '0', 'feature off: claimed';
  assert (select count(*) from hub_client_people where cliente_id = coff) = 0, 'feature off: person added';

  -- language of the code e-mail for an address eligible only through the claim
  update workspaces set language = 'en' where id = v_en;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_en, 'FE', 'FE', '#000', 'ativo', 'solo-en@f.com') returning id into ce;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, 'FP', 'FP', '#000', 'ativo', 'solo-pt@f.com') returning id into cp;
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'solo-en@f.com')) = 'en', 'lang: claim-only on en';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', ' SOLO-EN@f.com ')) = 'en', 'lang: claim-only on en, normalised';
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'solo-pt@f.com')) = 'pt', 'lang: claim-only on pt';
  -- listed on en, claimable on pt: mixed is pt
  insert into clientes (user_id, conta_id, nome, sigla, cor, status)
    values (v_owner, v_en, 'FM', 'FM', '#000', 'ativo') returning id into cm;
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (cm, v_en, 'Mix', 'mix@f.com');
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'mix@f.com')) = 'en', 'lang: listed on en only';
  insert into clientes (user_id, conta_id, nome, sigla, cor, status, email)
    values (v_owner, v_ws, 'FMP', 'FMP', '#000', 'ativo', 'mix@f.com') returning id into cmp;
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'mix@f.com')) = 'pt', 'lang: listed en + claimable pt must be pt';
  -- a client that is not claimable (inactive) does not count
  update clientes set status = 'encerrado' where id = cmp;
  assert pg_temp.svc(format('select public.hub_app_email_lang(%L)', 'mix@f.com')) = 'en', 'lang: inactive claimable client counted';
end $$;

-- Login de revisão da Apple (hub-auth, HUB_APP_REVIEW_EMAIL/CODE): o hub-auth emite sempre o
-- MESMO código para o endereço de revisão. Reemitir o mesmo valor aposenta a linha anterior,
-- o código certo segue valendo depois de uma reemissão e o teto diário de 20 tentativas vale
-- mesmo com o valor repetido entre as emissões.
do $$
declare
  v_ws uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  c bigint;
  v_res text;
  i int; j int;
begin
  insert into auth.users (id, email) values (v_owner, 'owner-review@hal.test');
  insert into workspace_members (user_id, workspace_id, role, role_id) values (v_owner, v_ws, 'owner', null);
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_owner;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'CR', 'CR', '#000', 'ativo') returning id into c;
  insert into hub_client_people (cliente_id, conta_id, nome, email) values (c, v_ws, 'Review', 'review@example.test');

  -- the same code value three times: one live row each time, the older ones retired
  for i in 1..3 loop
    assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'review@example.test', '123456')) = 'true',
      'review: issue ' || i || ' returned false';
    assert (select count(*) from hub_app_login_codes where email = 'review@example.test' and used_at is null) = 1,
      'review: expected one live row after issue ' || i;
    assert (select count(*) from hub_app_login_codes where email = 'review@example.test') = i,
      'review: expected ' || i || ' rows after issue ' || i;
  end loop;

  -- the right code verifies after the re-issues
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'review@example.test', '123456', repeat('6', 64)));
  assert (v_res::jsonb ->> 'ok') = 'true', 'review: right code after re-issue refused: ' || v_res;
  assert exists (select 1 from hub_sessions where token_hash = repeat('6', 64) and email = 'review@example.test'),
    'review: session row missing';

  -- 20 wrong attempts spread over re-issues of the same value (5 issues x 4 wrong) cap the email
  delete from hub_app_login_codes where email = 'review@example.test';
  for i in 1..5 loop
    assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'review@example.test', '123456')) = 'true',
      'review cap: issue ' || i || ' returned false before the cap';
    for j in 1..4 loop
      v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'review@example.test', '000000', repeat('8', 64)));
      assert (v_res::jsonb ->> 'ok') = 'false', 'review cap: wrong code accepted';
    end loop;
  end loop;
  assert (select sum(attempts) from hub_app_login_codes where email = 'review@example.test') = 20,
    'review cap: expected 20 attempts';
  assert pg_temp.svc(format('select public._hub_app_login_capped(%L)', 'review@example.test')) = 'true',
    'review cap: not capped at 20';
  assert pg_temp.svc(format('select public.hub_app_login_issue(%L, %L)', 'review@example.test', '123456')) = 'false',
    'review cap: issue returned true at cap';
  v_res := pg_temp.svc(format('select public.hub_app_login_verify(%L, %L, %L)', 'review@example.test', '123456', repeat('9', 64)));
  assert v_res::jsonb = '{"ok": false}'::jsonb, 'review cap: right code at cap answered ' || v_res;
  assert not exists (select 1 from hub_sessions where token_hash = repeat('9', 64)), 'review cap: session created at cap';
end $$;

rollback;
select 'ok 99_hub_app_login' as result;
