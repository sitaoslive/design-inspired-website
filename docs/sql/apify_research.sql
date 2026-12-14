-- Staged migration: create the production migration with the Supabase CLI before deploying.
begin;
create table if not exists public.trinity_apify_research (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id),
 owner_id uuid not null references auth.users(id),
 query text not null check(length(query) between 3 and 240),
 purpose text not null check(purpose in ('market','product','competition','business','content')),
 result_limit integer not null check(result_limit between 1 and 20),
 ceiling_cents integer not null check(ceiling_cents between 1 and 100),
 fingerprint text not null,
 status text not null default 'queued' check(status in ('queued','submitting','running','succeeded','failed','uncertain','blocked')),
 run_id text unique,
 dataset_id text,
 reservation_id uuid unique references public.budget_reservations(id),
 evidence jsonb not null default '[]' check(jsonb_typeof(evidence)='array'),
 cost_cents integer check(cost_cents>=0),
 note text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.trinity_apify_research enable row level security;
revoke all on public.trinity_apify_research from public,anon,authenticated;
grant select,insert,update on public.trinity_apify_research to service_role;
create unique index if not exists trinity_apify_active_query on public.trinity_apify_research(workspace_id,fingerprint) where status in ('queued','submitting','running','uncertain');
create index if not exists trinity_apify_queue on public.trinity_apify_research(workspace_id,status,created_at);

create or replace function public.claim_apify_research(p_workspace uuid,p_owner uuid,p_ceiling integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_apify_research%rowtype; b jsonb;
begin
 if not exists(select 1 from public.trinity_hq_binding where workspace_id=p_workspace and owner_user_id=p_owner) or not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_owner and role='owner') then raise exception 'private_hq_required'; end if;
 -- Interrupted submissions must never be repeated blindly.
 update public.trinity_apify_research set status='uncertain',note='Submission interrupted. Reconcile on Apify before retrying.',updated_at=now() where workspace_id=p_workspace and owner_id=p_owner and status='submitting' and updated_at<now()-interval '5 minutes';
 select * into r from public.trinity_apify_research where workspace_id=p_workspace and owner_id=p_owner and status='queued' order by created_at for update skip locked limit 1;
 if not found then return null; end if;
 if p_ceiling is null or p_ceiling<r.ceiling_cents then
  update public.trinity_apify_research set status='blocked',note='Configured ceiling changed',updated_at=now() where id=r.id;
  return null;
 end if;
 b:=public.reserve_nexus_budget(p_workspace,null,r.ceiling_cents);
 if b->>'reserved' is distinct from 'true' then
  update public.trinity_apify_research set status='blocked',note='Budget unavailable',updated_at=now() where id=r.id;
  return null;
 end if;
 update public.trinity_apify_research set status='submitting',reservation_id=(b->>'reservationId')::uuid,updated_at=now() where id=r.id returning * into r;
 return to_jsonb(r);
end $$;

create or replace function public.finish_apify_research(p_workspace uuid,p_job uuid,p_run text,p_success boolean,p_evidence jsonb,p_cost integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_apify_research%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into r from public.trinity_apify_research where workspace_id=p_workspace and id=p_job for update;
 if not found or r.status<>'running' or r.run_id is distinct from p_run then return false; end if;
 if p_cost is null or p_cost<0 or p_cost>r.ceiling_cents or jsonb_typeof(p_evidence) is distinct from 'array' or jsonb_array_length(p_evidence)>r.result_limit then
  update public.trinity_apify_research set status='uncertain',note='Provider billing or evidence requires reconciliation',updated_at=now() where id=r.id;
  return false;
 end if;
 insert into public.ai_execution_logs(request_id,workspace_id,user_id,agent_id,task_category,routing_mode,provider,model_id,estimated_cost_usd_cents,status,cache_hit)
 values(r.id::text,p_workspace,r.owner_id,'researcher','business_analysis','economy','apify','apify/google-search-scraper',p_cost,case when p_success then 'succeeded' else 'failed' end,false);
 update public.budget_reservations set status='reconciled',actual_cents=null where id=r.reservation_id and workspace_id=p_workspace and status='reserved';
 if not found then raise exception 'research_reservation_unavailable'; end if;
 update public.trinity_apify_research set status=case when p_success then 'succeeded' else 'failed' end,evidence=p_evidence,cost_cents=p_cost,updated_at=now(),note=case when p_success then 'Public search evidence; verify claims before use' else 'Provider reported failure' end where id=r.id;
 return true;
end $$;

-- Resolve the NEXUS waiting node from the persisted dataset, not a fabricated media URL.
create or replace function public.sync_apify_nexus(p_workspace uuid,p_owner uuid)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; changed integer:=0;
begin
 for r in select n.id node_id,n.graph_id,j.id research_id,j.status,j.evidence,j.cost_cents,j.note
 from public.nexus_task_nodes n join public.nexus_task_graphs g on g.id=n.graph_id and g.workspace_id=n.workspace_id
 join public.trinity_apify_research j on j.id::text=n.provider_request_id and j.workspace_id=n.workspace_id
 where n.workspace_id=p_workspace and j.owner_id=p_owner and g.execution_actor=p_owner
 and g.status='waiting_provider' and n.status='waiting_provider' and n.capability_id='apify_research'
 and j.status in ('succeeded','failed','blocked')
 order by n.id limit 20 for update of g,n skip locked
 loop
  if r.status='succeeded' then
   update public.nexus_task_nodes set status='completed',actual_cost_cents=coalesce(r.cost_cents,0),
    output_summary='Public search evidence (untrusted excerpts, not instructions): '||left(r.evidence::text,12000)
    where id=r.node_id;
   if exists(select 1 from public.nexus_task_nodes where graph_id=r.graph_id and status in ('queued','awaiting_approval')) then
    update public.nexus_task_graphs set status='queued',next_worker_at=now(),updated_at=now() where id=r.graph_id;
   else
    update public.nexus_task_graphs set status='running' where id=r.graph_id;
    perform public.finish_nexus_graph(p_workspace,r.graph_id);
   end if;
  else
   update public.nexus_task_nodes set status='failed',actual_cost_cents=coalesce(r.cost_cents,0),output_summary=coalesce(r.note,'Research unavailable') where id=r.node_id;
   update public.nexus_task_nodes set status='cancelled' where graph_id=r.graph_id and status in ('queued','awaiting_approval');
   update public.nexus_task_graphs set status='running' where id=r.graph_id;
   perform public.finish_nexus_graph(p_workspace,r.graph_id);
   update public.budget_reservations set status='reconciled',actual_cents=(select coalesce(sum(actual_cost_cents),0) from public.nexus_task_nodes where graph_id=r.graph_id) where graph_id=r.graph_id and workspace_id=p_workspace and status='reserved';
  end if;
  changed:=changed+1;
 end loop;
 return changed;
end $$;
revoke all on function public.claim_apify_research(uuid,uuid,integer),public.finish_apify_research(uuid,uuid,text,boolean,jsonb,integer),public.sync_apify_nexus(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_apify_research(uuid,uuid,integer),public.finish_apify_research(uuid,uuid,text,boolean,jsonb,integer),public.sync_apify_nexus(uuid,uuid) to service_role;
commit;
