begin;
alter table public.nexus_task_graphs
 add column if not exists execution_actor uuid references auth.users(id),
 add column if not exists worker_token uuid,
 add column if not exists next_worker_at timestamptz not null default now();
create index if not exists nexus_worker_queue_idx on public.nexus_task_graphs(status,next_worker_at,created_at) where execution_actor is not null;

-- The existing preparation RPC remains available for compatibility. New app requests
-- use this transaction so a durable queue entry and its reservation cannot diverge.
create or replace function public.enqueue_nexus_execution(p_workspace uuid,p_actor uuid,p_objective text,p_steps jsonb,p_context text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r jsonb; g uuid;
begin
 r:=public.prepare_nexus_execution(p_workspace,p_actor,p_objective,p_steps,p_context);
 g:=(r->>'graphId')::uuid;
 update public.nexus_task_graphs set execution_actor=p_actor,status=case when status='running' then 'queued' else status end,next_worker_at=now()
 where id=g and workspace_id=p_workspace;
 if r->>'status'='running' then r:=jsonb_set(r,'{status}','"queued"'::jsonb); end if;
 return r;
end $$;

create or replace function public.enqueue_approved_nexus_graph(p_workspace uuid,p_actor uuid,p_graph uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; reserved bigint; budget jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'awaiting_approval' or g.mode<>'EXECUTE' then return false; end if;
 select coalesce(sum(reserved_cents),0) into reserved from public.budget_reservations where workspace_id=p_workspace and graph_id=p_graph and status='reserved';
 if reserved<g.estimated_cost_cents then raise exception 'reservation_insufficient'; end if;
 budget:=public.reserve_nexus_budget(p_workspace,p_graph,0);
 if budget->>'reserved' is distinct from 'true' then raise exception 'budget_gate_blocked'; end if;
 update public.nexus_task_graphs set status='queued',approved_by=p_actor,approved_at=now(),execution_actor=p_actor,next_worker_at=now(),updated_at=now() where id=p_graph;
 return true;
end $$;

create or replace function public.enqueue_nexus_remaining(p_workspace uuid,p_actor uuid,p_graph uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform public.claim_nexus_remaining(p_workspace,p_actor,p_graph);
 update public.nexus_task_graphs set status='queued',execution_actor=p_actor,worker_token=null,lease_expires_at=null,next_worker_at=now(),updated_at=now() where id=p_graph and workspace_id=p_workspace;
 return true;
end $$;

-- Claim one step at a time with graph-level locking and a fencing token. A timed
-- out worker can never replay an ambiguous external submission.
create or replace function public.claim_nexus_worker_step()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype; token uuid; budget jsonb; reserved bigint; required bigint;
begin
 select * into g from public.nexus_task_graphs x
 where x.status='queued' and x.mode='EXECUTE' and x.execution_actor is not null and x.next_worker_at<=now()
 order by x.next_worker_at,x.created_at for update skip locked limit 1;
 if not found then return null; end if;
 if not exists(select 1 from public.workspace_members where workspace_id=g.workspace_id and user_id=g.execution_actor and role='owner')
 or (g.requires_approval and g.approved_at is null) then
  update public.nexus_task_graphs set next_worker_at=now()+interval '15 minutes',last_error='Owner authorization required' where id=g.id;
  return null;
 end if;
 select * into n from public.nexus_task_nodes where graph_id=g.id and workspace_id=g.workspace_id and status<>'completed' order by step_order limit 1 for update;
 if not found or n.status not in ('queued','awaiting_approval') or n.attempt_count>=n.max_attempts then
  update public.nexus_task_graphs set status='waiting_provider',last_error='Queue requires reconciliation',updated_at=now() where id=g.id;
  return null;
 end if;
 if n.next_retry_at>now() then
  update public.nexus_task_graphs set next_worker_at=n.next_retry_at where id=g.id;
  return null;
 end if;
 select coalesce(sum(case when status='completed' then actual_cost_cents else estimated_cost_cents end),0) into required from public.nexus_task_nodes where graph_id=g.id and workspace_id=g.workspace_id;
 select coalesce(sum(reserved_cents),0) into reserved from public.budget_reservations where graph_id=g.id and workspace_id=g.workspace_id and status='reserved';
 budget:=public.reserve_nexus_budget(g.workspace_id,g.id,0);
 if reserved<required or budget->>'reserved' is distinct from 'true' then
  update public.nexus_task_graphs set next_worker_at=now()+interval '15 minutes',last_error='Budget gate blocked; review spending limits' where id=g.id;
  return null;
 end if;
 token:=gen_random_uuid();
 update public.nexus_task_graphs set status='running',worker_token=token,lease_expires_at=now()+interval '10 minutes',heartbeat_at=now(),last_error=null,updated_at=now() where id=g.id;
 update public.nexus_task_nodes set status='running' where id=n.id returning * into n;
 return jsonb_build_object('graphId',g.id,'workspaceId',g.workspace_id,'actorId',g.execution_actor,'token',token,'nodeId',n.id,'attempt',n.attempt_count,'objective',g.objective,'context',coalesce(g.plan_summary->>'context','No saved context. Do not invent business facts.'),
 'step',jsonb_build_object('stepOrder',n.step_order,'capabilityId',n.capability_id,'assignedAgent',n.assigned_agent,'tier',n.tier,'requiresApproval',g.requires_approval,'estimatedCostCents',n.estimated_cost_cents,'description',n.input_summary));
end $$;

create or replace function public.advance_nexus_worker_step(p_graph uuid,p_token uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; result jsonb;
begin
 select * into g from public.nexus_task_graphs where id=p_graph and status='running' and worker_token=p_token for update;
 if not found then raise exception 'stale_worker'; end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=g.id and status='running') then raise exception 'step_unresolved'; end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=g.id and status in ('waiting_provider','failed','blocked','cancelled'))
 or not exists(select 1 from public.nexus_task_nodes where graph_id=g.id and status in ('queued','awaiting_approval')) then
  result:=public.finish_nexus_graph(g.workspace_id,g.id);
 else
  update public.nexus_task_graphs set status='queued',next_worker_at=now(),updated_at=now() where id=g.id;
  result:=jsonb_build_object('status','queued','summary','Next approved step queued.');
 end if;
 update public.nexus_task_graphs set worker_token=null,lease_expires_at=null,heartbeat_at=now() where id=g.id;
 return result;
end $$;

create or replace function public.recover_nexus_worker_jobs()
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare g record; recovered integer:=0; r jsonb;
begin
 for g in select id,workspace_id from public.nexus_task_graphs where status='running' and worker_token is not null and lease_expires_at<=now()
 order by lease_expires_at for update skip locked limit 25 loop
  update public.nexus_task_nodes set
   status=case when capability_id='deterministic_engine' and attempt_count<max_attempts then 'queued' when capability_id='deterministic_engine' then 'failed' else 'waiting_provider' end,
   next_retry_at=case when capability_id='deterministic_engine' and attempt_count<max_attempts then now()+make_interval(secs=>least(900,5*power(2,least(attempt_count,9))::int)) else null end,
   lease_expires_at=null,last_error='Worker interrupted; external outcomes must be reconciled.',
   output_summary='Worker interrupted. No external submission will be automatically replayed.'
  where graph_id=g.id and workspace_id=g.workspace_id and status='running';
  if exists(select 1 from public.nexus_task_nodes where graph_id=g.id and status in ('waiting_provider','failed','blocked','cancelled'))
  or not exists(select 1 from public.nexus_task_nodes where graph_id=g.id and status in ('queued','awaiting_approval')) then
   r:=public.finish_nexus_graph(g.workspace_id,g.id);
  else
   update public.nexus_task_graphs set status='queued',next_worker_at=now(),updated_at=now() where id=g.id;
  end if;
  update public.nexus_task_graphs set worker_token=null,lease_expires_at=null,recovery_count=recovery_count+1,heartbeat_at=now() where id=g.id;
  recovered:=recovered+1;
 end loop;
 return recovered;
end $$;

revoke all on function public.enqueue_nexus_execution(uuid,uuid,text,jsonb,text),public.enqueue_approved_nexus_graph(uuid,uuid,uuid),public.enqueue_nexus_remaining(uuid,uuid,uuid),public.claim_nexus_worker_step(),public.advance_nexus_worker_step(uuid,uuid),public.recover_nexus_worker_jobs() from public,anon,authenticated;
grant execute on function public.enqueue_nexus_execution(uuid,uuid,text,jsonb,text),public.enqueue_approved_nexus_graph(uuid,uuid,uuid),public.enqueue_nexus_remaining(uuid,uuid,uuid),public.claim_nexus_worker_step(),public.advance_nexus_worker_step(uuid,uuid),public.recover_nexus_worker_jobs() to service_role;
commit;
