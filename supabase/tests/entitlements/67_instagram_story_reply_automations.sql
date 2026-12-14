\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Instagram story reply -> DM automations: schema (migration 20261221000001), RPCs
-- (migration 20261221000002, seções 2 a 6 abaixo) e a flag de plano com a trava de
-- alvo (migration 20261221000003, seções 7 e 8). A flag nasce desligada em todo plano:
-- "ligada" aqui é sempre um workspace_plan_overrides.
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
    values (v_ws, '{"feature_instagram_automation": true, "feature_instagram_story_automation": true}'::jsonb);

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

  -- story_reply com elemento nulo em story_media_ids
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind, story_media_ids)
      values (v_ws, v_cli, 'X', '{}', 'oi', 'story_reply', array['999', null]);
    raise exception 'null element in story_media_ids must be refused';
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
    assert sqlerrm like '%ias_message_mid_key%', format('wrong: %s', sqlerrm);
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

-- ---------------------------------------------------------------------------
-- RPCs (migration 20261221000002). Rodam como dono da tabela, no lugar do worker
-- service_role; os grants são conferidos na seção 6 e na suite 96.
-- ---------------------------------------------------------------------------

-- Um workspace com as duas flags ligadas, um cliente com conta do Instagram (os dois
-- escopos, carimbos de assinatura passados pelo caso), duas automações de story e
-- uma de comentário. Em pg_temp: some com a sessão, mesmo se a suite parar no meio.
create or replace function pg_temp.et_story_fixture(
  p_comments_at timestamptz, p_messages_at timestamptz,
  out ws uuid, out owner uuid, out cli bigint,
  out story1 uuid, out story2 uuid, out comment1 uuid)
language plpgsql as $$
begin
  ws := et_make_workspace('pro');
  insert into workspace_plan_overrides (workspace_id, feature_overrides)
    values (ws, '{"feature_instagram_automation": true, "feature_instagram_story_automation": true}'::jsonb);
  owner := gen_random_uuid();
  insert into auth.users (id) values (owner);
  insert into workspace_members (user_id, workspace_id, role) values (owner, ws, 'owner');
  update profiles set conta_id = ws, active_workspace_id = ws, role = 'owner' where id = owner;
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (owner, ws, 'C', 'C', '#000') returning id into cli;
  insert into instagram_accounts
    (client_id, instagram_user_id, encrypted_access_token, authorization_status,
     permissions, comments_subscribed_at, messages_subscribed_at)
    values (cli, 'ig-story', 'enc-tok', 'active',
      array['instagram_business_manage_comments', 'instagram_business_manage_messages'],
      p_comments_at, p_messages_at);
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message, trigger_kind)
    values (ws, cli, 'S1', '{}', 'm', 'story_reply') returning id into story1;
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message, trigger_kind)
    values (ws, cli, 'S2', '{}', 'm', 'story_reply') returning id into story2;
  insert into instagram_comment_automations (conta_id, client_id, name, keywords, dm_message)
    values (ws, cli, 'C1', array['x'], 'm') returning id into comment1;
end $$;

-- 2. claim_story_automation_send: claimed, duplicate, cooldown, outra pessoa, outra
--    automação, janela do cooldown, e um send de comentário que não interfere.
begin;
do $$
declare f record; r record; v_s record; v_n int;
begin
  select * into f from pg_temp.et_story_fixture(now(), now());

  -- A mesma pessoa já recebeu a DM de uma automação de comentário: não reserva o
  -- cooldown da automação de story.
  select * into r from claim_automation_send(
    'c-1', f.comment1, f.ws, 'post-1', 'igsid-1', 'ana', 'x', now());
  assert r.outcome = 'claimed', format('comment claim: %s', r.outcome);
  perform mark_automation_dm_sent(r.send_id, 'text');

  select * into r from claim_story_automation_send(
    'mid-1', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'quero', '2026-12-01 10:00Z');
  assert r.outcome = 'claimed' and r.send_id is not null, format('first claim: %s', row_to_json(r));
  select * into v_s from instagram_automation_sends where id = r.send_id;
  assert v_s.trigger_kind = 'story_reply' and v_s.message_mid = 'mid-1' and v_s.comment_id is null
    and v_s.automation_id = f.story1 and v_s.conta_id = f.ws and v_s.media_id = 'story-9'
    and v_s.commenter_id = 'igsid-1' and v_s.commenter_username = 'ana'
    and v_s.comment_text = 'quero' and v_s.comment_created_at = '2026-12-01 10:00Z'
    and v_s.status = 'processing' and v_s.processing_at is not null,
    format('stored row: %s', row_to_json(v_s));

  -- mesma mensagem reentregue
  select * into r from claim_story_automation_send(
    'mid-1', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'quero', '2026-12-01 10:00Z');
  assert r.outcome = 'duplicate' and r.send_id is null, format('redelivery: %s', row_to_json(r));

  -- outra mensagem, mesma pessoa e automação, dentro das 24 h (o primeiro em voo)
  select * into r from claim_story_automation_send(
    'mid-2', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'de novo', now());
  assert r.outcome = 'cooldown' and r.send_id is null, format('cooldown: %s', row_to_json(r));
  select * into v_s from instagram_automation_sends where message_mid = 'mid-2';
  assert v_s.status = 'skipped' and v_s.skip_reason = 'cooldown' and v_s.trigger_kind = 'story_reply'
    and v_s.comment_id is null, format('cooldown row: %s', row_to_json(v_s));
  -- a reentrega da mensagem pulada não cria outra linha
  perform claim_story_automation_send(
    'mid-2', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'de novo', now());
  select count(*) into v_n from instagram_automation_sends where message_mid = 'mid-2';
  assert v_n = 1, format('cooldown redelivery rows: %s', v_n);

  -- o cooldown também vale com a DM já entregue, e acaba depois da janela
  update instagram_automation_sends set status = 'sent', dm_status = 'sent' where message_mid = 'mid-1';
  select * into r from claim_story_automation_send(
    'mid-3', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'x', now());
  assert r.outcome = 'cooldown', format('cooldown after sent: %s', r.outcome);
  update instagram_automation_sends set created_at = now() - interval '25 hours' where message_mid = 'mid-1';
  select * into r from claim_story_automation_send(
    'mid-4', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'x', now());
  assert r.outcome = 'claimed', format('after the window: %s', r.outcome);

  -- outra pessoa; mesma pessoa noutra automação de story
  select * into r from claim_story_automation_send(
    'mid-5', f.story1, f.ws, 'story-9', 'igsid-2', null, null, now());
  assert r.outcome = 'claimed', format('other person: %s', r.outcome);
  select * into r from claim_story_automation_send(
    'mid-6', f.story2, f.ws, 'story-9', 'igsid-1', 'ana', 'x', now());
  assert r.outcome = 'claimed', format('other automation: %s', r.outcome);
  raise notice 'PASS 67 seção 2: claim de story';
end $$;
rollback;

-- 3. claim_retryable_automation_sends: elegibilidade e janela por gatilho.
begin;
do $$
declare f record; r record; v_story uuid; v_comment uuid; v_old uuid; v_stale uuid; v_n int;
begin
  -- só messages assinado: story sai, comentário não
  select * into f from pg_temp.et_story_fixture(null, now());
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, media_id, commenter_id, comment_created_at,
     status, next_attempt_at, attempts)
    values ('m-r1', 'story_reply', f.story1, f.ws, 'story-9', 'igsid-1', now() - interval '23 hours',
      'retry', now() - interval '1 minute', 1) returning id into v_story;
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, commenter_id, comment_created_at,
     status, next_attempt_at)
    values ('m-old', 'story_reply', f.story1, f.ws, 'igsid-2', now() - interval '25 hours',
      'retry', now() - interval '1 minute') returning id into v_old;
  insert into instagram_automation_sends
    (comment_id, automation_id, conta_id, commenter_id, comment_created_at, status, next_attempt_at)
    values ('c-r1', f.comment1, f.ws, 'u-1', now() - interval '25 hours',
      'retry', now() - interval '1 minute') returning id into v_comment;

  select count(*) into v_n from claim_retryable_automation_sends(10);
  assert v_n = 1, format('messages only: expected 1 story send, got %s', v_n);
  assert (select status from instagram_automation_sends where id = v_story) = 'processing', 'story claimed';
  assert (select status from instagram_automation_sends where id = v_old) = 'retry', 'story > 24 h not claimed';
  assert (select status from instagram_automation_sends where id = v_comment) = 'retry',
    'comment still needs comments_subscribed_at';

  update instagram_automation_sends set status = 'retry' where id = v_story;
  select * into r from claim_retryable_automation_sends(10);
  assert r.send_id = v_story and r.trigger_kind = 'story_reply' and r.message_mid = 'm-r1'
    and r.comment_id is null and r.media_id = 'story-9' and r.commenter_id = 'igsid-1'
    and r.attempts = 1 and r.encrypted_access_token = 'enc-tok' and r.instagram_user_id = 'ig-story',
    format('story row: %s', row_to_json(r));

  -- só comments assinado: o contrário, e o comentário de 25 h segue na janela dele
  update instagram_accounts set comments_subscribed_at = now(), messages_subscribed_at = null
    where client_id = f.cli;
  update instagram_automation_sends set status = 'retry' where id = v_story;
  select * into r from claim_retryable_automation_sends(10);
  assert r.send_id = v_comment and r.trigger_kind = 'comment' and r.comment_id = 'c-r1'
    and r.message_mid is null, format('comment row: %s', row_to_json(r));
  assert (select status from instagram_automation_sends where id = v_story) = 'retry',
    'story needs messages_subscribed_at';

  -- processing órfão de story também é reclamado
  update instagram_accounts set messages_subscribed_at = now() where client_id = f.cli;
  update instagram_automation_sends set status = 'sent' where id in (v_story, v_comment);
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, commenter_id, comment_created_at,
     status, processing_at)
    values ('m-st', 'story_reply', f.story1, f.ws, 'igsid-3', now() - interval '1 hour',
      'processing', now() - interval '11 minutes') returning id into v_stale;
  select * into r from claim_retryable_automation_sends(10);
  assert r.send_id = v_stale, format('stale processing: %s', row_to_json(r));
  raise notice 'PASS 67 seção 3: retry por gatilho';
end $$;
rollback;

-- 4. fail_ineligible_automation_sends: janela e conta inapta por gatilho.
begin;
do $$
declare f record; v_n int; v_s record;
begin
  select * into f from pg_temp.et_story_fixture(now(), now());
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, comment_created_at, status, next_attempt_at)
    values
      ('m-25h', 'story_reply', f.story1, f.ws, now() - interval '25 hours', 'retry', now() - interval '1 minute'),
      ('m-23h', 'story_reply', f.story1, f.ws, now() - interval '23 hours', 'retry', now() - interval '1 minute');
  insert into instagram_automation_sends
    (comment_id, automation_id, conta_id, comment_created_at, status, next_attempt_at)
    values
      ('c-25h', f.comment1, f.ws, now() - interval '25 hours', 'retry', now() - interval '1 minute'),
      ('c-8d', f.comment1, f.ws, now() - interval '8 days', 'retry', now() - interval '1 minute');

  v_n := fail_ineligible_automation_sends();
  assert v_n = 2, format('window: expected 2 closed, got %s', v_n);
  select status, error_code into v_s from instagram_automation_sends where message_mid = 'm-25h';
  assert v_s.status = 'failed' and v_s.error_code = 'reply_window_expired', format('story 25 h: %s', row_to_json(v_s));
  select status, error_code into v_s from instagram_automation_sends where comment_id = 'c-8d';
  assert v_s.status = 'failed' and v_s.error_code = 'reply_window_expired', format('comment 8 d: %s', row_to_json(v_s));
  select status, error_code into v_s from instagram_automation_sends where message_mid = 'm-23h';
  assert v_s.status = 'retry' and v_s.error_code is null, format('story 23 h: %s', row_to_json(v_s));
  select status, error_code into v_s from instagram_automation_sends where comment_id = 'c-25h';
  assert v_s.status = 'retry' and v_s.error_code is null, format('comment 25 h: %s', row_to_json(v_s));

  -- sem messages: só o send de story fecha
  update instagram_accounts set messages_subscribed_at = null where client_id = f.cli;
  v_n := fail_ineligible_automation_sends();
  assert v_n = 1, format('messages off: expected 1 closed, got %s', v_n);
  select status, error_code into v_s from instagram_automation_sends where message_mid = 'm-23h';
  assert v_s.status = 'failed' and v_s.error_code = 'account_unauthorized', format('story unfit: %s', row_to_json(v_s));

  -- sem comments, com messages: só o send de comentário fecha
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, comment_created_at, status, next_attempt_at)
    values ('m-new', 'story_reply', f.story1, f.ws, now(), 'retry', now() - interval '1 minute');
  update instagram_accounts set messages_subscribed_at = now(), comments_subscribed_at = null
    where client_id = f.cli;
  v_n := fail_ineligible_automation_sends();
  assert v_n = 1, format('comments off: expected 1 closed, got %s', v_n);
  select status, error_code into v_s from instagram_automation_sends where comment_id = 'c-25h';
  assert v_s.status = 'failed' and v_s.error_code = 'account_unauthorized', format('comment unfit: %s', row_to_json(v_s));
  raise notice 'PASS 67 seção 4: encerramento por gatilho';
end $$;
rollback;

-- 5. Contatos: origem gravada pelo trigger, pelo rebuild e pelo snapshot.
begin;
select et_grant_hosted_parity();
do $$
declare f record; v_kind text; v_n int; r record;
begin
  select * into f from pg_temp.et_story_fixture(now(), now());
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, commenter_id, commenter_username,
     comment_text, comment_created_at, status, dm_status)
    values ('m-1', 'story_reply', f.story1, f.ws, 'igsid-1', 'ana', 'quero', now(), 'sent', 'sent');
  select trigger_kind into v_kind from instagram_automation_contact_automations where automation_id = f.story1;
  assert v_kind = 'story_reply', format('link from the trigger: %s', v_kind);

  set local role authenticated;
  perform set_config('request.jwt.claims',
    json_build_object('sub', f.owner, 'role', 'authenticated')::text, true);
  select * into r from list_instagram_automation_contacts();
  assert r.origins = array['story_reply'] and r.reached and r.last_comment_text = 'quero',
    format('story contact: %s', row_to_json(r));
  reset role;

  -- A mesma pessoa comenta depois; outra pessoa só comenta.
  insert into instagram_automation_sends
    (comment_id, automation_id, conta_id, commenter_id, commenter_username,
     comment_text, comment_created_at, status, dm_status)
    values
      ('c-1', f.comment1, f.ws, 'igsid-1', 'ana', 'x', now() + interval '1 minute', 'sent', 'sent'),
      ('c-2', f.comment1, f.ws, 'u-2', 'bia', 'x', now() - interval '1 minute', 'sent', 'sent');

  set local role authenticated;
  select * into r from list_instagram_automation_contacts(p_search => 'ana');
  assert r.origins = array['comment', 'story_reply'], format('both origins: %s', r.origins);
  select * into r from list_instagram_automation_contacts(p_search => 'bia');
  assert r.origins = array['comment'], format('comment only: %s', r.origins);
  -- origins é do contato inteiro, mesmo com filtro de automação
  select * into r from list_instagram_automation_contacts(p_automation_id => f.comment1, p_search => 'ana');
  assert r.origins = array['comment', 'story_reply'], format('origins under automation filter: %s', r.origins);

  -- p_origin filtra antes do total
  select count(*) into v_n from list_instagram_automation_contacts(p_origin => 'story_reply');
  assert v_n = 1, format('story filter: %s', v_n);
  select * into r from list_instagram_automation_contacts(p_origin => 'story_reply');
  assert r.commenter_username = 'ana' and r.total_count = 1, format('story filter row: %s', row_to_json(r));
  select count(*) into v_n from list_instagram_automation_contacts(p_origin => 'comment');
  assert v_n = 2, format('comment filter: %s', v_n);
  -- nulo explícito = sem filtro
  select count(*) into v_n from list_instagram_automation_contacts(p_origin => null);
  assert v_n = 2, format('null origin: %s', v_n);
  -- chamada do CRM antigo: argumentos nomeados, sem p_origin
  select count(*) into v_n from list_instagram_automation_contacts(
    p_client_id => null, p_automation_id => null, p_from => null, p_to => null,
    p_reached_only => true, p_search => null, p_limit => 50, p_offset => 0);
  assert v_n = 2, format('old CRM call: %s', v_n);
  reset role;

  -- Exportação (cursor por created_at, id) com p_origin: as páginas pulam quem só
  -- comentou, e o total conta só a origem pedida.
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, commenter_id, commenter_username,
     comment_text, comment_created_at, status, dm_status)
    values ('m-3', 'story_reply', f.story2, f.ws, 'igsid-3', 'caio', 'eu', now(), 'sent', 'sent');
  update instagram_automation_contacts set created_at = now() - case commenter_username
      when 'ana' then interval '3 hours' when 'bia' then interval '2 hours' else interval '1 hour' end
    where conta_id = f.ws;

  set local role authenticated;
  select * into r from list_instagram_automation_contacts(
    p_export => true, p_limit => 1, p_origin => 'story_reply');
  assert r.commenter_username = 'ana' and r.total_count = 2, format('export page 1: %s', row_to_json(r));
  select * into r from list_instagram_automation_contacts(
    p_export => true, p_limit => 1, p_origin => 'story_reply', p_cursor_at => r.created_at, p_cursor_id => r.id);
  assert r.commenter_username = 'caio' and r.origins = array['story_reply'] and r.total_count = 2,
    format('export page 2: %s', row_to_json(r));
  select count(*) into v_n from list_instagram_automation_contacts(
    p_export => true, p_limit => 1, p_origin => 'story_reply', p_cursor_at => r.created_at, p_cursor_id => r.id);
  assert v_n = 0, format('export page 3: %s', v_n);
  -- sem p_origin a mesma página 2 é a de quem só comentou
  select * into r from list_instagram_automation_contacts(p_export => true, p_limit => 1);
  select * into r from list_instagram_automation_contacts(
    p_export => true, p_limit => 1, p_cursor_at => r.created_at, p_cursor_id => r.id);
  assert r.commenter_username = 'bia' and r.total_count = 3, format('export without origin: %s', row_to_json(r));
  reset role;
  raise notice 'PASS 67 seção 5a: origem dos contatos';
end $$;
rollback;

begin;
select et_grant_hosted_parity();
do $$
declare f record; r record; v_kind text; v_contact uuid;
begin
  select * into f from pg_temp.et_story_fixture(now(), now());
  -- Com o trigger desligado o rebuild é quem INSERE o link (com o link já escrito
  -- pelo trigger, um rebuild que ignorasse o gatilho passaria despercebido).
  alter table instagram_automation_sends disable trigger ias_z1_sync_contact_insert;
  insert into instagram_automation_sends
    (message_mid, trigger_kind, automation_id, conta_id, commenter_id, commenter_username,
     comment_text, comment_created_at, status, dm_status)
    values
      ('m-1', 'story_reply', f.story1, f.ws, 'igsid-1', 'ana', 'quero', now(), 'sent', 'sent'),
      ('m-2', 'story_reply', f.story2, f.ws, 'igsid-2', 'bia', 'eu', now(), 'sent', 'sent');
  alter table instagram_automation_sends enable trigger ias_z1_sync_contact_insert;
  perform rebuild_instagram_automation_contacts(f.ws, f.story1);

  set local role authenticated;
  perform set_config('request.jwt.claims',
    json_build_object('sub', f.owner, 'role', 'authenticated')::text, true);
  select * into r from list_instagram_automation_contacts();
  assert r.commenter_username = 'ana' and r.origins = array['story_reply'] and r.total_count = 1,
    format('rebuild insert: %s', row_to_json(r));
  reset role;

  -- link com a origem errada: o rebuild corrige
  update instagram_automation_contact_automations set trigger_kind = 'comment' where automation_id = f.story1;
  perform rebuild_instagram_automation_contacts(f.ws);
  select trigger_kind into v_kind from instagram_automation_contact_automations where automation_id = f.story1;
  assert v_kind = 'story_reply', format('rebuild repair: %s', v_kind);

  -- excluir a automação com o contato ainda não criado: o snapshot leva a origem
  select id into v_contact from instagram_automation_contacts where commenter_id = 'igsid-2';
  delete from instagram_automation_contacts where id = v_contact;
  delete from instagram_comment_automations where id = f.story2;
  select trigger_kind into v_kind from instagram_automation_contact_automations where automation_id = f.story2;
  assert v_kind = 'story_reply', format('snapshot before delete: %s', coalesce(v_kind, 'no link'));
  raise notice 'PASS 67 seção 5b: rebuild e snapshot preservam a origem';
end $$;
rollback;

-- 6. mark_automation_dm_sent num send de story (contador, dm_kind, reached), e
--    grants de claim_story_automation_send.
begin;
do $$
declare f record; r record; v_auto record;
begin
  select * into f from pg_temp.et_story_fixture(now(), now());
  select * into r from claim_story_automation_send(
    'mid-1', f.story1, f.ws, 'story-9', 'igsid-1', 'ana', 'quero', now());
  assert mark_automation_dm_sent(r.send_id, 'text'), 'first transition';
  assert not mark_automation_dm_sent(r.send_id, 'text'), 'second call is a no-op';
  select dms_sent_count, last_triggered_at into v_auto from instagram_comment_automations where id = f.story1;
  assert v_auto.dms_sent_count = 1 and v_auto.last_triggered_at is not null, format('counter: %s', row_to_json(v_auto));
  assert (select c.reached and l.reached from instagram_automation_contacts c
            join instagram_automation_contact_automations l on l.contact_id = c.id
           where c.client_id = f.cli and c.commenter_id = 'igsid-1'), 'reached on contact and link';

  assert not has_function_privilege('anon',
      'claim_story_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int)', 'EXECUTE')
    and not has_function_privilege('authenticated',
      'claim_story_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int)', 'EXECUTE')
    and has_function_privilege('service_role',
      'claim_story_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int)', 'EXECUTE'),
    'claim_story_automation_send is service_role only';
  raise notice 'PASS 67 seção 6: dm enviada + grants';
end $$;
rollback;

-- 7. Flag feature_instagram_story_automation: barra só o INSERT de automação de story.
begin;
select et_grant_hosted_parity();
do $$
declare
  v_ws uuid; v_uid uuid := gen_random_uuid(); v_cli bigint;
  v_story uuid; v_n int; v_flags jsonb; v_expected text;
begin
  perform 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'plans'
      and column_name = 'feature_instagram_story_automation'
      and data_type = 'boolean' and is_nullable = 'NO' and column_default = 'false';
  assert found, 'plans.feature_instagram_story_automation: boolean NOT NULL DEFAULT false';
  select count(*) into v_n from plans where feature_instagram_story_automation;
  assert v_n = 0, format('%s plan(s) with the story flag on', v_n);

  v_ws := et_make_workspace('pro');
  insert into auth.users (id) values (v_uid);
  insert into workspace_members (user_id, workspace_id, role) values (v_uid, v_ws, 'owner');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws, role = 'owner' where id = v_uid;
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (v_uid, v_ws, 'C', 'C', '#000') returning id into v_cli;
  insert into workspace_plan_overrides (workspace_id, feature_overrides) values (v_ws, '{}');
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);

  -- desligada (ausente ou false): recusa com o mesmo formato de erro da flag irmã. A
  -- flag de story sozinha não basta: a de automação continua valendo.
  for v_flags, v_expected in values
    ('{"feature_instagram_automation": true}'::jsonb, 'feature_disabled:feature_instagram_story_automation'),
    ('{"feature_instagram_automation": true, "feature_instagram_story_automation": false}'::jsonb,
      'feature_disabled:feature_instagram_story_automation'),
    ('{"feature_instagram_story_automation": true}'::jsonb, 'feature_disabled:feature_instagram_automation')
  loop
    update workspace_plan_overrides set feature_overrides = v_flags where workspace_id = v_ws;
    set local role authenticated;
    begin
      insert into instagram_comment_automations
        (conta_id, client_id, name, keywords, dm_message, trigger_kind)
        values (v_ws, v_cli, 'Story', '{}', 'oi', 'story_reply');
      raise exception 'story insert must be blocked with %', v_flags;
    exception when sqlstate 'P0001' then
      assert sqlerrm = v_expected, format('wrong: %s', sqlerrm);
    end;
    reset role;
  end loop;

  -- comentário, explícito ou no default, não lê a flag de story
  update workspace_plan_overrides set feature_overrides = '{"feature_instagram_automation": true}'
    where workspace_id = v_ws;
  set local role authenticated;
  insert into instagram_comment_automations (conta_id, client_id, name, keywords, dm_message)
    values (v_ws, v_cli, 'C1', array['x'], 'oi');
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message, trigger_kind)
    values (v_ws, v_cli, 'C2', array['x'], 'oi', 'comment');
  reset role;

  -- ligada no override do workspace
  update workspace_plan_overrides set feature_overrides =
    '{"feature_instagram_automation": true, "feature_instagram_story_automation": true}'
    where workspace_id = v_ws;
  set local role authenticated;
  insert into instagram_comment_automations
    (conta_id, client_id, name, keywords, dm_message, trigger_kind)
    values (v_ws, v_cli, 'Story', '{}', 'oi', 'story_reply') returning id into v_story;
  reset role;

  -- desligada de novo: a existente segue editável e apagável, e uma nova é recusada
  update workspace_plan_overrides set feature_overrides = '{"feature_instagram_automation": true}'
    where workspace_id = v_ws;
  set local role authenticated;
  update instagram_comment_automations set ativo = false, dm_message = 'editada' where id = v_story;
  get diagnostics v_n = row_count;
  assert v_n = 1, format('update with the flag off: %s', v_n);
  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind)
      values (v_ws, v_cli, 'Story2', '{}', 'oi', 'story_reply');
    raise exception 'new story insert must be blocked again';
  exception when sqlstate 'P0001' then
    assert sqlerrm = 'feature_disabled:feature_instagram_story_automation', format('wrong: %s', sqlerrm);
  end;
  delete from instagram_comment_automations where id = v_story;
  get diagnostics v_n = row_count;
  assert v_n = 1, format('delete with the flag off: %s', v_n);
  reset role;
  raise notice 'PASS 67 seção 7: flag de story';
end $$;
rollback;

-- 8. ica_story_no_workflow_post_chk. O post é de feed, do mesmo cliente e não publicado:
--    o resolver de alvo o aceita, então quem recusa é o CHECK.
begin;
do $$
declare f record; v_wf bigint; v_post bigint;
begin
  select * into f from pg_temp.et_story_fixture(now(), now());
  insert into workflows (user_id, conta_id, cliente_id, titulo, status)
    values (f.owner, f.ws, f.cli, 'WF', 'ativo') returning id into v_wf;
  insert into workflow_posts (workflow_id, conta_id, titulo)
    values (v_wf, f.ws, 'Feed') returning id into v_post;

  begin
    insert into instagram_comment_automations
      (conta_id, client_id, name, keywords, dm_message, trigger_kind, workflow_post_id)
      values (f.ws, f.cli, 'X', '{}', 'oi', 'story_reply', v_post);
    raise exception 'story insert with workflow_post_id must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_story_no_workflow_post_chk%', format('wrong: %s', sqlerrm);
  end;
  begin
    update instagram_comment_automations set workflow_post_id = v_post where id = f.story1;
    raise exception 'story update with workflow_post_id must be refused';
  exception when check_violation then
    assert sqlerrm like '%ica_story_no_workflow_post_chk%', format('wrong: %s', sqlerrm);
  end;

  -- comentário segue podendo mirar o mesmo post, e a publicação dele liga a automação
  update instagram_comment_automations set workflow_post_id = v_post where id = f.comment1;
  update workflow_posts set instagram_media_id = 'IG-1' where id = v_post;
  assert (select ig_media_id from instagram_comment_automations where id = f.comment1) = 'IG-1',
    'comment automation linked on publish';
  raise notice 'PASS 67 seção 8: story sem post interno';
end $$;
rollback;
