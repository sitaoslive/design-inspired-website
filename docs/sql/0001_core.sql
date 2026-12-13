-- Trinity Studio Console + Intelligence Core Schema
-- Apply via Lovable / Supabase SQL Editor so src/integrations/supabase/types.ts stays in sync.

create extension if not exists pgcrypto;

-- Workspaces and membership
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  daily_send_cap int not null default 20 check (daily_send_cap between 1 and 200),
  daily_demo_quota int not null default 5 check (daily_demo_quota between 1 and 50),
  timezone text not null default 'America/Bogota',
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','editor')),
  primary key (workspace_id, user_id)
);

create or replace function public.is_member(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
  );
$$;

-- Offers: single source of truth for agency prices
create table if not exists public.offers (
  code text primary key,
  name text not null,
  segment text not null check (segment in ('ecommerce','local_premium','launch_startup','any')),
  price_usd_cents int not null check (price_usd_cents > 0),
  billing text not null check (billing in ('one_time','monthly')),
  delivery_business_days int check (delivery_business_days > 0),
  revision_rounds int not null default 1 check (revision_rounds >= 0),
  stripe_price_id text unique,
  active boolean not null default true
);

insert into public.offers
  (code, name, segment, price_usd_cents, billing, delivery_business_days, revision_rounds) values
  ('wow_reel_founding','WOW Reel (founding)','ecommerce',49700,'one_time',5,1),
  ('wow_reel','WOW Reel','ecommerce',79000,'one_time',5,1),
  ('campaign_pack','Campaign Pack','ecommerce',149000,'one_time',10,1),
  ('launch_campaign','Launch Campaign','ecommerce',350000,'one_time',15,1),
  ('creative_engine','Creative Engine','ecommerce',149000,'monthly',null,1),
  ('brand_transformation','AI Brand Transformation','launch_startup',240000,'one_time',10,2),
  ('brand_transformation_founding','AI Brand Transformation (founding)','launch_startup',180000,'one_time',10,2),
  ('site_one_page','Cinematic Website, one page','local_premium',290000,'one_time',10,3),
  ('site_five_page','Cinematic Website, five pages','local_premium',540000,'one_time',15,3),
  ('launch_kit','Launch Kit (brand + one-page site)','launch_startup',490000,'one_time',15,3),
  ('site_care','Site Care + Growth','local_premium',29000,'monthly',null,0),
  ('brand_content_studio','Brand Content Studio','any',120000,'monthly',null,1)
on conflict (code) do nothing;

-- Prospects: only public business information
create table if not exists public.prospects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_name text not null,
  website text,
  domain text not null check (domain = lower(domain)),
  segment text not null check (segment in ('ecommerce','local_premium','launch_startup','agency','saas')),
  source text not null check (source in ('google_places','meta_ad_library','kickstarter','indiegogo','product_hunt','manual')),
  source_url text not null,
  country text,
  city text,
  rating numeric(2,1) check (rating between 0 and 5),
  review_count int check (review_count >= 0),
  active_ads_count int check (active_ads_count >= 0),
  launch_date date,
  visible_opportunity text,
  proposed_offer text references public.offers(code),
  estimated_value_usd_cents int check (estimated_value_usd_cents >= 0),
  decision_maker_name text,
  decision_maker_source_url text,
  status text not null default 'new' check (status in (
    'new','qualified','disqualified','demo_queued','demo_ready','contacted',
    'replied','proposal_sent','won','lost','do_not_contact')),
  lost_reason text check (lost_reason in ('no_reply','not_interested','timing','budget','competitor','other')),
  next_action text,
  next_action_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, domain),
  check (decision_maker_name is null or decision_maker_source_url is not null)
);
create index if not exists prospects_queue_idx on public.prospects (workspace_id, status, next_action_at);

-- Contact channels
create table if not exists public.contact_channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  kind text not null check (kind in ('email','contact_form','linkedin_company','instagram_business')),
  value text not null,
  source_url text not null,
  created_at timestamptz not null default now(),
  unique (prospect_id, kind, value),
  check (kind <> 'email' or value = lower(value))
);

-- Qualification scores
create table if not exists public.qualification_scores (
  prospect_id uuid primary key references public.prospects(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  pagespeed_mobile int check (pagespeed_mobile between 0 and 100),
  design_score int not null check (design_score between 1 and 5),
  opportunity_score int not null check (opportunity_score between 1 and 5),
  fit_score int not null check (fit_score between 1 and 5),
  total int generated always as (design_score + opportunity_score + fit_score) stored,
  rationale text not null,
  model text not null,
  scored_at timestamptz not null default now()
);

-- Demos
create table if not exists public.demos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  kind text not null check (kind in ('spec_ad','homepage_hero','brand_direction')),
  status text not null default 'queued' check (status in ('queued','generating','ready','approved','rejected','failed')),
  storage_path text,
  label text not null default 'Spec concept made from your public materials',
  generation_input jsonb not null default '{}'::jsonb,
  quality_score numeric(3,2) check (quality_score between 0 and 1),
  cost_usd_cents int not null default 0 check (cost_usd_cents >= 0),
  attempts int not null default 0 check (attempts between 0 and 5),
  error text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('ready','approved') or storage_path is not null)
);

-- Suppression list
create table if not exists public.suppression_list (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  value text not null check (value = lower(value)),
  reason text not null check (reason in ('opt_out','bounce','complaint','manual')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, value)
);

-- Outbound messages
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  channel_id uuid not null references public.contact_channels(id),
  demo_id uuid references public.demos(id),
  sequence_id uuid not null,
  sequence_step int not null check (sequence_step between 0 and 2),
  subject text,
  body text not null,
  footer_included boolean not null default false,
  status text not null default 'draft' check (status in ('draft','approved','sending','sent','failed','cancelled')),
  scheduled_for timestamptz,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  sent_at timestamptz,
  ghl_message_id text unique,
  idempotency_key uuid not null default gen_random_uuid() unique,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sequence_id, sequence_step),
  check (status in ('draft','cancelled','failed')
         or (footer_included and approved_at is not null and approved_by is not null))
);
create index if not exists messages_due_idx on public.messages (workspace_id, status, scheduled_for);

-- Deals, clients, subscriptions, payments
create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid not null references public.prospects(id),
  offer_code text not null references public.offers(code),
  amount_usd_cents int not null check (amount_usd_cents > 0),
  credit_usd_cents int not null default 0 check (credit_usd_cents >= 0),
  stage text not null default 'proposal_sent' check (stage in ('proposal_sent','checkout_sent','won','lost')),
  stripe_checkout_session_id text unique,
  checkout_url text,
  lost_reason text,
  won_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (credit_usd_cents < amount_usd_cents),
  check (stage <> 'won' or won_at is not null)
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid references public.prospects(id),
  name text not null,
  email text not null check (email = lower(email)),
  stripe_customer_id text unique,
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null references public.clients(id),
  offer_code text not null references public.offers(code),
  stripe_subscription_id text not null unique,
  status text not null check (status in ('trialing','active','past_due','canceled','incomplete')),
  current_period_end timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null references public.clients(id),
  deal_id uuid references public.deals(id),
  subscription_id uuid references public.subscriptions(id),
  offer_code text not null references public.offers(code),
  stripe_payment_intent_id text unique,
  stripe_invoice_id text unique,
  amount_usd_cents int not null check (amount_usd_cents >= 0),
  refunded_usd_cents int not null default 0 check (refunded_usd_cents >= 0),
  paid_at timestamptz not null,
  check (stripe_payment_intent_id is not null or stripe_invoice_id is not null),
  check (refunded_usd_cents <= amount_usd_cents)
);

-- Projects, deliverables, revisions, time logs
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null references public.clients(id),
  deal_id uuid references public.deals(id),
  subscription_id uuid references public.subscriptions(id),
  offer_code text not null references public.offers(code),
  status text not null default 'onboarding' check (status in ('onboarding','in_production','in_review','revision','delivered','closed')),
  due_on date,
  revision_rounds_included int not null check (revision_rounds_included >= 0),
  revision_rounds_used int not null default 0 check (revision_rounds_used >= 0),
  portal_token_hash text unique,
  portal_token_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deal_id is not null or subscription_id is not null)
);

create table if not exists public.deliverables (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  storage_path text not null,
  version int not null default 1 check (version >= 1),
  status text not null default 'in_review' check (status in ('in_review','approved','changes_requested')),
  created_at timestamptz not null default now(),
  unique (project_id, title, version)
);

create table if not exists public.revision_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  deliverable_id uuid references public.deliverables(id),
  notes text not null check (length(notes) between 1 and 5000),
  round int not null default 0,
  billable boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.project_time_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds int generated always as (
    case when ended_at is not null then greatest(0, extract(epoch from (ended_at - started_at))::int) else 0 end
  ) stored
);

-- Jobs, events, webhook receipts
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('research.run','prospect.score','demo.generate','message.draft','onboarding.start','engine.monthly','payments.reconcile')),
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed')),
  idempotency_key text not null unique,
  input jsonb not null,
  output jsonb,
  attempts int not null default 0 check (attempts between 0 and 5),
  last_error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists jobs_stuck_idx on public.jobs (status, started_at);

create table if not exists public.events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor text not null,
  entity text not null,
  entity_id uuid,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_type_idx on public.events (workspace_id, type, created_at);

create table if not exists public.webhook_receipts (
  provider text not null check (provider in ('stripe','ghl','n8n')),
  event_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

-- Trinity CEO, Company Brain, Goal Engine & Model Cost Optimization
create table if not exists public.company_brain_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  category text not null check (category in ('brand_dna','playbook','offer_insight','objection','win_loss','agent_note')),
  title text not null,
  content text not null,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.studio_goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  metric text not null,
  target_value numeric not null check (target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  status text not null default 'active' check (status in ('active','achieved','paused','archived')),
  owner_agent text not null check (owner_agent in ('trinity_ceo','researcher','demo_director','closer','delivery_lead')),
  deadline timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.model_usage_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  task_kind text not null,
  provider text not null,
  model text not null,
  cache_hit boolean not null default false,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  estimated_cost_usd_cents int not null default 0,
  latency_ms int not null default 0,
  created_at timestamptz not null default now()
);
