begin;
-- A plan preference is not a purchased entitlement. Manual access is explicitly
-- granted by the designated platform owner; billing integration is a separate source.
create table if not exists public.customer_access_grants (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan_slug text not null references public.plans(slug),
 granted_by uuid not null references auth.users(id),
 reason text not null check(length(reason) between 1 and 500),
 expires_at timestamptz not null,
 updated_at timestamptz not null default now()
);
alter table public.customer_access_grants enable row level security;
revoke all on public.customer_access_grants from public,anon,authenticated;
grant select,insert,update,delete on public.customer_access_grants to service_role;

-- Keep execution outcomes server-authoritative.
alter table public.nexus_task_nodes add column if not exists actual_cost_cents integer check(actual_cost_cents>=0);
alter table public.nexus_task_nodes drop constraint if exists nexus_task_nodes_status_check;
alter table public.nexus_task_nodes add constraint nexus_task_nodes_status_check check(status in ('queued','awaiting_approval','running','completed','failed','cancelled','blocked','waiting_provider'));
revoke insert,update,delete on public.nexus_task_graphs,public.nexus_task_nodes,public.budget_reservations from public,anon,authenticated;
revoke insert,update,delete on public.offers,public.plans,public.credit_ledger,public.payments from public,anon,authenticated;
revoke all on function public.check_rate_limit_bucket(text,integer,integer) from public,anon,authenticated;
grant execute on function public.check_rate_limit_bucket(text,integer,integer) to service_role;

-- Portal actions are serialized per project and recheck the live token.
create or replace function public.approve_portal_asset(p_hash text,p_asset uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype;
begin
 select * into p from public.projects where portal_token_hash=p_hash and portal_token_expires_at>now() for update;
 if not found or p.status not in ('in_review','delivered') then return false; end if;
 update public.deliverables d set status='approved' where d.id=p_asset and d.project_id=p.id and d.workspace_id=p.workspace_id
 and d.status in ('in_review','approved')
 and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version);
 if not found then return false; end if;
 if p.status='in_review' and not exists(select 1 from public.deliverables d where d.project_id=p.id and d.workspace_id=p.workspace_id and d.status<>'approved'
 and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version)) then
 update public.projects set status='delivered' where id=p.id;
 end if;
 return true;
end $$;
revoke all on function public.approve_portal_asset(text,uuid) from public,anon,authenticated;
grant execute on function public.approve_portal_asset(text,uuid) to service_role;

create or replace function public.request_portal_revision(p_hash text,p_asset uuid,p_notes text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; r public.revision_requests%rowtype;
begin
 select * into p from public.projects where portal_token_hash=p_hash and portal_token_expires_at>now() for update;
 if not found or p.status not in ('in_review','revision','delivered') then raise exception 'project_unavailable'; end if;
 if p_asset is not null then
 update public.deliverables d set status='changes_requested' where d.id=p_asset and d.project_id=p.id and d.workspace_id=p.workspace_id
 and d.status in ('in_review','approved')
 and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version);
 if not found then raise exception 'deliverable_unavailable'; end if;
 end if;
 insert into public.revision_requests(workspace_id,project_id,deliverable_id,notes) values(p.workspace_id,p.id,p_asset,p_notes) returning * into r;
 return jsonb_build_object('round',r.round,'billable',r.billable);
end $$;
revoke all on function public.request_portal_revision(text,uuid,text) from public,anon,authenticated;
grant execute on function public.request_portal_revision(text,uuid,text) to service_role;
commit;
