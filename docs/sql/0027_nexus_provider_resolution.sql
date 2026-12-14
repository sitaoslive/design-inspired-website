begin;
alter table public.nexus_task_nodes add column if not exists provider_cost_cents integer check(provider_cost_cents>=0);
alter table public.nexus_task_nodes add column if not exists provider_reconciled_at timestamptz;
alter table public.nexus_task_nodes add column if not exists provider_reconciled_by uuid references auth.users(id);
alter table public.nexus_task_nodes add column if not exists provider_cost_evidence text;
create or replace function public.reserve_nexus_budget(p_workspace uuid,p_graph uuid,p_cents integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare cfg public.neokens_gateway_config%rowtype; reserved bigint; spent bigint; provider_spent bigint; rid uuid; period_start timestamptz; lim integer;
begin
 if p_cents is null or p_cents < 0 then return jsonb_build_object('reserved',false,'reason','invalid_cost'); end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into cfg from public.neokens_gateway_config where workspace_id=p_workspace for update;
 if not found or cfg.daily_limit_cents=0 or cfg.weekly_limit_cents=0 or cfg.monthly_limit_cents=0 then return jsonb_build_object('reserved',false,'reason','budget_disabled_or_unconfigured'); end if;
 if p_graph is not null and not exists(select 1 from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace) then return jsonb_build_object('reserved',false,'reason','invalid_graph'); end if;
 select coalesce(sum(reserved_cents),0) into reserved from public.budget_reservations where workspace_id=p_workspace and status='reserved';
 for period_start,lim in select * from (values (date_trunc('day',now(),'UTC'),cfg.daily_limit_cents),(date_trunc('week',now(),'UTC'),cfg.weekly_limit_cents),(date_trunc('month',now(),'UTC'),cfg.monthly_limit_cents)) as periods(start_at,cap)
 loop
 select coalesce(sum(coalesce(actual_cost_usd_cents,estimated_cost_usd_cents,0)),0) into spent from public.ai_execution_logs where workspace_id=p_workspace and created_at>=period_start;
 select coalesce(sum(provider_cost_cents),0) into provider_spent from public.nexus_task_nodes where workspace_id=p_workspace and provider_reconciled_at>=period_start;
 if spent+provider_spent+reserved+p_cents>lim then return jsonb_build_object('reserved',false,'reason','budget_limit_exceeded'); end if;
 end loop;
 if p_cents=0 then return jsonb_build_object('reserved',true); end if;
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents,status) values(p_workspace,p_graph,p_cents,'reserved') returning id into rid;
 return jsonb_build_object('reserved',true,'reservationId',rid);
end;
$$;
revoke all on function public.reserve_nexus_budget(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_nexus_budget(uuid,uuid,integer) to service_role;

create or replace function public.resolve_nexus_provider_result(p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_cost integer,p_evidence text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype; v_state text; v_total bigint;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_cost is null or p_cost not between 0 and 100000000 or p_evidence is null or length(trim(p_evidence)) not between 3 and 500 then raise exception 'cost_evidence_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' then raise exception 'graph_unavailable'; end if;
 select * into n from public.nexus_task_nodes where id=p_node and workspace_id=p_workspace and graph_id=p_graph for update;
 if not found or n.status<>'waiting_provider' or n.provider_reconciled_at is not null then raise exception 'node_unavailable'; end if;
 v_state:=n.provider_observation->>'state';
 if coalesce(v_state,'') not in ('result_available','provider_failed') then raise exception 'terminal_provider_evidence_required'; end if;
 if v_state='result_available' and coalesce(n.provider_observation->>'resultUrl','') not like 'https://%' then raise exception 'result_required'; end if;
 if exists(select 1 from public.nexus_task_nodes x where x.graph_id=p_graph and x.workspace_id=p_workspace and x.id<>p_node and (x.status not in ('completed','queued','awaiting_approval') or (x.step_order<n.step_order and (x.status<>'completed' or x.actual_cost_cents is null)) or (x.step_order>n.step_order and x.status='completed'))) then raise exception 'unresolved_dependency'; end if;
 update public.nexus_task_nodes set status=case when v_state='result_available' then 'completed' else 'failed' end,actual_cost_cents=p_cost,provider_cost_cents=p_cost,provider_cost_evidence=trim(p_evidence),provider_reconciled_at=now(),provider_reconciled_by=p_actor,output_summary=coalesce(output_summary,'')||' · Provider outcome recorded; owner confirmed cost.' where id=n.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'nexus_node',n.id,'nexus.provider_reconciled',jsonb_build_object('state',v_state,'cost_cents',p_cost,'evidence',trim(p_evidence)));
 if v_state='provider_failed' then
  update public.nexus_task_nodes set status='cancelled' where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval');
  select coalesce(sum(actual_cost_cents),0) into v_total from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
  update public.nexus_task_graphs set status='failed',actual_cost_cents=v_total,result_summary='Provider reported failure; documented cost reconciled. Unstarted steps cancelled.',updated_at=now() where id=p_graph;
  update public.budget_reservations set status='reconciled',actual_cents=v_total where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
  return jsonb_build_object('status','failed','summary','Provider failure recorded. Unstarted steps cancelled.');
 end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval')) then
  update public.nexus_task_graphs set result_summary='Provider result accepted. Remaining steps require explicit continuation.',updated_at=now() where id=p_graph;
  return jsonb_build_object('status','waiting_provider','summary','Result accepted. Continue remaining steps when ready.');
 end if;
 update public.nexus_task_graphs set status='running',updated_at=now() where id=p_graph;
 return public.finish_nexus_graph(p_workspace,p_graph);
end $$;
create or replace function public.claim_nexus_remaining(p_workspace uuid,p_actor uuid,p_graph uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; steps jsonb; required_cents bigint; reserved_cents_total bigint; budget jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' or g.mode<>'EXECUTE' or (g.requires_approval and g.approved_at is null) then raise exception 'graph_unavailable'; end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and (status not in ('completed','queued','awaiting_approval') or (status='completed' and actual_cost_cents is null))) then raise exception 'unresolved_dependency'; end if;
 if not exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and provider_reconciled_at is not null) then raise exception 'no_reconciled_result'; end if;
 select jsonb_agg(jsonb_build_object('stepOrder',step_order,'capabilityId',capability_id,'assignedAgent',assigned_agent,'tier',tier,'requiresApproval',g.requires_approval,'estimatedCostCents',estimated_cost_cents,'description',input_summary) order by step_order) into steps from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval');
 if steps is null then raise exception 'no_remaining_steps'; end if;
 if exists(select 1 from public.nexus_task_nodes x join public.nexus_task_nodes y on y.graph_id=x.graph_id and y.workspace_id=x.workspace_id where x.graph_id=p_graph and x.workspace_id=p_workspace and x.status in ('queued','awaiting_approval') and y.status='completed' and y.step_order>x.step_order) then raise exception 'invalid_step_order'; end if;
 select coalesce(sum(case when status='completed' then actual_cost_cents else estimated_cost_cents end),0) into required_cents from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
 select coalesce(sum(reserved_cents),0) into reserved_cents_total from public.budget_reservations where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
 if required_cents>reserved_cents_total then raise exception 'reservation_insufficient'; end if;
 budget:=public.reserve_nexus_budget(p_workspace,p_graph,0);
 if budget->>'reserved' is distinct from 'true' then raise exception 'budget_gate_blocked'; end if;
 update public.nexus_task_graphs set status='running',updated_at=now() where id=p_graph;
 return jsonb_build_object('objective',g.objective,'context',coalesce(g.plan_summary->>'context','No saved context. Do not invent business facts.'),'steps',steps);
end $$;
revoke all on function public.resolve_nexus_provider_result(uuid,uuid,uuid,uuid,integer,text),public.claim_nexus_remaining(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.resolve_nexus_provider_result(uuid,uuid,uuid,uuid,integer,text),public.claim_nexus_remaining(uuid,uuid,uuid) to service_role;
commit;
