begin;
-- A provisioned agent is a private authenticated product, not a public unmetered endpoint.
create table if not exists public.trinity_hosted_agents (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 customer_id uuid not null references auth.users(id) on delete restrict,
 name text not null check(length(name) between 1 and 120),
 profile jsonb not null check(jsonb_typeof(profile)='object' and length(profile::text)<=18000),
 state text not null default 'draft' check(state in ('draft','active','paused')),
 turn_limit integer not null check(turn_limit between 1 and 1000),
 expires_at timestamptz not null,
 activated_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.trinity_agent_turns (
 id uuid primary key default gen_random_uuid(),
 agent_id uuid not null references public.trinity_hosted_agents(id) on delete restrict,
 customer_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,
 question text not null check(length(question) between 1 and 2000),
 answer text check(length(answer)<=16000),
 state text not null default 'running' check(state in ('running','complete','review')),
 created_at timestamptz not null default now(),
 unique(agent_id,request_id)
);
alter table public.trinity_hosted_agents enable row level security;
alter table public.trinity_agent_turns enable row level security;
revoke all on public.trinity_hosted_agents,public.trinity_agent_turns from public,anon,authenticated;
grant select,insert,update on public.trinity_hosted_agents,public.trinity_agent_turns to service_role;
create index if not exists trinity_hosted_agents_customer on public.trinity_hosted_agents(customer_id,state);
create index if not exists trinity_agent_turns_meter on public.trinity_agent_turns(agent_id,created_at);

create or replace function public.provision_trinity_agent(p_owner uuid,p_email text,p_name text,p_profile jsonb,p_turns integer,p_days integer)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; customer uuid; result uuid;
begin
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 if p_days is null or p_days not between 1 and 90 or p_turns is null or p_turns not between 1 and 1000 or jsonb_typeof(p_profile) is distinct from 'object' or length(p_profile::text)>18000 then raise exception 'invalid_agent_configuration'; end if;
 select id into strict customer from auth.users where lower(email)=lower(trim(p_email)) and email_confirmed_at is not null;
 if customer=p_owner then raise exception 'customer_account_required'; end if;
 insert into public.trinity_hosted_agents(workspace_id,customer_id,name,profile,turn_limit,expires_at)
 values(w,customer,trim(p_name),p_profile,p_turns,now()+make_interval(days=>p_days)) returning id into result;
 return result;
end $$;
revoke all on function public.provision_trinity_agent(uuid,text,text,jsonb,integer,integer) from public,anon,authenticated;
grant execute on function public.provision_trinity_agent(uuid,text,text,jsonb,integer,integer) to service_role;

create or replace function public.set_trinity_agent_state(p_owner uuid,p_id uuid,p_state text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if p_state not in ('active','paused') then raise exception 'invalid_agent_state'; end if;
 update public.trinity_hosted_agents a set state=p_state,activated_at=case when p_state='active' then coalesce(a.activated_at,now()) else a.activated_at end
 where a.id=p_id and (p_state='paused' or a.expires_at>now()) and exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=a.workspace_id and b.owner_user_id=p_owner);
 return found;
end $$;
revoke all on function public.set_trinity_agent_state(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_trinity_agent_state(uuid,uuid,text) to service_role;

create or replace function public.claim_trinity_agent_turn(p_customer uuid,p_agent uuid,p_request uuid,p_question text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.trinity_hosted_agents%rowtype; t public.trinity_agent_turns%rowtype;
begin
 select * into a from public.trinity_hosted_agents where id=p_agent and customer_id=p_customer for update;
 if not found or a.state<>'active' or a.expires_at<=now() then raise exception 'agent_unavailable'; end if;
 select * into t from public.trinity_agent_turns where agent_id=a.id and request_id=p_request;
 if found then
  if t.question is distinct from trim(p_question) or t.customer_id<>p_customer then raise exception 'request_conflict'; end if;
  return jsonb_build_object('state',t.state,'answer',t.answer);
 end if;
 -- A failed or uncertain attempt consumes an allowance; it cannot be abused to replay paid inference.
 if (select count(*) from public.trinity_agent_turns where agent_id=a.id)>=a.turn_limit then raise exception 'agent_allowance_exhausted'; end if;
 if (select count(*) from public.trinity_agent_turns where agent_id=a.id and created_at>now()-interval '1 minute')>=3 then raise exception 'agent_rate_limit'; end if;
 insert into public.trinity_agent_turns(agent_id,customer_id,request_id,question) values(a.id,p_customer,p_request,trim(p_question)) returning * into t;
 return jsonb_build_object('state','claimed','turnId',t.id,'workspaceId',a.workspace_id,'profile',a.profile,'name',a.name);
end $$;
revoke all on function public.claim_trinity_agent_turn(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_trinity_agent_turn(uuid,uuid,uuid,text) to service_role;

create or replace function public.finish_trinity_agent_turn(p_customer uuid,p_turn uuid,p_answer text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.trinity_agent_turns set state=case when p_answer is null then 'review' else 'complete' end,answer=p_answer where id=p_turn and customer_id=p_customer and state='running';
 return found;
end $$;
revoke all on function public.finish_trinity_agent_turn(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_trinity_agent_turn(uuid,uuid,text) to service_role;
commit;
