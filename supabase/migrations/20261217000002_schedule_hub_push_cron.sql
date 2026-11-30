-- 20261217000002_schedule_hub_push_cron.sql
-- Every minute: hub-push-cron (push channel of the Mesaas Hub client app).
-- MUST be applied AFTER the hub-push-cron function is deployed: the
-- schedule fires immediately (same rule as 20260813000006). Without the four
-- APNS_* secrets the function claims nothing and returns skipped, so this is
-- safe to schedule before the Apple Developer account exists.
-- Rollback: select cron.unschedule('hub-push-cron');
-- Uses the vault.decrypted_secrets subselect form (the vault.decrypted_secret(...)
-- function form does not exist on this instance).
do $$ begin
  if exists (select 1 from cron.job where jobname = 'hub-push-cron') then
    perform cron.unschedule('hub-push-cron');
  end if;
end $$;

select cron.schedule(
  'hub-push-cron',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
            || '/functions/v1/hub-push-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $$
);
