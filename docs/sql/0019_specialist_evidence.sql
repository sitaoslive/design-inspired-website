begin;
alter table public.agent_tasks add column if not exists evidence jsonb;
alter table public.agent_tasks add column if not exists evidence_at timestamptz;
-- Read-only, zero-token execution of a known internal specialist review.
-- A completed analysis is distinct from completion of the recommended action.
create or replace function public.run_specialist_review(p_workspace uuid,p_actor uuid,p_task uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare t public.agent_tasks%rowtype; w public.workspaces%rowtype; report jsonb; records jsonb:='[]'; n bigint:=0; collected bigint:=0; v_next_action text; day_local date; month_start timestamptz;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into t from public.agent_tasks where id=p_task and workspace_id=p_workspace for update;
 if not found or t.status not in ('queued','running') or t.review_kind is null then raise exception 'review_unavailable'; end if;
 select * into strict w from public.workspaces where id=p_workspace;
 day_local:=(now() at time zone w.timezone)::date;
 month_start:=date_trunc('month',day_local::timestamp) at time zone w.timezone;
 case t.review_kind
 when 'reply','qualified' then
  select count(*) into n from public.prospects where workspace_id=p_workspace and status=case when t.review_kind='reply' then 'replied' else 'qualified' end;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select id,company_name as label,coalesce(next_action,'Review prospect') as detail from public.prospects where workspace_id=p_workspace and status=case when t.review_kind='reply' then 'replied' else 'qualified' end order by next_action_at nulls last,created_at limit 20) r;
  v_next_action:='Review matching prospects in Pipeline or Prospects. No message or demo was generated.';
 when 'draft','reconcile' then
  select count(*) into n from public.messages where workspace_id=p_workspace and ((t.review_kind='draft' and status='draft' and (scheduled_for is null or scheduled_for<=now())) or (t.review_kind='reconcile' and status='sending' and updated_at<now()-interval '15 minutes'));
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select m.id,coalesce(p.company_name,'Prospect') as label,case when t.review_kind='draft' then 'Draft due for review' else 'Uncertain delivery — do not resend' end as detail from public.messages m join public.prospects p on p.id=m.prospect_id and p.workspace_id=m.workspace_id where m.workspace_id=p_workspace and ((t.review_kind='draft' and m.status='draft' and (m.scheduled_for is null or m.scheduled_for<=now())) or (t.review_kind='reconcile' and m.status='sending' and m.updated_at<now()-interval '15 minutes')) order by m.updated_at limit 20) r;
  v_next_action:='Review in Queue; verify uncertain delivery before any retry.';
 when 'overdue' then
  select count(*) into n from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<day_local;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select p.id,c.name as label,('Due '||p.due_on::text||' · '||p.status) as detail from public.projects p join public.clients c on c.id=p.client_id and c.workspace_id=p.workspace_id where p.workspace_id=p_workspace and p.status not in ('delivered','closed') and p.due_on<day_local order by p.due_on limit 20) r;
  v_next_action:='Review delivery deadlines and agree recovery priorities in Pipeline.';
 when 'renewal' then
  select count(*) into n from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select s.id,c.name as label,(s.status||' · period ends '||s.current_period_end::date::text) as detail from public.subscriptions s join public.clients c on c.id=s.client_id and c.workspace_id=s.workspace_id where s.workspace_id=p_workspace and s.status in ('active','trialing','past_due') and s.current_period_end<=now()+interval '7 days' order by s.current_period_end limit 20) r;
  v_next_action:='Verify recorded subscription periods against billing before renewal actions.';
 when 'gap' then
  select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0) into collected from public.payments where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
  n:=greatest(0,w.monthly_revenue_target_cents-collected);
  v_next_action:='Use verified delivery capacity in the revenue planner. Gap is in cents, not a forecast.';
 when 'cost' then
  select count(*) into n from public.offers where active and estimated_internal_cost_cents is null;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select code as id,name as label,'Missing approved cost estimate' as detail from public.offers where active and estimated_internal_cost_cents is null order by name limit 20) r;
  v_next_action:='Enter approved delivery estimates in Business Settings. Do not invent margins.';
 else raise exception 'unsupported_review';
 end case;
 report:=jsonb_build_object('kind',t.review_kind,'value',n,'unit',case when t.review_kind='gap' then 'cents' else 'records' end,'records',records,'nextAction',v_next_action,'capturedAt',now(),'collectedCents',case when t.review_kind='gap' then collected else null end);
 update public.agent_tasks set evidence=report,evidence_at=now(),updated_at=now() where id=t.id and workspace_id=p_workspace;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'agent_task',t.id,'agent.review_completed',jsonb_build_object('kind',t.review_kind,'value',n));
 return report;
end $$;
revoke all on function public.run_specialist_review(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.run_specialist_review(uuid,uuid,uuid) to service_role;
commit;
