\set ON_ERROR_STOP on
-- Dedicated disposable PostgreSQL fixture. Never run against production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create table auth.users(id uuid primary key);
create table public.workspaces(id uuid primary key);
create table public.workspace_members(workspace_id uuid references workspaces, user_id uuid references auth.users, role text, primary key(workspace_id,user_id));
create table public.studio_jobs(id uuid primary key,user_id uuid references auth.users,studio text,estimated_credits integer,status text);
create table public.studio_assets(id uuid primary key,job_id uuid references studio_jobs);
create table public.credit_ledger(id bigint generated always as identity primary key,user_id uuid not null references auth.users,delta int not null,reason text not null,studio text,created_at timestamptz default now());
create table public.events(id bigint generated always as identity primary key,workspace_id uuid references workspaces,actor text,entity text,entity_id uuid,type text,payload jsonb);
grant select,insert,update on public.credit_ledger to service_role;
grant select on public.workspace_members,public.studio_jobs,public.studio_assets to service_role;
grant insert on public.events to service_role;
grant usage on all sequences in schema public to service_role;
\ir ../0007_atomic_studio_credits.sql
\ir ../0009_studio_credit_refunds.sql
\ir ../0013_customer_credit_administration.sql
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
insert into workspaces values ('00000000-0000-4000-8000-000000000004');
insert into workspace_members values ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','owner');
insert into studio_jobs values ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000002','Image Studio',3,'running');
set role service_role;
do $$
declare w uuid:='00000000-0000-4000-8000-000000000004'; a uuid:='00000000-0000-4000-8000-000000000001'; u uuid:='00000000-0000-4000-8000-000000000002'; outsider uuid:='00000000-0000-4000-8000-000000000003'; req uuid:='00000000-0000-4000-8000-000000000006'; j uuid:='00000000-0000-4000-8000-000000000005'; r jsonb;
begin
 r:=public.adjust_customer_credits(w,a,u,req,10,'Trial grant');
 if (r->>'balance')::integer<>10 then raise exception 'grant balance wrong'; end if;
 r:=public.adjust_customer_credits(w,a,u,req,10,'Trial grant');
 if not (r->>'duplicate')::boolean or (r->>'balance')::integer<>10 then raise exception 'idempotency failed'; end if;
 begin
  perform public.adjust_customer_credits(w,a,u,req,11,'Trial grant');
  raise exception 'expected request_conflict';
 exception when others then if sqlerrm<>'request_conflict' then raise; end if;
 end;
 begin
  perform public.adjust_customer_credits(w,outsider,u,gen_random_uuid(),1,'unauthorized');
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if;
 end;
 if not public.reserve_studio_credits(u,j,3) then raise exception 'reservation failed'; end if;
 if public.reserve_studio_credits(u,j,3) then raise exception 'duplicate debit'; end if;
 if public.customer_credit_balance(u)<>7 then raise exception 'incorrect balance after debit'; end if;
 begin
  perform public.adjust_customer_credits(w,a,u,gen_random_uuid(),-8,'Remove credits');
  raise exception 'expected insufficient_credits';
 exception when others then if sqlerrm<>'insufficient_credits' then raise; end if;
 end;
 if public.customer_credit_balance(u)<>7 then raise exception 'failed debit altered balance'; end if;
end $$;
reset role;
update studio_jobs set status='failed';
set role service_role;
do $$
begin
 if not public.refund_studio_credits('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000005') then raise exception 'refund failed'; end if;
 if not public.refund_studio_credits('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000005') then raise exception 'refund retry failed'; end if;
 if public.customer_credit_balance('00000000-0000-4000-8000-000000000002')<>10 then raise exception 'refund not idempotent'; end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from events where type='credits.adjusted')<>1 then raise exception 'audit event duplicated'; end if;
 if has_function_privilege('authenticated','public.adjust_customer_credits(uuid,uuid,uuid,uuid,integer,text)','execute') then raise exception 'customer can adjust credits'; end if;
 if has_function_privilege('anon','public.customer_credit_balance(uuid)','execute') then raise exception 'anonymous balance exposed'; end if;
end $$;
select 'Customer credit regression checks passed' as result;
