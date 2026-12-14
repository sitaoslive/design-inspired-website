begin;
alter table public.deliverables drop constraint if exists deliverables_status_check;
alter table public.deliverables add constraint deliverables_status_check check(status in ('draft','in_review','approved','changes_requested'));
alter table public.deliverables add column if not exists mime_type text;
alter table public.deliverables add column if not exists file_size_bytes bigint;
revoke insert,update,delete on public.deliverables,public.projects,public.revision_requests from public,anon,authenticated;

create or replace function public.stage_project_deliverable(p_workspace uuid,p_actor uuid,p_project uuid,p_title text,p_path text,p_mime text,p_bytes integer)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; v int; result_id uuid; requirements jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into p from public.projects where id=p_project and workspace_id=p_workspace for update;
 if not found or p.status not in ('in_production','revision') then raise exception 'production_unavailable'; end if;
 if p_title is null or length(trim(p_title)) not between 1 and 300 or p_path is null or left(p_path,length(p_workspace::text||'/'||p_project::text||'/'))<>p_workspace::text||'/'||p_project::text||'/' or p_bytes is null or p_bytes not between 1 and 5242880 or p_mime is null or p_mime not in ('image/png','image/jpeg','image/webp','application/pdf','video/mp4') then raise exception 'invalid_deliverable'; end if;
 select coalesce(service_scope_snapshot->'deliverables','[]'::jsonb) into requirements from public.deals where id=p.deal_id and workspace_id=p.workspace_id and offer_code=p.offer_code;
 if jsonb_array_length(coalesce(requirements,'[]'::jsonb))>0 and not exists(select 1 from jsonb_array_elements_text(requirements) r where r=trim(p_title)) then raise exception 'deliverable_not_in_scope'; end if;
 select coalesce(max(version),0)+1 into v from public.deliverables where project_id=p.id and workspace_id=p.workspace_id and title=trim(p_title);
 insert into public.deliverables(workspace_id,project_id,title,storage_path,version,status,mime_type,file_size_bytes) values(p_workspace,p_project,trim(p_title),p_path,v,'draft',p_mime,p_bytes) returning id into result_id;
 return result_id;
end $$;

create or replace function public.publish_project_deliverables(p_workspace uuid,p_actor uuid,p_project uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; requirements jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into p from public.projects where id=p_project and workspace_id=p_workspace for update;
 if not found or p.status not in ('in_production','revision') then raise exception 'production_unavailable'; end if;
 select coalesce(service_scope_snapshot->'deliverables','[]'::jsonb) into requirements from public.deals where id=p.deal_id and workspace_id=p.workspace_id and offer_code=p.offer_code;
 if exists(select 1 from jsonb_array_elements_text(coalesce(requirements,'[]'::jsonb)) r where not exists(select 1 from public.deliverables d where d.project_id=p.id and d.workspace_id=p.workspace_id and d.title=r)) then raise exception 'scope_incomplete'; end if;
 if exists(select 1 from public.deliverables d where d.project_id=p.id and d.workspace_id=p.workspace_id and d.status='changes_requested' and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version)) then raise exception 'revision_incomplete'; end if;
 update public.deliverables d set status='in_review' where d.project_id=p.id and d.workspace_id=p.workspace_id and d.status='draft'
 and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version);
 if not found then raise exception 'no_new_deliverables'; end if;
 update public.projects set status='in_review',updated_at=now() where id=p.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'project',p.id,'project.deliverables_published','{}'::jsonb);
 return true;
end $$;
revoke all on function public.stage_project_deliverable(uuid,uuid,uuid,text,text,text,integer),public.publish_project_deliverables(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.stage_project_deliverable(uuid,uuid,uuid,text,text,text,integer),public.publish_project_deliverables(uuid,uuid,uuid) to service_role;
commit;
