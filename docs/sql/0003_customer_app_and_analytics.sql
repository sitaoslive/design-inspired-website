-- Customer Project Plans & SaaS Funnel Analytics
-- Apply via Lovable / Supabase SQL Editor after 0001_core.sql and 0002_guardrails.sql.

create table if not exists public.customer_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  brand_name text not null,
  best_fit_studio text not null,
  goals text not null default '',
  plan_json jsonb not null default '{}'::jsonb,
  studio_progress jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_projects_user_idx on public.customer_projects (user_id, created_at desc);
alter table public.customer_projects enable row level security;

drop policy if exists "Own projects read" on public.customer_projects;
create policy "Own projects read" on public.customer_projects
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Own projects insert" on public.customer_projects;
create policy "Own projects insert" on public.customer_projects
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "Own projects update" on public.customer_projects;
create policy "Own projects update" on public.customer_projects
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Own projects delete" on public.customer_projects;
create policy "Own projects delete" on public.customer_projects
  for delete to authenticated using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.customer_projects to authenticated;

-- Funnel events for Admin Dashboard (planner visits, plans generated, signups, plan switches)
create table if not exists public.funnel_events (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in ('planner_visit','plan_generated','signup','plan_switch')),
  user_id uuid references auth.users(id) on delete set null,
  plan_slug text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists funnel_events_type_idx on public.funnel_events (event_type, created_at desc);
alter table public.funnel_events enable row level security;
-- Service role writes & reads funnel_events server-side.
