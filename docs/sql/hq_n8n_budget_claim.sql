begin;
-- No policy is seeded: a business owner/operator must review the actual n8n workflow
-- and its maximum fully loaded cost before granting dispatch authority.
create table public.trinity_n8n_budget_policies (
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 kind text not null check(kind in ('research.run','prospect.score','demo.generate','message.draft','payments.reconcile')),
 enabled boolean not null default false,
 max_cost_cents integer not null check(max_cost_cents between 1 and 1000000),
 reviewed_at timestamptz not null default now(),
 primary key(workspace_id,kind)
);
create table public.trinity_n8n_budget_holds (
 job_id uuid primary key references public.jobs(id) on delete restrict,
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 attempt integer not null check(attempt between 1 and 5),
 reservation_id uuid not null unique references public.budget_reservations(id) on delete restrict,
 reserved_cents integer not null check(reserved_cents>0),
 created_at timestamptz not null default now()
);
alter table public.trinity_n8n_budget_policies enable row level security;
alter table public.trinity_n8n_budget_holds enable row level security;
revoke all on public.trinity_n8n_budget_policies,public.trinity_n8n_budget_holds from public,anon,authenticated;
grant select on public.trinity_n8n_budget_policies to service_role;
grant select,insert on public.trinity_n8n_budget_holds to service_role;

create or replace function public.claim_trinity_n8n_dispatch(p_workspace uuid,p_job uuid,p_attempt integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 j public.jobs%rowtype;
 p public.trinity_n8n_budget_policies%rowtype;
 budget jsonb;
 rid uuid;
begin
 if p_workspace is null or p_job is null or p_attempt is null or p_attempt not between 1 and 5
 then return jsonb_build_object('claimed',false,'reason','invalid_dispatch'); end if;
 -- Share the existing NEXUS/inference reservation lock and ledger.
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into j from public.jobs where id=p_job and workspace_id=p_workspace for update;
 if not found or j.status<>'queued' or j.attempts<>p_attempt-1
 then return jsonb_build_object('claimed',false,'reason','job_not_claimable'); end if;
 if j.input->>'source'='internal_acquisition' or j.kind in ('onboarding.start','engine.monthly')
 then return jsonb_build_object('claimed',false,'reason','internal_job'); end if;
 select * into p from public.trinity_n8n_budget_policies where workspace_id=p_workspace and kind=j.kind and enabled;
 if not found then return jsonb_build_object('claimed',false,'reason','n8n_cost_policy_missing'); end if;
 budget:=public.reserve_nexus_budget(p_workspace,null,p.max_cost_cents);
 if budget->>'reserved' is distinct from 'true'
 then return jsonb_build_object('claimed',false,'reason',coalesce(budget->>'reason','budget_blocked')); end if;
 rid:=(budget->>'reservationId')::uuid;
 if rid is null then raise exception 'n8n_reservation_missing'; end if;
 insert into public.trinity_n8n_budget_holds(job_id,workspace_id,attempt,reservation_id,reserved_cents)
 values(p_job,p_workspace,p_attempt,rid,p.max_cost_cents);
 update public.jobs set status='running',attempts=p_attempt,started_at=now(),
 output=jsonb_build_object('n8nDispatchAttempt',p_attempt,'reservedCents',p.max_cost_cents)
 where id=p_job and workspace_id=p_workspace;
 return jsonb_build_object('claimed',true,'reservedCents',p.max_cost_cents);
end $$;
revoke all on function public.claim_trinity_n8n_dispatch(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_trinity_n8n_dispatch(uuid,uuid,integer) to service_role;
-- Provider callbacks are evidence only and do not release these holds. Reconciliation
-- against independently verified invoices/usage must be implemented before activation.
commit;
