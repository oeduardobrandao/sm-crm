\set ON_ERROR_STOP on
\i supabase/tests/entitlements/_helpers.sql

-- Grant-surface assertions for 20260924000001_lockdown_definer_function_grants.sql,
-- plus the service-role-only helpers/trigger functions/generator added by
-- 20260925000030_tarefa_series.sql (the last seven entries of the first array).
-- _financeiro_calcular (20261027000003_financeiro_v2_calculo.sql) is the Financeiro v2
-- allocation core: called by the read RPCs and the pg_cron close job, never by a user.
-- _financeiro_sincronizar_legado / _financeiro_inicio_editavel (20261027000004_financeiro_v2_escrita.sql)
-- are the write RPCs' legacy write-through and "vale a partir de" check.
-- _financeiro_normalizar / _financeiro_encerrar_atribuicoes / _financeiro_v2_legado_trigger
-- (20261027000005_financeiro_v2_seed_legado.sql) are the seed's cargo matching, the
-- shared encerrado cutoff and the legacy-capture trigger function on clientes/membros.
-- financeiro_rolar_periodos (20261027000006_financeiro_v2_periodos_job.sql) is the hourly
-- pg_cron period close job: it runs across every workspace, never called by a user.
--
-- close_suggestion_on_publish (20261106000001) is the trigger function that closes a pending
-- edit suggestion as 'superseded' when its post is published.
--
-- upsert_edit_suggestion gained p_suggested_captions in 20261112000001 (9 args).
-- _record_post_geral_caption_version / post_targets_geral_caption_version (same migration)
-- record the Geral caption in post_content_versions: called by the post_targets trigger and
-- by accept_edit_suggestion, never by a user.
--
-- list_instagram_automation_contacts gained p_origin in 20261221000002 (12 args), and
-- claim_story_automation_send (same migration) is the story-reply twin of
-- claim_automation_send.
--
-- Locally there is no hosted pg_default_acl granting anon/authenticated EXECUTE
-- at function-creation time (see _helpers.sql), so `anon`/`authenticated` already
-- read false here even without the fix -- this suite can't reproduce the hosted-only
-- bug itself. What it DOES guard against: a future edit to this migration (or a
-- CREATE OR REPLACE elsewhere) dropping the explicit `GRANT ... TO service_role`,
-- which would silently break every edge function / cron calling these RPCs with the
-- service-role key -- exactly the "REVOKE FROM PUBLIC also strips service_role"
-- failure mode. It also pins the intended anon/authenticated=false state so hosted
-- drift is caught by comparing prod's live proacl against this list, not by this
-- suite alone.
do $$
declare
  v_fn text;
  v_fns text[] := array[
    'public.set_story_segment_field(bigint, int, text, text)',
    'public.mark_platform_published(bigint, text, text, uuid, jsonb)',
    'public.record_post_status_change(bigint, text, text, uuid, bigint, jsonb)',
    'public.record_client_approval(bigint, text, text, text, boolean, text, text, uuid, text)',
    'public.claim_cron_triage(text, text, int)',
    'public.claim_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int)',
    'public.claim_story_automation_send(text, uuid, uuid, text, text, text, text, timestamptz, int)',
    'public.claim_retryable_automation_sends(int)',
    'public.fail_ineligible_automation_sends()',
    'public.mark_automation_dm_sent(uuid, text)',
    'public.automation_media_finalize(uuid, text, bigint, text)',
    'public.automation_media_release(uuid, text)',
    'public.create_instagram_connect_link(bigint, uuid, uuid, int)',
    'public.revoke_instagram_connect_link(bigint, uuid)',
    'public.briefing_audio_finalize(uuid, bigint, uuid, text, bigint, text, int)',
    'public.briefing_audio_release(uuid, bigint, uuid)',
    'public.briefing_audio_apply_transcript(uuid, bigint, uuid, text, text, int)',
    'public.ideia_audio_finalize(uuid, uuid, text, text, bigint, text, int)',
    'public.ideia_audio_release(uuid, uuid, text)',
    'public.ideia_audio_apply_transcript(uuid, uuid, text, text, int)',
    'public.ideia_file_insert_with_quota(jsonb)',
    'public.upsert_edit_suggestion(bigint, uuid, text, jsonb, text, text, text[], jsonb, jsonb)',
    'public.create_edit_suggestion_notification(bigint)',
    'public.create_post_approval_notification(bigint, text, text)',
    'public.insert_notification_batch(uuid, uuid[], text, text, jsonb, uuid, bigint)',
    'public.resolve_notification_targets(uuid, bigint, text[], bigint)',
    'public.notification_deadline_candidates()',
    'public.bulk_move_items(uuid, bigint[], bigint[], bigint)',
    'public.file_insert_with_quota(jsonb)',
    'public.folder_breadcrumbs(bigint)',
    'public.folder_sizes_batch(bigint[])',
    'public.folder_total_size(bigint)',
    'public.post_file_link_set_cover(bigint)',
    'public.post_media_insert_with_quota(jsonb)',
    'public.post_media_set_from_uploads(uuid, bigint, uuid, jsonb)',
    'public.post_media_set_cover(bigint)',
    'public.import_commit_row(uuid, bigint, text, text, jsonb)',
    'public.import_resolve_cliente(uuid, bigint, jsonb)',
    'public.effective_plan_limit(uuid, text)',
    'public.expire_and_cleanup_invites()',
    'public.tarefa_serie_materializar(bigint, date)',
    'public.tarefa_serie_garantir_aberta(bigint, date)',
    'public.tarefas_serie_ao_concluir_fn()',
    'public.tarefas_serie_ao_excluir_fn()',
    'public.tarefa_series_apos_retomar_fn()',
    'public.tarefa_serie_validar_refs(uuid, bigint, bigint)',
    'public.generate_recurring_tarefas()',
    'public.agenda_materializar(bigint, date)',
    'public.agenda_regenerar(bigint, boolean)',
    'public.agenda_gerar_horizonte()',
    'public.agenda_validar_payload(uuid, jsonb, public.agenda_eventos)',
    'public.agenda_notificar(uuid, bigint, bigint, text, uuid[], uuid, jsonb)',
    'public.agenda_pode_editar(public.agenda_eventos, uuid, uuid)',
    'public.agenda_definir_participantes(bigint, uuid, uuid, uuid[])',
    'public.agenda_tick_lembretes(timestamptz, boolean)',
    'public.agenda_claim_emails_lembrete(int)',
    'public.agenda_marcar_email_lembrete(bigint, uuid, int, timestamptz, boolean)',
    'public.rebuild_instagram_automation_contacts(uuid, uuid)',
    'public.instagram_automation_contact_source(uuid, uuid)',
    'public._financeiro_calcular(uuid, date)',
    'public._financeiro_sincronizar_legado(uuid, date)',
    'public._financeiro_inicio_editavel(uuid, date)',
    'public._financeiro_normalizar(text)',
    'public._financeiro_encerrar_atribuicoes(uuid, bigint, date)',
    'public._financeiro_v2_legado_trigger()',
    'public.financeiro_rolar_periodos(date)',
    'public.close_suggestion_on_publish()',
    'public._record_post_geral_caption_version(bigint, text, text)',
    'public.post_targets_geral_caption_version()'
  ];
  -- check_resource_limit and rls_auto_enable are deliberately excluded: they have
  -- no CREATE FUNCTION in any migration in this repo (prod-only drift, locked down
  -- there manually), so has_function_privilege() on a fresh CI database would raise
  -- "function does not exist" rather than assert anything.
begin
  foreach v_fn in array v_fns loop
    assert has_function_privilege('anon', v_fn, 'EXECUTE') = false,
      format('anon must NOT execute %s', v_fn);
    assert has_function_privilege('authenticated', v_fn, 'EXECUTE') = false,
      format('authenticated must NOT execute %s', v_fn);
    assert has_function_privilege('service_role', v_fn, 'EXECUTE') = true,
      format('service_role must keep execute on %s (PUBLIC revoke strips it without the explicit grant)', v_fn);
  end loop;
  raise notice 'PASS 96_lockdown_definer_function_grants (% functions)', array_length(v_fns, 1);
end $$;

-- resolve_workspace_plan and effective_plan_feature are special cases: both are
-- called from code paths that execute under the QUERYING role, not the function
-- owner, so authenticated must keep EXECUTE even though the function itself is
-- otherwise a service-only helper:
--   - resolve_workspace_plan: called directly inside the RLS SELECT policies on
--     global_banners/global_popups (`... to authenticated using (... and
--     resolve_workspace_plan(...) ...)`) -- RLS policies always evaluate as the
--     querying role.
--   - effective_plan_feature: called from get_workflow_analytics
--     (LANGUAGE sql STABLE SECURITY INVOKER) -- SECURITY INVOKER runs the whole
--     function body, including internal calls, as the caller.
--   - agenda_pode_ver_evento: called directly inside the RLS SELECT policy on
--     agenda_eventos (20261005000001_agenda_eventos.sql), so it evaluates as the
--     querying role.
--   - list_instagram_automation_contacts / instagram_automation_contact_counts:
--     SECURITY INVOKER read RPCs called straight from the CRM as the logged-in
--     user (20261009000002); RLS on the contacts tables does the tenant filter.
-- Only anon is revoked (same pattern already used by popup_trigger_matches).
do $$
declare
  v_fn text;
  v_fns text[] := array[
    'public.resolve_workspace_plan(uuid)',
    'public.effective_plan_feature(uuid, text)',
    'public.agenda_pode_ver_evento(bigint, boolean, uuid)',
    'public.list_instagram_automation_contacts(bigint, uuid, timestamptz, timestamptz, boolean, text, int, int, boolean, timestamptz, uuid, text)',
    'public.instagram_automation_contact_counts()'
  ];
begin
  foreach v_fn in array v_fns loop
    assert has_function_privilege('anon', v_fn, 'EXECUTE') = false,
      format('anon must NOT execute %s', v_fn);
    assert has_function_privilege('authenticated', v_fn, 'EXECUTE') = true,
      format('authenticated must execute %s (called from an invoker-context code path)', v_fn);
    assert has_function_privilege('service_role', v_fn, 'EXECUTE') = true,
      format('service_role must keep execute on %s', v_fn);
  end loop;
  raise notice 'PASS 96_lockdown_definer_function_grants (invoker-context exceptions)';
end $$;
