-- NEXUS Central Intelligence, Capability Registry, MUSE Assistant, Continuity & Atomic Budgets
-- Apply via Lovable / Supabase SQL Editor after 0005_neokens_intelligence.sql.

create table if not exists public.nexus_capabilities (
  tool_id text primary key,
  provider text not null,
  description text not null,
  supported_operations text[] not null default '{}',
  requires_approval boolean not null default false,
  cache_eligible boolean not null default true,
  data_sensitivity text not null default 'internal' check (data_sensitivity in ('public','internal','confidential','restricted')),
  max_retries int not null default 2 check (max_retries between 0 and 5),
  available boolean not null default true,
  last_verified_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.nexus_capabilities enable row level security;
drop policy if exists nexus_cap_read on public.nexus_capabilities;
create policy nexus_cap_read on public.nexus_capabilities for select to authenticated using (true);

create table if not exists public.nexus_task_graphs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  objective text not null,
  mode text not null check (mode in ('ASK','PLAN','EXECUTE')),
  status text not null default 'queued' check (status in (
    'queued','planning','awaiting_approval','running','waiting_provider','validating','completed','failed','cancelled'
  )),
  estimated_cost_cents int not null default 0 check (estimated_cost_cents >= 0),
  actual_cost_cents int not null default 0 check (actual_cost_cents >= 0),
  requires_approval boolean not null default false,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  plan_summary jsonb not null default '{}'::jsonb,
  result_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nexus_graphs_ws_idx on public.nexus_task_graphs (workspace_id, created_at desc);
alter table public.nexus_task_graphs enable row level security;
drop policy if exists nexus_graphs_member_all on public.nexus_task_graphs;
create policy nexus_graphs_member_all on public.nexus_task_graphs
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.nexus_task_nodes (
  id uuid primary key default gen_random_uuid(),
  graph_id uuid not null references public.nexus_task_graphs(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  step_order int not null default 1,
  capability_id text not null,
  assigned_agent text not null,
  tier int not null default 2 check (tier between 0 and 4),
  status text not null default 'queued' check (status in (
    'queued','awaiting_approval','running','completed','failed','cancelled'
  )),
  input_summary text not null default '',
  output_summary text,
  estimated_cost_cents int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.nexus_task_nodes enable row level security;
drop policy if exists nexus_nodes_member_all on public.nexus_task_nodes;
create policy nexus_nodes_member_all on public.nexus_task_nodes
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.muse_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.muse_conversations enable row level security;
drop policy if exists muse_conv_member_all on public.muse_conversations;
create policy muse_conv_member_all on public.muse_conversations
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.muse_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.muse_conversations(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  role text not null check (role in ('owner','muse')),
  mode text not null check (mode in ('ASK','PLAN','EXECUTE')),
  content text not null,
  graph_id uuid references public.nexus_task_graphs(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists muse_msgs_conv_idx on public.muse_messages (conversation_id, created_at asc);
alter table public.muse_messages enable row level security;
drop policy if exists muse_msg_member_all on public.muse_messages;
create policy muse_msg_member_all on public.muse_messages
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.video_production_bibles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  aspect_ratio text not null default '16:9',
  visual_identity jsonb not null default '{}'::jsonb,
  scenes jsonb not null default '[]'::jsonb,
  regeneration_budget int not null default 3 check (regeneration_budget between 0 and 10),
  regenerations_used int not null default 0 check (regenerations_used >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.video_production_bibles enable row level security;
drop policy if exists video_bible_owner_all on public.video_production_bibles;
create policy video_bible_owner_all on public.video_production_bibles
  for all to authenticated
  using (user_id = (select auth.uid()) or (workspace_id is not null and public.is_member(workspace_id)))
  with check (user_id = (select auth.uid()) or (workspace_id is not null and public.is_member(workspace_id)));

create table if not exists public.budget_reservations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  graph_id uuid references public.nexus_task_graphs(id) on delete set null,
  reserved_cents int not null check (reserved_cents >= 0),
  actual_cents int,
  status text not null default 'reserved' check (status in ('reserved','reconciled','released')),
  created_at timestamptz not null default now()
);
alter table public.budget_reservations enable row level security;
drop policy if exists budget_res_member_read on public.budget_reservations;
create policy budget_res_member_read on public.budget_reservations
  for select to authenticated using (public.is_member(workspace_id));
