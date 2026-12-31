-- supabase/tests/entitlements/112_video_orientacao.sql
\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- video_orientacao (20261231000001). Covers:
-- vo.1 default vertical
-- vo.2 reels + horizontal in one update sticks
-- vo.3 leaving reels resets it (also on INSERT and on linha items)
-- vo.4 invalid value raises check_violation on both tables
-- vo.5 duplicate_post and duplicate_workflow keep horizontal
-- vo.6 linha_editorial_converter carries it from the item to the post
-- vo.7 a converted item refuses a change of only video_orientacao
-- vo.8 a dated item outside the linha's month is still accepted
-- vo.9 column grants
-- vo.10 a converted non-reels item sent as horizontal is normalized, not refused

create or replace function pg_temp.vo_env(
  out ws uuid, out usr uuid, out cli bigint, out wf bigint, out post bigint)
language plpgsql as $$
begin
  ws := et_make_workspace('max');
  insert into workspace_plan_overrides (workspace_id, feature_overrides)
    values (ws, '{"feature_linha_editorial": true}');
  usr := gen_random_uuid();
  insert into auth.users (id) values (usr);
  insert into workspace_members (user_id, workspace_id, role) values (usr, ws, 'owner');
  update profiles set conta_id = ws, active_workspace_id = ws, nome = 'Dona' where id = usr;
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (usr, ws, 'C', 'C', '#000') returning id into cli;
  insert into workflows (user_id, conta_id, cliente_id, titulo, status)
    values (usr, ws, cli, 'WF', 'ativo') returning id into wf;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem, tipo)
    values (wf, ws, 'P', 0, 'reels') returning id into post;
end $$;

create or replace function pg_temp.vo_as(p_usr uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_usr, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- a linha for November 2026 with one reels horizontal item
create or replace function pg_temp.vo_linha(
  p_ws uuid, p_cli bigint, p_usr uuid, out linha uuid, out item uuid)
language plpgsql as $$
begin
  insert into linhas_editoriais (conta_id, cliente_id, periodo, created_by)
    values (p_ws, p_cli, date '2026-11-01', p_usr) returning id into linha;
  insert into linha_editorial_itens (linha_id, conta_id, data, tipo, titulo, ordem, video_orientacao)
    values (linha, p_ws, date '2026-11-03', 'reels', 'Item', 0, 'horizontal') returning id into item;
end $$;

-- vo.1 default
begin;
do $$
declare e record;
begin
  e := pg_temp.vo_env();
  assert (select video_orientacao from workflow_posts where id = e.post) = 'vertical', 'default';
  raise notice 'PASS vo.1';
end $$;
rollback;

-- vo.2 reels + horizontal in one update sticks
begin;
do $$
declare e record;
begin
  e := pg_temp.vo_env();
  update workflow_posts set tipo = 'feed' where id = e.post;
  update workflow_posts set tipo = 'reels', video_orientacao = 'horizontal' where id = e.post;
  assert (select video_orientacao from workflow_posts where id = e.post) = 'horizontal', 'sticks';
  raise notice 'PASS vo.2';
end $$;
rollback;

-- vo.3 leaving reels resets it, and coming back starts vertical
begin;
do $$
declare e record; l record; v_new bigint;
begin
  e := pg_temp.vo_env();
  update workflow_posts set video_orientacao = 'horizontal' where id = e.post;
  update workflow_posts set tipo = 'feed' where id = e.post;
  assert (select video_orientacao from workflow_posts where id = e.post) = 'vertical', 'reset';
  update workflow_posts set tipo = 'reels' where id = e.post;
  assert (select video_orientacao from workflow_posts where id = e.post) = 'vertical', 'back';

  insert into workflow_posts (workflow_id, conta_id, titulo, ordem, tipo, video_orientacao)
    values (e.wf, e.ws, 'F', 1, 'feed', 'horizontal') returning id into v_new;
  assert (select video_orientacao from workflow_posts where id = v_new) = 'vertical', 'insert non-reels';

  l := pg_temp.vo_linha(e.ws, e.cli, e.usr);
  update linha_editorial_itens set tipo = 'feed' where id = l.item;
  assert (select video_orientacao from linha_editorial_itens where id = l.item) = 'vertical', 'item reset';
  raise notice 'PASS vo.3';
end $$;
rollback;

-- vo.4 invalid value raises check_violation
begin;
do $$
declare e record; l record; v_ok boolean;
begin
  e := pg_temp.vo_env();
  l := pg_temp.vo_linha(e.ws, e.cli, e.usr);

  v_ok := false;
  begin
    update workflow_posts set video_orientacao = 'square' where id = e.post;
  exception when check_violation then v_ok := true;
  end;
  assert v_ok, 'post accepts an invalid value';

  v_ok := false;
  begin
    update linha_editorial_itens set video_orientacao = 'square' where id = l.item;
  exception when check_violation then v_ok := true;
  end;
  assert v_ok, 'item accepts an invalid value';
  raise notice 'PASS vo.4';
end $$;
rollback;

-- vo.5 duplicate_post and duplicate_workflow keep horizontal
begin;
select et_grant_hosted_parity();
do $$
declare e record; v_post bigint; v_wf bigint;
begin
  e := pg_temp.vo_env();
  update workflow_posts set video_orientacao = 'horizontal' where id = e.post;

  perform pg_temp.vo_as(e.usr);
  v_post := duplicate_post(e.post, false);
  v_wf := duplicate_workflow(e.wf, false);
  execute 'reset role';

  assert (select video_orientacao from workflow_posts where id = v_post) = 'horizontal', 'duplicate_post';
  assert (select count(*) from workflow_posts where workflow_id = v_wf) = 2, 'workflow posts copied';
  assert not exists (select 1 from workflow_posts
                      where workflow_id = v_wf and video_orientacao <> 'horizontal'), 'duplicate_workflow';
  raise notice 'PASS vo.5';
end $$;
rollback;

-- vo.6 linha_editorial_converter carries it from the item to the post
begin;
select et_grant_hosted_parity(array['linhas_editoriais','linha_editorial_colunas','linha_editorial_itens','linha_editorial_respostas']);
do $$
declare e record; l record; v_res jsonb; v_post bigint;
begin
  e := pg_temp.vo_env();
  l := pg_temp.vo_linha(e.ws, e.cli, e.usr);

  perform pg_temp.vo_as(e.usr);
  v_res := linha_editorial_converter(l.linha, null, jsonb_build_array(jsonb_build_object('item_id', l.item)));
  execute 'reset role';

  v_post := (v_res->0->>'post_id')::bigint;
  assert (select tipo = 'reels' and video_orientacao = 'horizontal' from workflow_posts where id = v_post),
    'converted post keeps horizontal';
  raise notice 'PASS vo.6';
end $$;
rollback;

-- vo.7 a converted item refuses a change of only video_orientacao
begin;
select et_grant_hosted_parity(array['linhas_editoriais','linha_editorial_colunas','linha_editorial_itens','linha_editorial_respostas']);
do $$
declare e record; l record; v_err text;
begin
  e := pg_temp.vo_env();
  l := pg_temp.vo_linha(e.ws, e.cli, e.usr);
  update linha_editorial_itens set post_id = e.post where id = l.item;

  perform pg_temp.vo_as(e.usr);
  begin
    update linha_editorial_itens set video_orientacao = 'vertical' where id = l.item;
  exception when others then v_err := sqlerrm;
  end;
  execute 'reset role';

  assert v_err = 'linha_item_convertido', format('converted item: %s', coalesce(v_err, 'no error'));
  raise notice 'PASS vo.7';
end $$;
rollback;

-- vo.8 a dated item outside the linha's month is still accepted
begin;
do $$
declare e record; l record; v_id uuid;
begin
  e := pg_temp.vo_env();
  l := pg_temp.vo_linha(e.ws, e.cli, e.usr);
  insert into linha_editorial_itens (linha_id, conta_id, data, tipo, titulo, ordem)
    values (l.linha, e.ws, date '2026-12-02', 'reels', 'Next month', 1) returning id into v_id;
  update linha_editorial_itens set data = date '2027-01-05' where id = v_id;
  assert (select data = date '2027-01-05' from linha_editorial_itens where id = v_id), 'outside month';
  raise notice 'PASS vo.8';
end $$;
rollback;

-- vo.9 grants (no hosted-parity helper: the migration's ACL is under test)
begin;
do $$
begin
  assert has_column_privilege('authenticated', 'public.linha_editorial_itens', 'video_orientacao', 'INSERT'), 'insert';
  assert has_column_privilege('authenticated', 'public.linha_editorial_itens', 'video_orientacao', 'UPDATE'), 'update';
  assert not has_column_privilege('anon', 'public.linha_editorial_itens', 'video_orientacao', 'SELECT'), 'anon';
  raise notice 'PASS vo.9';
end $$;
rollback;

-- vo.10 trigger order: the normalizer (..._a0_...) runs before linha_item_guard, so the guard
-- compares vertical with vertical. In the other order this raises linha_item_convertido.
begin;
select et_grant_hosted_parity(array['linhas_editoriais','linha_editorial_colunas','linha_editorial_itens','linha_editorial_respostas']);
do $$
declare e record; l record; v_err text;
begin
  e := pg_temp.vo_env();
  l := pg_temp.vo_linha(e.ws, e.cli, e.usr);
  update linha_editorial_itens set tipo = 'feed' where id = l.item;
  update linha_editorial_itens set post_id = e.post where id = l.item;

  perform pg_temp.vo_as(e.usr);
  begin
    update linha_editorial_itens set video_orientacao = 'horizontal' where id = l.item;
  exception when others then v_err := sqlerrm;
  end;
  execute 'reset role';

  assert v_err is null, format('converted non-reels item: %s', v_err);
  assert (select video_orientacao from linha_editorial_itens where id = l.item) = 'vertical', 'normalized';
  raise notice 'PASS vo.10';
end $$;
rollback;
