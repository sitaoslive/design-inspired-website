begin;
create table if not exists public.trinity_model_health (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 provider text not null,
 model_id text not null,
 consecutive_failures integer not null default 0 check(consecutive_failures>=0),
 successful_calls bigint not null default 0,
 failed_calls bigint not null default 0,
 blocked_until timestamptz,
 last_error_code text,
 last_latency_ms integer,
 updated_at timestamptz not null default now(),
 primary key(workspace_id,provider,model_id)
);
alter table public.trinity_model_health enable row level security;
revoke all on public.trinity_model_health from public,anon,authenticated;
grant select,insert,update on public.trinity_model_health to service_role;

create or replace function public.record_trinity_model_health(p_workspace uuid,p_provider text,p_model text,p_success boolean,p_error text,p_latency integer)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if p_provider not in ('neokens','openai','anthropic','openrouter','wokey') or length(coalesce(p_model,'')) not between 1 and 200 or p_success is null then raise exception 'invalid_health_record'; end if;
 insert into public.trinity_model_health(workspace_id,provider,model_id,consecutive_failures,successful_calls,failed_calls,blocked_until,last_error_code,last_latency_ms)
 values(p_workspace,p_provider,p_model,case when p_success then 0 else 1 end,case when p_success then 1 else 0 end,case when p_success then 0 else 1 end,case when p_success then null else now()+interval '1 minute' end,case when p_success then null else left(coalesce(p_error,'unknown'),100) end,greatest(0,p_latency))
 on conflict(workspace_id,provider,model_id) do update set
 consecutive_failures=case when p_success then 0 else least(20,trinity_model_health.consecutive_failures+1) end,
 successful_calls=trinity_model_health.successful_calls+case when p_success then 1 else 0 end,
 failed_calls=trinity_model_health.failed_calls+case when p_success then 0 else 1 end,
 blocked_until=case when p_success then null else now()+make_interval(secs=>least(900,60*power(2,least(4,trinity_model_health.consecutive_failures))::int)) end,
 last_error_code=excluded.last_error_code,last_latency_ms=excluded.last_latency_ms,updated_at=now();
end $$;
revoke all on function public.record_trinity_model_health(uuid,text,text,boolean,text,integer) from public,anon,authenticated;
grant execute on function public.record_trinity_model_health(uuid,text,text,boolean,text,integer) to service_role;
-- Model policy and spending settings are owner-mediated by server functions.
revoke insert,update,delete on public.ai_model_registry,public.neokens_gateway_config from public,anon,authenticated;
grant select,insert,update,delete on public.ai_model_registry,public.neokens_gateway_config to service_role;
commit;
