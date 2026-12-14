begin;
-- Completion is derived from persisted step states, never from a client claim.
create or replace function public.finish_nexus_graph(p_workspace uuid,p_graph uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n integer; pending integer; active integer; failed integer; waiting integer; total bigint; result_status text; summary text;
begin
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'running' then raise exception 'graph_not_running'; end if;
 select count(*),count(*) filter(where status in ('queued','awaiting_approval')),count(*) filter(where status='running'),count(*) filter(where status in ('failed','blocked','cancelled')),count(*) filter(where status='waiting_provider'),coalesce(sum(actual_cost_cents),0),
 string_agg('Step '||step_order||' ['||capability_id||' · '||status||']: '||coalesce(output_summary,'Not executed'),E'\n\n' order by step_order)
 into n,pending,active,failed,waiting,total,summary from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
 if n=0 or active>0 then raise exception 'execution_unresolved'; end if;
 if failed>0 then result_status:='failed';
 elsif waiting>0 then result_status:='waiting_provider';
 elsif pending=0 then result_status:='completed';
 else raise exception 'execution_unresolved'; end if;
 update public.nexus_task_graphs set status=result_status,actual_cost_cents=total,result_summary=summary,updated_at=now() where id=p_graph;
 -- For uncertain results keep the original spending reservation.
 if result_status='completed' then
  update public.budget_reservations set status='reconciled',actual_cents=total where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
 end if;
 return jsonb_build_object('status',result_status,'summary',summary);
end $$;

create or replace function public.cancel_unstarted_nexus_graph(p_workspace uuid,p_actor uuid,p_graph uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.mode<>'EXECUTE' or g.status<>'awaiting_approval' then return false; end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and status not in ('queued','awaiting_approval')) then return false; end if;
 update public.nexus_task_nodes set status='cancelled' where graph_id=p_graph and workspace_id=p_workspace;
 update public.nexus_task_graphs set status='cancelled',result_summary='Cancelled before execution.',updated_at=now() where id=p_graph;
 update public.budget_reservations set status='released' where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'nexus_graph',p_graph,'nexus.cancelled','{}');
 return true;
end $$;
revoke all on function public.finish_nexus_graph(uuid,uuid),public.cancel_unstarted_nexus_graph(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.finish_nexus_graph(uuid,uuid),public.cancel_unstarted_nexus_graph(uuid,uuid,uuid) to service_role;
commit;
