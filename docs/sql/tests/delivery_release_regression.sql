\set ON_ERROR_STOP on
-- Disposable fixture after project_intake_regression.sql.
create table public.deliverables(id uuid primary key default gen_random_uuid(),workspace_id uuid,project_id uuid references public.projects(id),title text,storage_path text,version int,status text check(status in ('in_review','approved','changes_requested')),unique(project_id,title,version));
create table public.revision_requests(id uuid primary key default gen_random_uuid());
grant select,insert,update on public.deliverables to service_role;
\ir ../0018_delivery_release.sql
update public.projects set status='in_production' where id='00000000-0000-4000-8000-000000000011';
set role service_role;
do $$
declare w uuid:='00000000-0000-4000-8000-000000000004'; a uuid:='00000000-0000-4000-8000-000000000001'; p uuid:='00000000-0000-4000-8000-000000000011'; f uuid;
begin
 begin
  perform public.publish_project_deliverables(w,a,p);
  raise exception 'expected scope_incomplete';
 exception when others then if sqlerrm<>'scope_incomplete' then raise; end if;
 end;
 begin
  perform public.stage_project_deliverable(w,a,p,'Wrong title',w::text||'/'||p::text||'/file.pdf','application/pdf',100);
  raise exception 'expected deliverable_not_in_scope';
 exception when others then if sqlerrm<>'deliverable_not_in_scope' then raise; end if;
 end;
 begin
  perform public.stage_project_deliverable(w,'00000000-0000-4000-8000-000000000003',p,'Film',w::text||'/'||p::text||'/file.pdf','application/pdf',100);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if;
 end;
 f:=public.stage_project_deliverable(w,a,p,'Film',w::text||'/'||p::text||'/one.pdf','application/pdf',100);
 if (select status from public.deliverables where id=f)<>'draft' then raise exception 'not a private draft'; end if;
 f:=public.stage_project_deliverable(w,a,p,'Film',w::text||'/'||p::text||'/two.pdf','application/pdf',100);
 if (select version from public.deliverables where id=f)<>2 then raise exception 'version incorrect'; end if;
 if not public.publish_project_deliverables(w,a,p) then raise exception 'release failed'; end if;
 if (select status from public.projects where id=p)<>'in_review' then raise exception 'project state incorrect'; end if;
 if (select count(*) from public.deliverables where project_id=p and status='in_review')<>1 then raise exception 'superseded draft released'; end if;
end $$;
reset role;
do $$begin
 if has_function_privilege('authenticated','public.publish_project_deliverables(uuid,uuid,uuid)','execute') then raise exception 'unsafe public release'; end if;
 if (select count(*) from public.events where type='project.deliverables_published')<>1 then raise exception 'missing release audit'; end if;
end $$;
select 'Delivery release regression checks passed' as result;
