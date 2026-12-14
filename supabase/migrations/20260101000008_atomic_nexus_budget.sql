begin;
create or replace function public.reserve_nexus_budget(p_workspace uuid,p_graph uuid,p_cents integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare cfg public.neokens_gateway_config%rowtype; reserved bigint; spent bigint; rid uuid; period_start timestamptz; lim integer;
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
 if spent+reserved+p_cents>lim then return jsonb_build_object('reserved',false,'reason','budget_limit_exceeded'); end if;
 end loop;
 if p_cents=0 then return jsonb_build_object('reserved',true); end if;
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents,status) values(p_workspace,p_graph,p_cents,'reserved') returning id into rid;
 return jsonb_build_object('reserved',true,'reservationId',rid);
end;
$$;
revoke all on function public.reserve_nexus_budget(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_nexus_budget(uuid,uuid,integer) to service_role;
commit;
