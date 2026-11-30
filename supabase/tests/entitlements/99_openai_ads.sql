\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Consentimento de anúncios e fila de eventos da OpenAI (migration 20261216000001).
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
--   9. subscription_created pelo trigger de workspace_subscriptions: INSERT com id +
--      bound_by_user_id enfileira uma linha (valor e moeda em maiúsculas); bind posterior
--      com ever_subscribed_at, troca de id, switch Stripe -> Pagar.me ou sem
--      bound_by_user_id não enfileira; segundo bind do mesmo workspace segue com uma linha.
--  10. trial_started pelo trigger de workspaces: start_reverse_trial(p_source, 'web') de um
--      dono elegível enfileira uma linha trial:<ws> do usuário; segunda chamada segue com
--      uma; sem dica (app nativo, bundle antigo) ou com dica desconhecida não enfileira
--      nada, nem logo depois de uma chamada 'web' na mesma transação; UPDATE direto como
--      service role (sem auth.uid()) não enfileira; sem consentimento do ator a linha de
--      trial e a de assinatura nascem skipped/no_consent.
--  11. openai_ads_claim: devolve só linhas due de quem tem consentimento, com email, nome e
--      telefone, marca processing; segundo claim não devolve; processing com 15 min é
--      reclamado; pending com 8 dias vira skipped/expired; sent com 100 dias é apagado;
--      authenticated e anon não executam.
--  12. openai_ads_reserve (migration 20261218000001): true só para linha processing de quem
--      tem consentimento, renovando claimed_at; false para linha pending, para id
--      inexistente, depois de set_ads_consent(false) (linha skipped) e depois de revogar e
--      conceder de novo (consentimento true, linha segue skipped); false também com a linha
--      processing e o consentimento false; authenticated e anon não executam.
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

  -- 8b. exclusão de workspace: o registro de anúncios não conta como dado de
  -- outro workspace (o login continua apagável), mas uma membership real sim.
  insert into auth.users (id, email) values (v_u6, 'ads6@example.com');
  select conta_id into v_ws from public.profiles where id = v_u6;
  insert into public.ads_consent (user_id, granted) values (v_u6, true) on conflict do nothing;
  insert into public.openai_ads_events (event_key, event_type, user_id, workspace_id)
    values ('trial:' || v_u6, 'trial_started', v_u6, gen_random_uuid());
  if not public.admin_delete_workspace_login_deletable(v_u6, v_ws, true) then
    raise exception 'case 8b: ads rows must not block login deletion';
  end if;
  insert into public.workspace_members (workspace_id, user_id, role)
    values (et_make_workspace('free'), v_u6, 'agent');
  if public.admin_delete_workspace_login_deletable(v_u6, v_ws, true) then
    raise exception 'case 8b: a membership elsewhere must still block login deletion';
  end if;
end;
$$;

-- 9. subscription_created.
do $$
declare
  v_u uuid := gen_random_uuid();
  v_ws1 uuid; v_ws2 uuid; v_ws3 uuid; v_ws4 uuid; v_ws5 uuid;
  v_e record;
  v_n bigint;
begin
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u, 'ads-sub@example.com', jsonb_build_object('empresa', 'Sub Co',
      'ads', jsonb_build_object('granted', true, 'oppref', 'opp_s')));
  v_ws1 := et_make_workspace('free');
  v_ws2 := et_make_workspace('free');
  v_ws3 := et_make_workspace('free');
  v_ws4 := et_make_workspace('free');
  v_ws5 := et_make_workspace('free');

  -- (a) INSERT com id + bound_by_user_id.
  insert into public.workspace_subscriptions (workspace_id, stripe_subscription_id, bound_by_user_id, amount_cents, currency)
    values (v_ws1, 'sub_a', v_u, 4990, 'brl');
  select * into v_e from public.openai_ads_events where event_key = 'subscription:' || v_ws1;
  if v_e.id is null or v_e.event_type <> 'subscription_created' or v_e.status <> 'pending'
     or v_e.user_id <> v_u or v_e.workspace_id <> v_ws1 then
    raise exception 'case 9a: event wrong: %', to_jsonb(v_e);
  end if;
  if v_e.amount_cents is distinct from 4990 or v_e.currency is distinct from 'BRL' then
    raise exception 'case 9a: amount/currency wrong: %', to_jsonb(v_e);
  end if;

  -- (b) row com ever_subscribed_at: bind posterior não enfileira.
  insert into public.workspace_subscriptions (workspace_id, ever_subscribed_at) values (v_ws2, now());
  update public.workspace_subscriptions
     set stripe_subscription_id = 'sub_b', bound_by_user_id = v_u where workspace_id = v_ws2;
  if exists (select 1 from public.openai_ads_events where event_key = 'subscription:' || v_ws2) then
    raise exception 'case 9b: resubscribe must not enqueue';
  end if;

  -- (c) OLD já tinha id e NEW o troca.
  insert into public.workspace_subscriptions (workspace_id, stripe_subscription_id) values (v_ws3, 'sub_c1');
  update public.workspace_subscriptions
     set stripe_subscription_id = 'sub_c2', bound_by_user_id = v_u where workspace_id = v_ws3;
  if exists (select 1 from public.openai_ads_events where event_key = 'subscription:' || v_ws3) then
    raise exception 'case 9c: id change must not enqueue';
  end if;

  -- (d) switch Stripe -> Pagar.me.
  insert into public.workspace_subscriptions (workspace_id) values (v_ws4);
  update public.workspace_subscriptions
     set pagarme_subscription_id = 'sub_d', bound_by_user_id = v_u,
         switched_from_stripe_subscription_id = 'sub_old' where workspace_id = v_ws4;
  if exists (select 1 from public.openai_ads_events where event_key = 'subscription:' || v_ws4) then
    raise exception 'case 9d: switch must not enqueue';
  end if;

  -- (e) bind sem bound_by_user_id; depois um UPDATE com ele não enfileira (OLD já tem id).
  insert into public.workspace_subscriptions (workspace_id) values (v_ws5);
  update public.workspace_subscriptions set pagarme_subscription_id = 'sub_e' where workspace_id = v_ws5;
  if exists (select 1 from public.openai_ads_events where event_key = 'subscription:' || v_ws5) then
    raise exception 'case 9e: bind without bound_by_user_id must not enqueue';
  end if;

  -- Primeiro bind por UPDATE (linha criada vazia, como o pagarme-checkout faz) enfileira.
  delete from public.workspace_subscriptions where workspace_id = v_ws5;
  insert into public.workspace_subscriptions (workspace_id) values (v_ws5);
  update public.workspace_subscriptions
     set pagarme_subscription_id = 'sub_e2', bound_by_user_id = v_u, amount_cents = 59880, currency = 'brl'
   where workspace_id = v_ws5;
  if (select count(*) from public.openai_ads_events where event_key = 'subscription:' || v_ws5) <> 1 then
    raise exception 'case 9: first bind by UPDATE must enqueue once';
  end if;

  -- (f) segundo bind do mesmo workspace: continua uma linha.
  update public.workspace_subscriptions
     set stripe_subscription_id = 'sub_a2', bound_by_user_id = v_u where workspace_id = v_ws1;
  select count(*) into v_n from public.openai_ads_events where event_key = 'subscription:' || v_ws1;
  if v_n <> 1 then raise exception 'case 9f: second bind must keep one row, got %', v_n; end if;
end;
$$;

-- 10. trial_started.
do $$
declare
  v_u uuid := gen_random_uuid();    -- web
  v_u0 uuid := gen_random_uuid();   -- sem dica
  v_uj uuid := gen_random_uuid();   -- dica desconhecida
  v_nc uuid := gen_random_uuid();
  v_ws uuid;
  v_ws0 uuid;
  v_wsj uuid;
  v_ws_nc uuid;
  v_e record;
  v_n bigint;
  v_res jsonb;
  v_x uuid;
begin
  perform et_grant_hosted_parity();
  update platform_settings
     set value = jsonb_build_object('enabled', true, 'enabled_at', now() - interval '1 hour')
   where key = 'reverse_trial_enabled';

  foreach v_x in array array[v_u, v_u0, v_uj] loop
    insert into auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
      values (v_x, v_x || '@et.test', now(), now(), jsonb_build_object('empresa', 'Trial Co',
        'ads', jsonb_build_object('granted', true, 'oppref', 'opp_t')));
    update profiles set active_workspace_id = conta_id, nome = 'Ana Silva' where id = v_x;
  end loop;
  select p.conta_id into v_ws from profiles p where p.id = v_u;
  select p.conta_id into v_ws0 from profiles p where p.id = v_u0;
  select p.conta_id into v_wsj from profiles p where p.id = v_uj;

  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := start_reverse_trial('signup', 'web');
  execute 'reset role';
  if not coalesce((v_res ->> 'started')::boolean, false) then
    raise exception 'case 10: trial did not start: %', v_res;
  end if;
  select * into v_e from public.openai_ads_events where event_key = 'trial:' || v_ws;
  if v_e.id is null or v_e.event_type <> 'trial_started' or v_e.user_id <> v_u
     or v_e.workspace_id <> v_ws or v_e.status <> 'pending' then
    raise exception 'case 10: trial event wrong: %', to_jsonb(v_e);
  end if;

  -- segunda chamada: segue uma linha.
  execute 'set local role authenticated';
  perform start_reverse_trial('signup', 'web');
  execute 'reset role';
  select count(*) into v_n from public.openai_ads_events where event_key = 'trial:' || v_ws;
  if v_n <> 1 then raise exception 'case 10: second start must keep one row, got %', v_n; end if;

  -- sem dica, na mesma transação de uma chamada 'web': o teste começa, nada é enfileirado.
  perform set_config('request.jwt.claims', json_build_object('sub', v_u0, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := start_reverse_trial('signup');
  execute 'reset role';
  if not coalesce((v_res ->> 'started')::boolean, false) then
    raise exception 'case 10: no-hint trial did not start: %', v_res;
  end if;
  if exists (select 1 from public.openai_ads_events where event_key = 'trial:' || v_ws0) then
    raise exception 'case 10: a trial start without the web hint must not enqueue';
  end if;

  -- dica desconhecida: idem.
  perform set_config('request.jwt.claims', json_build_object('sub', v_uj, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := start_reverse_trial('signup', 'ios');
  execute 'reset role';
  if not coalesce((v_res ->> 'started')::boolean, false) then
    raise exception 'case 10: junk-hint trial did not start: %', v_res;
  end if;
  if exists (select 1 from public.openai_ads_events where event_key = 'trial:' || v_wsj) then
    raise exception 'case 10: a trial start with an unknown hint must not enqueue';
  end if;

  -- UPDATE direto sem auth.uid(): nada, mesmo com a dica web.
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('mesaas.ads_client', 'web', true);
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_nc, v_nc || '@et.test', jsonb_build_object('empresa', 'Svc Co'));
  select p.conta_id into v_ws_nc from profiles p where p.id = v_nc;
  update workspaces set reverse_trial_started_at = now() where id = v_ws_nc;
  if exists (select 1 from public.openai_ads_events where event_key = 'trial:' || v_ws_nc) then
    raise exception 'case 10: service-role update must not enqueue';
  end if;

  -- ator sem consentimento (dica web): trial e assinatura nascem skipped/no_consent.
  perform set_config('request.jwt.claims', json_build_object('sub', v_nc, 'role', 'authenticated')::text, true);
  update workspaces set reverse_trial_started_at = null where id = v_ws_nc;
  update workspaces set reverse_trial_started_at = now() where id = v_ws_nc;
  select * into v_e from public.openai_ads_events where event_key = 'trial:' || v_ws_nc;
  if v_e.id is null or v_e.status <> 'skipped' or v_e.last_error <> 'no_consent' then
    raise exception 'case 10: trial without consent must be skipped/no_consent: %', to_jsonb(v_e);
  end if;
  insert into public.workspace_subscriptions (workspace_id, stripe_subscription_id, bound_by_user_id, amount_cents, currency)
    values (v_ws_nc, 'sub_nc', v_nc, 100, 'brl');
  select * into v_e from public.openai_ads_events where event_key = 'subscription:' || v_ws_nc;
  if v_e.id is null or v_e.status <> 'skipped' or v_e.last_error <> 'no_consent' then
    raise exception 'case 10: subscription without consent must be skipped/no_consent: %', to_jsonb(v_e);
  end if;
  perform set_config('mesaas.ads_client', '', true);
end;
$$;

-- 11. openai_ads_claim.
do $$
declare
  v_g uuid := gen_random_uuid();   -- com consentimento
  v_n uuid := gen_random_uuid();   -- sem consentimento
  v_ids uuid[];
  v_r record;
  v_cnt int;
  v_k text;
  v_role text;
begin
  perform set_config('request.jwt.claims', '{}', true);
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_g, 'claim-g@example.com', jsonb_build_object('empresa', 'Claim G',
      'ads', jsonb_build_object('granted', true, 'oppref', 'opp_g', 'obref', 'ob-g'))),
           (v_n, 'claim-n@example.com', jsonb_build_object('empresa', 'Claim N'));
  update profiles set nome = 'Gabi Souza', telefone = '+5511999990000' where id = v_g;
  v_ids := array[v_g, v_n];

  -- o evento de registro de v_g nasce pending e due; os de v_n são skipped.
  insert into public.openai_ads_events (event_key, event_type, user_id, status, occurred_at)
    values ('c-old:' || v_g, 'trial_started', v_g, 'pending', now() - interval '8 days'),
           ('c-sent:' || v_g, 'trial_started', v_g, 'sent', now() - interval '100 days'),
           ('c-stale:' || v_g, 'subscription_created', v_g, 'processing', now()),
           ('c-fresh:' || v_g, 'subscription_created', v_g, 'processing', now()),
           ('c-future:' || v_g, 'subscription_created', v_g, 'pending', now()),
           ('c-nc:' || v_n, 'trial_started', v_n, 'pending', now());
  update public.openai_ads_events set claimed_at = now() - interval '15 minutes' where event_key = 'c-stale:' || v_g;
  update public.openai_ads_events set claimed_at = now() - interval '1 minute' where event_key = 'c-fresh:' || v_g;
  update public.openai_ads_events set next_attempt_at = now() + interval '1 hour' where event_key = 'c-future:' || v_g;

  select count(*) into v_cnt from public.openai_ads_claim(1000) c where c.user_id = any (v_ids);
  if v_cnt <> 2 then raise exception 'case 11: first claim must return 2 rows (registration + stale), got %', v_cnt; end if;

  -- (a) o conteúdo.
  if (select count(*) from public.openai_ads_events where user_id = v_g and status = 'processing'
        and claimed_at > now() - interval '1 minute') <> 2 then
    raise exception 'case 11: claimed rows must be processing with fresh claimed_at';
  end if;
  -- (b) segundo claim: nada.
  select count(*) into v_cnt from public.openai_ads_claim(1000) c where c.user_id = any (v_ids);
  if v_cnt <> 0 then raise exception 'case 11: second claim must return none, got %', v_cnt; end if;
  -- (c) a linha de quem não consentiu nunca sai.
  if (select status from public.openai_ads_events where event_key = 'c-nc:' || v_n) <> 'pending' then
    raise exception 'case 11: row without consent must stay pending';
  end if;
  -- (d) expiração e purge.
  if (select status || '/' || last_error from public.openai_ads_events where event_key = 'c-old:' || v_g) <> 'skipped/expired' then
    raise exception 'case 11: 8-day pending must become skipped/expired';
  end if;
  if exists (select 1 from public.openai_ads_events where event_key = 'c-sent:' || v_g) then
    raise exception 'case 11: 100-day sent row must be purged';
  end if;
  -- (e) a linha ainda não due segue pending; a de lease novo segue intocada.
  if (select status from public.openai_ads_events where event_key = 'c-future:' || v_g) <> 'pending' then
    raise exception 'case 11: not-yet-due row must stay pending';
  end if;
  if (select claimed_at from public.openai_ads_events where event_key = 'c-fresh:' || v_g) > now() - interval '30 seconds' then
    raise exception 'case 11: live lease must not be reclaimed';
  end if;

  -- (f) identidade: volta uma linha com email, nome e telefone (libera a linha futura).
  update public.openai_ads_events set next_attempt_at = now() where event_key = 'c-future:' || v_g;
  select * into v_r from public.openai_ads_claim(10) c where c.user_id = v_g;
  if v_r.id is null or v_r.event_key <> 'c-future:' || v_g or v_r.event_type <> 'subscription_created'
     or v_r.oppref <> 'opp_g' or v_r.obref <> 'ob-g' or v_r.email <> 'claim-g@example.com'
     or v_r.nome <> 'Gabi Souza' or v_r.telefone <> '+5511999990000' or v_r.attempts <> 0 then
    raise exception 'case 11: claim row wrong: %', to_jsonb(v_r);
  end if;

  -- (g) p_limit respeitado.
  update public.openai_ads_events set status = 'pending' where user_id = v_g and status = 'processing';
  select count(*) into v_cnt from public.openai_ads_claim(1) c;
  if v_cnt > 1 then raise exception 'case 11: p_limit must cap the claim, got %', v_cnt; end if;

  -- (h) privilégios.
  foreach v_role in array array['authenticated', 'anon'] loop
    if has_function_privilege(v_role, 'public.openai_ads_claim(integer)', 'EXECUTE') then
      raise exception '% must not execute openai_ads_claim', v_role;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.openai_ads_claim(integer)', 'EXECUTE') then
    raise exception 'service_role must execute openai_ads_claim';
  end if;
end;
$$;
rollback;

-- 12. openai_ads_reserve.
begin;
do $$
declare
  v_u uuid := gen_random_uuid();
  v_proc bigint;
  v_pend bigint;
  v_role text;
begin
  perform set_config('request.jwt.claims', '{}', true);
  insert into auth.users (id, email, raw_user_meta_data)
    values (v_u, 'reserve@example.com', jsonb_build_object('empresa', 'Reserve',
      'ads', jsonb_build_object('granted', true)));

  insert into public.openai_ads_events (event_key, event_type, user_id, status, claimed_at)
    values ('r-proc:' || v_u, 'trial_started', v_u, 'processing', now() - interval '5 minutes')
    returning id into v_proc;
  insert into public.openai_ads_events (event_key, event_type, user_id, status)
    values ('r-pend:' || v_u, 'subscription_created', v_u, 'pending')
    returning id into v_pend;

  -- (a) processing + consentimento: true, lease renovado.
  if not public.openai_ads_reserve(v_proc) then
    raise exception 'case 12: processing row with consent must reserve';
  end if;
  if (select claimed_at from public.openai_ads_events where id = v_proc) < now() - interval '1 minute' then
    raise exception 'case 12: reserve must refresh claimed_at';
  end if;
  -- (b) pending e id inexistente: false, sem tocar na linha.
  if public.openai_ads_reserve(v_pend) or public.openai_ads_reserve(-1) then
    raise exception 'case 12: pending or unknown row must not reserve';
  end if;
  if (select claimed_at from public.openai_ads_events where id = v_pend) is not null then
    raise exception 'case 12: a refused reserve must not stamp the row';
  end if;

  -- (c) linha processing com consentimento false (sem passar pelo set_ads_consent): false.
  update public.ads_consent set granted = false where user_id = v_u;
  if public.openai_ads_reserve(v_proc) then
    raise exception 'case 12: processing row without consent must not reserve';
  end if;
  update public.ads_consent set granted = true where user_id = v_u;

  -- (d) revogação pelo usuário: a linha vira skipped e não reserva.
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  perform public.set_ads_consent(false, null, null);
  if public.openai_ads_reserve(v_proc) then
    raise exception 'case 12: revoked row must not reserve';
  end if;
  -- (e) concedeu de novo: o consentimento volta, a linha pulada não.
  perform public.set_ads_consent(true, null, null);
  if not (select granted from public.ads_consent where user_id = v_u) then
    raise exception 'case 12: setup, consent must be granted again';
  end if;
  if public.openai_ads_reserve(v_proc) then
    raise exception 'case 12: a row skipped by a revoke must not reserve after a re-grant';
  end if;
  if (select status || '/' || last_error from public.openai_ads_events where id = v_proc) <> 'skipped/consent_revoked' then
    raise exception 'case 12: the revoked row must stay skipped/consent_revoked';
  end if;
  perform set_config('request.jwt.claims', '{}', true);

  -- (f) privilégios.
  foreach v_role in array array['authenticated', 'anon'] loop
    if has_function_privilege(v_role, 'public.openai_ads_reserve(bigint)', 'EXECUTE') then
      raise exception '% must not execute openai_ads_reserve', v_role;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.openai_ads_reserve(bigint)', 'EXECUTE') then
    raise exception 'service_role must execute openai_ads_reserve';
  end if;
end;
$$;
rollback;
