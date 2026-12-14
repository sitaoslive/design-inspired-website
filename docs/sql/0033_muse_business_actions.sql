begin;
-- Exact aggregates in workspace-local time; no provider call, no inferred MRR.
create or replace function public.get_muse_business_snapshot(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; local_day date; month_start timestamptz; day_start timestamptz; collected bigint; replies bigint; drafts bigint; uncertain bigint; overdue bigint; renewals bigint; qualified bigint; sends bigint; pending_graphs bigint; missing_cost bigint;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into strict w from public.workspaces where id=p_workspace;
 local_day:=(now() at time zone w.timezone)::date;
 month_start:=date_trunc('month',local_day::timestamp) at time zone w.timezone;
 day_start:=local_day::timestamp at time zone w.timezone;
 select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0) into collected from public.payments where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
 select count(*) into replies from public.prospects where workspace_id=p_workspace and status='replied';
 select count(*) into qualified from public.prospects where workspace_id=p_workspace and status='qualified';
 select count(*) into drafts from public.messages where workspace_id=p_workspace and status='draft' and (scheduled_for is null or scheduled_for<=now());
 select count(*) into uncertain from public.messages where workspace_id=p_workspace and status='sending' and updated_at<now()-interval '15 minutes';
 select count(*) into sends from public.messages where workspace_id=p_workspace and status='sent' and sent_at>=day_start and sent_at<=now();
 select count(*) into overdue from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<local_day;
 select count(*) into renewals from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
 select count(*) into pending_graphs from public.nexus_task_graphs where workspace_id=p_workspace and status='awaiting_approval';
 select count(*) into missing_cost from public.offers where active and estimated_internal_cost_cents is null;
 return jsonb_build_object('capturedAt',now(),'timezone',w.timezone,'localDay',local_day,'targetCents',w.monthly_revenue_target_cents,'collectedCents',collected,'gapCents',greatest(0,w.monthly_revenue_target_cents-collected),'replies',replies,'qualified',qualified,'drafts',drafts,'uncertain',uncertain,'overdue',overdue,'renewals',renewals,'sendsToday',sends,'sendCap',w.daily_send_cap,'pendingApprovals',pending_graphs,'missingCosts',missing_cost);
end $$;
create table if not exists public.muse_internal_actions (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 conversation_id uuid not null references public.muse_conversations(id) on delete cascade,
 action text not null check(action in ('snapshot','daily_review','prepare_drafts')),
 draft_limit integer not null,
 result jsonb not null,
 created_at timestamptz not null default now(),
 primary key(workspace_id,actor_id,request_id)
);
alter table public.muse_internal_actions enable row level security;
revoke all on public.muse_internal_actions from public,anon,authenticated;
grant select,insert on public.muse_internal_actions to service_role;
-- Private executive conversations are server-mediated, not writable by editors via REST.
revoke all on public.muse_conversations,public.muse_messages from public,anon,authenticated;
grant select,insert,update on public.muse_conversations,public.muse_messages to service_role;
create or replace function public.run_muse_internal_action(p_workspace uuid,p_actor uuid,p_request uuid,p_conversation uuid,p_action text,p_limit integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare existing public.muse_internal_actions%rowtype; conv uuid; snapshot jsonb; result jsonb; action_result jsonb; title text; message text; action_mode text;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_request is null or p_action is null or p_action not in ('snapshot','daily_review','prepare_drafts') or p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_action'; end if;
 perform pg_advisory_xact_lock(hashtextextended('muse-action:'||p_workspace::text||':'||p_actor::text||':'||p_request::text,0));
 select * into existing from public.muse_internal_actions where workspace_id=p_workspace and actor_id=p_actor and request_id=p_request;
 if found then
  if existing.action<>p_action or existing.draft_limit<>p_limit or (p_conversation is not null and existing.conversation_id<>p_conversation) then raise exception 'request_conflict'; end if;
  return existing.result;
 end if;
 if p_conversation is not null then
  select id into conv from public.muse_conversations where id=p_conversation and workspace_id=p_workspace and owner_user_id=p_actor for update;
  if not found then raise exception 'conversation_unavailable'; end if;
 end if;
 title:=case p_action when 'snapshot' then 'Check live business snapshot' when 'daily_review' then 'Prepare daily specialist review' else 'Prepare qualified outreach drafts' end;
 if conv is null then insert into public.muse_conversations(workspace_id,owner_user_id,title) values(p_workspace,p_actor,title) returning id into conv; end if;
 action_mode:=case when p_action='snapshot' then 'ASK' else 'EXECUTE' end;
 if p_action='daily_review' then
  action_result:=public.run_daily_operations_review(p_workspace,p_actor);
 elsif p_action='prepare_drafts' then
  action_result:=public.prepare_commercial_drafts(p_workspace,p_actor,p_limit);
 else action_result:='{}'::jsonb;
 end if;
 snapshot:=public.get_muse_business_snapshot(p_workspace,p_actor);
 message:=case p_action
  when 'snapshot' then 'Current database snapshot.'
  when 'daily_review' then 'Daily specialist review recorded (or previously recorded review retrieved). Open CEO & Brain for tasks.'
  else 'Prepared '||coalesce(action_result->>'created','0')||' review drafts. No messages sent. Open Queue to approve.' end;
 -- Parenthesize JSON field extraction explicitly in concatenations.
 message:=case p_action when 'snapshot' then 'Current database snapshot.' when 'daily_review' then 'Daily specialist review available. Open CEO & Brain for tasks.' else 'Prepared '||(action_result->>'created')||' review drafts. No messages sent. Open Queue to approve.' end
 || E'\n\nRecorded net collected (USD): '||to_char((snapshot->>'collectedCents')::numeric/100,'FM999999999999990.00')
 || E'\nMonthly target (USD): '||to_char((snapshot->>'targetCents')::numeric/100,'FM999999999999990.00')
 || E'\nRemaining gap (USD): '||to_char((snapshot->>'gapCents')::numeric/100,'FM999999999999990.00')
 || E'\nWaiting replies: '||(snapshot->>'replies')
 || E'\nDue review drafts: '||(snapshot->>'drafts')
 || E'\nUncertain sends: '||(snapshot->>'uncertain')
 || E'\nOverdue projects: '||(snapshot->>'overdue')
 || E'\nRecorded renewals due: '||(snapshot->>'renewals')
 || E'\nAs of: '||(snapshot->>'capturedAt')||' ('||(snapshot->>'timezone')||')'
 || E'\nThese figures reflect Trinity records, not independently reconciled provider balances.';
 insert into public.muse_messages(conversation_id,workspace_id,role,mode,content,metadata) values
 (conv,p_workspace,'owner',action_mode,title,jsonb_build_object('requestId',p_request)),
 (conv,p_workspace,'muse',action_mode,message,jsonb_build_object('source','database','snapshot',snapshot,'action',p_action));
 update public.muse_conversations set updated_at=now() where id=conv;
 result:=jsonb_build_object('conversationId',conv,'action',p_action,'snapshot',snapshot,'message',message,'actionResult',action_result);
 insert into public.muse_internal_actions(workspace_id,actor_id,request_id,conversation_id,action,draft_limit,result) values(p_workspace,p_actor,p_request,conv,p_action,p_limit,result);
 return result;
end $$;
revoke all on function public.get_muse_business_snapshot(uuid,uuid),public.run_muse_internal_action(uuid,uuid,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.get_muse_business_snapshot(uuid,uuid),public.run_muse_internal_action(uuid,uuid,uuid,uuid,text,integer) to service_role;
commit;
