-- App do Hub: login por e-mail, sem link do Hub (parte 1: códigos).
--
-- A pessoa entra só com o e-mail: hub_app_login_codes guarda o código por e-mail (sem
-- cliente), e hub_app_login_issue / hub_app_login_verify seguem hub_login_issue /
-- hub_login_verify (20261211000001) com o cliente tirado. A sessão é a mesma linha de
-- hub_sessions (por e-mail, 90 dias).
--
-- Elegível = e-mail em hub_client_people de um cliente ativo, num workspace com o Hub ligado
-- e o plano com feature_hub_portal. Um e-mail fora disso nunca tem linha em
-- hub_app_login_codes, e o teto diário (20 tentativas em 24 horas por e-mail) responde
-- igual a código errado: uma resposta própria de bloqueio revelaria quem está na lista.
--
-- Reexecutável: as partes seguintes desta migration são anexadas a este arquivo.

SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.hub_app_login_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL,
  code_hash  text NOT NULL,
  salt       text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts   int NOT NULL DEFAULT 0,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_app_login_codes_email_idx
  ON public.hub_app_login_codes (email, created_at DESC);

ALTER TABLE public.hub_app_login_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hub_app_login_codes_service_role ON public.hub_app_login_codes;
CREATE POLICY hub_app_login_codes_service_role ON public.hub_app_login_codes
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hub_app_login_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.hub_app_login_codes TO service_role;

-- true quando o e-mail (já normalizado) está na lista de um cliente ativo cujo workspace
-- tem o Hub ligado e o plano com o portal.
CREATE OR REPLACE FUNCTION public._hub_app_email_listed(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM hub_client_people p
      JOIN clientes c ON c.id = p.cliente_id
      JOIN workspaces w ON w.id = c.conta_id
     WHERE p.email = lower(btrim(coalesce(p_email, '')))
       AND c.status = 'ativo'
       AND w.hub_enabled
       -- Workspace pausado (teste reverso encerrado) está no Free: a pessoa ainda entra e vê a
       -- página de pausa, como no Hub web. O claim (_hub_app_claimable) segue estrito.
       AND (effective_plan_feature(c.conta_id, 'feature_hub_portal')
            OR public.hub_workspace_paused(c.conta_id))
  );
$$;

-- true quando o e-mail já gastou as 20 tentativas das últimas 24 horas.
-- Espera o e-mail já normalizado (lower + btrim), como as RPCs abaixo passam.
CREATE OR REPLACE FUNCTION public._hub_app_login_capped(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(sum(c.attempts), 0) >= 20
    FROM hub_app_login_codes c
   WHERE c.email = p_email
     AND c.created_at > now() - interval '24 hours';
$$;

-- ---------------------------------------------------------------------------
-- E-mail do próprio cliente (clientes.email): entra quando a lista de pessoas está vazia.
-- A pessoa é adicionada na hora da verificação (hub_app_claim_client_email), nunca na emissão.
-- auto_added_email guarda o último endereço adicionado por esse caminho: remover a pessoa
-- não a traz de volta, e o endereço deixa de ser elegível por aquele cliente. Mudar
-- clientes.email vale uma vez para o endereço novo.
-- ---------------------------------------------------------------------------

ALTER TABLE public.hub_client_people   ADD COLUMN IF NOT EXISTS auto_added boolean NOT NULL DEFAULT false;
ALTER TABLE public.hub_client_settings ADD COLUMN IF NOT EXISTS auto_added_email text;
CREATE INDEX IF NOT EXISTS clientes_email_norm_idx
  ON public.clientes (lower(btrim(email))) WHERE email IS NOT NULL;

-- Clientes que qualificam para o e-mail (já normalizado) pelo campo clientes.email.
-- Campo com dois endereços ou texto livre nunca casa com a regra de e-mail válido.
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
     AND s.auto_added_email IS DISTINCT FROM p_email;
$$;

CREATE OR REPLACE FUNCTION public._hub_app_email_eligible(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public._hub_app_email_listed(p_email)
      OR EXISTS (SELECT 1 FROM public._hub_app_claimable(lower(btrim(coalesce(p_email, '')))));
$$;

-- Adiciona a pessoa nos clientes que qualificam; devolve quantas linhas entraram.
CREATE OR REPLACE FUNCTION public.hub_app_claim_client_email(p_email text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  r record;
  v_nome text;
  v_id uuid;
  v_n integer := 0;
BEGIN
  IF char_length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RETURN 0;
  END IF;

  FOR r IN SELECT k.cliente_id, k.conta_id FROM public._hub_app_claimable(v_email) k ORDER BY k.cliente_id LOOP
    -- Mesma chave de hub_people_add/remove/set_require_login: o claim e uma edição manual se serializam.
    PERFORM pg_advisory_xact_lock(hashtextextended('hub_people:' || r.cliente_id::text, 0));

    -- Reconfere sob o lock, só para este cliente.
    IF NOT EXISTS (SELECT 1 FROM public._hub_app_claimable(v_email) k WHERE k.cliente_id = r.cliente_id) THEN
      CONTINUE;
    END IF;

    SELECT coalesce(nullif(left(btrim(c.nome), 80), ''), left(v_email, 80)) INTO v_nome
      FROM clientes c WHERE c.id = r.cliente_id;

    INSERT INTO hub_client_people (conta_id, cliente_id, nome, email, created_by, auto_added)
    VALUES (r.conta_id, r.cliente_id, v_nome, v_email, NULL, true)
    RETURNING id INTO v_id;

    INSERT INTO hub_client_settings (cliente_id, conta_id, auto_added_email)
    VALUES (r.cliente_id, r.conta_id, v_email)
    ON CONFLICT (cliente_id) DO UPDATE SET auto_added_email = EXCLUDED.auto_added_email;

    INSERT INTO audit_log (conta_id, actor_user_id, action, resource_type, resource_id, metadata)
    VALUES (r.conta_id, NULL, 'hub_people.auto_add', 'hub_client_people', v_id::text,
            jsonb_build_object('cliente_id', r.cliente_id, 'email', v_email));

    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_app_login_issue(p_email text, p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_salt  text;
BEGIN
  IF char_length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RETURN false;
  END IF;
  IF NOT public._hub_app_email_eligible(v_email) THEN
    RETURN false;
  END IF;
  IF public._hub_app_login_capped(v_email) THEN
    RETURN false;
  END IF;

  UPDATE hub_app_login_codes c
     SET used_at = now()
   WHERE c.email = v_email AND c.used_at IS NULL;

  v_salt := encode(extensions.gen_random_bytes(16), 'hex');
  INSERT INTO hub_app_login_codes (email, code_hash, salt, expires_at)
  VALUES (v_email,
          encode(sha256(convert_to(v_salt || ':' || p_code, 'UTF8')), 'hex'),
          v_salt, now() + interval '10 minutes');
  RETURN true;
END;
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
  IF NOT public._hub_app_email_listed(v_email) THEN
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
  DELETE FROM hub_sessions WHERE expires_at < now();
  DELETE FROM hub_sessions s
   WHERE NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.email = s.email);
$$;

REVOKE ALL ON FUNCTION public._hub_app_email_listed(text)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._hub_app_login_capped(text)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_app_login_issue(text, text)             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_app_login_verify(text, text, text)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_login_cleanup()                         FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._hub_app_email_listed(text)               TO service_role;
GRANT EXECUTE ON FUNCTION public._hub_app_login_capped(text)               TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_app_login_issue(text, text)           TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_app_login_verify(text, text, text)    TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_login_cleanup()                       TO service_role;

-- hub_people_list: mesmo guard e mesmos grants de 20261129000001, mais auto_added por pessoa e
-- claimable_email (o e-mail do cliente quando ele qualificaria hoje, senão null).
CREATE OR REPLACE FUNCTION public.hub_people_list(p_cliente_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text;
BEGIN
  PERFORM public._hub_people_guard(p_cliente_id);
  SELECT lower(btrim(c.email)) INTO v_email FROM clientes c WHERE c.id = p_cliente_id;
  IF v_email IS NULL OR NOT EXISTS (
       SELECT 1 FROM public._hub_app_claimable(v_email) k WHERE k.cliente_id = p_cliente_id) THEN
    v_email := NULL;
  END IF;
  RETURN jsonb_build_object(
    'require_login', coalesce((SELECT s.require_login FROM hub_client_settings s
                                WHERE s.cliente_id = p_cliente_id), false),
    'claimable_email', v_email,
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object(
                                 'id', p.id, 'nome', p.nome, 'email', p.email,
                                 'last_login_at', p.last_login_at, 'created_at', p.created_at,
                                 'auto_added', p.auto_added)
                               ORDER BY p.created_at, p.id)
                          FROM hub_client_people p WHERE p.cliente_id = p_cliente_id), '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.hub_people_list(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hub_people_list(bigint) TO authenticated;

REVOKE ALL ON FUNCTION public._hub_app_claimable(text)                FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._hub_app_email_eligible(text)           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hub_app_claim_client_email(text)        FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._hub_app_claimable(text)             TO service_role;
GRANT EXECUTE ON FUNCTION public._hub_app_email_eligible(text)        TO service_role;
GRANT EXECUTE ON FUNCTION public.hub_app_claim_client_email(text)     TO service_role;

-- ---------------------------------------------------------------------------
-- Lista de Hubs da sessão (app). NULL só para sessão desconhecida ou vencida; sessão viva sem
-- nenhum Hub devolve {"person_email": ..., "hubs": []}. Ordem dos efeitos: o claim do e-mail do
-- cliente (clientes sem lista), depois a renovação da sessão (no máximo uma vez por dia).
-- Uma linha por hub_client_people do e-mail: o Hub de um workspace pausado sai como "paused"
-- (com token) e o indisponível como "unavailable" (sem a chave token), sem barrar os outros.
-- Nunca devolve o id de hub_client_people nem o e-mail de outra pessoa.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hub_app_hubs(p_session_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT s.email INTO v_email
    FROM hub_sessions s
   WHERE s.token_hash = p_session_hash AND s.expires_at > now();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  PERFORM public.hub_app_claim_client_email(v_email);
  PERFORM public.hub_session_touch(p_session_hash);

  RETURN jsonb_build_object(
    'person_email', v_email,
    'hubs', coalesce((
      SELECT jsonb_agg(
               jsonb_build_object(
                 'cliente_id',     x.cliente_id,
                 'client_name',    x.client_name,
                 'workspace_name', x.workspace_name,
                 'workspace_slug', x.workspace_slug,
                 'brand_color',    x.brand_color,
                 'logo_url',       x.logo_url,
                 'state',          x.state)
               || CASE WHEN x.state <> 'unavailable'
                       THEN jsonb_build_object('token', x.token::text)
                       ELSE '{}'::jsonb END
               ORDER BY x.workspace_name, x.client_name, x.cliente_id)
        FROM (
          SELECT c.id AS cliente_id, c.nome AS client_name,
                 w.name AS workspace_name, w.slug AS workspace_slug,
                 w.brand_color, w.logo_url, t.token,
                 CASE
                   WHEN c.status IS DISTINCT FROM 'ativo' OR NOT w.hub_enabled
                        OR t.token IS NULL OR w.slug IS NULL THEN 'unavailable'
                   -- A pausa vem antes do plano (ordem de _shared/hub-token.ts): workspace pausado
                   -- está no Free, que pode não ter o portal.
                   WHEN public.hub_workspace_paused(c.conta_id) THEN 'paused'
                   WHEN NOT effective_plan_feature(c.conta_id, 'feature_hub_portal') THEN 'unavailable'
                   ELSE 'open'
                 END AS state
            FROM (SELECT DISTINCT p.cliente_id FROM hub_client_people p WHERE p.email = v_email) pp
            JOIN clientes c ON c.id = pp.cliente_id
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

REVOKE ALL ON FUNCTION public.hub_app_hubs(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_app_hubs(text) TO service_role;

-- Idioma do e-mail de código do app: 'en' só quando o conjunto de workspaces do e-mail
-- (os das linhas em hub_client_people mais os dos clientes que o e-mail pode reivindicar por
-- clientes.email) não é vazio e todos estão em 'en'. Qualquer outro caso (e-mail desconhecido,
-- workspaces mistos, malformado, nulo) é 'pt'. Nunca levanta erro.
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
                  SELECT k.conta_id FROM public._hub_app_claimable(v_email) k);
  RETURN CASE WHEN coalesce(v_en, false) THEN 'en' ELSE 'pt' END;
EXCEPTION WHEN OTHERS THEN
  RETURN 'pt';
END;
$$;

REVOKE ALL ON FUNCTION public.hub_app_email_lang(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_app_email_lang(text) TO service_role;

-- hub_people_remove: corpo de 20261129000001 mais um passo. Quando o e-mail removido é o do
-- próprio cliente (clientes.email), grava auto_added_email, como o claim faz: sem isso, quem a
-- agência adicionou à mão com o e-mail do cliente e depois removeu voltaria pelo claim.
-- Só auto_added_email é tocado (require_login, updated_by e updated_at ficam como estão).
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
  DELETE FROM hub_sessions s
   WHERE s.email = v_email
     AND NOT EXISTS (SELECT 1 FROM hub_client_people p WHERE p.email = s.email);

  INSERT INTO audit_log (conta_id, actor_user_id, action, resource_type, resource_id, metadata)
  VALUES (v_conta_id, auth.uid(), 'hub_people.remove', 'hub_client_people', p_person_id::text,
          jsonb_build_object('cliente_id', v_cliente_id, 'email', v_email));
END;
$$;

REVOKE ALL ON FUNCTION public.hub_people_remove(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hub_people_remove(uuid) TO authenticated;
