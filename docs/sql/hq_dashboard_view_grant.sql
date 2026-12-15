begin;
-- Dashboard reads the invoker-security view via the server-only service role.
grant select on public.v_daily_metrics to service_role;
commit;
