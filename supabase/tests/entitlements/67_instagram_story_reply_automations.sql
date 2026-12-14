\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Instagram story reply -> DM automations: schema (migration 20261221000001).
-- Formas de linha por trigger_kind, imutabilidade de trigger_kind, chave de envio
-- (comment_id XOR message_mid) e de evento, e compatibilidade com linhas 'comment'
-- antigas (insert sem trigger_kind). Roda como dono da tabela (os CHECKs e triggers
-- valem para qualquer papel).
begin;
do $$
declare
  v_ws uuid;
  v_uid uuid := gen_random_uuid();
  v_cli bigint;
  v_story uuid;
  v_comment uuid;
  v_kind text;
  v_msg text;
begin
  v_ws := et_make_workspace('pro');
  insert into auth.users (id) values (v_uid);
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (v_uid, v_ws, 'C', 'C', '#000') returning id into v_cli;
  insert into workspace_plan_overrides (workspace_id, feature_overrides)
    values (v_ws, '{"feature_instagram_automation": true}'::jsonb);

  -- story_reply valido: keywords vazias, sem media, sem resposta publica
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message, trigger_kind)
    values (v_ws, v_cli, 'Story', '{}', 'oi', 'story_reply')
    returning id into v_story;

  -- story_reply com story_media_ids preenchido tambem passa
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message, trigger_kind, story_media_ids, story_expires_at)
    values (v_ws, v_cli, 'Story2', '{}', 'oi', 'story_reply', array['999'], now() + interval '24 hours');

  -- story_reply com resposta publica
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind, public_reply)
      values (v_ws, v_cli, 'X', '{}', 'oi', 'story_reply', 'oi');
    raise exception 'public_reply must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_story_shape_chk%', format('wrong: %s', sqlerrm);
  end;

  -- story_reply com ig_media_id
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind, ig_media_id)
      values (v_ws, v_cli, 'X', '{}', 'oi', 'story_reply', '123');
    raise exception 'ig_media_id must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_story_shape_chk%', format('wrong: %s', sqlerrm);
  end;

  -- story_reply com story_media_ids vazio (nunca casaria nenhum story)
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind, story_media_ids)
      values (v_ws, v_cli, 'X', '{}', 'oi', 'story_reply', '{}');
    raise exception 'empty story_media_ids must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_story_shape_chk%', format('wrong: %s', sqlerrm);
  end;

  -- comment com story_media_ids
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, story_media_ids)
      values (v_ws, v_cli, 'X', array['a'], 'oi', '{1}');
    raise exception 'story_media_ids on comment must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_comment_shape_chk%', format('wrong: %s', sqlerrm);
  end;

  -- comment com story_expires_at
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, story_expires_at)
      values (v_ws, v_cli, 'X', array['a'], 'oi', now());
    raise exception 'story_expires_at on comment must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_comment_shape_chk%', format('wrong: %s', sqlerrm);
  end;

  -- trigger_kind invalido
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind)
      values (v_ws, v_cli, 'X', array['a'], 'oi', 'dm');
    raise exception 'bad trigger_kind must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_trigger_kind_chk%', format('wrong: %s', sqlerrm);
  end;

  -- linha comment "antiga": insert sem trigger_kind
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message)
    values (v_ws, v_cli, 'Old', array['preco'], 'oi')
    returning id, trigger_kind into v_comment, v_kind;
  assert v_kind = 'comment', format('default trigger_kind = %s', v_kind);

  -- imutabilidade, nos dois sentidos
  begin
    update instagram_comment_automations set trigger_kind = 'story_reply' where id = v_comment;
    raise exception 'comment -> story_reply must be refused';
  exception when raise_exception then
    assert sqlerrm = 'trigger_kind is immutable', format('wrong: %s', sqlerrm);
  end;
  begin
    update instagram_comment_automations set trigger_kind = 'comment' where id = v_story;
    raise exception 'story_reply -> comment must be refused';
  exception when raise_exception then
    assert sqlerrm = 'trigger_kind is immutable', format('wrong: %s', sqlerrm);
  end;
  -- reescrever o mesmo valor e editar outras colunas segue permitido
  update instagram_comment_automations set trigger_kind = 'comment', ativo = false where id = v_comment;

  -- sends: story com message_mid, sem comment_id
  insert into instagram_automation_sends
    (automation_id, conta_id, trigger_kind, message_mid, comment_created_at)
    values (v_story, v_ws, 'story_reply', 'm1', now());

  begin
    insert into instagram_automation_sends
      (automation_id, conta_id, trigger_kind, message_mid, comment_created_at)
      values (v_story, v_ws, 'story_reply', 'm1', now());
    raise exception 'duplicate message_mid must be refused';
  exception when unique_violation then
    null;
  end;

  -- story sem chave nenhuma
  begin
    insert into instagram_automation_sends
      (automation_id, conta_id, trigger_kind, comment_created_at)
      values (v_story, v_ws, 'story_reply', now());
    raise exception 'story without message_mid must be refused';
  exception when check_violation then
    assert sqlerrm like '%ias_kind_key_chk%', format('wrong: %s', sqlerrm);
  end;

  -- comment com comment_id nulo
  begin
    insert into instagram_automation_sends
      (automation_id, conta_id, comment_created_at)
      values (v_comment, v_ws, now());
    raise exception 'comment without comment_id must be refused';
  exception when check_violation then
    assert sqlerrm like '%ias_kind_key_chk%', format('wrong: %s', sqlerrm);
  end;

  -- story com as duas chaves
  begin
    insert into instagram_automation_sends
      (automation_id, conta_id, trigger_kind, comment_id, message_mid, comment_created_at)
      values (v_story, v_ws, 'story_reply', 'c1', 'm2', now());
    raise exception 'both keys must be refused';
  exception when check_violation then
    assert sqlerrm like '%ias_kind_key_chk%', format('wrong: %s', sqlerrm);
  end;

  -- send comment antigo (sem trigger_kind) continua valido
  insert into instagram_automation_sends
    (comment_id, automation_id, conta_id, comment_created_at)
    values ('c-old', v_comment, v_ws, now())
    returning trigger_kind into v_kind;
  assert v_kind = 'comment', 'old send default';

  -- eventos
  insert into instagram_webhook_events (delivery_id, ig_user_id, comment_id, raw)
    values (gen_random_uuid(), 'u', 'c1', '{}') returning kind into v_kind;
  assert v_kind = 'comment', 'old event default';
  insert into instagram_webhook_events (delivery_id, ig_user_id, kind, message_mid, raw)
    values (gen_random_uuid(), 'u', 'story_reply', 'm9', '{}');
  begin
    insert into instagram_webhook_events (delivery_id, ig_user_id, kind, raw)
      values (gen_random_uuid(), 'u', 'story_reply', '{}');
    raise exception 'story event without mid must be refused';
  exception when check_violation then
    assert sqlerrm like '%iwe_kind_key_chk%', format('wrong: %s', sqlerrm);
  end;
  begin
    insert into instagram_webhook_events (delivery_id, ig_user_id, kind, raw)
      values (gen_random_uuid(), 'u', 'dm', '{}');
    raise exception 'bad kind must be refused';
  exception when check_violation then
    assert sqlerrm like '%iwe_kind_chk%', format('wrong: %s', sqlerrm);
  end;

  -- contas
  perform 1 from information_schema.columns
    where table_name = 'instagram_accounts' and column_name = 'messages_subscribed_at';
  assert found, 'messages_subscribed_at missing';
  perform 1 from information_schema.columns
    where table_name = 'instagram_automation_contact_automations'
      and column_name = 'trigger_kind' and column_default like '%comment%';
  assert found, 'contact_automations.trigger_kind missing';

  raise notice 'PASS 67 story reply schema';
end $$;
rollback;
