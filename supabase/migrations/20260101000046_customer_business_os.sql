begin;

-- Customer-facing Business OS. Every row is user-scoped; server functions authenticate
-- the session and apply user_id filters before using the service-role client.
create table if not exists public.customer_business_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  business_name text not null check (length(trim(business_name)) between 1 and 160),
  website_url text not null default '' check (website_url = '' or website_url ~ '^https?://'),
  industry text not null check (length(trim(industry)) between 1 and 120),
  description text not null default '',
  target_customer text not null default '',
  primary_goal text not null default '',
  company_size text not null default '',
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'America/Bogota',
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_business_profiles_updated_idx
  on public.customer_business_profiles(updated_at desc);

create table if not exists public.customer_business_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 180),
  description text not null default '',
  metric text not null default '',
  target_value numeric check (target_value is null or target_value >= 0),
  current_value numeric check (current_value is null or current_value >= 0),
  due_date date,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'active' check (status in ('active','paused','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists customer_business_goals_user_idx
  on public.customer_business_goals(user_id,status,created_at desc);

create table if not exists public.customer_business_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid,
  title text not null check (length(trim(title)) between 1 and 180),
  description text not null default '',
  department text not null check (department in (
    'strategy','sales','marketing','customer_success','finance','operations','research'
  )),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in (
    'open','in_progress','awaiting_approval','blocked','completed','cancelled'
  )),
  action_type text not null default 'internal_task' check (action_type in (
    'internal_task','external_message','crm_update','publish_content',
    'financial_transaction','research','creative_generation','integration_setup'
  )),
  capability_id text check (capability_id is null or capability_id in (
    'deterministic_engine','neokens_inference','ltx_video','fal_image',
    'apify_research','framer_web','ghl_crm','gmail_inbox','stripe_billing','n8n_workflows'
  )),
  connector_key text check (connector_key is null or connector_key in (
    'google_workspace','shopify','stripe','hubspot','gohighlevel','slack',
    'quickbooks','xero','clickup','meta','mailchimp','apify','fal_ai','ltx_studio','framer'
  )),
  assigned_agent text not null default 'operations_agent',
  requires_approval boolean not null default false,
  approval_status text not null default 'not_required' check (approval_status in (
    'not_required','needs_connection','pending','approved','rejected','executed','failed'
  )),
  blocked_reason text,
  due_at timestamptz,
  idempotency_key text not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,idempotency_key),
  unique (id,user_id),
  foreign key (goal_id,user_id)
    references public.customer_business_goals(id,user_id) on delete restrict
);
create index if not exists customer_business_tasks_queue_idx
  on public.customer_business_tasks(user_id,status,priority,created_at desc);
create index if not exists customer_business_tasks_due_idx
  on public.customer_business_tasks(user_id,due_at) where due_at is not null;

create table if not exists public.customer_business_approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 180),
  summary text not null default '',
  action_type text not null check (action_type in (
    'external_message','crm_update','publish_content','financial_transaction',
    'research','creative_generation'
  )),
  connector_key text check (connector_key is null or connector_key in (
    'google_workspace','shopify','stripe','hubspot','gohighlevel','slack',
    'quickbooks','xero','clickup','meta','mailchimp','apify','fal_ai','ltx_studio','framer'
  )),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object'),
  status text not null default 'pending' check (status in (
    'needs_connection','pending','approved','rejected','executed','failed'
  )),
  execution_status text not null default 'not_started',
  decision_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (task_id,user_id)
    references public.customer_business_tasks(id,user_id) on delete cascade
);
create index if not exists customer_business_approvals_queue_idx
  on public.customer_business_approvals(user_id,status,created_at desc);

create table if not exists public.customer_business_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_key text not null check (provider_key in (
    'google_workspace','shopify','stripe','hubspot','gohighlevel','slack',
    'quickbooks','xero','clickup','meta','mailchimp','apify','fal_ai','ltx_studio','framer'
  )),
  status text not null default 'requested' check (status in (
    'requested','connected','degraded','failed','revoked'
  )),
  external_account_name text,
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
  requested_at timestamptz,
  connected_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,provider_key)
);
create index if not exists customer_business_connections_user_idx
  on public.customer_business_connections(user_id,status);

create table if not exists public.customer_business_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Business conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id)
);
create index if not exists customer_business_conversations_recent_idx
  on public.customer_business_conversations(user_id,updated_at desc);

create table if not exists public.customer_business_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null check (length(content) between 1 and 8000),
  created_at timestamptz not null default now(),
  foreign key (conversation_id,user_id)
    references public.customer_business_conversations(id,user_id) on delete cascade
);
create index if not exists customer_business_messages_conversation_idx
  on public.customer_business_messages(conversation_id,created_at);

create table if not exists public.customer_business_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (length(trim(event_type)) between 1 and 80),
  title text not null check (length(trim(title)) between 1 and 180),
  summary text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
  created_at timestamptz not null default now()
);
create index if not exists customer_business_activity_recent_idx
  on public.customer_business_activity(user_id,created_at desc);

-- Confirmed facts, observed signals and AI hypotheses remain distinguishable.
create table if not exists public.customer_business_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fact_key text not null check (fact_key ~ '^[a-z][a-z0-9_]{1,79}$'),
  category text not null check (category in (
    'business','audience','product','commercial','operations','marketing','preference'
  )),
  fact_value text not null check (length(trim(fact_value)) between 1 and 4000),
  provenance text not null check (provenance in ('customer_confirmed','system_observed','ai_inferred')),
  confidence numeric(4,3) check (confidence between 0 and 1),
  source text not null default 'customer_input',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,fact_key)
);
create index if not exists customer_business_memory_context_idx
  on public.customer_business_memory(user_id,is_active,provenance,category);

create table if not exists public.customer_business_ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  request_id text not null unique,
  provider text not null,
  model_id text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  estimated_cost_cents integer check (estimated_cost_cents is null or estimated_cost_cents >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  status text not null check (status in ('succeeded','failed','budget_blocked')),
  created_at timestamptz not null default now(),
  foreign key (conversation_id,user_id)
    references public.customer_business_conversations(id,user_id) on delete cascade
);
create index if not exists customer_business_ai_usage_user_idx
  on public.customer_business_ai_usage(user_id,created_at desc);

-- Service-role access only. Customer server functions verify the bearer token and
-- constrain every read/write by the authenticated user ID.
alter table public.customer_business_profiles enable row level security;
alter table public.customer_business_goals enable row level security;
alter table public.customer_business_tasks enable row level security;
alter table public.customer_business_approvals enable row level security;
alter table public.customer_business_connections enable row level security;
alter table public.customer_business_conversations enable row level security;
alter table public.customer_business_messages enable row level security;
alter table public.customer_business_activity enable row level security;
alter table public.customer_business_memory enable row level security;
alter table public.customer_business_ai_usage enable row level security;

revoke all on public.customer_business_profiles, public.customer_business_goals,
  public.customer_business_tasks, public.customer_business_approvals,
  public.customer_business_connections, public.customer_business_conversations,
  public.customer_business_messages, public.customer_business_activity,
  public.customer_business_memory, public.customer_business_ai_usage
  from public, anon, authenticated;
grant select, insert, update, delete on public.customer_business_profiles,
  public.customer_business_goals, public.customer_business_tasks,
  public.customer_business_approvals, public.customer_business_connections,
  public.customer_business_conversations, public.customer_business_messages,
  public.customer_business_activity, public.customer_business_memory,
  public.customer_business_ai_usage to service_role;

commit;
