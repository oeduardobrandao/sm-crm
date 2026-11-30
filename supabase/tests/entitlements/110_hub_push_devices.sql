\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Hub app push, PR 2 Task 5: device and preference RPCs (migration 20261217000001).
-- Session resolved in SQL by hash; staff_only sessions never register or set a pref.

begin;
select et_grant_hosted_parity(array['hub_sessions', 'hub_push_devices', 'hub_push_prefs']);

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

do $$
declare
  ha text := repeat('a', 64);
  hb text := repeat('b', 64);
  hs text := repeat('c', 64);
  hx text := repeat('d', 64);
  hu text := repeat('e', 64);
  r text;
  j jsonb;
  fn text;
begin
  insert into hub_sessions (token_hash, email, expires_at, staff_only) values
    (ha, 'ana@h.com', now() + interval '1 day', false),
    (hb, 'bia@h.com', now() + interval '1 day', false),
    (hs, 'staff@ag.com', now() + interval '1 hour', true),
    (hx, 'old@h.com', now() - interval '1 minute', false);

  -- register inserts with the session's e-mail
  r := pg_temp.svc(format('select public.hub_push_register_device(%L, %L, %L, %L, %L)', ha, 'tok1', 'ios', 'sandbox', '1.0'));
  assert r = 'ok', 'register ok: ' || coalesce(r, 'null');
  assert (select email from hub_push_devices where token = 'tok1') = 'ana@h.com', 'device email from session';
  assert (select session_hash from hub_push_devices where token = 'tok1') = ha, 'device session';

  -- phone changes hands: same token from another session moves the row
  r := pg_temp.svc(format('select public.hub_push_register_device(%L, %L, %L, %L, %L)', hb, 'tok1', 'ios', 'production', null));
  assert r = 'ok', 'register B ok';
  assert (select count(*) from hub_push_devices where token = 'tok1') = 1, 'one row per token';
  assert (select email from hub_push_devices where token = 'tok1') = 'bia@h.com', 'row moved to B email';
  assert (select session_hash from hub_push_devices where token = 'tok1') = hb, 'row moved to B session';
  assert (select environment from hub_push_devices where token = 'tok1') = 'production', 'environment updated';
  assert not exists (select 1 from hub_push_devices where email = 'ana@h.com'), 'A no longer matches';

  -- re-register clears disabled_at
  update hub_push_devices set disabled_at = now() where token = 'tok1';
  r := pg_temp.svc(format('select public.hub_push_register_device(%L, %L, %L, %L, %L)', hb, 'tok1', 'ios', 'production', '2.0'));
  assert (select disabled_at from hub_push_devices where token = 'tok1') is null, 'disabled_at cleared';
  assert (select app_version from hub_push_devices where token = 'tok1') = '2.0', 'app_version updated';

  -- staff session: staff and no row
  r := pg_temp.svc(format('select public.hub_push_register_device(%L, %L, %L, %L, %L)', hs, 'toks', 'ios', 'sandbox', null));
  assert r = 'staff', 'staff register: ' || coalesce(r, 'null');
  assert not exists (select 1 from hub_push_devices where token = 'toks'), 'no staff row';

  -- expired and unknown session
  r := pg_temp.svc(format('select public.hub_push_register_device(%L, %L, %L, %L, %L)', hx, 'tokx', 'ios', 'sandbox', null));
  assert r = 'no_session', 'expired session';
  r := pg_temp.svc(format('select public.hub_push_register_device(%L, %L, %L, %L, %L)', hu, 'toku', 'ios', 'sandbox', null));
  assert r = 'no_session', 'unknown session';
  assert not exists (select 1 from hub_push_devices where token in ('tokx', 'toku')), 'no rows for dead sessions';

  -- unregister from another session leaves the row; from its own deletes
  perform pg_temp.svc(format('select public.hub_push_unregister_device(%L, %L)::text', ha, 'tok1'));
  assert exists (select 1 from hub_push_devices where token = 'tok1'), 'foreign unregister keeps row';
  perform pg_temp.svc(format('select public.hub_push_unregister_device(%L, %L)::text', hb, 'tok1'));
  assert not exists (select 1 from hub_push_devices where token = 'tok1'), 'own unregister deletes';

  -- prefs
  j := pg_temp.svc(format('select public.hub_push_prefs_get(%L)', ha))::jsonb;
  assert j = '{"prefs": {}}'::jsonb, 'empty prefs: ' || j;
  assert pg_temp.svc(format('select public.hub_push_pref_set(%L, %L, %L)', ha, 'message', false)) = 'ok', 'pref set';
  assert pg_temp.svc(format('select public.hub_push_pref_set(%L, %L, %L)', ha, '__all__', false)) = 'ok', '__all__ accepted';
  assert pg_temp.svc(format('select public.hub_push_pref_set(%L, %L, %L)', ha, 'message', true)) = 'ok', 'pref upsert';
  j := pg_temp.svc(format('select public.hub_push_prefs_get(%L)', ha))::jsonb;
  assert j = '{"prefs": {"message": true, "__all__": false}}'::jsonb, 'round trip: ' || j;
  j := pg_temp.svc(format('select public.hub_push_prefs_get(%L)', hb))::jsonb;
  assert j = '{"prefs": {}}'::jsonb, 'prefs are per e-mail';
  assert pg_temp.svc(format('select public.hub_push_pref_set(%L, %L, %L)', ha, 'nope', true)) = 'bad_type', 'bad type';
  assert pg_temp.svc(format('select public.hub_push_pref_set(%L, %L, %L)', hs, 'message', true)) = 'staff', 'staff pref';
  assert pg_temp.svc(format('select public.hub_push_pref_set(%L, %L, %L)', hx, 'message', true)) = 'no_session', 'expired pref';
  assert pg_temp.svc(format('select public.hub_push_prefs_get(%L) is null', hu)) = 'true', 'no session: null';
  assert pg_temp.svc(format('select public.hub_push_prefs_get(%L) is null', hx)) = 'true', 'expired: null';
  -- staff may read prefs (empty)
  j := pg_temp.svc(format('select public.hub_push_prefs_get(%L)', hs))::jsonb;
  assert j = '{"prefs": {}}'::jsonb, 'staff reads prefs';

  -- nothing executable by anon or authenticated
  foreach fn in array array[
    'hub_push_register_device(text, text, text, text, text)',
    'hub_push_unregister_device(text, text)',
    'hub_push_prefs_get(text)',
    'hub_push_pref_set(text, text, boolean)'] loop
    assert not has_function_privilege('authenticated', 'public.' || fn, 'execute'), 'authenticated can execute ' || fn;
    assert not has_function_privilege('anon', 'public.' || fn, 'execute'), 'anon can execute ' || fn;
    assert has_function_privilege('service_role', 'public.' || fn, 'execute'), 'service_role cannot execute ' || fn;
  end loop;
  assert pg_temp.as_role('authenticated', format('select public.hub_push_prefs_get(%L)::text', ha)) = 'denied', 'authenticated denied';
end $$;

rollback;
