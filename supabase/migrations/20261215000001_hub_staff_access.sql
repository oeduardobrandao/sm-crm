-- Equipe no Hub do cliente (spec docs/superpowers/specs/ do acesso da equipe ao Hub), parte 1:
-- identidade de equipe e hub_access_context.
--
-- 1. hub_sessions.staff_only: sessão aberta só como equipe (nunca como pessoa do cliente).
-- 2. Índice do token ativo mais recente por cliente (usado pelas partes seguintes).
-- 3. Helpers só de service_role: _hub_staff_user, _hub_staff_is_member, _hub_staff_can_view.
--    Equipe = e-mail confirmado de auth.users com membership no workspace do cliente, e o
--    escopo de cliente do acesso por cliente (can_access_cliente) permitindo.
-- 4. hub_access_context recriado (mesma assinatura, STABLE, mesmos grants) com as chaves
--    staff e staff_denied. O e-mail é comparado com auth.users.email já normalizado
--    (lower/btrim no parâmetro, nunca na coluna) para usar o índice users_email_partial_key,
--    que é parcial em is_sso_user = false.

ALTER TABLE public.hub_sessions
  ADD COLUMN IF NOT EXISTS staff_only boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS client_hub_tokens_cliente_created_idx
  ON public.client_hub_tokens (cliente_id, created_at DESC) WHERE is_active;

-- uuid do usuário de equipe (confirmado, com membership em algum workspace) com esse e-mail, ou null.
CREATE OR REPLACE FUNCTION public._hub_staff_user(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id
    FROM auth.users u
   WHERE u.email = lower(btrim(p_email))
     AND u.is_sso_user = false
     AND u.email_confirmed_at IS NOT NULL
     AND u.deleted_at IS NULL
     AND (u.banned_until IS NULL OR u.banned_until <= now())
     AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.user_id = u.id)
   LIMIT 1;
$$;

-- Equipe e membro desse workspace (qualquer escopo de cliente).
CREATE OR REPLACE FUNCTION public._hub_staff_is_member(p_email text, p_conta uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM workspace_members wm
     WHERE wm.workspace_id = p_conta
       AND wm.user_id = public._hub_staff_user(p_email)
  );
$$;

-- null, ou {user_id, nome} quando o e-mail é de um membro que pode ver esse cliente.
CREATE OR REPLACE FUNCTION public._hub_staff_can_view(p_email text, p_cliente_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conta uuid;
  v_user  uuid;
  v_nome  text;
BEGIN
  SELECT c.conta_id INTO v_conta FROM clientes c WHERE c.id = p_cliente_id;
  IF v_conta IS NULL THEN RETURN NULL; END IF;
  v_user := public._hub_staff_user(p_email);
  IF v_user IS NULL THEN RETURN NULL; END IF;
  IF NOT public.can_access_cliente(v_user, v_conta, p_cliente_id) THEN RETURN NULL; END IF;

  SELECT nullif(btrim(m.nome), '') INTO v_nome
    FROM membros m
   WHERE m.crm_user_id = v_user AND m.conta_id = v_conta
   ORDER BY m.id
   LIMIT 1;
  IF v_nome IS NULL THEN
    SELECT nullif(btrim(p.nome), '') INTO v_nome FROM profiles p WHERE p.id = v_user;
  END IF;
  RETURN jsonb_build_object('user_id', v_user, 'nome', coalesce(v_nome, 'Equipe'));
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_access_context(p_cliente_id bigint, p_session_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email       text;
  v_staff_only  boolean := false;
  v_person      jsonb;
  v_staff       jsonb;
  v_denied      boolean := false;
  v_live        boolean;
BEGIN
  IF p_session_hash IS NOT NULL THEN
    SELECT s.email, s.staff_only, s.expires_at > now() INTO v_email, v_staff_only, v_live
      FROM hub_sessions s
     WHERE s.token_hash = p_session_hash;
    -- Sessão staff_only vencida (guardada 7 dias pelo hub_login_cleanup) é recusada, nunca lida
    -- como visita anônima: num Hub sem "Exigir login" a aba do CRM viraria o cliente com escrita.
    -- Sessão comum vencida segue como sem sessão.
    IF FOUND AND NOT v_live THEN
      v_denied := v_staff_only;
    ELSIF FOUND THEN
      IF NOT v_staff_only THEN
        SELECT jsonb_build_object('id', p.id, 'nome', p.nome, 'email', p.email) INTO v_person
          FROM hub_client_people p
         WHERE p.cliente_id = p_cliente_id AND p.email = v_email;
      END IF;
      IF v_person IS NULL THEN
        v_staff := public._hub_staff_can_view(v_email, p_cliente_id);
        IF v_staff IS NULL THEN
          v_denied := v_staff_only
            OR public._hub_staff_is_member(v_email, (SELECT c.conta_id FROM clientes c WHERE c.id = p_cliente_id));
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'require_login', coalesce((SELECT s.require_login FROM hub_client_settings s
                                WHERE s.cliente_id = p_cliente_id), false),
    'person', v_person,
    'staff', v_staff,
    'staff_denied', v_denied);
END;
$$;

REVOKE ALL ON FUNCTION public._hub_staff_user(text)             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._hub_staff_is_member(text, uuid)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._hub_staff_can_view(text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_access_context(bigint, text)  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._hub_staff_user(text)             TO service_role;
GRANT EXECUTE ON FUNCTION public._hub_staff_is_member(text, uuid)  TO service_role;
GRANT EXECUTE ON FUNCTION public._hub_staff_can_view(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_access_context(bigint, text)  TO service_role;

-- ---------------------------------------------------------------------------
-- Parte 2: login por e-mail e código, lista de Hubs, claim, limpeza e sessão do CRM.
-- Corpos de 20261214000001 (e 20261129000001 para hub_session_touch), mudando só o listado.
-- ---------------------------------------------------------------------------

-- Equipe também é elegível para o código (nada aqui distingue equipe de e-mail desconhecido:
-- quem emite responde sempre igual).
CREATE OR REPLACE FUNCTION public._hub_app_email_eligible(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public._hub_app_email_listed(p_email)
      OR EXISTS (SELECT 1 FROM public._hub_app_claimable(lower(btrim(coalesce(p_email, '')))))
      OR public._hub_staff_user(p_email) IS NOT NULL;
$$;

-- Membro do workspace nunca é reivindicado como pessoa do cliente pelo clientes.email dele.
-- Aqui vale qualquer membro (sem filtro de confirmado, banido, apagado ou SSO): um convidado
-- ainda sem confirmar ou um banido viraria pessoa do cliente (com escrita), e a pessoa listada
-- vence depois que ele confirma. Os filtros estritos ficam em _hub_staff_user, que dá acesso.
-- Parte de workspace_members do workspace do cliente e só então lê auth.users pelo id.
CREATE OR REPLACE FUNCTION public._hub_app_claimable(p_email text)
RETURNS TABLE (cliente_id bigint, conta_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.conta_id
    FROM clientes c
    JOIN workspaces w ON w.id = c.conta_id
    LEFT JOIN hub_client_settings s ON s.cliente_id = c.id
   WHERE p_email IS NOT NULL
     AND char_length(p_email) <= 254
     AND p_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     AND c.email IS NOT NULL
     AND lower(btrim(c.email)) = p_email
     AND c.status = 'ativo'
     AND w.hub_enabled
     AND effective_plan_feature(c.conta_id, 'feature_hub_portal')
     AND NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.cliente_id = c.id)
     AND s.auto_added_email IS DISTINCT FROM p_email
     AND NOT EXISTS (SELECT 1
                       FROM workspace_members wm
                       JOIN auth.users u ON u.id = wm.user_id
                      WHERE wm.workspace_id = c.conta_id
                        AND lower(u.email) = p_email);
$$;

-- Nunca levanta exceção para código errado: um raise desfaria o incremento de attempts.
CREATE OR REPLACE FUNCTION public.hub_app_login_verify(p_email text, p_code text, p_session_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row   hub_app_login_codes%ROWTYPE;
BEGIN
  SELECT * INTO v_row
    FROM hub_app_login_codes c
   WHERE c.email = v_email
     AND c.used_at IS NULL AND c.expires_at > now()
   ORDER BY c.created_at DESC, c.id DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  IF v_row.attempts >= 5 THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  -- Teto diário, lido sob o lock da linha acima: duas tentativas simultâneas no mesmo e-mail
  -- disputam o mesmo código vigente, então a segunda já enxerga o incremento da primeira.
  IF public._hub_app_login_capped(v_email) THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  UPDATE hub_app_login_codes SET attempts = attempts + 1 WHERE id = v_row.id;

  IF encode(sha256(convert_to(v_row.salt || ':' || coalesce(p_code, ''), 'UTF8')), 'hex')
     IS DISTINCT FROM v_row.code_hash THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  IF NOT public._hub_app_email_eligible(v_email) THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  -- E-mail do cliente com a lista vazia: a pessoa entra aqui, antes da sessão.
  PERFORM public.hub_app_claim_client_email(v_email);
  IF NOT (public._hub_app_email_listed(v_email) OR public._hub_staff_user(v_email) IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  UPDATE hub_app_login_codes SET used_at = now() WHERE id = v_row.id;
  INSERT INTO hub_sessions (token_hash, email, expires_at)
  VALUES (p_session_hash, v_email, now() + interval '90 days');
  UPDATE hub_client_people SET last_login_at = now() WHERE email = v_email;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_login_cleanup()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM hub_login_codes WHERE expires_at < now() - interval '1 day';
  DELETE FROM hub_app_login_codes WHERE expires_at < now() - interval '1 day';
  DELETE FROM hub_sessions WHERE expires_at < now() AND NOT staff_only;
  -- staff_only vencida fica 7 dias: o hub_access_context a responde como recusada (staff_denied)
  -- em vez de visita anônima.
  DELETE FROM hub_sessions WHERE staff_only AND expires_at < now() - interval '7 days';
  -- Órfãs: só sessões comuns. Uma staff_only nunca sai antes do prazo acima, mesmo que o dono
  -- deixe de ser da equipe: viva ou vencida ela responde staff_denied, e apagada viraria visita
  -- anônima, com escrita, num Hub sem "Exigir login".
  DELETE FROM hub_sessions s
   WHERE NOT s.staff_only
     AND NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.email = s.email)
     AND public._hub_staff_user(s.email) IS NULL;
$$;

-- Janela deslizante de 90 dias, renovada no máximo uma vez por dia por sessão.
-- Sessão de equipe (staff_only) vence em 12 h e nunca é renovada.
CREATE OR REPLACE FUNCTION public.hub_session_touch(p_session_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE hub_sessions
     SET last_used_at = now(), expires_at = now() + interval '90 days'
   WHERE token_hash = p_session_hash
     AND expires_at > now()
     AND NOT staff_only
     AND last_used_at < now() - interval '1 day';
$$;

-- Idioma do e-mail de código: ver 20261214000001; o conjunto também inclui os workspaces
-- dos quais o e-mail é membro (equipe).
CREATE OR REPLACE FUNCTION public.hub_app_email_lang(p_email text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_en boolean;
BEGIN
  IF v_email = '' THEN
    RETURN 'pt';
  END IF;
  SELECT bool_and(w.language = 'en')
    INTO v_en
    FROM public.workspaces w
   WHERE w.id IN (SELECT p.conta_id FROM public.hub_client_people p WHERE p.email = v_email
                  UNION
                  SELECT k.conta_id FROM public._hub_app_claimable(v_email) k
                  UNION
                  SELECT wm.workspace_id FROM public.workspace_members wm
                   WHERE wm.user_id = public._hub_staff_user(v_email));
  RETURN CASE WHEN coalesce(v_en, false) THEN 'en' ELSE 'pt' END;
EXCEPTION WHEN OTHERS THEN
  RETURN 'pt';
END;
$$;

-- Lista de Hubs da sessão (app). NULL para sessão desconhecida ou vencida e, quando só entradas
-- de equipe são pedidas (parâmetro ou sessão staff_only), para e-mail que não é equipe.
-- Entradas "client" (hub_client_people) como em 20261214000001; entradas "staff": um por
-- cliente ativo dos workspaces do membro que can_access_cliente permite. Em sessão de e-mail +
-- código, um cliente onde o e-mail é pessoa listada nunca vira entrada "staff" (lá a sessão é a
-- pessoa, com escrita, no hub_access_context): sai como "client" ou, só com entradas de equipe,
-- fica de fora. Só a sessão staff_only, que nunca é pessoa, o lista como "staff".
-- O claim só roda quando há entradas "client".
DROP FUNCTION IF EXISTS public.hub_app_hubs(text);
CREATE OR REPLACE FUNCTION public.hub_app_hubs(p_session_hash text, p_staff_entries_only boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email       text;
  v_staff_only  boolean;
  v_only        boolean;
  v_staff_user  uuid;
BEGIN
  SELECT s.email, s.staff_only INTO v_email, v_staff_only
    FROM hub_sessions s
   WHERE s.token_hash = p_session_hash AND s.expires_at > now();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_only := coalesce(p_staff_entries_only, false) OR v_staff_only;
  v_staff_user := public._hub_staff_user(v_email);
  IF v_only AND v_staff_user IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT v_only THEN
    PERFORM public.hub_app_claim_client_email(v_email);
  END IF;
  PERFORM public.hub_session_touch(p_session_hash);

  RETURN jsonb_build_object(
    'person_email', v_email,
    'staff', v_staff_user IS NOT NULL,
    'hubs', coalesce((
      SELECT jsonb_agg(
               jsonb_build_object(
                 'cliente_id',     x.cliente_id,
                 'client_name',    x.client_name,
                 'workspace_name', x.workspace_name,
                 'workspace_slug', x.workspace_slug,
                 'brand_color',    x.brand_color,
                 'logo_url',       x.logo_url,
                 'state',          x.state,
                 'role',           x.role)
               || CASE WHEN x.state <> 'unavailable'
                       THEN jsonb_build_object('token', x.token::text)
                       ELSE '{}'::jsonb END
               ORDER BY (x.role = 'staff'), x.workspace_name, x.client_name, x.cliente_id)
        FROM (
          SELECT c.id AS cliente_id, c.nome AS client_name,
                 w.name AS workspace_name, w.slug AS workspace_slug,
                 w.brand_color, w.logo_url, t.token, src.role,
                 CASE
                   WHEN c.status IS DISTINCT FROM 'ativo' OR NOT w.hub_enabled
                        OR t.token IS NULL OR w.slug IS NULL THEN 'unavailable'
                   -- A pausa vem antes do plano (ordem de _shared/hub-token.ts): workspace pausado
                   -- está no Free, que pode não ter o portal.
                   WHEN public.hub_workspace_paused(c.conta_id) THEN 'paused'
                   WHEN NOT effective_plan_feature(c.conta_id, 'feature_hub_portal') THEN 'unavailable'
                   ELSE 'open'
                 END AS state
            FROM (
              SELECT pp.cliente_id, 'client'::text AS role
                FROM (SELECT DISTINCT p.cliente_id FROM hub_client_people p WHERE p.email = v_email) pp
               WHERE NOT v_only
              UNION ALL
              SELECT c2.id, 'staff'::text
                FROM workspace_members wm
                JOIN clientes c2 ON c2.conta_id = wm.workspace_id AND c2.status = 'ativo'
               WHERE v_staff_user IS NOT NULL
                 AND wm.user_id = v_staff_user
                 AND public.can_access_cliente(v_staff_user, c2.conta_id, c2.id)
                 AND NOT (NOT v_staff_only
                          AND EXISTS (SELECT 1 FROM hub_client_people p2
                                       WHERE p2.cliente_id = c2.id AND p2.email = v_email))
            ) src
            JOIN clientes c ON c.id = src.cliente_id
            JOIN workspaces w ON w.id = c.conta_id
            LEFT JOIN LATERAL (
              SELECT h.token
                FROM client_hub_tokens h
               WHERE h.cliente_id = c.id AND h.is_active
                 AND h.expires_at > now()
               ORDER BY h.created_at DESC, h.id DESC
               LIMIT 1
            ) t ON true
        ) x
    ), '[]'::jsonb));
END;
$$;

-- Sessão de equipe criada pelo CRM ("Ver como cliente"): só o próprio usuário logado, só com o
-- e-mail dele, sempre staff_only e sempre 12 h.
CREATE OR REPLACE FUNCTION public.hub_staff_session_start(p_session_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_email text;
  v_conta uuid;
BEGIN
  IF v_uid IS NULL OR p_session_hash IS NULL OR p_session_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT lower(btrim(u.email)) INTO v_email FROM auth.users u WHERE u.id = v_uid;
  IF v_email IS NULL OR public._hub_staff_user(v_email) IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- Teto: 20 sessões staff_only vivas por usuário (a sessão é ligada ao usuário pelo e-mail).
  -- Sob lock do e-mail, para duas chamadas simultâneas não passarem juntas em 19. Antes, apaga
  -- as dele vencidas há mais de 7 dias (as mais novas o hub_access_context ainda responde como
  -- recusadas). Recusar desfaz essa limpeza junto, e o hub_login_cleanup a refaz.
  PERFORM pg_advisory_xact_lock(hashtextextended('hub_staff_session:' || v_email, 0));
  DELETE FROM hub_sessions s
   WHERE s.email = v_email AND s.staff_only AND s.expires_at < now() - interval '7 days';
  IF (SELECT count(*) FROM hub_sessions s
       WHERE s.email = v_email AND s.staff_only AND s.expires_at > now()) >= 20 THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT wm.workspace_id INTO v_conta
    FROM workspace_members wm
   WHERE wm.user_id = v_uid
   ORDER BY (wm.workspace_id = (SELECT p.active_workspace_id FROM profiles p WHERE p.id = v_uid)) DESC,
            wm.joined_at, wm.workspace_id
   LIMIT 1;

  INSERT INTO hub_sessions (token_hash, email, expires_at, staff_only)
  VALUES (p_session_hash, v_email, now() + interval '12 hours', true);

  INSERT INTO audit_log (conta_id, actor_user_id, action, resource_type, resource_id, metadata)
  VALUES (v_conta, v_uid, 'hub_staff.session_start', 'hub_sessions', NULL,
          jsonb_build_object('email', v_email));
END;
$$;

-- hub_people_remove: corpo de 20261214000001; a limpeza de sessões poupa as de equipe.
CREATE OR REPLACE FUNCTION public.hub_people_remove(p_person_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conta_id uuid;
  v_cliente_id bigint;
  v_email text;
BEGIN
  SELECT p.cliente_id INTO v_cliente_id FROM hub_client_people p WHERE p.id = p_person_id;
  IF v_cliente_id IS NULL THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  v_conta_id := public._hub_people_guard(v_cliente_id);

  PERFORM pg_advisory_xact_lock(hashtextextended('hub_people:' || v_cliente_id::text, 0));

  IF coalesce((SELECT s.require_login FROM hub_client_settings s WHERE s.cliente_id = v_cliente_id), false)
     AND (SELECT count(*) FROM hub_client_people p WHERE p.cliente_id = v_cliente_id) <= 1 THEN
    RAISE EXCEPTION 'last_person';
  END IF;

  DELETE FROM hub_client_people p WHERE p.id = p_person_id RETURNING p.email INTO v_email;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'not_found';
  END IF;

  IF EXISTS (SELECT 1 FROM clientes c WHERE c.id = v_cliente_id AND lower(btrim(c.email)) = v_email) THEN
    INSERT INTO hub_client_settings (cliente_id, conta_id, auto_added_email)
    VALUES (v_cliente_id, v_conta_id, v_email)
    ON CONFLICT (cliente_id) DO UPDATE SET auto_added_email = EXCLUDED.auto_added_email;
  END IF;

  -- A sessão é por e-mail: quem saiu da lista de todos os clientes perde o acesso já.
  -- Quem segue na lista de outro cliente mantém a sessão.
  -- Sessão de equipe fica: a staff_only nunca é apagada aqui (apagada, a aba do CRM viraria
  -- visita anônima com escrita num Hub sem "Exigir login") e a de e-mail + código de quem é da
  -- equipe segue valendo como equipe, a mesma regra do hub_login_cleanup.
  DELETE FROM hub_sessions s
   WHERE s.email = v_email
     AND NOT s.staff_only
     AND NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.email = s.email)
     AND public._hub_staff_user(s.email) IS NULL;

  INSERT INTO audit_log (conta_id, actor_user_id, action, resource_type, resource_id, metadata)
  VALUES (v_conta_id, auth.uid(), 'hub_people.remove', 'hub_client_people', p_person_id::text,
          jsonb_build_object('cliente_id', v_cliente_id, 'email', v_email));
END;
$$;

REVOKE ALL ON FUNCTION public._hub_app_email_eligible(text)                FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._hub_app_claimable(text)                     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_app_login_verify(text, text, text)       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_login_cleanup()                          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_session_touch(text)                      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_app_email_lang(text)                     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_app_hubs(text, boolean)                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_staff_session_start(text)                FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._hub_app_email_eligible(text)             TO service_role;
GRANT EXECUTE ON FUNCTION public._hub_app_claimable(text)                  TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_app_login_verify(text, text, text)    TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_login_cleanup()                       TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_session_touch(text)                   TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_app_email_lang(text)                  TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_app_hubs(text, boolean)               TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_staff_session_start(text)             TO authenticated;
REVOKE ALL ON FUNCTION public.hub_people_remove(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hub_people_remove(uuid) TO authenticated;
