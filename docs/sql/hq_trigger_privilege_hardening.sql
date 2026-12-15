begin;
-- Application trigger functions are invoked by existing triggers, not public RPC.
revoke execute on function public.apply_suppression() from public, anon, authenticated;
revoke execute on function public.count_revision() from public, anon, authenticated;
revoke execute on function public.enforce_message_guardrails() from public, anon, authenticated;
alter function public.apply_suppression() set search_path = public, pg_temp;
alter function public.count_revision() set search_path = public, pg_temp;
alter function public.enforce_message_guardrails() set search_path = public, pg_temp;
alter function public.touch_updated_at() set search_path = pg_catalog;
-- Membership checks are required by authenticated RLS policies.
revoke execute on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated, service_role;
alter function public.is_member(uuid) set search_path = public, pg_temp;
commit;
