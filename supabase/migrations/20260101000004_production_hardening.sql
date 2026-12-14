-- Milestone A–D Production Hardening, Brand DNA, Studios, Credits & Agent Tasks
-- Apply via Lovable / Supabase SQL Editor after 0001, 0002, and 0003.

-- 1. Distributed edge rate limiting
create table if not exists public.rate_limit_buckets (
  key text primary key,
  count int not null default 1,
  reset_at timestamptz not null
);
alter table public.rate_limit_buckets enable row level security;

create or replace function public.check_rate_limit_bucket(
  p_key text,
  p_limit int,
  p_window_sec int default 60
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_count int;
  v_reset timestamptz;
begin
  insert into public.rate_limit_buckets (key, count, reset_at)
  values (p_key, 1, v_now + make_interval(secs => p_window_sec))
  on conflict (key) do update
    set count = case
          when public.rate_limit_buckets.reset_at <= v_now then 1
          else public.rate_limit_buckets.count + 1
        end,
        reset_at = case
          when public.rate_limit_buckets.reset_at <= v_now then v_now + make_interval(secs => p_window_sec)
          else public.rate_limit_buckets.reset_at
        end
  returning count, reset_at into v_count, v_reset;

  return v_count <= p_limit;
end;
$$;

-- 2. Persistent model response cache (survives Cloudflare Worker isolate recycles)
create table if not exists public.model_response_cache (
  cache_key text primary key,
  model text not null,
  response_text text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists model_response_cache_exp_idx on public.model_response_cache (expires_at);
alter table public.model_response_cache enable row level security;

-- 3. Customer Brand DNA profile
create table if not exists public.brand_dna (
  user_id uuid primary key references auth.users(id) on delete cascade,
  brand_name text not null,
  audience text not null default '',
  tone text not null default '',
  colors text not null default '',
  visual_style text not null default '',
  references_notes text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.brand_dna enable row level security;
drop policy if exists "Own brand dna all" on public.brand_dna;
create policy "Own brand dna all" on public.brand_dna
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.brand_dna to authenticated;

-- 4. Customer Credit Ledger
create table if not exists public.credit_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  delta int not null,
  reason text not null,
  studio text,
  created_at timestamptz not null default now()
);
create index if not exists credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);
alter table public.credit_ledger enable row level security;
drop policy if exists "Own credits read" on public.credit_ledger;
create policy "Own credits read" on public.credit_ledger
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.credit_ledger to authenticated;

-- 5. Customer Studio Jobs & Assets
create table if not exists public.studio_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.customer_projects(id) on delete set null,
  studio text not null,
  prompt text not null,
  model text not null,
  provider text not null,
  estimated_credits int not null default 1 check (estimated_credits >= 0),
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed')),
  output_text text,
  output_url text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists studio_jobs_user_idx on public.studio_jobs (user_id, created_at desc);
alter table public.studio_jobs enable row level security;
drop policy if exists "Own studio jobs all" on public.studio_jobs;
create policy "Own studio jobs all" on public.studio_jobs
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.studio_jobs to authenticated;

create table if not exists public.studio_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.customer_projects(id) on delete set null,
  job_id uuid references public.studio_jobs(id) on delete set null,
  studio text not null,
  title text not null,
  asset_type text not null check (asset_type in ('text','image','video','audio','model_3d','sitemap')),
  content_text text,
  storage_path text,
  created_at timestamptz not null default now()
);
create index if not exists studio_assets_user_idx on public.studio_assets (user_id, created_at desc);
alter table public.studio_assets enable row level security;
drop policy if exists "Own studio assets all" on public.studio_assets;
create policy "Own studio assets all" on public.studio_assets
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.studio_assets to authenticated;

insert into storage.buckets (id, name, public) values ('customer-assets', 'customer-assets', false)
on conflict (id) do nothing;

-- 6. Agent Task Registry (Trinity CEO & Specialist Agents)
create table if not exists public.agent_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  goal_id uuid references public.studio_goals(id) on delete set null,
  agent text not null check (agent in ('trinity_ceo','researcher','demo_director','closer','delivery_lead')),
  title text not null,
  status text not null default 'queued' check (status in ('queued','running','completed','failed')),
  result_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agent_tasks_ws_idx on public.agent_tasks (workspace_id, status, created_at desc);
alter table public.agent_tasks enable row level security;
drop policy if exists agent_tasks_member_all on public.agent_tasks;
create policy agent_tasks_member_all on public.agent_tasks
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

-- 7. Support / Contact Inquiries
create table if not exists public.support_inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  topic text not null,
  message text not null,
  created_at timestamptz not null default now()
);
alter table public.support_inquiries enable row level security;

-- 8. Missing Performance Indexes
create index if not exists model_usage_logs_ws_idx on public.model_usage_logs (workspace_id, created_at desc);
create index if not exists project_time_logs_ws_idx on public.project_time_logs (workspace_id, project_id);
