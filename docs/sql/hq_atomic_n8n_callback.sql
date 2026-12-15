begin;
-- The original event table uses an identity sequence; the backend must be able to append audit events.
grant usage on sequence public.events_id_seq to service_role;

create or replace function public.settle_trinity_n8n_callback(
 p_workspace uuid, p_job uuid, p_event text, p_attempt integer,
 p_status text, p_output jsonb, p_error text, p_body_hash text
) returns text
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
 j public.jobs%rowtype;
 inserted_receipt text;
begin
 if p_workspace is null or p_job is null or coalesce(length(p_event),0) not between 1 and 200
   or p_attempt is null or p_attempt not between 1 and 5
   or p_status is null or p_status not in ('succeeded','failed')
   or coalesce(p_body_hash,'') !~ '^[a-f0-9]{64}$'
   or p_output is null or jsonb_typeof(p_output) <> 'object'
   or octet_length(p_output::text)>1048576 or coalesce(length(p_error),0)>2000
 then raise exception 'invalid_n8n_callback'; end if;

 select * into j from public.jobs
 where id=p_job and workspace_id=p_workspace for update;
 if not found then raise exception 'n8n_job_not_found'; end if;
 if j.kind in ('onboarding.start','engine.monthly')
   or j.input->>'source'='internal_acquisition'
 then raise exception 'n8n_internal_job'; end if;
 if j.attempts<>p_attempt then raise exception 'n8n_stale_attempt'; end if;

 -- An identical signed replay is acknowledged only if its previous outcome was committed.
 if j.status=p_status and j.output->>'providerEventId'=p_event
   and j.output->>'providerBodyHash'=p_body_hash
   and exists(select 1 from public.webhook_receipts where provider='n8n' and event_id=p_event)
 then return 'duplicate'; end if;

 if j.status<>'running'
   or j.output->>'n8nDispatchAttempt' is distinct from p_attempt::text
 then raise exception 'n8n_reconciliation_required'; end if;

 insert into public.webhook_receipts(provider,event_id) values('n8n',p_event)
 on conflict(provider,event_id) do nothing returning event_id into inserted_receipt;
 if inserted_receipt is null then raise exception 'n8n_receipt_conflict'; end if;

 update public.jobs set status=p_status, finished_at=now(),
 last_error=case when p_status='failed' then 'provider_failure_reconcile_before_retry' else null end,
 output=jsonb_build_object(
  'n8nDispatchAttempt',p_attempt,
  'providerEventId',p_event,'providerBodyHash',p_body_hash,
  'providerEvidence',p_output,'providerError',p_error,'requiresReview',true
 )
 where id=p_job and workspace_id=p_workspace;

 insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
 values(p_workspace,'n8n','job',p_job,
 'job.'||j.kind||'.provider_reported_'||p_status,
 jsonb_build_object('attempt',p_attempt,'requiresReview',true,'eventId',p_event));

 return 'applied';
end $$;
revoke all on function public.settle_trinity_n8n_callback(uuid,uuid,text,integer,text,jsonb,text,text)
 from public,anon,authenticated;
grant execute on function public.settle_trinity_n8n_callback(uuid,uuid,text,integer,text,jsonb,text,text)
 to service_role;
commit;
