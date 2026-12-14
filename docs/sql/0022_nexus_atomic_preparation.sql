begin;
-- Prepare the graph, nodes and budget as one transaction. An approval cannot
-- become visible before the budget reservation is ready.
create or replace function public.prepare_nexus_execution(p_workspace uuid,p_actor uuid,p_objective text,p_steps jsonb,p_context text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g uuid; s jsonb; n integer:=0; cents bigint:=0; approval boolean:=false; reserve_result jsonb; v_status text;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_objective is null or length(trim(p_objective)) not between 1 and 4000 or p_context is null or length(p_context)>30000 or jsonb_typeof(p_steps) is distinct from 'array' then raise exception 'invalid_plan'; end if;
 if jsonb_array_length(p_steps) not between 1 and 20 then raise exception 'invalid_plan'; end if;
 for s in select value from jsonb_array_elements(p_steps)
 loop
  n:=n+1;
  if jsonb_typeof(s) is distinct from 'object'
   or (s->>'stepOrder')::int is distinct from n
   or coalesce(s->>'capabilityId','') not in ('deterministic_engine','neokens_inference','ltx_video','fal_image','apify_research','framer_web','ghl_crm','gmail_inbox','stripe_billing','n8n_workflows')
   or coalesce(length(s->>'assignedAgent'),0) not between 1 and 100
   or coalesce(length(s->>'description'),0) not between 1 and 2000
   or coalesce((s->>'tier')::int,-1) not between 0 and 4
   or coalesce((s->>'estimatedCostCents')::int,-1) not between 0 and 10000000
   or jsonb_typeof(s->'requiresApproval') is distinct from 'boolean'
   then raise exception 'invalid_step'; end if;
  cents:=cents+(s->>'estimatedCostCents')::int;
  approval:=approval or (s->>'requiresApproval')::boolean or (s->>'capabilityId') in ('ltx_video','framer_web','ghl_crm','gmail_inbox','stripe_billing');
 end loop;
 v_status:=case when approval then 'awaiting_approval' else 'running' end;
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status,estimated_cost_cents,requires_approval,plan_summary)
 values(p_workspace,trim(p_objective),'EXECUTE',v_status,cents,approval,jsonb_build_object('steps',p_steps,'context',p_context)) returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,step_order,capability_id,assigned_agent,tier,status,input_summary,estimated_cost_cents)
 select p_workspace,g,(x->>'stepOrder')::int,x->>'capabilityId',x->>'assignedAgent',(x->>'tier')::int,case when approval then 'awaiting_approval' else 'queued' end,x->>'description',(x->>'estimatedCostCents')::int
 from jsonb_array_elements(p_steps) x;
 reserve_result:=public.reserve_nexus_budget(p_workspace,g,cents::int);
 if reserve_result->>'reserved' is distinct from 'true' then raise exception 'budget_gate_blocked: %',coalesce(reserve_result->>'reason','unknown'); end if;
 return jsonb_build_object('graphId',g,'status',v_status,'estimatedCents',cents,'requiresApproval',approval);
end $$;
revoke all on function public.prepare_nexus_execution(uuid,uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.prepare_nexus_execution(uuid,uuid,text,jsonb,text) to service_role;
commit;
