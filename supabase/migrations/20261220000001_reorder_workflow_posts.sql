-- Ordem dos posts dentro de um fluxo (drawer do fluxo), atomica.
--
-- workflow_posts.ordem e um inteiro por fluxo. Ate aqui o CRM gravava N
-- UPDATEs em paralelo (reorderWorkflowPosts); se um deles falhava (statement
-- timeout 57014 visto em staging), os outros ja tinham gravado e o fluxo
-- ficava com ordens repetidas. Esta RPC grava o lote inteiro numa transacao,
-- conta-scoped, all-or-nothing na posse, no mesmo desenho de
-- reorder_board_posts (20260901000020) e reorder_workflow_positions
-- (20260917000001).
--
-- Escopo (acesso por cliente): o mesmo da policy workspace_posts_all que
-- cobria o UPDATE direto: post de cliente acessivel ou post dele
-- (responsavel_id) num cliente oculto. Post que ele nao le responde como
-- inexistente (post_not_found). Quem ve todos sai no my_client_scope_all().
--
-- Nenhum trigger le ordem; o guard post_a0_sync_cliente e o
-- workflow_posts_zz_client_scope_guard so agem quando workflow_id/cliente_id/
-- responsavel_id mudam, e o workflow_posts_zz9_hub_event so dispara em
-- UPDATE OF status, custom_status_id.
--
-- EXECUTE so para authenticated: get_my_conta_id() e NULL sem auth.uid(),
-- entao service_role nao teria o que fazer aqui.

create or replace function public.reorder_workflow_posts(
  p_post_ids bigint[],
  p_ordens integer[]
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conta uuid := public.get_my_conta_id();
  v_count int;
begin
  if v_conta is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_post_ids is null or p_ordens is null
     or array_length(p_post_ids, 1) is null
     or array_length(p_post_ids, 1) is distinct from array_length(p_ordens, 1) then
    raise exception 'invalid_arguments' using errcode = 'P0001';
  end if;
  -- ordem e NOT NULL: recusa aqui em vez de um 23502 cru no meio do lote.
  if array_position(p_ordens, null) is not null then
    raise exception 'invalid_arguments' using errcode = 'P0001';
  end if;

  -- Lock em ordem estavel (padrao da casa: FOR UPDATE separado da agregacao).
  perform 1 from workflow_posts
   where id = any(p_post_ids) and conta_id = v_conta
   order by id
   for update;

  -- Posse all-or-nothing. Ids duplicados no array tambem caem aqui: o count
  -- de linhas nunca alcanca array_length com duplicatas.
  select count(*) into v_count
    from workflow_posts
   where id = any(p_post_ids) and conta_id = v_conta;
  if v_count is distinct from array_length(p_post_ids, 1) then
    raise exception 'post_not_found' using errcode = 'P0001';
  end if;
  -- [escopo] post que ele nao le = mesmo erro de inexistente
  perform public.scope_check_posts(v_conta, p_post_ids, 'post_not_found', 'P0001', false);

  update workflow_posts wp
     set ordem = u.ordem
    from unnest(p_post_ids, p_ordens) as u(id, ordem)
   where wp.id = u.id and wp.conta_id = v_conta;
end;
$$;

revoke all on function public.reorder_workflow_posts(bigint[], integer[]) from public, anon, authenticated, service_role;
grant execute on function public.reorder_workflow_posts(bigint[], integer[]) to authenticated;
