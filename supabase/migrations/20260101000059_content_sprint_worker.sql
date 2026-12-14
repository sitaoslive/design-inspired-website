begin;
create table if not exists public.trinity_sprint_worker_health (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 last_tick_at timestamptz not null default now()
);
alter table public.trinity_sprint_worker_health enable row level security;
revoke all on public.trinity_sprint_worker_health from public,anon,authenticated;
grant select,insert,update on public.trinity_sprint_worker_health to service_role;

create or replace function public.claim_trinity_sprint(p_owner uuid,p_model text,p_max_cost integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; r public.trinity_sprint_orders%rowtype; m public.ai_model_registry%rowtype; cap integer; budget jsonb; tok uuid;
begin
 if p_max_cost is null or p_max_cost not between 1 and 500 then raise exception 'invalid_sprint_cost_cap'; end if;
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members mem on mem.workspace_id=b.workspace_id and mem.user_id=b.owner_user_id and mem.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_not_configured'; end if;
 insert into public.trinity_sprint_worker_health(workspace_id,last_tick_at) values(w,now()) on conflict(workspace_id) do update set last_tick_at=excluded.last_tick_at;
 -- Ambiguous model submissions are never replayed automatically.
 update public.trinity_sprint_orders set status='review',error_code='generation_outcome_uncertain'
 where workspace_id=w and status='generating' and generation_started_at<now()-interval '5 minutes';
 select * into m from public.ai_model_registry where workspace_id=w and provider='neokens' and model_id=p_model and available and enabled and designation not in ('none','restricted') and input_price_per_1m_cents>=0 and output_price_per_1m_cents>=0 and last_pricing_verified_at is not null and (max_output is null or max_output>=4096);
 if not found or exists(select 1 from public.trinity_model_health where workspace_id=w and provider='neokens' and model_id=p_model and blocked_until>now()) or not exists(select 1 from public.neokens_gateway_config where workspace_id=w and status='connected') then return null; end if;
 cap:=greatest(1,ceil((12000::numeric*m.input_price_per_1m_cents+4096::numeric*m.output_price_per_1m_cents)/1000000))::integer;
 if cap>p_max_cost then return null; end if;
 select * into r from public.trinity_sprint_orders where workspace_id=w and status='paid' and refund_cents=0 and stripe_payment_intent_id is not null and (not live_mode or payment_id is not null) order by paid_at,id limit 1 for update skip locked;
 if not found then return null; end if;
 budget:=public.reserve_nexus_budget(w,null,cap);
 if budget->>'reserved' is distinct from 'true' then return null; end if;
 tok:=gen_random_uuid();
 update public.trinity_sprint_orders set status='generating',reservation_id=(budget->>'reservationId')::uuid,model_id=p_model,input_price_cents=m.input_price_per_1m_cents,output_price_cents=m.output_price_per_1m_cents,generation_token=tok,generation_started_at=now(),error_code=null where id=r.id;
 return jsonb_build_object('id',r.id,'workspaceId',w,'token',tok,'brief',r.brief,'model',p_model,'reservationCents',cap);
end $$;
revoke all on function public.claim_trinity_sprint(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.claim_trinity_sprint(uuid,text,integer) to service_role;

create or replace function public.finish_trinity_sprint(p_order uuid,p_token uuid,p_result jsonb,p_input integer,p_output integer,p_latency integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_sprint_orders%rowtype; b public.budget_reservations%rowtype; cost integer;
begin
 select * into r from public.trinity_sprint_orders where id=p_order for update;
 if not found or r.generation_token is distinct from p_token or r.status not in ('generating','refunded') then return false; end if;
 select * into b from public.budget_reservations where id=r.reservation_id and workspace_id=r.workspace_id and status='reserved' for update;
 if not found then return false; end if;
 if p_input is null or p_input not between 1 and 12000 or p_output is null or p_output not between 1 and 4096 or jsonb_typeof(p_result) is distinct from 'object' or jsonb_typeof(p_result->'days') is distinct from 'array' or jsonb_array_length(p_result->'days')<>7 or length(p_result::text)>40000 then raise exception 'sprint_result_requires_review'; end if;
 if exists(select 1 from jsonb_array_elements(p_result->'days') with ordinality as d(day,n) where jsonb_typeof(day) is distinct from 'object' or day->>'day' is distinct from n::text or not (day ?& array['format','hook','script','caption','visualDirection','callToAction','metric'])) then raise exception 'sprint_result_requires_review'; end if;
 if not (p_result ?& array['positioning','audienceInsight','experiment']) then raise exception 'sprint_result_requires_review'; end if;
 cost:=ceil((p_input::numeric*r.input_price_cents+p_output::numeric*r.output_price_cents)/1000000)::integer;
 if cost>b.reserved_cents then raise exception 'sprint_cost_requires_review'; end if;
 insert into public.ai_execution_logs(request_id,workspace_id,agent_id,task_category,routing_mode,provider,model_id,input_tokens,output_tokens,estimated_cost_usd_cents,latency_ms,status)
 values('sprint:'||r.id::text,r.workspace_id,'content_director','content_generation','manual','neokens',r.model_id,p_input,p_output,cost,greatest(0,p_latency),'succeeded');
 update public.budget_reservations set status='reconciled' where id=b.id;
 update public.trinity_sprint_orders set status=case when refund_cents>0 then 'refunded' else 'delivered' end,result=case when refund_cents>0 then null else p_result end,delivered_at=case when refund_cents>0 then null else now() end,generation_token=null,error_code=null where id=r.id;
 return true;
end $$;
revoke all on function public.finish_trinity_sprint(uuid,uuid,jsonb,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.finish_trinity_sprint(uuid,uuid,jsonb,integer,integer,integer) to service_role;
create or replace function public.review_failed_trinity_sprint(p_order uuid,p_token uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.trinity_sprint_orders set status=case when refund_cents>0 then 'refunded' else 'review' end,error_code='generation_requires_reconciliation',generation_token=null
 where id=p_order and generation_token=p_token and status in ('generating','refunded');
 -- Keep the budget hold until an operator reconciles the provider charge.
 return found;
end $$;
revoke all on function public.review_failed_trinity_sprint(uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_failed_trinity_sprint(uuid,uuid) to service_role;
commit;
