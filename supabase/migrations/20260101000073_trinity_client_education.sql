begin;
alter table public.trinity_hosted_agents add column if not exists knowledge_version integer not null default 1 check(knowledge_version>=1);
create table if not exists public.trinity_agent_knowledge_revisions (
 id uuid primary key default gen_random_uuid(),
 agent_id uuid not null references public.trinity_hosted_agents(id) on delete restrict,
 customer_id uuid not null references auth.users(id) on delete restrict,
 base_version integer not null check(base_version>=1),
 proposed_knowledge text not null check(length(proposed_knowledge) between 20 and 12000),
 state text not null default 'pending' check(state in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete restrict
);
create unique index if not exists trinity_one_pending_knowledge on public.trinity_agent_knowledge_revisions(agent_id) where state='pending';
create index if not exists trinity_agent_knowledge_history on public.trinity_agent_knowledge_revisions(agent_id,created_at desc);
alter table public.trinity_agent_knowledge_revisions enable row level security;
revoke all on public.trinity_agent_knowledge_revisions from public,anon,authenticated;
grant select,insert,update on public.trinity_agent_knowledge_revisions to service_role;

create or replace function public.submit_trinity_agent_knowledge(p_customer uuid,p_agent uuid,p_version integer,p_knowledge text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.trinity_hosted_agents%rowtype; revision_id uuid; pending_text text;
begin
 select * into a from public.trinity_hosted_agents where id=p_agent and customer_id=p_customer for update;
 if not found or a.expires_at<=now() or a.state not in ('draft','active') then raise exception 'agent_unavailable'; end if;
 if p_version is distinct from a.knowledge_version then raise exception 'knowledge_version_conflict'; end if;
 if length(trim(coalesce(p_knowledge,''))) not between 20 and 12000 or length(jsonb_set(a.profile,'{approvedKnowledge}',to_jsonb(trim(p_knowledge)))::text)>18000 then raise exception 'invalid_knowledge'; end if;
 select id,proposed_knowledge into revision_id,pending_text from public.trinity_agent_knowledge_revisions where agent_id=a.id and state='pending';
 if found then
  if pending_text is distinct from trim(p_knowledge) then raise exception 'pending_review_exists'; end if;
  return revision_id;
 end if;
 if (select count(*) from public.trinity_agent_knowledge_revisions where agent_id=a.id)>=50 then raise exception 'knowledge_revision_limit'; end if;
 insert into public.trinity_agent_knowledge_revisions(agent_id,customer_id,base_version,proposed_knowledge) values(a.id,p_customer,a.knowledge_version,trim(p_knowledge)) returning id into revision_id;
 return revision_id;
end $$;
revoke all on function public.submit_trinity_agent_knowledge(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.submit_trinity_agent_knowledge(uuid,uuid,integer,text) to service_role;

create or replace function public.review_trinity_agent_knowledge(p_owner uuid,p_agent uuid,p_revision uuid,p_decision text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.trinity_hosted_agents%rowtype; r public.trinity_agent_knowledge_revisions%rowtype;
begin
 if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'invalid_review'; end if;
 select h.* into a from public.trinity_hosted_agents h
 join public.trinity_hq_binding b on b.workspace_id=h.workspace_id and b.owner_user_id=p_owner
 join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner'
 where h.id=p_agent for update of h;
 if not found then raise exception 'hq_owner_required'; end if;
 select * into r from public.trinity_agent_knowledge_revisions where id=p_revision and agent_id=a.id and customer_id=a.customer_id and state='pending' for update;
 if not found then return false; end if;
 if p_decision='approved' then
  if a.knowledge_version<>r.base_version then raise exception 'knowledge_version_conflict'; end if;
  update public.trinity_hosted_agents set profile=jsonb_set(profile,'{approvedKnowledge}',to_jsonb(r.proposed_knowledge)),knowledge_version=knowledge_version+1 where id=a.id;
 end if;
 update public.trinity_agent_knowledge_revisions set state=p_decision,reviewed_by=p_owner,reviewed_at=now() where id=r.id;
 return true;
end $$;
revoke all on function public.review_trinity_agent_knowledge(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_trinity_agent_knowledge(uuid,uuid,uuid,text) to service_role;
commit;
