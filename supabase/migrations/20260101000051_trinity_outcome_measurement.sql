begin;
alter table public.muse_decisions add column if not exists outcome_metrics jsonb;

-- Capture before/after business signals when the owner records an outcome.
-- These are observations, not causal attribution or automatically verified ROI.
create or replace function public.capture_trinity_outcome_metrics()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare s jsonb; signal text; baseline bigint; observed bigint; comparable boolean;
begin
 if old.status='approved' and new.status='completed' then
  s:=public.get_muse_business_snapshot(new.workspace_id,new.owner_user_id);
  signal:=new.evidence->>'signal';
  if signal in ('gapCents','overdue','pendingApprovals','replies','renewals','uncertain','missingCosts')
  and coalesce(new.evidence->>'value','') ~ '^[0-9]+$' then
   baseline:=(new.evidence->>'value')::bigint;
   observed:=(s->>signal)::bigint;
   comparable:=signal<>'gapCents' or left(coalesce(new.evidence->>'localDay',''),7)=left(s->>'localDay',7);
   new.outcome_metrics:=jsonb_build_object('signal',signal,'baseline',baseline,'observed',observed,'delta',case when comparable then observed-baseline else null end,'comparable',comparable,'capturedAt',s->>'capturedAt','causality','not_established');
  else
   new.outcome_metrics:=jsonb_build_object('comparable',false,'capturedAt',s->>'capturedAt','causality','not_established','reason','No comparable baseline signal');
  end if;
 end if;
 return new;
end $$;
drop trigger if exists trinity_capture_outcome on public.muse_decisions;
create trigger trinity_capture_outcome before update of status on public.muse_decisions for each row execute function public.capture_trinity_outcome_metrics();
revoke all on function public.capture_trinity_outcome_metrics() from public,anon,authenticated;
grant execute on function public.capture_trinity_outcome_metrics() to service_role;
commit;
