-- Run only in an authorized Supabase environment, after migration 0020.
-- Enable the Supabase Cron / pg_cron extension first. See https://supabase.com/docs/guides/cron/quickstart
-- The named job is idempotent under the same database user. No external HTTP calls.
select cron.schedule('trinity-daily-review','*/15 * * * *','select public.run_due_workspace_reviews();');
-- To stop the job: select cron.unschedule('trinity-daily-review');
