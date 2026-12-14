begin;
create table if not exists public.trinity_runtime_health (
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 subsystem text not null check(subsystem in ('nexus','contentSprint','social','instagramInsights','channelSales','contentAutopilot')),
 last_started_at timestamptz not null,
 last_finished_at timestamptz not null,
 state text not null check(state in ('completed','attention')),
 primary key(workspace_id,subsystem)
);
alter table public.trinity_runtime_health enable row level security;
revoke all on public.trinity_runtime_health from public,anon,authenticated;
grant select,insert,update on public.trinity_runtime_health to service_role;
create or replace function public.record_trinity_runtime_health(p_owner uuid,p_started timestamptz,p_states jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; r record;
begin
 if p_started is null or p_started>now()+interval '1 minute' or p_started<now()-interval '10 minutes' or jsonb_typeof(p_states) is distinct from 'object' then raise exception 'invalid_health_report'; end if;
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then return false; end if;
 for r in select key,value from jsonb_each_text(p_states) loop
  insert into public.trinity_runtime_health(workspace_id,subsystem,last_started_at,last_finished_at,state)
  values(w,r.key,p_started,now(),r.value) on conflict(workspace_id,subsystem) do update set last_started_at=excluded.last_started_at,last_finished_at=excluded.last_finished_at,state=excluded.state
  where public.trinity_runtime_health.last_started_at<=excluded.last_started_at;
 end loop;
 return true;
end $$;
revoke all on function public.record_trinity_runtime_health(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.record_trinity_runtime_health(uuid,timestamptz,jsonb) to service_role;

create or replace function public.get_trinity_operational_health(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare health jsonb; holds bigint; hold_count bigint; pending_count bigint; failed_count bigint;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 select coalesce(jsonb_agg(to_jsonb(h) - 'workspace_id'),'[]'::jsonb) into health from public.trinity_runtime_health h where workspace_id=p_workspace;
 select coalesce(sum(b.reserved_cents),0),count(*) into holds,hold_count from public.trinity_inference_attempts a join public.budget_reservations b on b.id=a.reservation_id and b.workspace_id=a.workspace_id where a.workspace_id=p_workspace and b.status='reserved' and (a.status='uncertain' or (a.status='running' and a.created_at<now()-interval '10 minutes'));
 select count(*) into pending_count from public.trinity_channel_inbox where workspace_id=p_workspace and status in ('new','draft');
 select count(*) into failed_count from public.trinity_channel_inbox where workspace_id=p_workspace and status='review';
 return jsonb_build_object('workers',health,'uncertainCents',holds,'uncertainAttempts',hold_count,'pendingMessages',pending_count,'reviewMessages',failed_count);
end $$;
revoke all on function public.get_trinity_operational_health(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_trinity_operational_health(uuid,uuid) to service_role;
commit;
