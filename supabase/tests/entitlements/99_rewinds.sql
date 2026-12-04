\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Suite for Mesaas Rewind (20261219000001_rewind.sql): `rewinds` is service-role only
-- (RLS on, no policies, REVOKE ALL from PUBLIC/anon/authenticated), `rewind_upsert` is
-- EXECUTE service_role only, one row per (conta, scope, cliente, year) with NULL cliente
-- treated as equal, regenerate writes only the working copy (never the published copy), the
-- row cascades on client delete, and the kill switch is seeded off.
-- Spec: docs/superpowers/specs/2026-12-04-rewind-design.md (PR A).
--
-- `rewinds` is excluded from the parity helper: its REVOKE is under test.

-- =====================================================================
-- grants: service-role only
-- =====================================================================
begin;
select et_grant_hosted_parity(array['rewinds']);
do $$
declare v_role text; v_priv text;
begin
  assert (select relrowsecurity from pg_class where oid = 'public.rewinds'::regclass),
    'rewinds should have RLS enabled';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rewinds'),
    'rewinds should have no policies';
  foreach v_role in array array['authenticated','anon'] loop
    foreach v_priv in array array['select','insert','update','delete','truncate','references','trigger'] loop
      assert not has_table_privilege(v_role, 'public.rewinds', v_priv),
        format('%s should not have %s on rewinds', v_role, v_priv);
    end loop;
    assert not has_function_privilege(v_role,
      'public.rewind_upsert(uuid, text, bigint, int, jsonb, uuid)', 'execute'),
      format('%s should not execute rewind_upsert', v_role);
  end loop;
  foreach v_priv in array array['select','insert','update','delete'] loop
    assert has_table_privilege('service_role', 'public.rewinds', v_priv),
      format('service_role should have %s on rewinds', v_priv);
  end loop;
  assert has_function_privilege('service_role',
    'public.rewind_upsert(uuid, text, bigint, int, jsonb, uuid)', 'execute'),
    'service_role should execute rewind_upsert';
  raise notice 'PASS 99_rewinds grants';
end $$;
rollback;

-- =====================================================================
-- shape constraints, uniqueness, working vs published copy, cascade
-- =====================================================================
begin;
do $$
declare
  v_ws uuid; v_ws2 uuid; v_uid uuid := gen_random_uuid(); v_cli bigint; v_cli_other bigint;
  v_row public.rewinds; v_row2 public.rewinds; v_failed boolean;
begin
  v_ws := et_make_workspace('pro');
  v_ws2 := et_make_workspace('pro');
  insert into clientes (user_id, conta_id, nome, sigla, cor) values (v_uid, v_ws, 'R1', 'R1', '#000')
    returning id into v_cli;
  insert into clientes (user_id, conta_id, nome, sigla, cor) values (v_uid, v_ws2, 'R2', 'R2', '#000')
    returning id into v_cli_other;

  -- workspace row: second generate updates the same row (NULL cliente treated as equal)
  v_row := rewind_upsert(v_ws, 'workspace', null, 2026, '{"v":1,"n":1}'::jsonb, null);
  v_row2 := rewind_upsert(v_ws, 'workspace', null, 2026, '{"v":1,"n":2}'::jsonb, null);
  assert v_row.id = v_row2.id, 'workspace rewind should upsert into one row';
  assert v_row2.published_at is null and v_row2.published_snapshot is null, 'a new rewind is unpublished';
  assert (v_row2.data_snapshot ->> 'n') = '2', 'upsert should replace the working snapshot';
  assert (select count(*) from rewinds where conta_id = v_ws and scope = 'workspace') = 1,
    'exactly one workspace rewind per year';

  -- direct duplicate insert with NULL cliente fails
  v_failed := false;
  begin
    insert into rewinds (conta_id, scope, cliente_id, year, data_snapshot) values (v_ws, 'workspace', null, 2026, '{}');
  exception when unique_violation then v_failed := true;
  end;
  assert v_failed, 'duplicate workspace rewind should violate rewinds_subject_year_uq';

  -- scope/cliente pairing
  v_failed := false;
  begin
    insert into rewinds (conta_id, scope, cliente_id, year, data_snapshot) values (v_ws, 'workspace', v_cli, 2025, '{}');
  exception when check_violation then v_failed := true;
  end;
  assert v_failed, 'workspace scope with a cliente should fail';
  v_failed := false;
  begin
    insert into rewinds (conta_id, scope, cliente_id, year, data_snapshot) values (v_ws, 'cliente', null, 2025, '{}');
  exception when check_violation then v_failed := true;
  end;
  assert v_failed, 'cliente scope without a cliente should fail';

  -- workspace rewind can never be published
  v_failed := false;
  begin
    update rewinds set published_snapshot = data_snapshot, published_hidden_slides = '{}', published_at = now()
      where id = v_row.id;
  exception when check_violation then v_failed := true;
  end;
  assert v_failed, 'a workspace rewind should never be published';

  -- tenant-safe FK: a client of another workspace is refused
  v_failed := false;
  begin
    insert into rewinds (conta_id, scope, cliente_id, year, data_snapshot) values (v_ws, 'cliente', v_cli_other, 2026, '{}');
  exception when foreign_key_violation then v_failed := true;
  end;
  assert v_failed, 'a cliente from another workspace should violate the composite FK';

  -- the published copy is whole or absent
  v_row := rewind_upsert(v_ws, 'cliente', v_cli, 2026, '{"v":1,"n":1}'::jsonb, null);
  v_failed := false;
  begin
    update rewinds set published_at = now() where id = v_row.id;
  exception when check_violation then v_failed := true;
  end;
  assert v_failed, 'published_at without a published snapshot should fail';

  -- regenerate never touches the published copy
  update rewinds set hidden_slides = array['gbp'], published_snapshot = data_snapshot,
    published_hidden_slides = array['top_post'], published_at = now() where id = v_row.id;
  v_row2 := rewind_upsert(v_ws, 'cliente', v_cli, 2026, '{"v":1,"n":3}'::jsonb, null);
  assert v_row2.id = v_row.id, 'client rewind should upsert into one row';
  assert (v_row2.data_snapshot ->> 'n') = '3', 'regenerate should take the new working snapshot';
  assert v_row2.hidden_slides = array['gbp'], 'regenerate should keep the working hidden_slides';
  assert (v_row2.published_snapshot ->> 'n') = '1', 'regenerate should leave the published snapshot alone';
  assert v_row2.published_hidden_slides = array['top_post'], 'regenerate should leave the published hidden slides alone';
  assert v_row2.published_at is not null, 'regenerate should keep published_at';

  -- cascade on client delete
  delete from clientes where id = v_cli;
  assert not exists (select 1 from rewinds where cliente_id = v_cli), 'client delete should cascade to rewinds';
  assert exists (select 1 from rewinds where conta_id = v_ws and scope = 'workspace'),
    'the workspace rewind should survive a client delete';

  raise notice 'PASS 99_rewinds constraints';
end $$;
rollback;

-- =====================================================================
-- kill switch seeded off
-- =====================================================================
begin;
do $$
begin
  assert (select value from platform_settings where key = 'rewind_enabled') = '{"enabled": false, "year": 2026}'::jsonb,
    'rewind_enabled should be seeded {"enabled": false, "year": 2026}';
  raise notice 'PASS 99_rewinds switch';
end $$;
rollback;
