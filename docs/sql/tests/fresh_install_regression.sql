\set ON_ERROR_STOP on
-- Fresh database only. Minimal auth/storage compatibility fixtures, not live Supabase.
create schema auth;
create table auth.users(id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:greatest(0,array_length(string_to_array(name,'/'),1)-1)]$$;
\ir ../ALL_MIGRATIONS_COMBINED.sql
do $$begin
 if to_regclass('public.project_intakes') is null or to_regclass('public.customer_brands') is null or to_regclass('public.daily_operations_reviews') is null then raise exception 'missing internal tables'; end if;
 if not exists(select 1 from pg_attribute where attrelid='public.deliverables'::regclass and attname='mime_type' and not attisdropped) then raise exception 'missing delivery fields'; end if;
 if has_function_privilege('authenticated','public.publish_project_deliverables(uuid,uuid,uuid)','execute') then raise exception 'unsafe publication privilege'; end if;
 if (select count(*) from public.plans)<>3 then raise exception 'default plans missing'; end if;
end $$;
select 'Full SQL installation regression checks passed' as result;

-- Exercise the actual complete schema, not the smaller credit fixtures.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000021'),('00000000-0000-4000-8000-000000000022');
insert into public.workspaces(id,name) values('00000000-0000-4000-8000-000000000023','Test workspace'),('00000000-0000-4000-8000-000000000024','Other workspace');
insert into public.workspace_members(workspace_id,user_id,role) values('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000021','owner');
insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values('00000000-0000-4000-8000-000000000023','Visible','visible.example','ecommerce','manual','https://visible.example','replied'),('00000000-0000-4000-8000-000000000024','Hidden','hidden.example','ecommerce','manual','https://hidden.example','replied');
insert into public.agent_tasks(id,workspace_id,agent,title,review_kind) values('00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000023','closer','Review replies','reply');
grant usage on schema public to service_role;
grant select on public.workspaces,public.workspace_members,public.prospects to service_role;
grant select,update on public.agent_tasks to service_role;
grant insert on public.events to service_role;
grant usage on all sequences in schema public to service_role;
set role service_role;
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; t uuid:='00000000-0000-4000-8000-000000000025'; e jsonb;
begin
 e:=public.run_specialist_review(w,a,t);
 if (e->>'value')::int<>1 or e->'records'->0->>'label'<>'Visible' then raise exception 'tenant isolation or review count failed'; end if;
 if (select status from public.agent_tasks where id=t)<>'queued' then raise exception 'analysis incorrectly completed action'; end if;
 if (select evidence from public.agent_tasks where id=t) is distinct from e then raise exception 'evidence not persisted'; end if;
 begin
  perform public.run_specialist_review(w,'00000000-0000-4000-8000-000000000022',t);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
end $$;
reset role;
do $$begin
 if has_function_privilege('authenticated','public.run_specialist_review(uuid,uuid,uuid)','execute') then raise exception 'unsafe specialist execution privilege'; end if;
end $$;
select 'Specialist evidence regression checks passed' as result;

insert into public.agent_tasks(id,workspace_id,agent,title,review_kind) values('00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000023','trinity_ceo','Review revenue','gap');
grant select on public.payments to service_role;
set role service_role;
do $$
declare e jsonb;
begin
 e:=public.run_specialist_review('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000026');
 if e->>'unit'<>'cents' or (e->>'value')::int<>4000000 or (e->>'collectedCents')::int<>0 then raise exception 'revenue evidence incorrect'; end if;
end $$;
reset role;
select 'Specialist revenue evidence regression checks passed' as result;

-- Scheduler operates on the full schema and must be opt-in and idempotent.
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; result jsonb;
begin
 result:=public.run_due_workspace_reviews();
 if (result->>'succeeded')::int<>0 then raise exception 'disabled scheduler performed work'; end if;
 if not public.save_workspace_review_schedule(w,a,true,0) then raise exception 'schedule not saved'; end if;
 result:=public.run_due_workspace_reviews();
 if (result->>'succeeded')::int<>1 or (result->>'failed')::int<>0 then raise exception 'scheduled review failed: %',result; end if;
 if not exists(select 1 from public.workspace_review_schedules where workspace_id=w and last_status='succeeded' and attempt_count=1) then raise exception 'scheduler status not recorded'; end if;
 result:=public.run_due_workspace_reviews();
 if (result->>'succeeded')::int<>0 then raise exception 'duplicate daily scheduled run'; end if;
 if not exists(select 1 from public.review_scheduler_health where singleton and last_tick_at is not null) then raise exception 'missing scheduler heartbeat'; end if;
 if has_function_privilege('authenticated','public.run_due_workspace_reviews()','execute') then raise exception 'unsafe scheduler privilege'; end if;
 perform public.save_workspace_review_schedule(w,a,false,0);
 if exists(select 1 from public.workspace_review_schedules where workspace_id=w and enabled) then raise exception 'schedule disable failed'; end if;
end $$;
select 'Scheduled daily review regression checks passed' as result;
