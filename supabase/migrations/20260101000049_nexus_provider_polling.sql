begin;
alter table public.nexus_task_nodes add column if not exists provider_poll_due_at timestamptz not null default now();
create index if not exists nexus_provider_poll_idx on public.nexus_task_nodes(provider_poll_due_at) where status='waiting_provider' and provider_request_id is not null;

-- Reserve a polling slot, not a paid submission. Terminal evidence and ambiguous
-- submissions without a provider ID are never automatically replayed.
create or replace function public.claim_nexus_provider_poll()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare n record;
begin
 select x.id,x.graph_id,x.workspace_id,x.capability_id,x.provider_request_id,x.provider_model_id,g.execution_actor
 into n from public.nexus_task_nodes x join public.nexus_task_graphs g on g.id=x.graph_id and g.workspace_id=x.workspace_id
 join public.workspace_members m on m.workspace_id=g.workspace_id and m.user_id=g.execution_actor and m.role='owner'
 where g.status='waiting_provider' and x.status='waiting_provider' and x.provider_request_id is not null
 and (x.capability_id='ltx_video' or (x.capability_id='fal_image' and x.provider_model_id='fal-ai/flux/schnell'))
 and coalesce(x.provider_observation->>'state','unknown') not in ('result_available','provider_failed')
 and x.provider_poll_due_at<=now() and (x.provider_checked_at is null or x.provider_checked_at<=now()-interval '2 minutes')
 order by x.provider_poll_due_at,x.id limit 1 for update of x skip locked;
 if not found then return null; end if;
 update public.nexus_task_nodes set provider_poll_due_at=now()+interval '5 minutes' where id=n.id;
 return jsonb_build_object('nodeId',n.id,'graphId',n.graph_id,'workspaceId',n.workspace_id,'actorId',n.execution_actor,'capability',n.capability_id,'requestId',n.provider_request_id,'modelId',n.provider_model_id);
end $$;
revoke all on function public.claim_nexus_provider_poll() from public,anon,authenticated;
grant execute on function public.claim_nexus_provider_poll() to service_role;
commit;
