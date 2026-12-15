begin;
create table public.trinity_n8n_cost_settlements (
 job_id uuid primary key references public.trinity_n8n_budget_holds(job_id) on delete restrict,
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 actual_cents integer not null check(actual_cents between 0 and 100000000),
 reconciled_by uuid not null references auth.users(id) on delete restrict,
 evidence text not null check(length(trim(evidence)) between 10 and 1000),
 reconciled_at timestamptz not null default now()
);
alter table public.trinity_n8n_cost_settlements enable row level security;
revoke all on public.trinity_n8n_cost_settlements from public,anon,authenticated;
grant select,insert on public.trinity_n8n_cost_settlements to service_role;
create index trinity_n8n_cost_period_idx on public.trinity_n8n_cost_settlements(workspace_id,reconciled_at);

CREATE OR REPLACE FUNCTION public.reserve_nexus_budget(p_workspace uuid, p_graph uuid, p_cents integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
select spent+coalesce(sum(actual_cents),0) into spent from public.trinity_n8n_cost_settlements where workspace_id=p_workspace and reconciled_at>=period_start;
if spent+provider_spent+reserved+p_cents>lim then return jsonb_build_object('reserved',false,'reason','budget_limit_exceeded'); end if;
end loop;
if p_cents=0 then return jsonb_build_object('reserved',true); end if;
insert into public.budget_reservations(workspace_id,graph_id,reserved_cents,status) values(p_workspace,p_graph,p_cents,'reserved') returning id into rid;
return jsonb_build_object('reserved',true,'reservationId',rid);
end;
$function$;

revoke all on function public.reserve_nexus_budget(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_nexus_budget(uuid,uuid,integer) to service_role;

create or replace function public.reconcile_trinity_n8n_cost(
 p_workspace uuid,p_actor uuid,p_job uuid,p_actual integer,p_evidence text
) returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare h public.trinity_n8n_budget_holds%rowtype;
 j public.jobs%rowtype;
 b public.budget_reservations%rowtype;
 s public.trinity_n8n_cost_settlements%rowtype;
begin
 if not exists(select 1 from public.trinity_hq_binding where workspace_id=p_workspace and owner_user_id=p_actor)
 or not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner')
 then raise exception 'bound_owner_required'; end if;
 if p_actual is null or p_actual not between 0 and 100000000
 or length(trim(coalesce(p_evidence,''))) not between 10 and 1000
 then raise exception 'billing_evidence_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into h from public.trinity_n8n_budget_holds where job_id=p_job and workspace_id=p_workspace for update;
 if not found then raise exception 'hold_not_found'; end if;
 select * into s from public.trinity_n8n_cost_settlements where job_id=p_job;
 if found then
  if s.workspace_id=p_workspace and s.reconciled_by=p_actor and s.actual_cents=p_actual and s.evidence=trim(p_evidence)
  then return 'duplicate'; end if;
  raise exception 'settlement_already_recorded';
 end if;
 select * into j from public.jobs where id=p_job and workspace_id=p_workspace for update;
 if not found or j.attempts<>h.attempt or j.status not in ('succeeded','failed')
 then raise exception 'terminal_job_required'; end if;
 select * into b from public.budget_reservations where id=h.reservation_id and workspace_id=p_workspace and status='reserved' for update;
 if not found or b.reserved_cents<>h.reserved_cents then raise exception 'reservation_mismatch'; end if;
 -- Actual charges can exceed the ceiling. Account for the full cost, never conceal it.
 insert into public.trinity_n8n_cost_settlements(job_id,workspace_id,actual_cents,reconciled_by,evidence)
 values(p_job,p_workspace,p_actual,p_actor,trim(p_evidence));
 update public.budget_reservations set status='reconciled',actual_cents=p_actual where id=b.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
 values(p_workspace,'user:'||p_actor::text,'job',p_job,'n8n.cost_reconciled',
 jsonb_build_object('actual_cents',p_actual,'reserved_cents',b.reserved_cents,'overrun',p_actual>b.reserved_cents));
 return 'applied';
end $$;
revoke all on function public.reconcile_trinity_n8n_cost(uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.reconcile_trinity_n8n_cost(uuid,uuid,uuid,integer,text) to service_role;
commit;
