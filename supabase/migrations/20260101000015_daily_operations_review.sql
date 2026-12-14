begin;
create table if not exists public.daily_operations_reviews (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 review_day date not null,
 captured_at timestamptz not null default now(),
 snapshot jsonb not null,
 unique(workspace_id,review_day)
);
alter table public.daily_operations_reviews enable row level security;
revoke all on public.daily_operations_reviews from public,anon,authenticated;
grant select,insert on public.daily_operations_reviews to service_role;
alter table public.agent_tasks add column if not exists review_id uuid references public.daily_operations_reviews(id);
alter table public.agent_tasks add column if not exists review_kind text;
create unique index if not exists agent_tasks_review_kind_once on public.agent_tasks(review_id,review_kind) where review_id is not null;
revoke insert,update,delete on public.agent_tasks from public,anon,authenticated;

create or replace function public.run_daily_operations_review(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r public.daily_operations_reviews%rowtype; day_local date; month_start timestamptz; collected bigint; replies bigint; drafts bigint; overdue bigint; renewals bigint; uncertain bigint; qualified bigint; gap bigint; missing_cost bigint;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('daily-review:'||p_workspace::text,0));
 select * into strict w from public.workspaces where id=p_workspace;
 day_local:=(now() at time zone w.timezone)::date;
 select * into r from public.daily_operations_reviews where workspace_id=p_workspace and review_day=day_local;
 if found then return to_jsonb(r); end if;
 month_start:=date_trunc('month',day_local::timestamp) at time zone w.timezone;
 select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0) into collected from public.payments where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
 gap:=greatest(0,w.monthly_revenue_target_cents-collected);
 select count(*) into replies from public.prospects where workspace_id=p_workspace and status='replied';
 select count(*) into qualified from public.prospects where workspace_id=p_workspace and status='qualified';
 select count(*) into drafts from public.messages where workspace_id=p_workspace and status='draft' and (scheduled_for is null or scheduled_for<=now());
 select count(*) into uncertain from public.messages where workspace_id=p_workspace and status='sending' and updated_at<now()-interval '15 minutes';
 select count(*) into overdue from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<day_local;
 select count(*) into renewals from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
 select count(*) into missing_cost from public.offers where active and estimated_internal_cost_cents is null;
 insert into public.daily_operations_reviews(workspace_id,review_day,snapshot)
 values(p_workspace,day_local,jsonb_build_object('targetCents',w.monthly_revenue_target_cents,'collectedCents',collected,'gapCents',gap,'replies',replies,'qualified',qualified,'drafts',drafts,'uncertain',uncertain,'overdue',overdue,'renewals',renewals,'missingCosts',missing_cost,'timezone',w.timezone))
 returning * into r;
 insert into public.agent_tasks(workspace_id,agent,title,status,result_summary,review_id,review_kind)
 select p_workspace,v.agent,v.title,'queued',v.detail,r.id,v.kind from (values
 ('closer','reply','Review waiting prospect replies',replies,'Review existing replies in Pipeline. No message sent.'),
 ('closer','draft','Review due outreach drafts',drafts,'Review each draft in Queue before authorizing any send.'),
 ('trinity_ceo','reconcile','Reconcile uncertain sends',uncertain,'Check provider delivery evidence before retrying.'),
 ('delivery_lead','overdue','Resolve overdue production projects',overdue,'Review project deadlines and communicate a recovery plan.'),
 ('delivery_lead','renewal','Review upcoming or overdue subscription periods',renewals,'Verify billing and renewal status before making changes.'),
 ('demo_director','qualified','Review qualified prospects for production capacity',qualified,'Prioritize eligible prospects; no demos automatically generated.'),
 ('trinity_ceo','gap','Plan revenue recovery',gap,'Use the approved service catalogue and verified delivery capacity. This is not a sales forecast.'),
 ('trinity_ceo','cost','Complete missing service cost estimates',missing_cost,'Enter approved cost assumptions in Business Settings.')
 ) as v(agent,kind,title,quantity,detail)
 where v.quantity>0 and not exists(select 1 from public.agent_tasks t where t.workspace_id=p_workspace and t.review_kind=v.kind and t.status in ('queued','running'));
 return to_jsonb(r);
end $$;
revoke all on function public.run_daily_operations_review(uuid,uuid) from public,anon,authenticated;
grant execute on function public.run_daily_operations_review(uuid,uuid) to service_role;
commit;
