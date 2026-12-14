begin;
create table if not exists public.trinity_inference_attempts (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 reservation_id uuid not null unique references public.budget_reservations(id) on delete restrict,
 request_id text not null,
 provider text not null,
 model_id text not null,
 input_cap integer not null,
 output_cap integer not null,
 input_price integer not null,
 output_price integer not null,
 status text not null default 'running' check(status in ('running','settled','uncertain')),
 created_at timestamptz not null default now(),
 unique(workspace_id,request_id,provider,model_id)
);
alter table public.trinity_inference_attempts enable row level security;
revoke all on public.trinity_inference_attempts from public,anon,authenticated;
grant select,insert,update on public.trinity_inference_attempts to service_role;
create or replace function public.reserve_trinity_inference(p_workspace uuid,p_request text,p_provider text,p_model text,p_input integer,p_output integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare m public.ai_model_registry%rowtype; cost integer; budget jsonb; attempt uuid;
begin
 if p_input is null or p_input not between 1 and 131072 or p_output is null or p_output not between 1 and 4096 or coalesce(length(p_request),0) not between 1 and 200 then raise exception 'invalid_inference_limits'; end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into m from public.ai_model_registry where workspace_id=p_workspace and provider=p_provider and model_id=p_model and enabled and available and designation not in ('restricted','none') and last_pricing_verified_at is not null and input_price_per_1m_cents>=0 and output_price_per_1m_cents>=0;
 if not found then raise exception 'verified_model_pricing_required'; end if;
 if m.max_output is not null and m.max_output<p_output then raise exception 'model_output_cap_unsupported'; end if;
 cost:=greatest(1,ceil((p_input::numeric*m.input_price_per_1m_cents+p_output::numeric*m.output_price_per_1m_cents)/1000000))::integer;
 budget:=public.reserve_nexus_budget(p_workspace,null,cost);
 if budget->>'reserved' is distinct from 'true' then raise exception 'inference_budget_blocked'; end if;
 insert into public.trinity_inference_attempts(workspace_id,reservation_id,request_id,provider,model_id,input_cap,output_cap,input_price,output_price)
 values(p_workspace,(budget->>'reservationId')::uuid,p_request,p_provider,p_model,p_input,p_output,m.input_price_per_1m_cents,m.output_price_per_1m_cents) returning id into attempt;
 return jsonb_build_object('attemptId',attempt,'reservedCents',cost);
end $$;
revoke all on function public.reserve_trinity_inference(uuid,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.reserve_trinity_inference(uuid,text,text,text,integer,integer) to service_role;

create or replace function public.finish_trinity_inference(p_workspace uuid,p_attempt uuid,p_outcome text,p_input integer,p_output integer,p_latency integer,p_agent text,p_category text,p_mode text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.trinity_inference_attempts%rowtype; b public.budget_reservations%rowtype; cost integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into a from public.trinity_inference_attempts where workspace_id=p_workspace and id=p_attempt for update;
 if not found or a.status<>'running' then raise exception 'inference_attempt_unavailable'; end if;
 select * into b from public.budget_reservations where id=a.reservation_id and workspace_id=p_workspace and status='reserved' for update;
 if not found then raise exception 'inference_reservation_unavailable'; end if;
 if p_outcome='uncertain' or (p_input is not null and p_input>a.input_cap) or (p_output is not null and p_output>a.output_cap) then
  update public.trinity_inference_attempts set status='uncertain' where id=a.id;
  return jsonb_build_object('settled',false);
 end if;
 if p_outcome not in ('succeeded','rejected') then raise exception 'invalid_inference_outcome'; end if;
 -- Rejections and providers without complete usage retain conservative accounting.
 cost:=case when p_outcome='succeeded' and p_input between 1 and a.input_cap and p_output between 1 and a.output_cap then ceil((p_input::numeric*a.input_price+p_output::numeric*a.output_price)/1000000)::integer else b.reserved_cents end;
 if cost>b.reserved_cents then raise exception 'inference_reservation_exceeded'; end if;
 insert into public.ai_execution_logs(request_id,workspace_id,agent_id,task_category,routing_mode,provider,model_id,input_tokens,output_tokens,estimated_cost_usd_cents,latency_ms,status,error_code)
 values(a.request_id,p_workspace,p_agent,p_category,p_mode,a.provider,a.model_id,coalesce(p_input,0),coalesce(p_output,0),cost,greatest(0,p_latency),case when p_outcome='succeeded' then 'succeeded' else 'failed' end,case when p_outcome='rejected' then 'provider_rejected_conservative_cost' else null end);
 update public.budget_reservations set status='reconciled',actual_cents=null where id=b.id;
 update public.trinity_inference_attempts set status='settled' where id=a.id;
 return jsonb_build_object('settled',true,'costCents',cost);
end $$;
revoke all on function public.finish_trinity_inference(uuid,uuid,text,integer,integer,integer,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_trinity_inference(uuid,uuid,text,integer,integer,integer,text,text,text) to service_role;
commit;
