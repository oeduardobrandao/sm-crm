-- Automação de resposta a story -> DM no Instagram: RPCs.
-- Spec: docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md
-- ("Dados > RPCs" e "Envio"). Depende das colunas de 20261221000001.
--
-- Os corpos vêm das definições vigentes; só muda o que depende do gatilho:
--   claim_automation_send                   20260815000004 (espelhada, não alterada)
--   claim_retryable_automation_sends        20260901101000
--   fail_ineligible_automation_sends        20260815000007
--   instagram_automation_contact_source,
--   rebuild_... e sync_...                  20261009000001
--   list_instagram_automation_contacts      20261009000002
-- Conferidas e sem mudança: mark_automation_dm_sent (só usa o id do send),
-- snapshot_instagram_automation_contacts (só chama o rebuild) e
-- instagram_automation_contact_counts (agrega por automação).
--
-- Toda função recriada por DROP + CREATE revoga anon e authenticated pelo nome: no
-- hosted o default ACL dá EXECUTE a eles em função nova.

-- ---------------------------------------------------------------------------
-- Claim de story: espelho de claim_automation_send, com a chave em message_mid.
-- Mesmo advisory lock (automation, pessoa) e mesmo cooldown; a exclusão da própria
-- linha é por message_mid.
-- ---------------------------------------------------------------------------
CREATE FUNCTION claim_story_automation_send(
  p_message_mid text,
  p_automation_id uuid,
  p_conta_id uuid,
  p_story_media_id text,
  p_sender_id text,
  p_sender_username text,
  p_text text,
  p_message_at timestamptz,
  p_cooldown_hours int DEFAULT 24
) RETURNS TABLE (send_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtext('instagram_automation_sends'),
    hashtext(p_automation_id::text || ':' || coalesce(p_sender_id, ''))
  );

  -- Um envio em voo (processing/retry) reserva o cooldown; se ele falhar no fim,
  -- perdemos um DM da segunda resposta, o que é preferível a DM duplicada.
  IF p_sender_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM instagram_automation_sends s
    WHERE s.automation_id = p_automation_id
      AND s.commenter_id = p_sender_id
      AND coalesce(s.message_mid, '') <> p_message_mid
      AND (s.dm_status = 'sent' OR s.status IN ('processing', 'retry'))
      AND s.created_at > now() - make_interval(hours => p_cooldown_hours)
  ) THEN
    INSERT INTO instagram_automation_sends
      (trigger_kind, message_mid, automation_id, conta_id, media_id, commenter_id,
       commenter_username, comment_text, comment_created_at, status, skip_reason)
    VALUES
      ('story_reply', p_message_mid, p_automation_id, p_conta_id, p_story_media_id, p_sender_id,
       p_sender_username, p_text, p_message_at, 'skipped', 'cooldown')
    ON CONFLICT (message_mid) DO NOTHING;
    RETURN QUERY SELECT NULL::uuid, 'cooldown'::text;
    RETURN;
  END IF;

  INSERT INTO instagram_automation_sends
    (trigger_kind, message_mid, automation_id, conta_id, media_id, commenter_id,
     commenter_username, comment_text, comment_created_at, status, processing_at)
  VALUES
    ('story_reply', p_message_mid, p_automation_id, p_conta_id, p_story_media_id, p_sender_id,
     p_sender_username, p_text, p_message_at, 'processing', now())
  ON CONFLICT (message_mid) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 'duplicate'::text;
  ELSE
    RETURN QUERY SELECT v_id, 'claimed'::text;
  END IF;
END $$;

REVOKE ALL ON FUNCTION claim_story_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_story_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int) TO service_role;

-- ---------------------------------------------------------------------------
-- Retry: assinatura exigida e janela por gatilho (comentário 7 dias, story 24 h).
-- message_mid e trigger_kind no fim do RETURNS TABLE -> DROP + CREATE; o cron antigo
-- ignora as colunas extras. Elegibilidade e janela são o complemento exato das de
-- fail_ineligible_automation_sends: mudou uma, mude a outra.
-- ---------------------------------------------------------------------------
DROP FUNCTION claim_retryable_automation_sends(int);

CREATE FUNCTION claim_retryable_automation_sends(p_limit int DEFAULT 25)
RETURNS TABLE (
  send_id uuid,
  comment_id text,
  automation_id uuid,
  conta_id uuid,
  media_id text,
  commenter_id text,
  comment_created_at timestamptz,
  dm_status text,
  public_reply_status text,
  public_reply_text text,
  attempts int,
  encrypted_access_token text,
  instagram_user_id text,
  message_mid text,
  trigger_kind text
) LANGUAGE sql SECURITY DEFINER AS $$
  WITH claimed AS (
    SELECT s.id
      FROM instagram_automation_sends s
      JOIN instagram_comment_automations a ON a.id = s.automation_id
      JOIN instagram_accounts ia
        ON ia.client_id = a.client_id
       AND ia.authorization_status = 'active'
       AND ((s.trigger_kind = 'comment' AND ia.comments_subscribed_at IS NOT NULL)
         OR (s.trigger_kind = 'story_reply' AND ia.messages_subscribed_at IS NOT NULL))
       AND 'instagram_business_manage_comments' = ANY (ia.permissions)
       AND 'instagram_business_manage_messages' = ANY (ia.permissions)
     WHERE ((s.status = 'retry' AND s.next_attempt_at <= now())
         OR (s.status = 'processing' AND s.processing_at < now() - interval '10 minutes'))
       AND s.comment_created_at > now() - CASE s.trigger_kind
             WHEN 'story_reply' THEN interval '24 hours' ELSE interval '7 days' END
       FOR UPDATE OF s SKIP LOCKED
     LIMIT p_limit
  ), updated AS (
    UPDATE instagram_automation_sends
       SET status = 'processing', processing_at = now()
     WHERE id IN (SELECT id FROM claimed)
    RETURNING *
  )
  SELECT u.id, u.comment_id, u.automation_id, u.conta_id, u.media_id,
         u.commenter_id, u.comment_created_at, u.dm_status,
         u.public_reply_status, u.public_reply_text, u.attempts,
         ia.encrypted_access_token, ia.instagram_user_id,
         u.message_mid, u.trigger_kind
    FROM updated u
    JOIN instagram_comment_automations a ON a.id = u.automation_id
    JOIN instagram_accounts ia ON ia.client_id = a.client_id
$$;

REVOKE ALL ON FUNCTION claim_retryable_automation_sends(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_retryable_automation_sends(int) TO service_role;

CREATE OR REPLACE FUNCTION fail_ineligible_automation_sends()
RETURNS int LANGUAGE sql SECURITY DEFINER AS $$
  WITH failed AS (
    UPDATE instagram_automation_sends s
    SET status = 'failed',
        error_code = CASE
          WHEN s.comment_created_at <= now() - CASE s.trigger_kind
              WHEN 'story_reply' THEN interval '24 hours' ELSE interval '7 days' END
            THEN 'reply_window_expired'
          ELSE 'account_unauthorized'
        END
    WHERE ((s.status = 'retry' AND s.next_attempt_at <= now())
        OR (s.status = 'processing' AND s.processing_at < now() - interval '10 minutes'))
      AND (
        s.comment_created_at <= now() - CASE s.trigger_kind
          WHEN 'story_reply' THEN interval '24 hours' ELSE interval '7 days' END
        OR NOT EXISTS (
          SELECT 1
          FROM instagram_comment_automations a
          JOIN instagram_accounts ia ON ia.client_id = a.client_id
          WHERE a.id = s.automation_id
            AND ia.authorization_status = 'active'
            AND ((s.trigger_kind = 'comment' AND ia.comments_subscribed_at IS NOT NULL)
              OR (s.trigger_kind = 'story_reply' AND ia.messages_subscribed_at IS NOT NULL))
            AND 'instagram_business_manage_comments' = ANY (ia.permissions)
            AND 'instagram_business_manage_messages' = ANY (ia.permissions)
        )
      )
    RETURNING 1
  )
  SELECT count(*)::int FROM failed;
$$;

REVOKE ALL ON FUNCTION fail_ineligible_automation_sends() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fail_ineligible_automation_sends() TO service_role;

-- ---------------------------------------------------------------------------
-- Contatos: a origem (trigger_kind) do send segue para o link contato x automação.
-- ---------------------------------------------------------------------------
DROP FUNCTION instagram_automation_contact_source(uuid, uuid);

CREATE FUNCTION instagram_automation_contact_source(
  p_conta_id uuid, p_automation_id uuid)
RETURNS TABLE (
  conta_id uuid, client_id bigint, automation_id uuid, automation_name text,
  commenter_id text, commenter_username text, comment_text text,
  comment_created_at timestamptz, reached boolean, trigger_kind text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.conta_id, a.client_id, s.automation_id, a.name,
         s.commenter_id, s.commenter_username, s.comment_text,
         s.comment_created_at, (s.dm_status IS NOT DISTINCT FROM 'sent'),
         s.trigger_kind
    FROM instagram_automation_sends s
    JOIN instagram_comment_automations a ON a.id = s.automation_id
   WHERE s.commenter_id IS NOT NULL
     AND (p_automation_id IS NULL OR s.automation_id = p_automation_id)
     AND (p_conta_id IS NULL OR s.conta_id = p_conta_id);
$$;

REVOKE ALL ON FUNCTION instagram_automation_contact_source(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION instagram_automation_contact_source(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION rebuild_instagram_automation_contacts(
  p_conta_id uuid DEFAULT NULL, p_automation_id uuid DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_touched int;
BEGIN
  -- 1. Esqueleto dos contatos que faltam.
  INSERT INTO instagram_automation_contacts
    (conta_id, client_id, commenter_id, first_interaction_at, last_interaction_at)
  SELECT src.conta_id, src.client_id, src.commenter_id,
         min(src.comment_created_at), max(src.comment_created_at)
    FROM instagram_automation_contact_source(p_conta_id, p_automation_id) src
   GROUP BY src.conta_id, src.client_id, src.commenter_id
  ON CONFLICT (client_id, commenter_id) DO NOTHING;

  -- 2. Links das automações vivas: valor exato a partir dos sends.
  WITH src AS (
    SELECT * FROM instagram_automation_contact_source(p_conta_id, p_automation_id)
  ), agg AS (
    SELECT src.conta_id, src.client_id, src.automation_id, src.commenter_id,
           min(src.comment_created_at) AS f, max(src.comment_created_at) AS l,
           count(*)::int AS n, bool_or(src.reached) AS r
      FROM src GROUP BY 1, 2, 3, 4
  ), latest AS (
    SELECT DISTINCT ON (src.automation_id, src.commenter_id)
           src.automation_id, src.commenter_id, src.automation_name, src.comment_text,
           src.trigger_kind
      FROM src ORDER BY src.automation_id, src.commenter_id, src.comment_created_at DESC
  )
  INSERT INTO instagram_automation_contact_automations AS t
    (contact_id, conta_id, automation_id, automation_name, first_interaction_at,
     last_interaction_at, interactions_count, reached, last_comment_text, trigger_kind)
  SELECT c.id, agg.conta_id, agg.automation_id, latest.automation_name, agg.f, agg.l,
         agg.n, agg.r, latest.comment_text, latest.trigger_kind
    FROM agg
    JOIN latest USING (automation_id, commenter_id)
    JOIN instagram_automation_contacts c
      ON c.client_id = agg.client_id AND c.commenter_id = agg.commenter_id
  ON CONFLICT (contact_id, automation_id) DO UPDATE SET
    automation_name = EXCLUDED.automation_name,
    first_interaction_at = EXCLUDED.first_interaction_at,
    last_interaction_at = EXCLUDED.last_interaction_at,
    interactions_count = EXCLUDED.interactions_count,
    reached = EXCLUDED.reached,
    last_comment_text = EXCLUDED.last_comment_text,
    trigger_kind = EXCLUDED.trigger_kind;

  -- 3. Contatos tocados: agregados a partir de TODOS os seus links (inclusive
  --    de automações excluídas).
  WITH src AS (
    SELECT * FROM instagram_automation_contact_source(p_conta_id, p_automation_id)
  ), touched AS (
    SELECT DISTINCT c.id
      FROM src JOIN instagram_automation_contacts c
        ON c.client_id = src.client_id AND c.commenter_id = src.commenter_id
  ), agg AS (
    SELECT l.contact_id, min(l.first_interaction_at) AS f, max(l.last_interaction_at) AS la,
           sum(l.interactions_count)::int AS n, bool_or(l.reached) AS r
      FROM instagram_automation_contact_automations l
     WHERE l.contact_id IN (SELECT id FROM touched)
     GROUP BY l.contact_id
  ), latest_link AS (
    SELECT DISTINCT ON (l.contact_id) l.contact_id, l.automation_id, l.automation_name, l.last_comment_text
      FROM instagram_automation_contact_automations l
     WHERE l.contact_id IN (SELECT id FROM touched)
     ORDER BY l.contact_id, l.last_interaction_at DESC
  ), latest_user AS (
    SELECT DISTINCT ON (src.client_id, src.commenter_id)
           src.client_id, src.commenter_id, src.commenter_username AS u, src.comment_created_at AS at
      FROM src WHERE src.commenter_username IS NOT NULL
     ORDER BY src.client_id, src.commenter_id, src.comment_created_at DESC
  )
  UPDATE instagram_automation_contacts c SET
    first_interaction_at = agg.f,
    last_interaction_at = agg.la,
    interactions_count = agg.n,
    reached = agg.r,
    last_comment_text = ll.last_comment_text,
    last_automation_id = ll.automation_id,
    last_automation_name = ll.automation_name,
    commenter_username = coalesce(
      (SELECT CASE WHEN lu.at >= c.last_interaction_at OR c.commenter_username IS NULL
                   THEN lu.u ELSE c.commenter_username END
         FROM latest_user lu
        WHERE lu.client_id = c.client_id AND lu.commenter_id = c.commenter_id),
      c.commenter_username),
    updated_at = now()
  FROM agg JOIN latest_link ll USING (contact_id)
  WHERE c.id = agg.contact_id;
  GET DIAGNOSTICS v_touched = ROW_COUNT;
  RETURN v_touched;
END $$;

REVOKE ALL ON FUNCTION rebuild_instagram_automation_contacts(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rebuild_instagram_automation_contacts(uuid, uuid) TO service_role;

-- O ON CONFLICT do link não mexe em trigger_kind: o gatilho da automação é imutável.
CREATE OR REPLACE FUNCTION sync_instagram_automation_contact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_client bigint;
  v_name text;
  v_contact uuid;
  v_reached boolean;
BEGIN
  BEGIN
    SELECT a.client_id, a.name INTO v_client, v_name
      FROM instagram_comment_automations a WHERE a.id = NEW.automation_id;
    IF v_client IS NULL THEN
      RETURN NULL;
    END IF;

    IF TG_OP = 'INSERT' THEN
      v_reached := NEW.dm_status IS NOT DISTINCT FROM 'sent';

      -- Contato primeiro, link depois (mesma ordem de lock nos dois ramos).
      INSERT INTO instagram_automation_contacts AS t
        (conta_id, client_id, commenter_id, commenter_username, first_interaction_at,
         last_interaction_at, interactions_count, reached, last_comment_text,
         last_automation_id, last_automation_name)
      VALUES
        (NEW.conta_id, v_client, NEW.commenter_id, NEW.commenter_username,
         NEW.comment_created_at, NEW.comment_created_at, 1, v_reached, NEW.comment_text,
         NEW.automation_id, v_name)
      ON CONFLICT (client_id, commenter_id) DO UPDATE SET
        interactions_count = t.interactions_count + 1,
        first_interaction_at = least(t.first_interaction_at, EXCLUDED.first_interaction_at),
        last_interaction_at = greatest(t.last_interaction_at, EXCLUDED.last_interaction_at),
        commenter_username = CASE WHEN EXCLUDED.last_interaction_at >= t.last_interaction_at
          THEN coalesce(EXCLUDED.commenter_username, t.commenter_username)
          ELSE coalesce(t.commenter_username, EXCLUDED.commenter_username) END,
        last_comment_text = CASE WHEN EXCLUDED.last_interaction_at >= t.last_interaction_at
          THEN EXCLUDED.last_comment_text ELSE t.last_comment_text END,
        last_automation_id = CASE WHEN EXCLUDED.last_interaction_at >= t.last_interaction_at
          THEN EXCLUDED.last_automation_id ELSE t.last_automation_id END,
        last_automation_name = CASE WHEN EXCLUDED.last_interaction_at >= t.last_interaction_at
          THEN EXCLUDED.last_automation_name ELSE t.last_automation_name END,
        reached = t.reached OR EXCLUDED.reached,
        updated_at = now()
      RETURNING id INTO v_contact;

      INSERT INTO instagram_automation_contact_automations AS t
        (contact_id, conta_id, automation_id, automation_name, first_interaction_at,
         last_interaction_at, interactions_count, reached, last_comment_text, trigger_kind)
      VALUES
        (v_contact, NEW.conta_id, NEW.automation_id, v_name, NEW.comment_created_at,
         NEW.comment_created_at, 1, v_reached, NEW.comment_text, NEW.trigger_kind)
      ON CONFLICT (contact_id, automation_id) DO UPDATE SET
        interactions_count = t.interactions_count + 1,
        first_interaction_at = least(t.first_interaction_at, EXCLUDED.first_interaction_at),
        last_interaction_at = greatest(t.last_interaction_at, EXCLUDED.last_interaction_at),
        last_comment_text = CASE WHEN EXCLUDED.last_interaction_at >= t.last_interaction_at
          THEN EXCLUDED.last_comment_text ELSE t.last_comment_text END,
        automation_name = EXCLUDED.automation_name,
        reached = t.reached OR EXCLUDED.reached;
    ELSE
      -- UPDATE: o WHEN do trigger garante a virada de dm_status para 'sent'.
      SELECT c.id INTO v_contact FROM instagram_automation_contacts c
       WHERE c.client_id = v_client AND c.commenter_id = NEW.commenter_id;
      IF v_contact IS NULL THEN
        RETURN NULL;
      END IF;
      UPDATE instagram_automation_contacts SET reached = true, updated_at = now()
       WHERE id = v_contact AND NOT reached;
      UPDATE instagram_automation_contact_automations SET reached = true
       WHERE contact_id = v_contact AND automation_id = NEW.automation_id AND NOT reached;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'sync_instagram_automation_contact: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION sync_instagram_automation_contact() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Lista de contatos: p_origin (no fim, com DEFAULT: o CRM antigo chama por nome sem
-- ele) e origins, as origens do contato inteiro mesmo com filtro de automação.
-- Assinatura nova -> DROP + CREATE: duas sobrecargas deixariam a chamada sem
-- p_origin ambígua. Segue SECURITY INVOKER, com a RLS das tabelas.
-- ---------------------------------------------------------------------------
DROP FUNCTION list_instagram_automation_contacts(bigint, uuid, timestamptz, timestamptz, boolean, text, int, int, boolean, timestamptz, uuid);

CREATE FUNCTION list_instagram_automation_contacts(
  p_client_id      bigint      DEFAULT NULL,
  p_automation_id  uuid        DEFAULT NULL,
  p_from           timestamptz DEFAULT NULL,
  p_to             timestamptz DEFAULT NULL,
  p_reached_only   boolean     DEFAULT true,
  p_search         text        DEFAULT NULL,
  p_limit          int         DEFAULT 50,
  p_offset         int         DEFAULT 0,
  p_export         boolean     DEFAULT false,
  p_cursor_at      timestamptz DEFAULT NULL,
  p_cursor_id      uuid        DEFAULT NULL,
  p_origin         text        DEFAULT NULL)
RETURNS TABLE (
  id uuid, client_id bigint, commenter_username text,
  first_interaction_at timestamptz, last_interaction_at timestamptz,
  interactions_count int, reached boolean, last_comment_text text,
  automation_id uuid, automation_name text, automation_deleted boolean,
  created_at timestamptz, origins text[], total_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH base AS (
    SELECT c.id, c.client_id, c.commenter_username, c.created_at,
           CASE WHEN p_automation_id IS NULL THEN c.first_interaction_at ELSE l.first_interaction_at END AS first_interaction_at,
           CASE WHEN p_automation_id IS NULL THEN c.last_interaction_at ELSE l.last_interaction_at END AS last_interaction_at,
           CASE WHEN p_automation_id IS NULL THEN c.interactions_count ELSE l.interactions_count END AS interactions_count,
           CASE WHEN p_automation_id IS NULL THEN c.reached ELSE l.reached END AS reached,
           CASE WHEN p_automation_id IS NULL THEN c.last_comment_text ELSE l.last_comment_text END AS last_comment_text,
           CASE WHEN p_automation_id IS NULL THEN c.last_automation_id ELSE l.automation_id END AS automation_id,
           CASE WHEN p_automation_id IS NULL THEN c.last_automation_name ELSE l.automation_name END AS automation_name
      FROM instagram_automation_contacts c
      LEFT JOIN instagram_automation_contact_automations l
        ON p_automation_id IS NOT NULL AND l.contact_id = c.id AND l.automation_id = p_automation_id
     WHERE (p_automation_id IS NULL OR l.contact_id IS NOT NULL)
       AND (p_client_id IS NULL OR c.client_id = p_client_id)
  ), filtered AS (
    SELECT b.* FROM base b
     WHERE (NOT coalesce(p_reached_only, true) OR b.reached)
       AND (p_from IS NULL OR b.last_interaction_at >= p_from)
       AND (p_to IS NULL OR b.last_interaction_at < p_to)
       AND (coalesce(p_search, '') = ''
            OR b.commenter_username ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       -- Mesmo que p_origin = ANY(origins), antes do count do total.
       AND (p_origin IS NULL OR EXISTS (
            SELECT 1 FROM instagram_automation_contact_automations lk
             WHERE lk.contact_id = b.id AND lk.trigger_kind = p_origin))
  ), counted AS (
    SELECT f.*, count(*) OVER () AS total_count FROM filtered f
  )
  SELECT x.id, x.client_id, x.commenter_username, x.first_interaction_at, x.last_interaction_at,
         x.interactions_count, x.reached, x.last_comment_text, x.automation_id, x.automation_name,
         (x.automation_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM instagram_comment_automations a WHERE a.id = x.automation_id)) AS automation_deleted,
         x.created_at,
         coalesce((SELECT array_agg(DISTINCT lk.trigger_kind ORDER BY lk.trigger_kind)
                     FROM instagram_automation_contact_automations lk
                    WHERE lk.contact_id = x.id), '{}'::text[]) AS origins,
         x.total_count
    FROM counted x
   WHERE NOT coalesce(p_export, false) OR p_cursor_at IS NULL
      OR (x.created_at, x.id) > (p_cursor_at, p_cursor_id)
   ORDER BY
     CASE WHEN coalesce(p_export, false) THEN x.created_at END ASC,
     CASE WHEN coalesce(p_export, false) THEN x.id END ASC,
     CASE WHEN NOT coalesce(p_export, false) THEN x.last_interaction_at END DESC,
     CASE WHEN NOT coalesce(p_export, false) THEN x.id END DESC
   LIMIT greatest(1, least(coalesce(p_limit, 50), 500))
  OFFSET CASE WHEN coalesce(p_export, false) THEN 0 ELSE greatest(0, coalesce(p_offset, 0)) END;
$$;

REVOKE ALL ON FUNCTION list_instagram_automation_contacts(bigint, uuid, timestamptz, timestamptz, boolean, text, int, int, boolean, timestamptz, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION list_instagram_automation_contacts(bigint, uuid, timestamptz, timestamptz, boolean, text, int, int, boolean, timestamptz, uuid, text) TO authenticated, service_role;
