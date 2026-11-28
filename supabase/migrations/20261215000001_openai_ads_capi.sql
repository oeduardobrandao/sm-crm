-- Conversions API da OpenAI (anúncios do ChatGPT), parte servidor
-- (spec docs/superpowers/specs/2026-11-28-openai-conversions-api-design.md).
--
-- Esta migration, por seções:
-- (1) ads_consent: consentimento de publicidade por usuário (granted + os dois
--     ids de clique, oppref e obref). Só existe linha para quem mandou a chave
--     ads no cadastro ou chamou set_ads_consent.
-- (2) ads_consent_pending: ponte entre os dois triggers de cadastro (user_id ->
--     ads saneado), como acquisition_pending.
-- (3) openai_ads_events: fila (outbox) dos eventos a enviar. event_key único
--     (registration:<user_id> no cadastro) torna o enfileiramento idempotente.
-- (4) ads_sanitize: o metadata vem do navegador, então nada entra sem
--     validação (granted só com JSON true; ids só string curta de caracteres
--     seguros, e descartados quando não há consentimento).
-- (5) _openai_ads_enqueue: o consentimento vale NO MOMENTO da conversão. Sem
--     consentimento o evento nasce skipped/no_consent e um aceite posterior
--     nunca o libera.
-- (6) set_ads_consent: RPC do próprio usuário (auth.uid()). Revogar zera os ids
--     e pula os eventos que ainda não saíram.
-- (7) Triggers em auth.users (stash BEFORE e registro AFTER) e em
--     auth.identities (o GoTrue copia o metadata cru em identity_data). Nomes
--     escolhidos para a ordem alfabética: aab_ads_stash roda depois de
--     aaa_acquisition_stash; zzzz_ads roda depois de zzz_acquisition e de
--     on_auth_user_created_workspace (o profile já existe). Nenhuma falha
--     aqui derruba o cadastro.
-- (8) subscription_created: trigger em workspace_subscriptions (bound_by_user_id).
-- (9) trial_started: trigger em workspaces (reverse_trial_started_at sai de nulo), só para
--     início marcado como web por start_reverse_trial(p_source, p_client).
-- (10) openai_ads_claim: purge, expiração e claim com lease para o sender.
--
-- Tabelas e funções internas só para o service_role. REVOKE nomeado de
-- anon/authenticated: REVOKE FROM PUBLIC não os remove.
--
-- Rollback: DROP TRIGGER dos três triggers devolve o cadastro ao estado
-- anterior; tabelas e funções podem ficar (start_reverse_trial(text, text) também:
-- bundles antigos chamam só com p_source).

-- (1) ads_consent
CREATE TABLE IF NOT EXISTS public.ads_consent (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted    boolean NOT NULL,
  oppref     text,
  obref      text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ads_consent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ads_consent FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ads_consent TO service_role;

-- (2) ads_consent_pending
CREATE TABLE IF NOT EXISTS public.ads_consent_pending (
  user_id    uuid PRIMARY KEY,
  ads        jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ads_consent_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ads_consent_pending FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ads_consent_pending TO service_role;

-- (3) openai_ads_events
CREATE TABLE IF NOT EXISTS public.openai_ads_events (
  id              bigserial PRIMARY KEY,
  event_key       text NOT NULL,
  event_type      text NOT NULL
                  CHECK (event_type IN ('registration_completed', 'trial_started', 'subscription_created')),
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id    uuid,
  amount_cents    int,
  currency        text,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'processing', 'sent', 'skipped', 'failed')),
  claimed_at      timestamptz,
  attempts        int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT openai_ads_events_event_key_key UNIQUE (event_key)
);

CREATE INDEX IF NOT EXISTS openai_ads_events_status_next_idx
  ON public.openai_ads_events (status, next_attempt_at);

ALTER TABLE public.openai_ads_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.openai_ads_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.openai_ads_events TO service_role;
REVOKE ALL ON SEQUENCE public.openai_ads_events_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.openai_ads_events_id_seq TO service_role;

-- (4) Saneamento. granted é true só para o JSON true (a string "true" não
-- vale). Id de clique: string de até 200 caracteres, só [A-Za-z0-9._~-].
-- Sem consentimento os ids são descartados. Entrada que não é objeto = não.
CREATE OR REPLACE FUNCTION public.ads_sanitize(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_granted boolean := false;
  v_oppref  text;
  v_obref   text;
BEGIN
  IF p IS NOT NULL AND jsonb_typeof(p) = 'object' THEN
    v_granted := COALESCE(p -> 'granted' = 'true'::jsonb, false);
    IF v_granted THEN
      IF jsonb_typeof(p -> 'oppref') = 'string'
         AND length(p ->> 'oppref') <= 200
         AND p ->> 'oppref' ~ '^[A-Za-z0-9._~-]+$' THEN
        v_oppref := p ->> 'oppref';
      END IF;
      IF jsonb_typeof(p -> 'obref') = 'string'
         AND length(p ->> 'obref') <= 200
         AND p ->> 'obref' ~ '^[A-Za-z0-9._~-]+$' THEN
        v_obref := p ->> 'obref';
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('granted', v_granted, 'oppref', v_oppref, 'obref', v_obref);
END;
$$;

REVOKE ALL ON FUNCTION public.ads_sanitize(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ads_sanitize(jsonb) TO service_role;

-- (5) Enfileira um evento com o consentimento de agora. SECURITY DEFINER: os
-- chamadores (triggers de cadastro, trial e assinatura) rodam com papéis sem
-- direito na tabela. Nunca levanta erro.
CREATE OR REPLACE FUNCTION public._openai_ads_enqueue(
  p_key text, p_type text, p_user uuid, p_workspace uuid, p_amount int, p_currency text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_granted boolean;
BEGIN
  BEGIN
    SELECT c.granted INTO v_granted FROM public.ads_consent c WHERE c.user_id = p_user;
    v_granted := COALESCE(v_granted, false);

    INSERT INTO public.openai_ads_events
      (event_key, event_type, user_id, workspace_id, amount_cents, currency, status, last_error)
    VALUES
      (p_key, p_type, p_user, p_workspace, p_amount, p_currency,
       CASE WHEN v_granted THEN 'pending' ELSE 'skipped' END,
       CASE WHEN v_granted THEN NULL ELSE 'no_consent' END)
    ON CONFLICT ON CONSTRAINT openai_ads_events_event_key_key DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'openai ads enqueue skipped for key %: %', p_key, SQLERRM;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public._openai_ads_enqueue(text, text, uuid, uuid, int, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._openai_ads_enqueue(text, text, uuid, uuid, int, text) TO service_role;

-- (6) Consentimento pelo próprio usuário (banner de cookies / configurações).
CREATE OR REPLACE FUNCTION public.set_ads_consent(
  p_granted boolean, p_oppref text, p_obref text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_s   jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  v_s := public.ads_sanitize(jsonb_build_object(
    'granted', COALESCE(p_granted, false), 'oppref', p_oppref, 'obref', p_obref));

  INSERT INTO public.ads_consent (user_id, granted, oppref, obref, updated_at)
  VALUES (v_uid, (v_s ->> 'granted')::boolean, v_s ->> 'oppref', v_s ->> 'obref', now())
  ON CONFLICT (user_id) DO UPDATE
    SET granted = EXCLUDED.granted,
        oppref = EXCLUDED.oppref,
        obref = EXCLUDED.obref,
        updated_at = now();

  IF NOT (v_s ->> 'granted')::boolean THEN
    UPDATE public.openai_ads_events
       SET status = 'skipped', last_error = 'consent_revoked'
     WHERE user_id = v_uid AND status IN ('pending', 'processing');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_ads_consent(boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_ads_consent(boolean, text, text) TO authenticated, service_role;

-- (7a) BEFORE em auth.users: tira ads do metadata (não fica legível pelo dono
-- nem viaja no access token) e, no INSERT de quem tem a chave, guarda o ads
-- saneado. O GoTrue regrava o metadata em memória (ainda com ads) logo depois
-- do INSERT: o ramo de UPDATE só remove, nunca grava pending.
CREATE OR REPLACE FUNCTION public.stash_signup_ads()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ads     jsonb;
  v_has_ads boolean := false;
BEGIN
  BEGIN
    IF jsonb_typeof(NEW.raw_user_meta_data) = 'object' AND NEW.raw_user_meta_data ? 'ads' THEN
      v_has_ads := true;
      v_ads := NEW.raw_user_meta_data -> 'ads';
      NEW.raw_user_meta_data := NEW.raw_user_meta_data - 'ads';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ads strip failed for user %: %', NEW.id, SQLERRM;
  END;

  IF TG_OP = 'INSERT' AND v_has_ads THEN
    BEGIN
      INSERT INTO public.ads_consent_pending (user_id, ads)
      VALUES (NEW.id, public.ads_sanitize(v_ads))
      ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'ads stash skipped for user %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.stash_signup_ads() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_aab_ads_stash ON auth.users;
CREATE TRIGGER on_auth_user_created_aab_ads_stash
  BEFORE INSERT OR UPDATE OF raw_user_meta_data ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.stash_signup_ads();

-- (7b) AFTER INSERT: move pending -> ads_consent ANTES de enfileirar, para o
-- evento de cadastro nascer pending (com consentimento) ou skipped. Convidado
-- (conta_id no metadata) não gera evento. Limpeza de pendings órfãos em bloco
-- próprio, depois.
CREATE OR REPLACE FUNCTION public.record_signup_ads()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ads jsonb;
  v_ws  uuid;
BEGIN
  BEGIN
    DELETE FROM public.ads_consent_pending
     WHERE user_id = NEW.id
    RETURNING ads INTO v_ads;

    IF v_ads IS NOT NULL THEN
      INSERT INTO public.ads_consent (user_id, granted, oppref, obref)
      VALUES (NEW.id, (v_ads ->> 'granted')::boolean, v_ads ->> 'oppref', v_ads ->> 'obref')
      ON CONFLICT (user_id) DO NOTHING;
    END IF;

    IF NULLIF(NEW.raw_user_meta_data ->> 'conta_id', '') IS NULL THEN
      SELECT p.conta_id INTO v_ws FROM public.profiles p WHERE p.id = NEW.id;
      PERFORM public._openai_ads_enqueue(
        'registration:' || NEW.id::text, 'registration_completed', NEW.id, v_ws, NULL, NULL);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'signup ads record skipped for user %: %', NEW.id, SQLERRM;
  END;

  BEGIN
    DELETE FROM public.ads_consent_pending
     WHERE created_at < now() - interval '1 day';
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ads pending cleanup skipped for user %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_signup_ads() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_zzzz_ads ON auth.users;
CREATE TRIGGER on_auth_user_created_zzzz_ads
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.record_signup_ads();

-- (7c) auth.identities: o GoTrue copia o metadata cru em identity_data.
-- Nunca levanta erro nem devolve NULL.
CREATE OR REPLACE FUNCTION public.strip_identity_ads()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF NEW.identity_data ? 'ads' THEN
      NEW.identity_data := NEW.identity_data - 'ads';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'identity ads strip failed for identity %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.strip_identity_ads() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_identity_ads_strip ON auth.identities;
CREATE TRIGGER on_auth_identity_ads_strip
  BEFORE INSERT OR UPDATE OF identity_data ON auth.identities
  FOR EACH ROW
  EXECUTE FUNCTION public.strip_identity_ads();

-- (8) subscription_created: enfileirado na mesma transação do bind da assinatura.
-- Só a primeira assinatura do workspace (sem ever_subscribed_at nem id anterior), por quem
-- autorizou o bind (bound_by_user_id), e nunca num switch Stripe -> Pagar.me.
ALTER TABLE public.workspace_subscriptions
  ADD COLUMN IF NOT EXISTS bound_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.workspace_subscriptions_openai_ads()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF (NEW.stripe_subscription_id IS NOT NULL OR NEW.pagarme_subscription_id IS NOT NULL)
       AND NEW.bound_by_user_id IS NOT NULL
       AND NEW.switched_from_stripe_subscription_id IS NULL
       AND (TG_OP = 'INSERT'
            OR (OLD.stripe_subscription_id IS NULL
                AND OLD.pagarme_subscription_id IS NULL
                AND OLD.ever_subscribed_at IS NULL)) THEN
      PERFORM public._openai_ads_enqueue(
        'subscription:' || NEW.workspace_id::text, 'subscription_created',
        NEW.bound_by_user_id, NEW.workspace_id, NEW.amount_cents, upper(NEW.currency));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'subscription ads enqueue skipped for workspace %: %', NEW.workspace_id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_subscriptions_openai_ads() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_workspace_subscriptions_openai_ads ON public.workspace_subscriptions;
CREATE TRIGGER trg_workspace_subscriptions_openai_ads
  AFTER INSERT OR UPDATE ON public.workspace_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.workspace_subscriptions_openai_ads();

-- (9) trial_started: enfileirado quando o teste reverso começa (reverse_trial_started_at
-- sai de nulo). Falha fechado: só quando o início veio marcado como web, isto é, quando
-- start_reverse_trial recebeu p_client = 'web' (o bundle web manda; o app iOS e bundles
-- antigos não). O app nativo nunca compartilha dado com rede de anúncios sem ATT da Apple,
-- então teste iniciado no app não é enviado. Também só com auth.uid() (o dono que chamou
-- start_reverse_trial); escrita sem usuário (service role, cron, SQL) não enfileira. Nunca
-- derruba o UPDATE do workspace.
CREATE OR REPLACE FUNCTION public.workspaces_openai_ads_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  BEGIN
    IF OLD.reverse_trial_started_at IS NULL
       AND NEW.reverse_trial_started_at IS NOT NULL
       AND v_uid IS NOT NULL
       AND current_setting('mesaas.ads_client', true) IS NOT DISTINCT FROM 'web' THEN
      PERFORM public._openai_ads_enqueue(
        'trial:' || NEW.id::text, 'trial_started', v_uid, NEW.id, NULL, NULL);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'trial ads enqueue skipped for workspace %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.workspaces_openai_ads_trial() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_workspaces_openai_ads_trial ON public.workspaces;
CREATE TRIGGER trg_workspaces_openai_ads_trial
  AFTER UPDATE OF reverse_trial_started_at ON public.workspaces
  FOR EACH ROW
  EXECUTE FUNCTION public.workspaces_openai_ads_trial();

-- (9b) start_reverse_trial ganha p_client (padrão nulo, então chamadas antigas seguem
-- iguais). Corpo idêntico ao de 20261130000001, mais a gravação de mesaas.ads_client local à
-- transação antes do UPDATE: 'web' só quando p_client = 'web', vazio em qualquer outro caso
-- (sempre grava, para um 'web' anterior na mesma transação não vazar para esta chamada). A
-- assinatura antiga sai antes: com as duas, o PostgREST não escolheria entre elas para
-- {p_source}.
DROP FUNCTION IF EXISTS public.start_reverse_trial(text);

create or replace function public.start_reverse_trial(p_source text, p_client text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ws uuid;
  w record;
  v_enabled boolean;
  v_ends timestamptz;
begin
  if v_uid is null or p_source is null or p_source not in ('signup', 'nudge') then
    return jsonb_build_object('started', false, 'ends_at', null, 'reason', 'not_eligible');
  end if;

  v_ws := get_my_conta_id();
  if v_ws is null then
    return jsonb_build_object('started', false, 'ends_at', null, 'reason', 'not_eligible');
  end if;

  perform 1 from profiles where id = v_uid for update;
  select * into w from workspaces where id = v_ws for update;
  if not found then
    return jsonb_build_object('started', false, 'ends_at', null, 'reason', 'not_eligible');
  end if;

  -- teste ja em andamento: devolve o mesmo fim (so para o dono)
  if w.plan_source = 'trial' and w.reverse_trial_started_at is not null
     and exists (select 1 from workspace_members m
                  where m.workspace_id = v_ws and m.user_id = v_uid and m.role = 'owner') then
    return jsonb_build_object('started', true, 'ends_at', w.reverse_trial_ends_at);
  end if;

  select enabled into v_enabled from _reverse_trial_switch();
  if not coalesce(v_enabled, false) then
    return jsonb_build_object('started', false, 'ends_at', null, 'reason', 'disabled');
  end if;

  if not reverse_trial_eligible(v_ws, v_uid, p_source) then
    return jsonb_build_object('started', false, 'ends_at', null, 'reason', 'not_eligible');
  end if;

  v_ends := now() + interval '14 days';

  -- lida pelo trigger trg_workspaces_openai_ads_trial (só 'web' enfileira trial_started)
  perform set_config('mesaas.ads_client', case when p_client = 'web' then 'web' else '' end, true);

  update workspaces
     set plan_id = 'pro',
         plan_source = 'trial',
         reverse_trial_started_at = now(),
         reverse_trial_ends_at = v_ends,
         reverse_trial_plan_id = 'pro',
         trial_offer_seen_at = coalesce(trial_offer_seen_at, now())
   where id = v_ws;

  update profiles
     set reverse_trial_used_at = coalesce(reverse_trial_used_at, now())
   where id = v_uid;

  return jsonb_build_object('started', true, 'ends_at', v_ends);
end;
$$;

revoke all on function public.start_reverse_trial(text, text) from public, anon;
grant execute on function public.start_reverse_trial(text, text) to authenticated, service_role;

-- (10) openai_ads_claim: o sender (edge function, service_role) reclama o lote por aqui.
-- Em ordem: (a) apaga linhas terminais com mais de 90 dias (retenção); (b) expira as não
-- terminais com mais de 6 dias e 20 horas (a janela de envio da OpenAI é de 7 dias);
-- (c) reclama até p_limit linhas due (pending com next_attempt_at vencido, ou processing
-- com lease de mais de 10 minutos) de quem ainda tem consentimento concedido. O consentimento
-- é travado FOR SHARE na mesma query, então uma revogação concorrente (set_ads_consent faz
-- UPDATE nele) espera este claim e o evento que sai já tinha consentimento válido.
-- attempts não muda aqui: quem conta tentativa é o sender.
CREATE OR REPLACE FUNCTION public.openai_ads_claim(p_limit int)
RETURNS TABLE (
  id bigint, event_key text, event_type text, user_id uuid, amount_cents int,
  currency text, occurred_at timestamptz, attempts int,
  oppref text, obref text, email text, nome text, telefone text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  DELETE FROM public.openai_ads_events x
   WHERE x.status IN ('sent', 'skipped', 'failed')
     AND x.occurred_at < now() - interval '90 days';

  UPDATE public.openai_ads_events x
     SET status = 'skipped', last_error = 'expired'
   WHERE x.status IN ('pending', 'processing')
     AND x.occurred_at < now() - interval '6 days 20 hours';

  RETURN QUERY
  WITH picked AS (
    SELECT e.id
      FROM public.openai_ads_events e
      JOIN public.ads_consent c ON c.user_id = e.user_id
     WHERE c.granted
       AND ((e.status = 'pending' AND e.next_attempt_at <= now())
            OR (e.status = 'processing' AND e.claimed_at < now() - interval '10 minutes'))
     ORDER BY e.id
     LIMIT GREATEST(COALESCE(p_limit, 0), 0)
       FOR UPDATE OF e SKIP LOCKED
       FOR SHARE OF c SKIP LOCKED
  ),
  upd AS (
    UPDATE public.openai_ads_events u
       SET status = 'processing', claimed_at = now()
      FROM picked
     WHERE u.id = picked.id
    RETURNING u.id, u.event_key, u.event_type, u.user_id, u.amount_cents,
              u.currency, u.occurred_at, u.attempts
  )
  SELECT upd.id, upd.event_key, upd.event_type, upd.user_id, upd.amount_cents,
         upd.currency, upd.occurred_at, upd.attempts,
         c.oppref, c.obref, au.email::text, p.nome::text, p.telefone::text
    FROM upd
    JOIN public.ads_consent c ON c.user_id = upd.user_id
    LEFT JOIN auth.users au ON au.id = upd.user_id
    LEFT JOIN public.profiles p ON p.id = upd.user_id
   ORDER BY upd.id;
END;
$$;

REVOKE ALL ON FUNCTION public.openai_ads_claim(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.openai_ads_claim(int) TO service_role;

-- (8) Exclusão de workspace pelo Admin: ads_consent e openai_ads_events são o
-- registro de medição de anúncios do usuário, não dado do workspace; o CASCADE
-- do login apaga as duas. Sem isto admin_delete_workspace_login_deletable as
-- trata como dado de outro cliente e mantém o login. Corpo igual ao da
-- 20261208000001, com 'openai_ads_events' na exclusão e 'ads_consent' na lista
-- de tabelas só do próprio usuário.
create or replace function public.admin_delete_workspace_login_deletable(
  p_user uuid,
  p_conta uuid,
  p_check_unscoped boolean
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  v_hit boolean;
begin
  if exists (select 1 from public.workspace_members where user_id = p_user and workspace_id <> p_conta)
     or exists (select 1 from public.platform_admins where user_id = p_user) then
    return false;
  end if;

  for r in
    select format('%I.%I', n.nspname, c.relname) as tbl,
           a.attname::text as usercol,
           (select w.attname::text from pg_attribute w
             where w.attrelid = c.oid and w.attnum > 0 and not w.attisdropped
               and w.attname in ('conta_id', 'workspace_id') and w.atttypid = 'uuid'::regtype
             order by w.attname limit 1) as wscol,
           c.relname::text as relname
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     where k.contype = 'f' and k.confdeltype = 'c'
       and k.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and cardinality(k.conkey) = 1
       and n.nspname = 'public'
       and c.relname not in ('profiles', 'workspace_members', 'platform_admins', 'openai_ads_events')
  loop
    if r.wscol is not null then
      execute format('select exists (select 1 from %s where %I = $1 and %I is distinct from $2)',
                     r.tbl, r.usercol, r.wscol)
        into v_hit using p_user, p_conta;
    elsif not p_check_unscoped or r.relname in (
        'banner_dismissals', 'crisp_contacts', 'crisp_sessions', 'kb_video_progress',
        'loops_contacts', 'notification_email_prefs', 'notification_inapp_prefs',
        'notification_push_prefs', 'popup_interactions', 'push_devices', 'ads_consent') then
      v_hit := false;
    else
      execute format('select exists (select 1 from %s where %I = $1)', r.tbl, r.usercol)
        into v_hit using p_user;
    end if;
    if v_hit then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

revoke all on function public.admin_delete_workspace_login_deletable(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_delete_workspace_login_deletable(uuid, uuid, boolean) to service_role;
