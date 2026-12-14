begin;
create table if not exists public.project_intakes (
 project_id uuid primary key references public.projects(id) on delete cascade,
 brief text not null check(length(trim(brief)) between 1 and 5000),
 answers jsonb not null check(jsonb_typeof(answers)='array'),
 version integer not null default 1 check(version>0),
 submitted_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id)
);
alter table public.project_intakes enable row level security;
revoke all on public.project_intakes from public,anon,authenticated;
grant select,insert,update on public.project_intakes to service_role;

create or replace function public.submit_project_intake(p_hash text,p_brief text,p_answers jsonb,p_expected_version integer)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; requirements jsonb; current_version integer; next_version integer;
begin
 select * into p from public.projects where portal_token_hash=p_hash and portal_token_expires_at>now() for update;
 if not found or p.status<>'onboarding' then raise exception 'onboarding_unavailable'; end if;
 select coalesce(d.service_scope_snapshot->'intakeRequirements','[]'::jsonb) into requirements from public.deals d where d.id=p.deal_id and d.workspace_id=p.workspace_id and d.offer_code=p.offer_code;
 requirements:=coalesce(requirements,'[]'::jsonb);
 if p_brief is null or length(trim(p_brief)) not between 1 and 5000 or p_answers is null or jsonb_typeof(p_answers)<>'array' then raise exception 'invalid_intake'; end if;
 if jsonb_array_length(p_answers)<>jsonb_array_length(requirements) or exists(select 1 from jsonb_array_elements(p_answers) a where jsonb_typeof(a)<>'string' or length(trim(a#>>'{}')) not between 1 and 2000) then raise exception 'incomplete_intake'; end if;
 select version into current_version from public.project_intakes where project_id=p.id;
 if coalesce(current_version,0) is distinct from p_expected_version then raise exception 'intake_changed'; end if;
 insert into public.project_intakes(project_id,brief,answers) values(p.id,trim(p_brief),p_answers)
 on conflict(project_id) do update set brief=excluded.brief,answers=excluded.answers,version=project_intakes.version+1,submitted_at=now(),reviewed_at=null,reviewed_by=null
 returning version into next_version;
 return next_version;
end $$;

create or replace function public.accept_project_intake(p_workspace uuid,p_actor uuid,p_project uuid,p_version integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into p from public.projects where id=p_project and workspace_id=p_workspace for update;
 if not found or p.status<>'onboarding' then return false; end if;
 update public.project_intakes set reviewed_at=now(),reviewed_by=p_actor where project_id=p.id and version=p_version and reviewed_at is null;
 if not found then return false; end if;
 update public.projects set status='in_production',updated_at=now() where id=p.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'project',p.id,'project.intake_accepted',jsonb_build_object('version',p_version));
 return true;
end $$;
revoke all on function public.submit_project_intake(text,text,jsonb,integer),public.accept_project_intake(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.submit_project_intake(text,text,jsonb,integer),public.accept_project_intake(uuid,uuid,uuid,integer) to service_role;
commit;
