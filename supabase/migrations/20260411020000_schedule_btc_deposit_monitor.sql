-- Enable pg_cron and pg_net extensions (Supabase provides both).
-- pg_cron: schedule recurring SQL jobs inside Postgres.
-- pg_net: make HTTP requests from SQL (used to invoke the edge function).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Schedule monitor-btc-deposits to run every 5 minutes, but only when there
-- are pending BTC deposit orders and this project has explicitly provisioned
-- `project_url` and `cron_secret` in Supabase Vault. Keeping these values out
-- of migrations prevents a white-label deployment from calling another
-- project's function or inheriting its credentials.
select cron.schedule(
  'monitor-btc-deposits',          -- job name
  '*/5 * * * *',                   -- every 5 minutes
  $$
  with runtime_config as (
    select
      max(decrypted_secret) filter (where name = 'project_url') as project_url,
      max(decrypted_secret) filter (where name = 'cron_secret') as cron_secret
    from vault.decrypted_secrets
  )
  select pg_net.http_post(
    url     := runtime_config.project_url || '/functions/v1/monitor-btc-deposits',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', runtime_config.cron_secret
    ),
    body    := '{}'::jsonb
  )
  from runtime_config
  where runtime_config.project_url is not null
    and runtime_config.cron_secret is not null
    and exists (
      select 1 from public.treasury_orders
      where fulfillment_mode = 'btc_bridge'
        and status in ('awaiting_btc_deposit', 'btc_deposit_confirmed')
    );
  $$
);
