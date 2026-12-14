begin;
-- A platform operator chooses one private HQ workspace; other workspaces remain generic.
create table if not exists public.trinity_hq_binding (
 owner_user_id uuid primary key references auth.users(id) on delete restrict,
 workspace_id uuid not null unique references public.workspaces(id) on delete restrict,
 created_at timestamptz not null default now()
);
alter table public.trinity_hq_binding enable row level security;
revoke all on public.trinity_hq_binding from public,anon,authenticated;
grant select,insert on public.trinity_hq_binding to service_role;
create or replace function public.bind_trinity_hq(p_workspace uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare bound uuid;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 insert into public.trinity_hq_binding(owner_user_id,workspace_id) values(p_actor,p_workspace)
 on conflict(owner_user_id) do nothing;
 select workspace_id into bound from public.trinity_hq_binding where owner_user_id=p_actor;
 if bound is distinct from p_workspace then raise exception 'hq_already_bound'; end if;
 return true;
end $$;
revoke all on function public.bind_trinity_hq(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bind_trinity_hq(uuid,uuid) to service_role;
commit;
