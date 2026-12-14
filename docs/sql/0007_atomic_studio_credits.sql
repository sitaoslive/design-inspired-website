begin;
alter table public.credit_ledger add column if not exists studio_job_id uuid references public.studio_jobs(id);
create unique index if not exists credit_ledger_studio_job_once on public.credit_ledger(studio_job_id) where studio_job_id is not null;
create or replace function public.reserve_studio_credits(p_user uuid, p_job uuid, p_cost integer)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_cost is null or p_cost <= 0 then raise exception 'Invalid credit cost'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (select 1 from public.studio_jobs where id=p_job and user_id=p_user and estimated_credits=p_cost and status='running') then return false; end if;
  if exists (select 1 from public.credit_ledger where studio_job_id=p_job) then return false; end if;
  if (select coalesce(sum(delta),0) from public.credit_ledger where user_id=p_user) < p_cost then return false; end if;
  insert into public.credit_ledger(user_id,delta,reason,studio,studio_job_id)
    select p_user,-p_cost,'studio_generation:' || studio,studio,p_job from public.studio_jobs where id=p_job;
  return true;
end;
$$;
revoke all on function public.reserve_studio_credits(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_studio_credits(uuid,uuid,integer) to service_role;
commit;
