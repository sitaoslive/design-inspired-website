begin;
alter table public.credit_ledger add column if not exists refund_for_job_id uuid references public.studio_jobs(id);
create unique index if not exists credit_ledger_refund_once on public.credit_ledger(refund_for_job_id) where refund_for_job_id is not null;
create or replace function public.refund_studio_credits(p_user uuid,p_job uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 if not exists(select 1 from public.studio_jobs where id=p_job and user_id=p_user and status='failed') then return false; end if;
 if exists(select 1 from public.studio_assets where job_id=p_job) then return false; end if;
 if exists(select 1 from public.credit_ledger where refund_for_job_id=p_job) then return true; end if;
 insert into public.credit_ledger(user_id,delta,reason,studio,refund_for_job_id)
 select user_id,-delta,'studio_generation_refund',studio,p_job from public.credit_ledger
 where studio_job_id=p_job and user_id=p_user and delta<0;
 return found;
end;
$$;
revoke all on function public.refund_studio_credits(uuid,uuid) from public,anon,authenticated;
grant execute on function public.refund_studio_credits(uuid,uuid) to service_role;
-- Job status is authoritative for refunds; only server code may mutate jobs.
revoke insert,update,delete on public.studio_jobs from authenticated,anon;
commit;
