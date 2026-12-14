\set ON_ERROR_STOP on
-- Disposable fixture after service_scope_regression.sql.
alter table public.projects add column id uuid default gen_random_uuid() primary key,
 add column deal_id uuid references public.deals(id),add column offer_code text,
 add column portal_token_hash text unique,add column portal_token_expires_at timestamptz,
 add column updated_at timestamptz default now();
alter table public.deals add column workspace_id uuid references public.workspaces;
grant select,update on public.projects to service_role;
grant select on public.deals to service_role;
\ir ../0017_project_intake.sql
update public.deals set workspace_id='00000000-0000-4000-8000-000000000004';
insert into public.projects(id,workspace_id,status,deal_id,offer_code,portal_token_hash,portal_token_expires_at)
select '00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000004','onboarding',id,'test_scope','valid-fixture-hash',now()+interval '1 day'
from public.deals where amount_usd_cents=10000;
set role service_role;
do $$
declare w uuid:='00000000-0000-4000-8000-000000000004'; a uuid:='00000000-0000-4000-8000-000000000001'; p uuid:='00000000-0000-4000-8000-000000000011'; v integer;
begin
 begin
  perform public.submit_project_intake('valid-fixture-hash','Objective','[]',0);
  raise exception 'expected incomplete intake';
 exception when others then if sqlerrm<>'incomplete_intake' then raise; end if;
 end;
 v:=public.submit_project_intake('valid-fixture-hash','Objective','["Approved logo"]',0);
 if v<>1 then raise exception 'first version invalid'; end if;
 begin
  perform public.submit_project_intake('valid-fixture-hash','Stale','["Logo"]',0);
  raise exception 'expected intake_changed';
 exception when others then if sqlerrm<>'intake_changed' then raise; end if;
 end;
 v:=public.submit_project_intake('valid-fixture-hash','Updated objective','["Updated logo"]',1);
 if v<>2 then raise exception 'second version invalid'; end if;
 if public.accept_project_intake(w,a,p,1) then raise exception 'accepted stale brief'; end if;
 begin
  perform public.accept_project_intake(w,'00000000-0000-4000-8000-000000000003',p,2);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if;
 end;
 if not public.accept_project_intake(w,a,p,2) then raise exception 'valid review failed'; end if;
 if public.accept_project_intake(w,a,p,2) then raise exception 'duplicate approval'; end if;
 if (select status from public.projects where id=p)<>'in_production' then raise exception 'production state not saved'; end if;
 begin
  perform public.submit_project_intake('valid-fixture-hash','After acceptance','["Logo"]',2);
  raise exception 'expected onboarding_unavailable';
 exception when others then if sqlerrm<>'onboarding_unavailable' then raise; end if;
 end;
end $$;
reset role;
update public.projects set status='onboarding',portal_token_hash=null where id='00000000-0000-4000-8000-000000000011';
set role service_role;
do $$begin
 begin
  perform public.submit_project_intake('valid-fixture-hash','Revoked','["Logo"]',2);
  raise exception 'expected onboarding_unavailable';
 exception when others then if sqlerrm<>'onboarding_unavailable' then raise; end if;
 end;
end $$;
reset role;
do $$begin
 if (select count(*) from public.events where type='project.intake_accepted')<>1 then raise exception 'audit event missing or duplicated'; end if;
 if has_table_privilege('authenticated','public.project_intakes','select') then raise exception 'private intake exposed'; end if;
 if has_function_privilege('anon','public.submit_project_intake(text,text,jsonb,integer)','execute') then raise exception 'public invocation allowed'; end if;
end $$;
select 'Project intake regression checks passed' as result;
