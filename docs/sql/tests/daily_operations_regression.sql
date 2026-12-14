\set ON_ERROR_STOP on
-- Disposable PostgreSQL fixture, following the credit and multibrand tests.
-- Supabase service_role has BYPASSRLS. Reproduce that property in this isolated fixture.
alter role service_role bypassrls;
alter table public.workspaces add column timezone text not null default 'America/Bogota';
alter table public.workspaces add column monthly_revenue_target_cents int not null default 4000000;
create table public.payments(workspace_id uuid,amount_usd_cents int,refunded_usd_cents int,paid_at timestamptz);
create table public.prospects(workspace_id uuid,status text);
create table public.messages(workspace_id uuid,status text,scheduled_for timestamptz,updated_at timestamptz);
create table public.projects(workspace_id uuid,status text,due_on date);
create table public.subscriptions(workspace_id uuid,status text,current_period_end timestamptz);
create table public.offers(active boolean,estimated_internal_cost_cents int);
create table public.agent_tasks(id uuid primary key default gen_random_uuid(),workspace_id uuid,agent text,title text,status text,result_summary text);
grant select on public.workspaces,public.payments,public.prospects,public.messages,public.projects,public.subscriptions,public.offers to service_role;
grant select,insert,update on public.agent_tasks to service_role;
\ir ../0015_daily_operations_review.sql
insert into public.workspaces(id) values ('00000000-0000-4000-8000-000000000010');
insert into public.payments values ('00000000-0000-4000-8000-000000000004',100000,10000,now()),('00000000-0000-4000-8000-000000000010',9000000,0,now());
insert into public.prospects values ('00000000-0000-4000-8000-000000000004','replied'),('00000000-0000-4000-8000-000000000010','replied'),('00000000-0000-4000-8000-000000000004','qualified');
insert into public.messages values ('00000000-0000-4000-8000-000000000004','draft',now()-interval '1 hour',now()),('00000000-0000-4000-8000-000000000004','draft',now()+interval '1 day',now()),('00000000-0000-4000-8000-000000000004','sending',null,now()-interval '1 hour');
insert into public.projects values ('00000000-0000-4000-8000-000000000004','in_production',current_date-3),('00000000-0000-4000-8000-000000000004','delivered',current_date-3);
insert into public.subscriptions values ('00000000-0000-4000-8000-000000000004','active',now()+interval '2 days');
insert into public.offers values(true,null),(false,null),(true,100);
set role service_role;
do $$
declare w uuid:='00000000-0000-4000-8000-000000000004'; a uuid:='00000000-0000-4000-8000-000000000001'; r jsonb; again jsonb; snap jsonb;
begin
 r:=public.run_daily_operations_review(w,a);
 snap:=r->'snapshot';
 if (snap->>'collectedCents')::bigint<>90000 or (snap->>'gapCents')::bigint<>3910000 then raise exception 'financial snapshot invalid'; end if;
 if (snap->>'replies')::int<>1 or (snap->>'drafts')::int<>1 or (snap->>'uncertain')::int<>1 or (snap->>'overdue')::int<>1 or (snap->>'renewals')::int<>1 or (snap->>'qualified')::int<>1 or (snap->>'missingCosts')::int<>1 then raise exception 'operational snapshot invalid'; end if;
 again:=public.run_daily_operations_review(w,a);
 if r<>again then raise exception 'repeat review must return saved snapshot'; end if;
 if (select count(*) from public.agent_tasks where workspace_id=w)<>8 then raise exception 'unexpected task count'; end if;
 begin
  perform public.run_daily_operations_review(w,'00000000-0000-4000-8000-000000000003');
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if;
 end;
end $$;
reset role;
do $$begin
 if has_function_privilege('authenticated','public.run_daily_operations_review(uuid,uuid)','execute') then raise exception 'public invocation allowed'; end if;
 if has_table_privilege('authenticated','public.daily_operations_reviews','select') then raise exception 'review exposed'; end if;
end $$;
select 'Daily review regression checks passed' as result;
