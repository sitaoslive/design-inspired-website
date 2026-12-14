begin;
-- Server-mediated executive decisions. Keep legacy physical table names to preserve data.
alter table public.muse_decisions add column if not exists decision_note text;
alter table public.muse_decisions add column if not exists decided_at timestamptz;
alter table public.muse_decisions add column if not exists outcome_note text;
alter table public.muse_decisions add column if not exists outcome_at timestamptz;
revoke all on public.muse_decisions from public,anon,authenticated;
grant select,insert,update on public.muse_decisions to service_role;

create or replace function public.refresh_trinity_decisions(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare s jsonb; affected integer;
begin
 s:=public.get_muse_business_snapshot(p_workspace,p_actor);
 update public.muse_decisions set status='expired',updated_at=now()
 where workspace_id=p_workspace and owner_user_id=p_actor and status='proposed' and expires_at<=now();
 insert into public.muse_decisions(workspace_id,owner_user_id,decision_key,category,title,rationale,recommended_action,evidence,risk_level)
 select p_workspace,p_actor,v.key||':'|| (s->>'localDay'),v.category,v.title,
 v.n::text||' recorded: '||v.label,v.action,
 jsonb_build_object('signal',v.signal,'value',v.n,'capturedAt',s->>'capturedAt','localDay',s->>'localDay'),v.risk
 from (values
 ('revenue-gap','revenue','Review the monthly revenue gap','gapCents','uncollected target cents','Review margins and qualified pipeline before authorizing a campaign.','medium'),
 ('overdue-operations','operations','Resolve overdue delivery','overdue','overdue projects','Confirm a delivery owner and next deadline.','medium'),
 ('approval-backlog','risk','Review pending approvals','pendingApprovals','pending approvals','Inspect individual workflows before authorizing them.','low'),
 ('pipeline-replies','pipeline','Prioritize prospect replies','replies','prospect replies','Review and prepare individual responses; do not send automatically.','low'),
 ('renewals','retention','Review upcoming renewals','renewals','renewals due','Verify subscription status and prepare appropriate follow-up.','medium'),
 ('uncertain-outreach','risk','Reconcile uncertain outreach','uncertain','uncertain messages','Check provider evidence before any resend.','high'),
 ('missing-costs','risk','Verify offer economics','missingCosts','offers with missing costs','Record verified internal cost before making margin commitments.','medium')
 ) as t(key,category,title,signal,label,action,risk)
 cross join lateral (select t.*, (s->>t.signal)::bigint as n) v
 where v.n>0
 on conflict(workspace_id,decision_key) do update set rationale=excluded.rationale,evidence=excluded.evidence,updated_at=now()
 where muse_decisions.status='proposed' and muse_decisions.owner_user_id=excluded.owner_user_id;
 get diagnostics affected=row_count;
 return jsonb_build_object('updated',affected,'snapshot',s);
end $$;

create or replace function public.decide_trinity_recommendation(p_workspace uuid,p_actor uuid,p_decision uuid,p_action text,p_note text)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare d public.muse_decisions%rowtype; next_status text;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into d from public.muse_decisions where id=p_decision and workspace_id=p_workspace and owner_user_id=p_actor for update;
 if not found then raise exception 'decision_unavailable'; end if;
 if p_action in ('approve','reject') and d.status='proposed' and d.expires_at>now() then
  next_status:=case when p_action='approve' then 'approved' else 'rejected' end;
  update public.muse_decisions set status=next_status,decision_note=left(coalesce(p_note,''),1000),decided_at=now(),approved_by=case when p_action='approve' then p_actor else null end,approved_at=case when p_action='approve' then now() else null end,updated_at=now() where id=d.id;
 elsif p_action='complete' and d.status='approved' and length(trim(coalesce(p_note,''))) between 3 and 1000 then
  next_status:='completed';
  update public.muse_decisions set status=next_status,outcome_note=trim(p_note),outcome_at=now(),updated_at=now() where id=d.id;
 else raise exception 'invalid_decision_transition'; end if;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
 values(p_workspace,'user:'||p_actor::text,'trinity_decision',d.id,'trinity.decision_'||next_status,jsonb_build_object('status',next_status));
 return next_status;
end $$;

-- Bounded database-only worker. Never calls a paid provider or sends outreach.
create table if not exists public.trinity_worker_health (
 singleton boolean primary key default true check(singleton),
 last_tick_at timestamptz not null,
 processed integer not null,
 failed integer not null
);
alter table public.trinity_worker_health enable row level security;
revoke all on public.trinity_worker_health from public,anon,authenticated;
grant select,insert,update on public.trinity_worker_health to service_role;
create or replace function public.run_trinity_executive_tick()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; processed integer:=0; failed integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('trinity-executive-tick',0)) then return jsonb_build_object('busy',true); end if;
 for r in select s.workspace_id,s.configured_by from public.workspace_review_schedules s
 join public.workspace_members m on m.workspace_id=s.workspace_id and m.user_id=s.configured_by and m.role='owner'
 where s.enabled order by s.workspace_id limit 100
 loop
  begin
   perform public.refresh_trinity_decisions(r.workspace_id,r.configured_by);
   processed:=processed+1;
  exception when others then failed:=failed+1;
  end;
 end loop;
 insert into public.trinity_worker_health(singleton,last_tick_at,processed,failed) values(true,now(),processed,failed)
 on conflict(singleton) do update set last_tick_at=excluded.last_tick_at,processed=excluded.processed,failed=excluded.failed;
 return jsonb_build_object('processed',processed,'failed',failed,'busy',false);
end $$;
revoke all on function public.refresh_trinity_decisions(uuid,uuid),public.decide_trinity_recommendation(uuid,uuid,uuid,text,text),public.run_trinity_executive_tick() from public,anon,authenticated;
grant execute on function public.refresh_trinity_decisions(uuid,uuid),public.decide_trinity_recommendation(uuid,uuid,uuid,text,text),public.run_trinity_executive_tick() to service_role;
commit;
