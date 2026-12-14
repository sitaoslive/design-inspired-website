-- Durable NEXUS execution + proactive MUSE decision queue.
-- Safe additive migration; apply with Supabase migrations before deploying the worker.

alter table public.nexus_task_graphs
  add column if not exists idempotency_key text,
  add column if not exists heartbeat_at timestamptz,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists recovery_count integer not null default 0,
  add column if not exists last_error text,
  add column if not exists completed_at timestamptz;

alter table public.nexus_task_nodes
  add column if not exists idempotency_key text,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 3,
  add column if not exists next_retry_at timestamptz,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists heartbeat_at timestamptz,
  add column if not exists last_error text,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists actual_cost_cents integer not null default 0,
  add column if not exists provider_request_id text,
  add column if not exists provider_model_id text;

create unique index if not exists nexus_graph_idempotency_uidx
  on public.nexus_task_graphs(workspace_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists nexus_node_idempotency_uidx
  on public.nexus_task_nodes(workspace_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists nexus_nodes_recovery_idx
  on public.nexus_task_nodes(status, next_retry_at, lease_expires_at);
create index if not exists nexus_graphs_recovery_idx
  on public.nexus_task_graphs(status, lease_expires_at);

create or replace function public.set_nexus_node_lease()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'running' and old.status is distinct from 'running' then
    new.attempt_count := coalesce(old.attempt_count, 0) + 1;
    new.started_at := coalesce(old.started_at, now());
    new.heartbeat_at := now();
    new.lease_expires_at := now() + interval '5 minutes';
    new.next_retry_at := null;
    new.last_error := null;
  elsif new.status in ('completed','failed','cancelled','waiting_provider') then
    new.lease_expires_at := null;
    new.heartbeat_at := now();
    if new.status in ('completed','failed','cancelled') then
      new.completed_at := now();
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists nexus_node_lease_trigger on public.nexus_task_nodes;
create trigger nexus_node_lease_trigger
before update of status on public.nexus_task_nodes
for each row execute function public.set_nexus_node_lease();

-- Recovery never replays an externally submitted provider job. Such nodes stay
-- waiting_provider until a provider callback/reconciliation verifies the result.
create or replace function public.recover_expired_nexus_work(
  p_workspace uuid,
  p_now timestamptz default now(),
  p_limit integer default 25
) returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_requeued integer := 0;
  v_failed integer := 0;
  v_graphs integer := 0;
begin
  if current_user <> 'service_role' and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' and coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role' is distinct from 'service_role' then
    raise exception 'workspace access denied';
  end if;

  p_now := now();
  with expired as (
    select n.id
    from public.nexus_task_nodes n
    where n.workspace_id = p_workspace
      and n.status = 'running'
      and n.lease_expires_at is not null
      and n.lease_expires_at < p_now
    order by n.lease_expires_at
    for update skip locked
    limit greatest(1, least(p_limit, 100))
  ), updated as (
    update public.nexus_task_nodes n
    set status = case
          when n.provider_request_id is not null or n.capability_id <> 'deterministic_engine' then 'waiting_provider'
          when n.capability_id = 'deterministic_engine' and n.attempt_count < n.max_attempts then 'queued'
          else 'failed' end,
        next_retry_at = case when n.provider_request_id is null and n.capability_id = 'deterministic_engine' and n.attempt_count < n.max_attempts
          then p_now + make_interval(secs => least(900, (power(2, least(n.attempt_count, 9))::integer * 5)))
          else null end,
        lease_expires_at = null,
        heartbeat_at = null,
        last_error = coalesce(n.last_error, 'Worker lease expired; reconcile outcome before any external replay.'),
        updated_at = p_now
    from expired e
    where n.id = e.id
    returning n.status
  )
  select count(*) filter (where status = 'queued'),
         count(*) filter (where status = 'failed')
    into v_requeued, v_failed from updated;

  update public.nexus_task_graphs g
  set status = case
        when exists (select 1 from public.nexus_task_nodes n where n.graph_id=g.id and n.status='failed') then 'failed'
        when exists (select 1 from public.nexus_task_nodes n where n.graph_id=g.id and n.status in ('waiting_provider','queued') and n.last_error is not null) then 'waiting_provider'
        else g.status end,
      lease_expires_at = null,
      heartbeat_at = p_now,
      recovery_count = recovery_count + 1,
      updated_at = p_now
  where g.workspace_id = p_workspace
    and g.status in ('running','validating')
    and not exists (select 1 from public.nexus_task_nodes n where n.graph_id=g.id and n.status='running')
    and exists (select 1 from public.nexus_task_nodes n where n.graph_id=g.id and n.last_error is not null and n.status in ('queued','failed','waiting_provider'));
  get diagnostics v_graphs = row_count;

  return jsonb_build_object('requeued', v_requeued, 'failed', v_failed, 'graphs_reconciled', v_graphs);
end;
$$;

create table if not exists public.muse_decisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  decision_key text not null,
  category text not null check (category in ('revenue','pipeline','delivery','retention','risk','operations')),
  title text not null,
  rationale text not null,
  recommended_action text not null,
  evidence jsonb not null default '{}'::jsonb,
  impact_cents bigint,
  confidence numeric(5,4) not null default 0.5 check (confidence between 0 and 1),
  risk_level text not null default 'medium' check (risk_level in ('low','medium','high')),
  status text not null default 'proposed' check (status in ('proposed','approved','rejected','executing','completed','expired')),
  requires_approval boolean not null default true,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id, decision_key)
);
create index if not exists muse_decisions_inbox_idx
  on public.muse_decisions(workspace_id, status, created_at desc);
alter table public.muse_decisions enable row level security;
drop policy if exists muse_decisions_member_read on public.muse_decisions;
create policy muse_decisions_member_read on public.muse_decisions
  for select to authenticated using (public.is_member(workspace_id));
drop policy if exists muse_decisions_owner_write on public.muse_decisions;
create policy muse_decisions_owner_write on public.muse_decisions
  for all to authenticated using (
    public.is_member(workspace_id) and owner_user_id = (select auth.uid())
  ) with check (
    public.is_member(workspace_id) and owner_user_id = (select auth.uid())
  );

revoke execute on function public.recover_expired_nexus_work(uuid,timestamptz,integer) from public, anon, authenticated;
grant execute on function public.recover_expired_nexus_work(uuid,timestamptz,integer) to service_role;
drop policy if exists muse_decisions_owner_write on public.muse_decisions;
revoke insert, update, delete on public.muse_decisions from anon, authenticated;
grant select, insert, update, delete on public.muse_decisions to service_role;
