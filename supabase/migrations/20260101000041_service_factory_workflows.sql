begin;
alter table public.offers add column if not exists production_workflow jsonb not null default '[]';
create or replace function public.valid_service_workflow(p_steps jsonb,p_deliverables text[])
returns boolean language plpgsql immutable security invoker set search_path=public,pg_temp as $$
declare s jsonb;
begin
 if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps)>20 or length(p_steps::text)>24000 then return false; end if;
 for s in select value from jsonb_array_elements(p_steps) loop
  if jsonb_typeof(s) is distinct from 'object' or coalesce(length(trim(s->>'title')),0) not between 1 and 160 or coalesce(s->>'role','') not in ('strategy','creative','production','quality','delivery') or coalesce(length(trim(s->>'instructions')),0) not between 1 and 1000 or coalesce(s->>'minutes','') !~ '^[0-9]{1,5}$' or (s->>'minutes')::int not between 1 and 10080 then return false; end if;
  if s->>'deliverable' is not null and not coalesce((s->>'deliverable')=any(p_deliverables),false) then return false; end if;
 end loop;
 return true;
end $$;
alter table public.offers add constraint offer_production_workflow_valid check(public.valid_service_workflow(production_workflow,included_deliverables));
create or replace function public.capture_deal_service_scope()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.offers%rowtype;
begin
 if tg_op='UPDATE' then
  if new.service_scope_snapshot is distinct from old.service_scope_snapshot then raise exception 'deal_scope_is_immutable'; end if;
  return new;
 end if;
 select * into strict o from public.offers where code=new.offer_code and active for share;
 if new.amount_usd_cents<>o.price_usd_cents then raise exception 'offer_price_changed'; end if;
 new.service_scope_snapshot:=jsonb_build_object('offerCode',o.code,'offerName',o.name,'description',o.service_description,'deliverables',o.included_deliverables,'intakeRequirements',o.intake_requirements,'priceCents',new.amount_usd_cents,'creditCents',new.credit_usd_cents,'billing',o.billing,'deliveryDays',o.delivery_business_days,'revisionRounds',o.revision_rounds,'workflow',o.production_workflow,'catalogueRevision',o.catalogue_revision,'estimatedCostCents',o.estimated_internal_cost_cents);
 return new;
end $$;

create table if not exists public.project_service_steps (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete restrict,
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 step_number integer not null check(step_number>0),
 title text not null, role text not null, instructions text not null, planned_minutes integer not null check(planned_minutes>0),
 required_deliverable text, status text not null default 'pending' check(status in ('pending','completed')),
 evidence text, deliverable_id uuid references public.deliverables(id), completed_by uuid references auth.users(id), completed_at timestamptz,
 unique(project_id,step_number),
 check(status<>'completed' or (completed_by is not null and completed_at is not null and length(trim(evidence))>0 and (required_deliverable is null or deliverable_id is not null)))
);
alter table public.project_service_steps enable row level security;
revoke all on public.project_service_steps from public,anon,authenticated;
grant select,insert,update on public.project_service_steps to service_role;
create or replace function public.initialize_project_workflow()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare steps jsonb; s record;
begin
 if new.status='in_production' and old.status='onboarding' then
  select service_scope_snapshot->'workflow' into steps from public.deals where id=new.deal_id and workspace_id=new.workspace_id;
  for s in select value,ordinality from jsonb_array_elements(coalesce(steps,'[]'::jsonb)) with ordinality loop
   insert into public.project_service_steps(project_id,workspace_id,step_number,title,role,instructions,planned_minutes,required_deliverable)
   values(new.id,new.workspace_id,s.ordinality,s.value->>'title',s.value->>'role',s.value->>'instructions',(s.value->>'minutes')::int,s.value->>'deliverable') on conflict(project_id,step_number) do nothing;
  end loop;
 end if;
 if new.status='in_review' and old.status is distinct from new.status then
  if exists(select 1 from public.project_service_steps where project_id=new.id and workspace_id=new.workspace_id and status<>'completed') then raise exception 'production_workflow_incomplete'; end if;
  if exists(select 1 from public.project_service_steps step_row join public.deliverables d on d.id=step_row.deliverable_id where step_row.project_id=new.id and step_row.workspace_id=new.workspace_id and exists(select 1 from public.deliverables n where n.project_id=new.id and n.workspace_id=new.workspace_id and n.title=d.title and n.version>d.version)) then raise exception 'production_evidence_outdated'; end if;
 end if;
 return new;
end $$;
drop trigger if exists project_workflow_transition on public.projects;
create trigger project_workflow_transition after update of status on public.projects for each row execute function public.initialize_project_workflow();
create or replace function public.complete_project_service_step(p_workspace uuid,p_actor uuid,p_step uuid,p_note text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare s public.project_service_steps%rowtype; p public.projects%rowtype; evidence_file uuid;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_note is null or length(trim(p_note)) not between 1 and 2000 then raise exception 'completion_evidence_required'; end if;
 select * into s from public.project_service_steps where id=p_step and workspace_id=p_workspace;
 if not found then raise exception 'step_unavailable'; end if;
 select * into p from public.projects where id=s.project_id and workspace_id=p_workspace for update;
 if not found or p.status not in ('in_production','revision') then raise exception 'production_unavailable'; end if;
 select * into strict s from public.project_service_steps where id=p_step and workspace_id=p_workspace for update;
 if exists(select 1 from public.project_service_steps where project_id=p.id and workspace_id=p_workspace and step_number<s.step_number and status<>'completed') then raise exception 'previous_steps_required'; end if;
 if s.required_deliverable is not null then
  select id into evidence_file from public.deliverables where project_id=p.id and workspace_id=p_workspace and title=s.required_deliverable and status in ('draft','in_review','approved') order by version desc limit 1;
  if evidence_file is null then raise exception 'required_file_missing'; end if;
  if exists(select 1 from public.deliverables d join public.deliverables selected on selected.id=evidence_file where d.project_id=p.id and d.title=s.required_deliverable and d.version>selected.version) then raise exception 'latest_file_required'; end if;
 end if;
 if s.status='completed' and s.deliverable_id is not distinct from evidence_file and s.evidence=trim(p_note) then return true; end if;
 update public.project_service_steps set status='completed',evidence=trim(p_note),deliverable_id=evidence_file,completed_by=p_actor,completed_at=now() where id=s.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'project',p.id,'project.workflow_step_completed',jsonb_build_object('step_id',s.id,'step_number',s.step_number,'deliverable_id',evidence_file));
 return true;
end $$;
revoke all on function public.complete_project_service_step(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.complete_project_service_step(uuid,uuid,uuid,text) to service_role;
commit;
