-- Neokens V2 Master Integration: Registry, Routing, Caching, Cost, Agents & Budgets
-- Apply via Lovable / Supabase SQL Editor after 0004_production_hardening.sql.

create table if not exists public.neokens_gateway_config (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  status text not null default 'configuration_required' check (status in ('connected','disconnected','error','configuration_required')),
  base_url text not null default 'https://api.v2.neokens.com/v1',
  anthropic_url text not null default 'https://api.v2.neokens.com/v1/messages',
  masked_key text,
  default_routing_mode text not null default 'balanced' check (default_routing_mode in ('economy','balanced','premium','manual')),
  manual_model_id text,
  daily_limit_cents int not null default 5000 check (daily_limit_cents >= 0),
  weekly_limit_cents int not null default 25000 check (weekly_limit_cents >= 0),
  monthly_limit_cents int not null default 100000 check (monthly_limit_cents >= 0),
  last_connected_at timestamptz,
  last_request_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
alter table public.neokens_gateway_config enable row level security;
drop policy if exists neokens_cfg_member_all on public.neokens_gateway_config;
create policy neokens_cfg_member_all on public.neokens_gateway_config
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.ai_model_registry (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  model_id text not null,
  display_name text not null,
  model_family text not null default 'general',
  category text not null default 'chat',
  capabilities jsonb not null default '{}'::jsonb,
  input_price_per_1m_cents int,
  output_price_per_1m_cents int,
  cached_input_price_per_1m_cents int,
  context_window int,
  max_output int,
  supports_tools boolean not null default false,
  supports_streaming boolean not null default true,
  supports_image boolean not null default false,
  supports_audio boolean not null default false,
  supports_structured_output boolean not null default false,
  available boolean not null default true,
  enabled boolean not null default true,
  designation text not null default 'none' check (designation in ('preferred','backup','economy','premium','restricted','none')),
  last_pricing_verified_at timestamptz,
  pricing_source text not null default 'unverified',
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider, model_id)
);
alter table public.ai_model_registry enable row level security;
drop policy if exists ai_model_reg_member_all on public.ai_model_registry;
create policy ai_model_reg_member_all on public.ai_model_registry
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.ai_prompt_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null,
  version int not null default 1,
  task_category text not null,
  system_instructions text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, slug, version)
);
alter table public.ai_prompt_templates enable row level security;
drop policy if exists ai_prompt_tpl_member_all on public.ai_prompt_templates;
create policy ai_prompt_tpl_member_all on public.ai_prompt_templates
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.ai_agent_assignments (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  agent_id text not null,
  display_name text not null,
  routing_mode text not null default 'balanced' check (routing_mode in ('economy','balanced','premium','manual')),
  preferred_model_id text,
  daily_budget_cents int not null default 1000 check (daily_budget_cents >= 0),
  allowed_tools text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (workspace_id, agent_id)
);
alter table public.ai_agent_assignments enable row level security;
drop policy if exists ai_agent_assign_member_all on public.ai_agent_assignments;
create policy ai_agent_assign_member_all on public.ai_agent_assignments
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create table if not exists public.ai_execution_logs (
  id uuid primary key default gen_random_uuid(),
  request_id text not null,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  project_id uuid,
  agent_id text,
  task_category text not null,
  routing_mode text not null,
  provider text not null,
  model_id text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cached_tokens int not null default 0,
  estimated_cost_usd_cents int,
  actual_cost_usd_cents int,
  latency_ms int not null default 0,
  status text not null check (status in ('succeeded','failed','fallback_succeeded','rate_limited','budget_blocked')),
  cache_hit boolean not null default false,
  quality_score numeric(3,2),
  error_code text,
  created_at timestamptz not null default now()
);
create index if not exists ai_exec_logs_ws_idx on public.ai_execution_logs (workspace_id, created_at desc);
alter table public.ai_execution_logs enable row level security;
drop policy if exists ai_exec_logs_member_read on public.ai_execution_logs;
create policy ai_exec_logs_member_read on public.ai_execution_logs
  for select to authenticated using (workspace_id is not null and public.is_member(workspace_id));

create table if not exists public.ai_cache_metadata (
  workspace_id uuid not null,
  fingerprint text not null,
  namespace text not null default 'default',
  model_id text not null,
  provider text not null,
  input_version int not null default 1,
  hit_count int not null default 0,
  estimated_savings_cents int not null default 0,
  expires_at timestamptz not null,
  last_accessed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (workspace_id, fingerprint)
);
alter table public.ai_cache_metadata enable row level security;
drop policy if exists ai_cache_meta_member_all on public.ai_cache_metadata;
create policy ai_cache_meta_member_all on public.ai_cache_metadata
  for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
