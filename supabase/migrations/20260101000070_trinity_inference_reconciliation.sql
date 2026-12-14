begin;
alter table public.trinity_inference_attempts add column if not exists reconciled_at timestamptz;
alter table public.trinity_inference_attempts add column if not exists reconciled_by uuid references auth.users(id) on delete restrict;
alter table public.trinity_inference_attempts add column if not exists reconciliation_evidence text check(length(reconciliation_evidence)<=1000);
create or replace function public.reconcile_trinity_inference(p_workspace uuid,p_actor uuid,p_attempt uuid,p_actual integer,p_evidence text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.trinity_inference_attempts%rowtype; b public.budget_reservations%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_actual is null or p_actual not between 0 and 100000000 or length(trim(coalesce(p_evidence,''))) not between 10 and 1000 then raise exception 'verified_billing_evidence_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into a from public.trinity_inference_attempts where workspace_id=p_workspace and id=p_attempt for update;
 if not found or not (a.status='uncertain' or (a.status='running' and a.created_at<now()-interval '10 minutes')) then return false; end if;
 select * into b from public.budget_reservations where id=a.reservation_id and workspace_id=p_workspace and status='reserved' for update;
 if not found then return false; end if;
 -- The true charge may exceed a reservation. Record it rather than hide an overrun.
 insert into public.ai_execution_logs(request_id,workspace_id,agent_id,task_category,routing_mode,provider,model_id,estimated_cost_usd_cents,actual_cost_usd_cents,status,error_code)
 values(a.request_id,p_workspace,'billing_reconciliation','business_analysis','manual',a.provider,a.model_id,b.reserved_cents,p_actual,'failed','owner_verified_billing_reconciliation');
 update public.budget_reservations set status='reconciled',actual_cents=p_actual where id=b.id;
 update public.trinity_inference_attempts set status='settled',reconciled_at=now(),reconciled_by=p_actor,reconciliation_evidence=trim(p_evidence) where id=a.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'inference_attempt',a.id,'inference.reconciled',jsonb_build_object('actual_cents',p_actual,'reserved_cents',b.reserved_cents));
 return true;
end $$;
revoke all on function public.reconcile_trinity_inference(uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.reconcile_trinity_inference(uuid,uuid,uuid,integer,text) to service_role;
commit;
