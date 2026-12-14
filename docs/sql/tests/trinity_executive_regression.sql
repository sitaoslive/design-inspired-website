\set ON_ERROR_STOP on
-- Run after fresh_install_regression.sql in the disposable CI database.
\ir ../migrations/20260101000045_durable_nexus_and_muse_decisions.sql
\ir ../migrations/20260101000046_trinity_executive_operations.sql
\ir ../migrations/20260101000047_trinity_decision_delegation.sql

do $$
declare
 w uuid:='00000000-0000-4000-8000-000000000023';
 other_w uuid:='00000000-0000-4000-8000-000000000024';
 a uuid:='00000000-0000-4000-8000-000000000021';
 other_a uuid:='00000000-0000-4000-8000-000000000022';
 d uuid; g uuid; r jsonb; initial_count int;
begin
 if has_function_privilege('authenticated','public.refresh_trinity_decisions(uuid,uuid)','execute')
 or has_function_privilege('authenticated','public.prepare_trinity_decision_graph(uuid,uuid,uuid)','execute')
 or has_function_privilege('authenticated','public.decide_trinity_recommendation(uuid,uuid,uuid,text,text)','execute')
 or has_function_privilege('authenticated','public.recover_expired_nexus_work(uuid,timestamptz,integer)','execute')
 then raise exception 'executive service-only privilege bypass'; end if;

 perform public.save_workspace_review_schedule(w,a,false,0);
 r:=public.run_trinity_executive_tick();
 if (r->>'processed')::int<>0 then raise exception 'disabled workspace monitored'; end if;
 perform public.save_workspace_review_schedule(w,a,true,0);
 r:=public.run_trinity_executive_tick();
 if (r->>'processed')::int<>1 or (r->>'failed')::int<>0 then raise exception 'worker failed: %',r; end if;
 select count(*) into initial_count from public.muse_decisions where workspace_id=w and owner_user_id=a;
 if initial_count=0 then raise exception 'no executive recommendations'; end if;
 perform public.refresh_trinity_decisions(w,a);
 if (select count(*) from public.muse_decisions where workspace_id=w and owner_user_id=a)<>initial_count then raise exception 'duplicate recommendations'; end if;
 if exists(select 1 from public.muse_decisions where workspace_id=other_w) then raise exception 'cross-workspace recommendation'; end if;
 begin
  perform public.refresh_trinity_decisions(w,other_a);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 select id into strict d from public.muse_decisions where workspace_id=w and owner_user_id=a and category='revenue' and status='proposed' limit 1;
 begin
  perform public.prepare_trinity_decision_graph(w,a,d);
  raise exception 'expected approval';
 exception when others then if sqlerrm<>'approved_decision_required' then raise; end if; end;
 if public.decide_trinity_recommendation(w,a,d,'approve','Fixture approval')<>'approved' then raise exception 'approval failed'; end if;
 update public.neokens_gateway_config set daily_limit_cents=1000000,weekly_limit_cents=1000000,monthly_limit_cents=1000000 where workspace_id=w;
 g:=public.prepare_trinity_decision_graph(w,a,d);
 if g is distinct from public.prepare_trinity_decision_graph(w,a,d) then raise exception 'duplicate delegated graph'; end if;
 if not exists(select 1 from public.nexus_task_graphs where id=g and workspace_id=w and status='awaiting_approval' and requires_approval) then raise exception 'delegation bypassed graph approval'; end if;
 if not exists(select 1 from public.budget_reservations where graph_id=g and status='reserved' and reserved_cents=5) then raise exception 'delegation budget not reserved'; end if;
 if (select count(*) from public.nexus_task_nodes where graph_id=g and status='awaiting_approval')<>2 then raise exception 'delegation steps missing'; end if;
 perform public.cancel_unstarted_nexus_graph(w,a,g);
 perform public.save_workspace_review_schedule(w,a,false,0);
end $$;
select 'TRINITY executive intelligence regression passed' as result;
