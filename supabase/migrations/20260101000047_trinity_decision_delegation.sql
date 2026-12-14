begin;
alter table public.muse_decisions
 add column if not exists graph_id uuid references public.nexus_task_graphs(id) on delete set null;
create unique index if not exists trinity_decision_graph_unique
 on public.muse_decisions(graph_id) where graph_id is not null;

-- The recommendation owner can prepare exactly one analysis workflow per approved decision.
-- Preparation and linkage are atomic. Paid inference still needs explicit graph approval.
create or replace function public.prepare_trinity_decision_graph(p_workspace uuid,p_actor uuid,p_decision uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare d public.muse_decisions%rowtype; s jsonb; prepared jsonb; g uuid;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into d from public.muse_decisions where id=p_decision and workspace_id=p_workspace and owner_user_id=p_actor for update;
 if not found or d.status<>'approved' then raise exception 'approved_decision_required'; end if;
 if d.graph_id is not null then return d.graph_id; end if;
 s:=public.get_muse_business_snapshot(p_workspace,p_actor);
 prepared:=public.prepare_nexus_execution(p_workspace,p_actor,
 left('Prepare a recommendation and measurable next steps: '||d.title,4000),
 jsonb_build_array(
 jsonb_build_object('stepOrder',1,'capabilityId','deterministic_engine','assignedAgent','trinity_ceo','tier',0,'requiresApproval',true,'estimatedCostCents',0,'description','Review the recorded business snapshot.'),
 jsonb_build_object('stepOrder',2,'capabilityId','neokens_inference','assignedAgent','trinity_ceo','tier',2,'requiresApproval',true,'estimatedCostCents',5,'description','Develop a proposal only. No external actions, spending commitments or messages.')),
 left(jsonb_build_object('decision',d.title,'recommendedAction',d.recommended_action,'recordedEvidence',d.evidence,'freshSnapshot',s)::text,30000));
 if prepared->>'status' is distinct from 'awaiting_approval' then raise exception 'approval_gate_required'; end if;
 g:=(prepared->>'graphId')::uuid;
 update public.nexus_task_graphs set idempotency_key='trinity-decision:'||d.id::text where id=g and workspace_id=p_workspace;
 update public.muse_decisions set graph_id=g,updated_at=now() where id=d.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
 values(p_workspace,'user:'||p_actor::text,'trinity_decision',d.id,'trinity.decision_delegated',jsonb_build_object('graph_id',g));
 return g;
end $$;
revoke all on function public.prepare_trinity_decision_graph(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.prepare_trinity_decision_graph(uuid,uuid,uuid) to service_role;
commit;
