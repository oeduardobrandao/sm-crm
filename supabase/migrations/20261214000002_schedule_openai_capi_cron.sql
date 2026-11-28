-- Agenda o openai-capi-cron a cada 15 minutos.
-- Spec: docs/superpowers/specs/2026-11-28-openai-conversions-api-design.md
--
-- Aplicar SOMENTE DEPOIS que a function openai-capi-cron estiver deployada:
-- o agendamento dispara imediatamente, e sem a function o pg_cron chama um
-- endpoint inexistente. O envio segue desligado até o secret da edge function
-- OPENAI_CAPI_SEND estar em "on".
--
-- Rollback: SELECT cron.unschedule('openai-capi-cron') antes de remover a function.
--
-- Usa o subselect de vault.decrypted_secrets, NÃO a forma vault.decrypted_secret(...)
-- (essa função não existe nesta instância).
--
-- Idempotente: seguro aplicar duas vezes.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'openai-capi-cron') THEN
    PERFORM cron.unschedule('openai-capi-cron');
  END IF;
END $$;

SELECT cron.schedule(
  'openai-capi-cron',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url')
            || '/functions/v1/openai-capi-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb
  ) AS request_id;
  $$
);
