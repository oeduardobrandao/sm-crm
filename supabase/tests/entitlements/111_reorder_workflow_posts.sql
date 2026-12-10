\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- reorder_workflow_posts: suite da migration
--   20261220000001_reorder_workflow_posts.sql
-- Espelha 71_board_ordem.sql e 82_reorder_workflow_positions.sql
-- (impersonacao de `authenticated`, lock + count(*) all-or-nothing, ACL) e
-- cobre o escopo por cliente como o bloco "board order" de
-- 99_acesso_por_cliente_definer.sql (nao estrito: post dele em cliente oculto
-- pode; post que ele nao le = post_not_found).

-- 0. sem workspace ativo -> not_authenticated
begin;
do $$
declare v_no_user uuid := gen_random_uuid(); v_raised boolean := false;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_no_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform reorder_workflow_posts(array[1]::bigint[], array[0]::integer[]);
  exception when sqlstate 'P0001' then
    assert sqlerrm = 'not_authenticated', format('wrong msg: %s', sqlerrm);
    v_raised := true;
  end;
  execute 'reset role';
  assert v_raised, 'caller sem workspace ativo deve levantar not_authenticated';
  raise notice 'PASS 111.0 not_authenticated';
end $$;
rollback;

-- 0b. usuario com profile apontando para workspace do qual nao e membro -> not_authenticated
begin;
do $$
declare
  v_ws uuid; v_user uuid := gen_random_uuid(); v_cli bigint; v_post bigint;
  v_raised boolean := false; v_ordem int;
begin
  v_ws := et_make_workspace('pro');
  insert into auth.users (id) values (v_user);
  insert into workspace_members (user_id, workspace_id, role) values (v_user, v_ws, 'agent');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_user;
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (v_user, v_ws, 'C', 'C', '#000') returning id into v_cli;
  insert into workflow_posts (conta_id, cliente_id, titulo, ordem)
    values (v_ws, v_cli, 'p', 7) returning id into v_post;
  -- saiu do workspace (o profile ainda pode apontar para ele)
  delete from workspace_members where user_id = v_user and workspace_id = v_ws;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform reorder_workflow_posts(array[v_post], array[0]::integer[]);
  exception when sqlstate 'P0001' then
    assert sqlerrm = 'not_authenticated', format('wrong msg: %s', sqlerrm);
    v_raised := true;
  end;
  execute 'reset role';
  assert v_raised, 'quem nao e membro do workspace ativo deve levantar not_authenticated';
  select ordem into v_ordem from workflow_posts where id = v_post;
  assert v_ordem = 7, format('ordem deveria ficar 7, obtido %s', v_ordem);
  raise notice 'PASS 111.0b nao membro';
end $$;
rollback;

-- 1. happy path: reordena tres posts de um fluxo da propria conta numa chamada
begin;
do $$
declare
  v_ws uuid; v_user uuid := gen_random_uuid(); v_cli bigint; v_wf bigint;
  v_a bigint; v_b bigint; v_c bigint; v_oa int; v_ob int; v_oc int;
begin
  v_ws := et_make_workspace('pro');
  insert into auth.users (id) values (v_user);
  insert into workspace_members (user_id, workspace_id, role) values (v_user, v_ws, 'agent');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_user;
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (v_user, v_ws, 'C', 'C', '#000') returning id into v_cli;
  insert into workflows (user_id, conta_id, cliente_id, titulo, status)
    values (v_user, v_ws, v_cli, 'F', 'ativo') returning id into v_wf;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem)
    values (v_wf, v_ws, 'A', 0) returning id into v_a;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem)
    values (v_wf, v_ws, 'B', 1) returning id into v_b;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem)
    values (v_wf, v_ws, 'C', 2) returning id into v_c;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform reorder_workflow_posts(array[v_c, v_a, v_b], array[0, 1, 2]::integer[]);
  execute 'reset role';

  select ordem into v_oa from workflow_posts where id = v_a;
  select ordem into v_ob from workflow_posts where id = v_b;
  select ordem into v_oc from workflow_posts where id = v_c;
  assert v_oc = 0 and v_oa = 1 and v_ob = 2,
    format('esperado C=0 A=1 B=2, obtido A=%s B=%s C=%s', v_oa, v_ob, v_oc);
  raise notice 'PASS 111.1 happy path';
end $$;
rollback;

-- 2. all-or-nothing entre contas: um post alheio no lote -> post_not_found e nada muda
begin;
do $$
declare
  v_ws uuid; v_ws_other uuid; v_user uuid := gen_random_uuid(); v_user_o uuid := gen_random_uuid();
  v_cli bigint; v_cli_o bigint; v_mine bigint; v_theirs bigint; v_raised boolean := false;
  v_om int; v_ot int;
begin
  v_ws := et_make_workspace('pro');
  v_ws_other := et_make_workspace('pro');
  insert into auth.users (id) values (v_user), (v_user_o);
  insert into workspace_members (user_id, workspace_id, role) values (v_user, v_ws, 'owner'), (v_user_o, v_ws_other, 'owner');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_user;
  update profiles set conta_id = v_ws_other, active_workspace_id = v_ws_other where id = v_user_o;
  insert into clientes (user_id, conta_id, nome, sigla, cor) values (v_user, v_ws, 'C', 'C', '#000') returning id into v_cli;
  insert into clientes (user_id, conta_id, nome, sigla, cor) values (v_user_o, v_ws_other, 'O', 'O', '#000') returning id into v_cli_o;
  insert into workflow_posts (conta_id, cliente_id, titulo, ordem)
    values (v_ws, v_cli, 'MINE', 5) returning id into v_mine;
  insert into workflow_posts (conta_id, cliente_id, titulo, ordem)
    values (v_ws_other, v_cli_o, 'THEIRS', 5) returning id into v_theirs;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform reorder_workflow_posts(array[v_mine, v_theirs], array[0, 1]::integer[]);
  exception when sqlstate 'P0001' then
    assert sqlerrm = 'post_not_found', format('wrong msg: %s', sqlerrm);
    v_raised := true;
  end;
  execute 'reset role';
  assert v_raised, 'lote com post de outra conta deve levantar post_not_found';
  select ordem into v_om from workflow_posts where id = v_mine;
  select ordem into v_ot from workflow_posts where id = v_theirs;
  assert v_om = 5 and v_ot = 5, format('nada deveria mudar, obtido mine=%s theirs=%s', v_om, v_ot);
  raise notice 'PASS 111.2 all-or-nothing entre contas';
end $$;
rollback;

-- 3. argumentos invalidos: tamanhos diferentes, NULL em p_ordens, ids duplicados
begin;
do $$
declare
  v_ws uuid; v_user uuid := gen_random_uuid(); v_cli bigint; v_post bigint;
  v_err text; v_ordem int;
begin
  v_ws := et_make_workspace('pro');
  insert into auth.users (id) values (v_user);
  insert into workspace_members (user_id, workspace_id, role) values (v_user, v_ws, 'owner');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id = v_user;
  insert into clientes (user_id, conta_id, nome, sigla, cor)
    values (v_user, v_ws, 'C', 'C', '#000') returning id into v_cli;
  insert into workflow_posts (conta_id, cliente_id, titulo, ordem)
    values (v_ws, v_cli, 'p', 3) returning id into v_post;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  v_err := null;
  begin
    perform reorder_workflow_posts(array[v_post, v_post + 1]::bigint[], array[0]::integer[]);
  exception when sqlstate 'P0001' then v_err := sqlerrm;
  end;
  assert v_err = 'invalid_arguments', format('tamanhos diferentes: %s', coalesce(v_err, 'passou'));

  v_err := null;
  begin
    perform reorder_workflow_posts(array[v_post]::bigint[], array[null]::integer[]);
  exception when sqlstate 'P0001' then v_err := sqlerrm;
  end;
  assert v_err = 'invalid_arguments', format('NULL em p_ordens: %s', coalesce(v_err, 'passou'));

  v_err := null;
  begin
    perform reorder_workflow_posts('{}'::bigint[], '{}'::integer[]);
  exception when sqlstate 'P0001' then v_err := sqlerrm;
  end;
  assert v_err = 'invalid_arguments', format('lote vazio: %s', coalesce(v_err, 'passou'));

  v_err := null;
  begin
    perform reorder_workflow_posts(array[v_post, v_post]::bigint[], array[0, 1]::integer[]);
  exception when sqlstate 'P0001' then v_err := sqlerrm;
  end;
  assert v_err = 'post_not_found', format('ids duplicados: %s', coalesce(v_err, 'passou'));

  execute 'reset role';
  select ordem into v_ordem from workflow_posts where id = v_post;
  assert v_ordem = 3, format('ordem deveria ficar 3, obtido %s', v_ordem);
  raise notice 'PASS 111.3 invalid_arguments';
end $$;
rollback;

-- 4. acesso por cliente: restrito ao cliente A, B oculto
begin;
do $$
declare
  v_ws uuid := et_make_workspace('max');
  v_owner uuid := gen_random_uuid();
  v_restr uuid := gen_random_uuid();
  v_ca bigint; v_cb bigint; v_membro bigint; v_wa bigint; v_wb bigint;
  v_pa bigint; v_pa2 bigint; v_pb_own bigint; v_pb_other bigint;
  v_err text; v_o1 int; v_o2 int; v_o3 int;
begin
  insert into auth.users (id) values (v_owner), (v_restr);
  insert into workspace_members (user_id, workspace_id, role) values
    (v_owner, v_ws, 'owner'), (v_restr, v_ws, 'agent');
  update profiles set conta_id = v_ws, active_workspace_id = v_ws where id in (v_owner, v_restr);

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'A', 'A', '#111', 'ativo') returning id into v_ca;
  insert into clientes (user_id, conta_id, nome, sigla, cor, status) values (v_owner, v_ws, 'B', 'B', '#222', 'ativo') returning id into v_cb;
  update workspace_members set client_scope = 'atribuidos' where workspace_id = v_ws and user_id = v_restr;
  insert into workspace_member_clientes (workspace_id, user_id, cliente_id) values (v_ws, v_restr, v_ca);
  insert into membros (user_id, conta_id, nome, crm_user_id) values (v_owner, v_ws, 'Restr', v_restr) returning id into v_membro;

  insert into workflows (user_id, conta_id, cliente_id, titulo, status) values (v_owner, v_ws, v_ca, 'WA', 'ativo') returning id into v_wa;
  insert into workflows (user_id, conta_id, cliente_id, titulo, status) values (v_owner, v_ws, v_cb, 'WB', 'ativo') returning id into v_wb;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem) values (v_wa, v_ws, 'pA', 0) returning id into v_pa;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem) values (v_wa, v_ws, 'pA2', 1) returning id into v_pa2;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem, responsavel_id) values (v_wb, v_ws, 'pBown', 0, v_membro) returning id into v_pb_own;
  insert into workflow_posts (workflow_id, conta_id, titulo, ordem) values (v_wb, v_ws, 'pBother', 1) returning id into v_pb_other;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_restr, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- cliente acessivel: pode
  v_err := null;
  begin
    perform reorder_workflow_posts(array[v_pa2, v_pa], array[0, 1]::integer[]);
  exception when others then v_err := sqlerrm;
  end;
  assert v_err is null, 'restrito reordena no cliente A: ' || coalesce(v_err, '');

  -- post de cliente oculto que nao e dele, junto com um post dele: nada muda
  v_err := null;
  begin
    perform reorder_workflow_posts(array[v_pb_other, v_pb_own], array[0, 1]::integer[]);
  exception when sqlstate 'P0001' then v_err := sqlerrm;
  end;
  assert v_err = 'post_not_found', 'post oculto responde como inexistente: ' || coalesce(v_err, 'reordenou');

  -- post dele em cliente oculto (nao estrito, como o UPDATE direto): pode
  v_err := null;
  begin
    perform reorder_workflow_posts(array[v_pb_own], array[5]::integer[]);
  exception when others then v_err := sqlerrm;
  end;
  assert v_err is null, 'post dele em cliente oculto: ' || coalesce(v_err, '');

  execute 'reset role';
  select ordem into v_o1 from workflow_posts where id = v_pa2;
  select ordem into v_o2 from workflow_posts where id = v_pb_other;
  select ordem into v_o3 from workflow_posts where id = v_pb_own;
  assert v_o1 = 0, format('pA2 deveria ter ordem 0, obtido %s', v_o1);
  assert v_o2 = 1, format('pBother deveria ficar 1, obtido %s', v_o2);
  assert v_o3 = 5, format('pBown deveria ter ordem 5, obtido %s', v_o3);

  -- dono (ve todos) reordena o fluxo de B
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform reorder_workflow_posts(array[v_pb_other, v_pb_own], array[0, 1]::integer[]);
  execute 'reset role';
  select ordem into v_o2 from workflow_posts where id = v_pb_other;
  assert v_o2 = 0, format('dono deveria reordenar B, obtido %s', v_o2);

  raise notice 'PASS 111.4 acesso por cliente';
end $$;
rollback;

-- 5. ACL: so authenticated executa
begin;
do $$
begin
  assert has_function_privilege('authenticated', 'public.reorder_workflow_posts(bigint[], integer[])', 'execute'),
    'authenticated deve executar reorder_workflow_posts';
  assert not has_function_privilege('anon', 'public.reorder_workflow_posts(bigint[], integer[])', 'execute'),
    'anon nao pode executar reorder_workflow_posts';
  assert not has_function_privilege('service_role', 'public.reorder_workflow_posts(bigint[], integer[])', 'execute'),
    'service_role nao executa reorder_workflow_posts';
  assert not has_function_privilege('public', 'public.reorder_workflow_posts(bigint[], integer[])', 'execute'),
    'PUBLIC nao executa reorder_workflow_posts';
  raise notice 'PASS 111.5 ACL';
end $$;
rollback;
