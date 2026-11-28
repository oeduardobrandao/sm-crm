\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Consentimento de anúncios e fila de eventos da OpenAI (migration 20261214000001).
--
-- Prova:
--   1. cadastro de dono com ads granted: uma linha em ads_consent (granted e os
--      dois ids), um evento registration:<uid> pending, ads some de
--      raw_user_meta_data, nenhum ads_consent_pending sobra.
--   2. ads granted=false: consentimento false sem ids; evento skipped/no_consent;
--      um set_ads_consent(true) depois não o libera.
--   3. convite (conta_id no metadata): nenhum evento.
--   4. metadata hostil (granted string, oppref de 500 caracteres, oppref com
--      espaço e tag, ads string): o cadastro passa, granted=false, ids nulos.
--   5. UPDATE de raw_user_meta_data com ads remove a chave sem criar pending.
--   6. set_ads_consent(false) pelo usuário: ids nulos, eventos pending dele viram
--      skipped/consent_revoked; os de outro usuário ficam intactos.
--   7. anon e authenticated não leem as três tabelas nem executam
--      _openai_ads_enqueue; authenticated executa set_ads_consent, anon não.
--   8. cadastro sem a chave ads: sem linha de consentimento, evento skipped.
--
-- Os inserts em auth.users rodam como postgres (ver 99_workspace_acquisition.sql).

begin;
select et_grant_hosted_parity(array['ads_consent', 'ads_consent_pending', 'openai_ads_events']);

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_u3 uuid := gen_random_uuid();
  v_u4 uuid := gen_random_uuid();
  v_u5 uuid := gen_random_uuid();
  v_u6 uuid := gen_random_uuid();
  v_host uuid;
  v_ws uuid;
  v_c record;
  v_e record;
  v_n bigint;
  v_meta jsonb;
  v_state text;
  v_role text;
  v_tbl text;
begin
  -- 1. dono com consentimento.
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u1, 'ads1@example.com', jsonb_build_object('empresa', 'Ads Co',
      'ads', jsonb_build_object('granted', true, 'oppref', 'opp_1', 'obref', 'ob-1')));
  select * into v_c from public.ads_consent where user_id = v_u1;
  if v_c.user_id is null or v_c.granted is not true or v_c.oppref <> 'opp_1' or v_c.obref <> 'ob-1' then
    raise exception 'case 1: consent row wrong: %', to_jsonb(v_c);
  end if;
  select * into v_e from public.openai_ads_events where event_key = 'registration:' || v_u1;
  if v_e.id is null or v_e.status <> 'pending' or v_e.event_type <> 'registration_completed'
     or v_e.user_id <> v_u1 then
    raise exception 'case 1: event wrong: %', to_jsonb(v_e);
  end if;
  select raw_user_meta_data into v_meta from auth.users where id = v_u1;
  if v_meta ? 'ads' then raise exception 'case 1: ads must leave raw_user_meta_data'; end if;
  if exists (select 1 from public.ads_consent_pending where user_id = v_u1) then
    raise exception 'case 1: pending row left behind';
  end if;

  -- 2. sem consentimento.
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u2, 'ads2@example.com', jsonb_build_object('empresa', 'Ads Co 2',
      'ads', jsonb_build_object('granted', false, 'oppref', 'x')));
  select * into v_c from public.ads_consent where user_id = v_u2;
  if v_c.user_id is null or v_c.granted is not false or v_c.oppref is not null or v_c.obref is not null then
    raise exception 'case 2: consent row wrong: %', to_jsonb(v_c);
  end if;
  select * into v_e from public.openai_ads_events where event_key = 'registration:' || v_u2;
  if v_e.status <> 'skipped' or v_e.last_error <> 'no_consent' then
    raise exception 'case 2: event must be skipped/no_consent: %', to_jsonb(v_e);
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u2, 'role', 'authenticated')::text, true);
  perform public.set_ads_consent(true, 'opp_late', null);
  select * into v_e from public.openai_ads_events where event_key = 'registration:' || v_u2;
  if v_e.status <> 'skipped' then
    raise exception 'case 2: a later grant must not release the event: %', to_jsonb(v_e);
  end if;

  -- 3. convite.
  v_ws := et_make_workspace('free');
  v_host := gen_random_uuid();
  insert into auth.users (id) values (v_host);
  insert into public.invites (conta_id, email, role, invited_by, status, expires_at)
    values (v_ws, 'ads3@example.com', 'agent', v_host, 'pending', now() + interval '7 days');
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u3, 'ads3@example.com', jsonb_build_object('conta_id', v_ws::text,
      'ads', jsonb_build_object('granted', true, 'oppref', 'opp_3')));
  if exists (select 1 from public.openai_ads_events where user_id = v_u3) then
    raise exception 'case 3: invited signup must not enqueue';
  end if;

  -- 4. metadata hostil.
  foreach v_state in array array[
    '{"granted":"true","oppref":"ok"}',
    'oppref500',
    '{"granted":true,"oppref":"a b<script>","obref":"x y"}',
    '"str"'
  ] loop
    v_host := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
      values (v_host, 'ads-h-' || v_host || '@example.com', jsonb_build_object('empresa', 'H',
        'ads', case when v_state = 'oppref500'
                    then jsonb_build_object('granted', true, 'oppref', repeat('a', 500))
                    else v_state::jsonb end));
    select * into v_c from public.ads_consent where user_id = v_host;
    if v_state = 'oppref500' or v_state = '{"granted":true,"oppref":"a b<script>","obref":"x y"}' then
      if v_c.granted is not true or v_c.oppref is not null or v_c.obref is not null then
        raise exception 'case 4: ids must be dropped for %: %', v_state, to_jsonb(v_c);
      end if;
    elsif v_state = '"str"' then
      if v_c.user_id is not null and v_c.granted is not false then
        raise exception 'case 4: string ads must not grant: %', to_jsonb(v_c);
      end if;
    elsif v_c.granted is not false or v_c.oppref is not null then
      raise exception 'case 4: granted string must not grant for %: %', v_state, to_jsonb(v_c);
    end if;
  end loop;
  -- ids são descartados quando granted não é true.
  if public.ads_sanitize('{"granted":"true","oppref":"ok"}'::jsonb) <> '{"granted":false,"oppref":null,"obref":null}'::jsonb then
    raise exception 'case 4: sanitize of string granted: %', public.ads_sanitize('{"granted":"true","oppref":"ok"}'::jsonb);
  end if;
  if public.ads_sanitize('"str"'::jsonb) ->> 'granted' <> 'false' or public.ads_sanitize(null) ->> 'granted' <> 'false' then
    raise exception 'case 4: non-object must sanitize to granted=false';
  end if;

  -- 5. UPDATE com ads.
  update auth.users
     set raw_user_meta_data = raw_user_meta_data || jsonb_build_object('ads', jsonb_build_object('granted', true, 'oppref', 'upd'))
   where id = v_u1;
  select raw_user_meta_data into v_meta from auth.users where id = v_u1;
  if v_meta ? 'ads' then raise exception 'case 5: ads must be removed on UPDATE'; end if;
  if exists (select 1 from public.ads_consent_pending where user_id = v_u1) then
    raise exception 'case 5: UPDATE must not create pending';
  end if;
  select * into v_c from public.ads_consent where user_id = v_u1;
  if v_c.oppref <> 'opp_1' then raise exception 'case 5: UPDATE must not touch consent'; end if;

  -- 6. revogação.
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u4, 'ads4@example.com', jsonb_build_object('empresa', 'Ads Co 4',
      'ads', jsonb_build_object('granted', true, 'oppref', 'opp_4')));
  insert into public.openai_ads_events (event_key, event_type, user_id, status)
    values ('trial:' || v_u4, 'trial_started', v_u4, 'processing'),
           ('sub:' || v_u4, 'subscription_created', v_u4, 'sent');
  perform set_config('request.jwt.claims', json_build_object('sub', v_u4, 'role', 'authenticated')::text, true);
  perform public.set_ads_consent(false, null, null);
  select * into v_c from public.ads_consent where user_id = v_u4;
  if v_c.granted is not false or v_c.oppref is not null or v_c.obref is not null then
    raise exception 'case 6: revoke must clear ids: %', to_jsonb(v_c);
  end if;
  select count(*) into v_n from public.openai_ads_events
   where user_id = v_u4 and status = 'skipped' and last_error = 'consent_revoked';
  if v_n <> 2 then raise exception 'case 6: pending+processing must be skipped, got % rows', v_n; end if;
  if (select status from public.openai_ads_events where event_key = 'sub:' || v_u4) <> 'sent' then
    raise exception 'case 6: sent events must stay sent';
  end if;
  if (select status from public.openai_ads_events where event_key = 'registration:' || v_u1) <> 'pending' then
    raise exception 'case 6: another user''s event must be untouched';
  end if;

  -- set_ads_consent sem usuário levanta.
  perform set_config('request.jwt.claims', '{}', true);
  v_state := null;
  begin
    perform public.set_ads_consent(true, null, null);
  exception when others then v_state := 'raised';
  end;
  if v_state is distinct from 'raised' then raise exception 'case 6: set_ads_consent without auth.uid() must raise'; end if;

  -- 7. privilégios.
  foreach v_role in array array['authenticated', 'anon'] loop
    foreach v_tbl in array array['ads_consent', 'ads_consent_pending', 'openai_ads_events'] loop
      v_state := null;
      perform set_config('request.jwt.claims', json_build_object('sub', v_u1, 'role', v_role)::text, true);
      execute format('set local role %I', v_role);
      begin
        execute format('select count(*) from public.%I', v_tbl) into v_n;
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate;
      end;
      reset role;
      if v_state is distinct from '42501' then
        raise exception '% select on % must raise 42501, got %', v_role, v_tbl, v_state;
      end if;
    end loop;
    if has_function_privilege(v_role, 'public._openai_ads_enqueue(text,text,uuid,uuid,integer,text)', 'EXECUTE') then
      raise exception '% must not execute _openai_ads_enqueue', v_role;
    end if;
  end loop;
  if not has_function_privilege('authenticated', 'public.set_ads_consent(boolean,text,text)', 'EXECUTE') then
    raise exception 'authenticated must execute set_ads_consent';
  end if;
  if has_function_privilege('anon', 'public.set_ads_consent(boolean,text,text)', 'EXECUTE') then
    raise exception 'anon must not execute set_ads_consent';
  end if;

  -- 8. sem a chave ads.
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u5, 'ads5@example.com', jsonb_build_object('empresa', 'No Ads'));
  if exists (select 1 from public.ads_consent where user_id = v_u5) then
    raise exception 'case 8: no ads key must not create a consent row';
  end if;
  select * into v_e from public.openai_ads_events where event_key = 'registration:' || v_u5;
  if v_e.status is distinct from 'skipped' or v_e.last_error <> 'no_consent' then
    raise exception 'case 8: event must be skipped/no_consent: %', to_jsonb(v_e);
  end if;
end;
$$;
rollback;
