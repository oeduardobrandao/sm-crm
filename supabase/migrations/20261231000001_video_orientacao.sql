-- Vertical and horizontal video. tipo stays 'reels'; orientation is its own column on
-- posts and linha editorial items.

ALTER TABLE public.workflow_posts
  ADD COLUMN video_orientacao text NOT NULL DEFAULT 'vertical'
  CONSTRAINT workflow_posts_video_orientacao_check
  CHECK (video_orientacao IN ('vertical', 'horizontal'));

ALTER TABLE public.linha_editorial_itens
  ADD COLUMN video_orientacao text NOT NULL DEFAULT 'vertical'
  CONSTRAINT linha_editorial_itens_video_orientacao_check
  CHECK (video_orientacao IN ('vertical', 'horizontal'));

-- Only reels can be horizontal.
CREATE OR REPLACE FUNCTION public.normalize_video_orientacao()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.tipo <> 'reels' THEN NEW.video_orientacao := 'vertical'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workflow_posts_video_orientacao
  BEFORE INSERT OR UPDATE ON public.workflow_posts
  FOR EACH ROW EXECUTE FUNCTION public.normalize_video_orientacao();
-- Must sort before linha_item_guard, which compares the final value.
CREATE TRIGGER linha_editorial_itens_a0_video_orientacao
  BEFORE INSERT OR UPDATE ON public.linha_editorial_itens
  FOR EACH ROW EXECUTE FUNCTION public.normalize_video_orientacao();
GRANT INSERT (video_orientacao), UPDATE (video_orientacao)
  ON public.linha_editorial_itens TO authenticated;

-- _clone_post_row from 20261111000001, plus video_orientacao.
CREATE OR REPLACE FUNCTION public._clone_post_row(
  p_conta              uuid,
  p_src_post_id        bigint,
  p_target_workflow_id bigint,
  p_to_rascunho        boolean,
  p_option_map         jsonb,
  p_solo               boolean
) RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  s          workflow_posts%ROWTYPE;
  v_status   text;
  v_custom   uuid;
  v_ordem    integer;
  v_board    double precision := NULL;
  v_next     double precision;
  v_mid      double precision;
  v_new      bigint;
  pp         post_processes%ROWTYPE;
  v_proc     bigint;
  v_pos      integer;
  v_prev     text := current_setting('app.post_targets_sync', true);
  v_derived  text;
BEGIN
  SELECT * INTO s FROM workflow_posts WHERE id = p_src_post_id AND conta_id = p_conta;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_to_rascunho THEN
    v_status := 'rascunho';            v_custom := NULL;
  ELSIF s.status IN ('agendado', 'postado', 'falha_publicacao') THEN
    v_status := 'aprovado_cliente';    v_custom := NULL;
  ELSE
    v_status := s.status;              v_custom := s.custom_status_id;
  END IF;

  IF p_solo THEN
    -- Logo depois do original. Avulso nao tem irmaos ordenados (createAvulsoPost
    -- grava ordem 0), entao so posts de fluxo empurram os seguintes.
    v_ordem := s.ordem + CASE WHEN s.workflow_id IS NULL THEN 0 ELSE 1 END;
    IF s.workflow_id IS NOT NULL THEN
      UPDATE workflow_posts
         SET ordem = ordem + 1
       WHERE conta_id = p_conta AND workflow_id = s.workflow_id AND ordem > s.ordem;
    END IF;

    -- Quadro de Publicacoes: so ranqueia quando o original tem ranque e o clone
    -- cai na MESMA coluna (mesmo status e status customizado). Senao, null:
    -- entra na cauda automatica da coluna (postsBoardOrder.ts).
    IF s.board_ordem IS NOT NULL
       AND v_status = s.status
       AND v_custom IS NOT DISTINCT FROM s.custom_status_id THEN
      SELECT min(wp.board_ordem) INTO v_next
        FROM workflow_posts wp
       WHERE wp.conta_id = p_conta
         AND wp.status = v_status
         AND wp.custom_status_id IS NOT DISTINCT FROM v_custom
         AND wp.board_ordem > s.board_ordem;
      IF v_next IS NULL THEN
        v_board := s.board_ordem + 1024;
      ELSE
        v_mid := (s.board_ordem + v_next) / 2;
        IF v_mid > s.board_ordem AND v_mid < v_next THEN
          v_board := v_mid;
        END IF;
      END IF;
    END IF;
  ELSE
    v_ordem := s.ordem;
  END IF;

  INSERT INTO workflow_posts (
    workflow_id, conta_id, cliente_id, titulo, conteudo, conteudo_plain, tipo,
    ordem, status, custom_status_id, responsavel_id, platform, ig_caption,
    music_note, cover_url, tiktok_caption, tiktok_title, tiktok_settings,
    ig_trial_strategy, ig_collaborators, ig_user_tags, is_express, scheduled_at, board_ordem,
    created_via, video_orientacao)
  VALUES (
    p_target_workflow_id, p_conta, s.cliente_id,
    s.titulo || CASE WHEN p_solo THEN ' (cópia)' ELSE '' END,
    s.conteudo, s.conteudo_plain, s.tipo,
    v_ordem, v_status, v_custom, s.responsavel_id, s.platform, s.ig_caption,
    s.music_note, s.cover_url, s.tiktok_caption, s.tiktok_title, s.tiktok_settings,
    s.ig_trial_strategy, s.ig_collaborators, s.ig_user_tags, s.is_express, s.scheduled_at, v_board,
    'human', s.video_orientacao)
  RETURNING id INTO v_new;

  -- Destinos da origem (P1): troca os que z6 semeou pelo quadro pelos da
  -- origem, só platform e format, e re-deriva platform. GUC ligado: o sync de
  -- post_targets e o a2 não mexem na linha; o UPDATE abaixo grava o derivado.
  -- caption/title/settings do destino ficam de fora DE PROPÓSITO em P1 (nada
  -- os grava ainda); rever quando o editor de Destinos de P2 passar a gravá-los.
  PERFORM set_config('app.post_targets_sync', 'on', true);
  DELETE FROM post_targets WHERE post_id = v_new;
  INSERT INTO post_targets (conta_id, post_id, platform, format)
  SELECT p_conta, v_new, t.platform, t.format
    FROM post_targets t
   WHERE t.post_id = s.id AND t.conta_id = p_conta
     -- stories nunca vai para o TikTok, mesmo que a origem legada carregue o destino
     AND NOT (s.tipo = 'stories' AND t.platform = 'tiktok')
   ORDER BY t.id;
  v_derived := public.derive_post_platform(v_new);
  -- Se o quadro não lista Instagram, o z4b derivou outro platform no INSERT e
  -- o z5 limpou o trial, os colaboradores e as menções; com o Instagram da
  -- origem de volta, os três voltam juntos (o z5 roda de novo neste UPDATE e
  -- ainda limpa se não for Instagram).
  UPDATE workflow_posts SET platform = v_derived, ig_trial_strategy = s.ig_trial_strategy,
         ig_collaborators = s.ig_collaborators, ig_user_tags = s.ig_user_tags
   WHERE id = v_new AND platform IS DISTINCT FROM v_derived;
  PERFORM set_config('app.post_targets_sync', COALESCE(v_prev, ''), true);

  -- Midia: mesmos arquivos (reference_count sobe por trigger). Capa primeiro,
  -- para o auto-cover nao escolher outra.
  INSERT INTO post_file_links (post_id, file_id, conta_id, sort_order, is_cover, origin)
  SELECT v_new, l.file_id, l.conta_id, l.sort_order, true, l.origin
    FROM post_file_links l
   WHERE l.post_id = s.id AND l.is_cover;
  INSERT INTO post_file_links (post_id, file_id, conta_id, sort_order, is_cover, origin)
  SELECT v_new, l.file_id, l.conta_id, l.sort_order, false, l.origin
    FROM post_file_links l
   WHERE l.post_id = s.id AND NOT l.is_cover
   ORDER BY l.sort_order, l.id;

  -- Propriedades: opcoes por fluxo passam pelo mapa (vazio na copia de post).
  INSERT INTO post_property_values (post_id, property_definition_id, value)
  SELECT v_new, v.property_definition_id,
         CASE WHEN d.type IN ('select', 'multiselect', 'status')
              THEN public._remap_option_value(v.value, p_option_map)
              ELSE v.value END
    FROM post_property_values v
    JOIN template_property_definitions d ON d.id = v.property_definition_id
   WHERE v.post_id = s.id;

  -- Processo do post individual: so na copia de post avulso e com a feature
  -- ligada (o trigger trg_feature_post_processes recusaria o INSERT).
  IF p_solo AND s.workflow_id IS NULL
     AND effective_plan_feature(p_conta, 'feature_post_processes') THEN
    SELECT * INTO pp FROM post_processes
     WHERE post_id = s.id AND conta_id = p_conta AND estado IN ('ativo', 'concluido');
    IF FOUND THEN
      -- Fim da coluna, como apply_post_process: empurrar os outros mexeria em
      -- linhas que o quadro aberto de outra pessoa esta vendo.
      SELECT coalesce(max(x.board_position), -1) + 1 INTO v_pos
        FROM post_processes x WHERE x.conta_id = p_conta;
      INSERT INTO post_processes (
        conta_id, post_id, template_id, template_nome, assinatura,
        origem_workflow_id, origem_descricao, estado, etapa_atual, modo_prazo,
        board_position, revisao, created_by, concluido_em)
      VALUES (
        p_conta, v_new, pp.template_id, pp.template_nome, pp.assinatura,
        pp.origem_workflow_id, pp.origem_descricao, pp.estado, pp.etapa_atual,
        pp.modo_prazo, v_pos, 1, auth.uid(), pp.concluido_em)
      RETURNING id INTO v_proc;

      INSERT INTO post_process_steps (
        conta_id, process_id, ordem, nome, tipo, responsavel_id, prazo_dias,
        tipo_prazo, prazo_efetivo, estado, iniciado_em, concluido_em,
        interrompido_em, origem_etapa_ordem, origem_etapa_nome)
      SELECT p_conta, v_proc, st.ordem, st.nome, st.tipo, st.responsavel_id,
             st.prazo_dias, st.tipo_prazo, st.prazo_efetivo, st.estado,
             st.iniciado_em, st.concluido_em, st.interrompido_em,
             st.origem_etapa_ordem, st.origem_etapa_nome
        FROM post_process_steps st
       WHERE st.process_id = pp.id
       ORDER BY st.ordem;
    END IF;
  END IF;

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public._clone_post_row(uuid, bigint, bigint, boolean, jsonb, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._clone_post_row(uuid, bigint, bigint, boolean, jsonb, boolean)
  TO service_role;

-- linha_editorial_converter from 20261117000004, plus video_orientacao.
CREATE OR REPLACE FUNCTION public.linha_editorial_converter(p_linha_id uuid, p_workflow_id bigint, p_posts jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conta    uuid := public.get_my_conta_id();
  v_user     uuid := auth.uid();
  v_cliente  bigint;
  v_wf_cli   bigint;
  v_wf_conta uuid;
  v_template bigint;
  v_base     integer := 0;
  v_ids      uuid[];
  v_n        integer;
  v_locked   integer;
  v_post     bigint;
  v_out      jsonb := '[]'::jsonb;
  r          record;
BEGIN
  IF v_conta IS NULL OR NOT public.effective_plan_feature(v_conta, 'feature_linha_editorial') THEN
    RAISE EXCEPTION 'feature_disabled:feature_linha_editorial' USING ERRCODE = 'P0001';
  END IF;

  SELECT l.cliente_id INTO v_cliente FROM public.linhas_editoriais l
   WHERE l.id = p_linha_id AND l.conta_id = v_conta
   FOR UPDATE;
  IF NOT FOUND OR NOT (public.my_client_scope_all() OR public.can_access_cliente(v_cliente)) THEN
    RAISE EXCEPTION 'nao_encontrada' USING ERRCODE = 'P0001';
  END IF;

  -- Payload shape: a non-empty array of objects, each with a distinct uuid item_id, an object
  -- or null conteudo and an array or null property_values.
  IF p_posts IS NULL OR jsonb_typeof(p_posts) <> 'array' OR jsonb_array_length(p_posts) = 0
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_posts) e
                 WHERE jsonb_typeof(e) <> 'object'
                    OR coalesce(e->>'item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    OR coalesce(jsonb_typeof(e->'conteudo'), 'null') NOT IN ('object', 'null')
                    OR coalesce(jsonb_typeof(e->'property_values'), 'null') NOT IN ('array', 'null')) THEN
    RAISE EXCEPTION 'payload_invalido' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(DISTINCT (e->>'item_id')::uuid), count(*) INTO v_ids, v_n
    FROM jsonb_array_elements(p_posts) e;
  IF cardinality(v_ids) <> v_n
     OR (SELECT count(*) FROM public.linha_editorial_itens i
          WHERE i.linha_id = p_linha_id AND i.id = ANY (v_ids)) <> v_n THEN
    RAISE EXCEPTION 'payload_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- Same conta and same client as the linha: for a fluxo, post_a0_sync_cliente takes the
  -- post's cliente_id from the workflow, so this check is what keeps the client right.
  IF p_workflow_id IS NOT NULL THEN
    SELECT w.cliente_id, w.conta_id, w.template_id INTO v_wf_cli, v_wf_conta, v_template
      FROM public.workflows w WHERE w.id = p_workflow_id
      FOR SHARE;
    IF NOT FOUND OR v_wf_conta IS DISTINCT FROM v_conta OR v_wf_cli IS DISTINCT FROM v_cliente THEN
      RAISE EXCEPTION 'workflow_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Every definition must belong to the workflow's template (avulso posts have none), and a
  -- post names each definition once.
  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_posts) e,
           jsonb_array_elements(coalesce(nullif(e->'property_values', 'null'::jsonb), '[]'::jsonb)) pv
     WHERE jsonb_typeof(pv) <> 'object'
        OR coalesce(pv->>'property_definition_id', '') !~ '^[0-9]{1,18}$'
        OR v_template IS NULL
        OR NOT EXISTS (SELECT 1 FROM public.template_property_definitions d
                        WHERE d.id = (pv->>'property_definition_id')::bigint
                          AND d.template_id = v_template AND d.conta_id = v_conta))
     OR EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_posts) e,
           jsonb_array_elements(coalesce(nullif(e->'property_values', 'null'::jsonb), '[]'::jsonb)) pv
     GROUP BY e->>'item_id', pv->>'property_definition_id'
    HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'propriedade_invalida' USING ERRCODE = 'P0001';
  END IF;

  -- Lock the items, then refuse any already converted. A row released by a post delete
  -- (post_id back to null) converts again. The membership count above ran before the lock,
  -- so count again under it: a row deleted in between must fail the whole batch.
  PERFORM 1 FROM public.linha_editorial_itens i
   WHERE i.linha_id = p_linha_id AND i.id = ANY (v_ids) ORDER BY i.id FOR UPDATE;
  GET DIAGNOSTICS v_locked = ROW_COUNT;
  IF v_locked <> v_n THEN
    RAISE EXCEPTION 'payload_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.linha_editorial_itens i WHERE i.id = ANY (v_ids) AND i.post_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ja_convertido' USING ERRCODE = 'P0001';
  END IF;

  IF p_workflow_id IS NOT NULL THEN
    -- After the last post of the fluxo; an empty fluxo starts at 0.
    SELECT coalesce(max(p.ordem), -1) INTO v_base FROM public.workflow_posts p WHERE p.workflow_id = p_workflow_id;
  END IF;

  FOR r IN
    SELECT i.id, i.titulo, i.tipo, i.video_orientacao, i.data, e.elem,
           row_number() OVER (ORDER BY i.data NULLS LAST, i.ordem, i.created_at, i.id) AS rn
      FROM public.linha_editorial_itens i
      JOIN jsonb_array_elements(p_posts) AS e(elem) ON (e.elem->>'item_id')::uuid = i.id
     ORDER BY rn
  LOOP
    INSERT INTO public.workflow_posts
      (conta_id, workflow_id, cliente_id, titulo, tipo, status, ordem, scheduled_at,
       conteudo, conteudo_plain, created_via, video_orientacao)
    VALUES
      (v_conta, p_workflow_id, v_cliente, r.titulo, r.tipo, 'rascunho',
       CASE WHEN p_workflow_id IS NULL THEN 0 ELSE v_base + r.rn::integer END,
       CASE WHEN r.data IS NULL THEN NULL ELSE (r.data + time '10:00') AT TIME ZONE 'America/Sao_Paulo' END,
       nullif(r.elem->'conteudo', 'null'::jsonb), coalesce(r.elem->>'conteudo_plain', ''), 'linha_editorial',
       r.video_orientacao)
    RETURNING id INTO v_post;

    INSERT INTO public.post_property_values (post_id, property_definition_id, value)
    SELECT v_post, (pv->>'property_definition_id')::bigint, pv->'value'
      FROM jsonb_array_elements(coalesce(nullif(r.elem->'property_values', 'null'::jsonb), '[]'::jsonb)) pv;

    UPDATE public.linha_editorial_itens
       SET post_id = v_post, convertido_at = now(), convertido_por = v_user
     WHERE id = r.id;

    v_out := v_out || jsonb_build_array(jsonb_build_object('item_id', r.id, 'post_id', v_post));
  END LOOP;

  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.linha_editorial_converter(uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.linha_editorial_converter(uuid, bigint, jsonb) TO authenticated, service_role;

-- linha_item_guard from 20261031000004, plus video_orientacao in the frozen-row check.
CREATE OR REPLACE FUNCTION public.linha_item_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_conta   uuid;
  v_total   integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A row can't move to another linha (another client's) or another conta
    -- (follows post_move_requires_rpc, 20260830000001).
    IF NEW.linha_id IS DISTINCT FROM OLD.linha_id THEN
      RAISE EXCEPTION 'linha_item_linha_imutavel';
    END IF;
    IF NEW.conta_id IS DISTINCT FROM OLD.conta_id THEN
      RAISE EXCEPTION 'linha_item_conta_imutavel';
    END IF;
    -- Converted rows are frozen: the post is the source of truth. Only while post_id stays
    -- the same, so the FK's ON DELETE SET NULL (itself an UPDATE) releases the row.
    IF OLD.post_id IS NOT NULL
       AND NEW.post_id IS NOT DISTINCT FROM OLD.post_id
       AND (NEW.data, NEW.tipo, NEW.titulo, NEW.direcao, NEW.valores, NEW.video_orientacao)
           IS DISTINCT FROM (OLD.data, OLD.tipo, OLD.titulo, OLD.direcao, OLD.valores, OLD.video_orientacao) THEN
      RAISE EXCEPTION 'linha_item_convertido';
    END IF;
    RETURN NEW;
  END IF;

  SELECT l.conta_id INTO v_conta
    FROM public.linhas_editoriais l
   WHERE l.id = NEW.linha_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'linha_nao_encontrada';
  END IF;
  IF v_conta IS DISTINCT FROM NEW.conta_id THEN
    RAISE EXCEPTION 'linha_item_conta_divergente';
  END IF;

  -- Serialize inserts per linha so two concurrent ones can't both pass the count.
  PERFORM pg_advisory_xact_lock(hashtext('linha_editorial_itens:' || NEW.linha_id::text));
  SELECT count(*) INTO v_total FROM public.linha_editorial_itens WHERE linha_id = NEW.linha_id;
  IF v_total >= 100 THEN
    RAISE EXCEPTION 'linha_item_limite';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.linha_item_guard() FROM PUBLIC, anon, authenticated;
