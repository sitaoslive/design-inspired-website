-- Apply migration 0046 first. Enable pg_cron in the intended environment.
-- Opt-in: only workspaces with their existing daily review schedule enabled are processed.
select cron.schedule('trinity-executive-review','*/15 * * * *','select public.run_trinity_executive_tick();');
-- Stop: select cron.unschedule('trinity-executive-review');
-- Health: select * from public.trinity_worker_health;
