begin;

-- Customer identity bridge: one agency client can be linked to one authenticated
-- Trinity account per workspace. Linking is explicit and email-verified.
alter table public.clients
  add constraint clients_id_workspace_unique unique (id, workspace_id);

create table if not exists public.customer_identity_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  linked_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (workspace_id, client_id),
  unique (workspace_id, user_id),
  foreign key (client_id, workspace_id)
    references public.clients(id, workspace_id) on delete cascade
);
alter table public.customer_identity_links enable row level security;
revoke all on public.customer_identity_links from public, anon, authenticated;
grant select, insert, update, delete on public.customer_identity_links to service_role;
create index if not exists customer_identity_user_idx
  on public.customer_identity_links(user_id, workspace_id);

create or replace function public.link_customer_identity(
  p_workspace uuid, p_actor uuid, p_client uuid, p_user uuid
) returns uuid
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare client_email text; account_email text; link_id uuid;
begin
  if not exists (
    select 1 from public.workspace_members
    where workspace_id=p_workspace and user_id=p_actor and role='owner'
  ) then raise exception 'owner_required'; end if;
  select lower(trim(email)) into client_email
    from public.clients where id=p_client and workspace_id=p_workspace;
  if client_email is null then raise exception 'client_unavailable'; end if;
  select lower(trim(email)) into account_email from auth.users where id=p_user;
  if account_email is null or account_email<>client_email then
    raise exception 'verified_email_mismatch';
  end if;
  insert into public.customer_identity_links(workspace_id,client_id,user_id,linked_by)
    values(p_workspace,p_client,p_user,p_actor)
    on conflict(workspace_id,client_id) do update
      set user_id=excluded.user_id, linked_by=excluded.linked_by
      where customer_identity_links.user_id=excluded.user_id
    returning id into link_id;
  if link_id is null then raise exception 'identity_link_conflict'; end if;
  return link_id;
end $$;
revoke all on function public.link_customer_identity(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.link_customer_identity(uuid,uuid,uuid,uuid) to service_role;

-- Individually contracted studio entitlements supplement (never silently replace)
-- the plan-level entitlement and credit ledger.
create table if not exists public.customer_service_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  service_key text not null check(service_key ~ '^[a-z][a-z0-9_]{1,79}$'),
  allowance_units integer not null check(allowance_units between 1 and 100000),
  period_unit text not null check(period_unit in ('monthly','lifetime')),
  source_key text not null default 'manual',
  reason text not null check(length(trim(reason)) between 1 and 500),
  status text not null default 'active' check(status in ('active','revoked')),
  expires_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, service_key, source_key)
);
create index if not exists customer_service_entitlements_user_idx
  on public.customer_service_entitlements(user_id, service_key, status, expires_at);
alter table public.customer_service_entitlements enable row level security;
revoke all on public.customer_service_entitlements from public, anon, authenticated;
grant select, insert, update, delete on public.customer_service_entitlements to service_role;

create table if not exists public.customer_service_usage (
  id uuid primary key default gen_random_uuid(),
  entitlement_id uuid not null references public.customer_service_entitlements(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  service_key text not null,
  idempotency_key text not null,
  units integer not null check(units between 1 and 1000),
  status text not null default 'reserved' check(status in ('reserved','consumed','released')),
  reservation_expires_at timestamptz not null default now()+interval '2 hours',
  project_id uuid references public.customer_projects(id) on delete set null,
  studio_job_id uuid references public.studio_jobs(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, idempotency_key)
);
create index if not exists customer_service_usage_period_idx
  on public.customer_service_usage(entitlement_id, created_at, status);
alter table public.customer_service_usage enable row level security;
revoke all on public.customer_service_usage from public, anon, authenticated;
grant select, insert, update, delete on public.customer_service_usage to service_role;

create or replace function public.reserve_customer_service_usage(
  p_user uuid, p_service text, p_units integer, p_idempotency text,
  p_project uuid default null, p_job uuid default null
) returns jsonb
language plpgsql security invoker set search_path=public, pg_temp as $$
declare e public.customer_service_entitlements%rowtype;
  existing public.customer_service_usage%rowtype;
  used_units bigint; has_grant boolean:=false; remaining_units bigint;
begin
  if p_user is null or p_service is null or p_service !~ '^[a-z][a-z0-9_]{1,79}$'
    or p_units is null or p_units not between 1 and 1000
    or p_idempotency is null or length(p_idempotency) not between 1 and 200
  then raise exception 'invalid_service_usage'; end if;
  perform pg_advisory_xact_lock(hashtextextended('service-usage:'||p_user::text||':'||p_service,0));
  select * into existing from public.customer_service_usage
    where user_id=p_user and idempotency_key=p_idempotency for update;
  if found then
    if existing.service_key<>p_service or existing.units<>p_units then
      raise exception 'service_usage_idempotency_conflict';
    end if;
    if existing.status='consumed' or
       (existing.status='reserved' and existing.reservation_expires_at>now()) then
      return jsonb_build_object('allowed',true,'tracked',true,'usageId',existing.id,
        'status',existing.status,'idempotent',true);
    end if;
    if existing.status='reserved' then
      update public.customer_service_usage set status='released',updated_at=now()
        where id=existing.id;
    end if;
  end if;
  for e in
    select * from public.customer_service_entitlements
    where user_id=p_user and service_key=p_service and status='active'
      and (expires_at is null or expires_at>now())
    order by created_at, id for update
  loop
    has_grant:=true;
    if e.period_unit='monthly' then
      select coalesce(sum(units),0) into used_units
        from public.customer_service_usage
        where entitlement_id=e.id
          and (status='consumed' or (status='reserved' and reservation_expires_at>now()))
          and created_at>=date_trunc('month',now());
    else
      select coalesce(sum(units),0) into used_units
        from public.customer_service_usage
        where entitlement_id=e.id and
          (status='consumed' or (status='reserved' and reservation_expires_at>now()));
    end if;
    if used_units+p_units<=e.allowance_units then
      remaining_units:=e.allowance_units-used_units-p_units;
      insert into public.customer_service_usage(
        entitlement_id,user_id,service_key,idempotency_key,units,
        project_id,studio_job_id
      ) values(e.id,p_user,p_service,p_idempotency,p_units,p_project,p_job)
      returning id into existing.id;
      return jsonb_build_object('allowed',true,'tracked',true,'usageId',existing.id,
        'remaining',remaining_units,'periodUnit',e.period_unit,'idempotent',false);
    end if;
  end loop;
  if not has_grant then
    return jsonb_build_object('allowed',true,'tracked',false,'reason','plan_entitlement_applies');
  end if;
  return jsonb_build_object('allowed',false,'tracked',true,'reason','service_allowance_exhausted');
end $$;

create or replace function public.confirm_customer_service_usage(p_user uuid,p_idempotency text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  update public.customer_service_usage set status='consumed',updated_at=now()
  where user_id=p_user and idempotency_key=p_idempotency and status='reserved';
  if found then return true; end if;
  return exists(select 1 from public.customer_service_usage
    where user_id=p_user and idempotency_key=p_idempotency and status='consumed');
end $$;

create or replace function public.release_customer_service_usage(p_user uuid,p_idempotency text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  update public.customer_service_usage set status='released',updated_at=now()
  where user_id=p_user and idempotency_key=p_idempotency and status='reserved';
  return true;
end $$;
revoke all on function public.reserve_customer_service_usage(uuid,text,integer,text,uuid,uuid),
  public.confirm_customer_service_usage(uuid,text),
  public.release_customer_service_usage(uuid,text) from public, anon, authenticated;
grant execute on function public.reserve_customer_service_usage(uuid,text,integer,text,uuid,uuid),
  public.confirm_customer_service_usage(uuid,text),
  public.release_customer_service_usage(uuid,text) to service_role;

-- Trinity DNA: confirmed customer facts and inferred signals are stored separately.
create table if not exists public.customer_intelligence_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_id uuid,
  confirmed_profile jsonb not null default '{}'::jsonb check(jsonb_typeof(confirmed_profile)='object'),
  inferred_profile jsonb not null default '{}'::jsonb check(jsonb_typeof(inferred_profile)='object'),
  revision integer not null default 1 check(revision>0),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key(brand_id,user_id) references public.customer_brands(id,user_id) on delete cascade
);
create unique index if not exists customer_intelligence_profile_owner_brand_once
  on public.customer_intelligence_profiles(user_id, coalesce(brand_id,'00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists customer_intelligence_profile_user_idx
  on public.customer_intelligence_profiles(user_id,updated_at desc);
alter table public.customer_intelligence_profiles enable row level security;
revoke all on public.customer_intelligence_profiles from public, anon, authenticated;
grant select, insert, update, delete on public.customer_intelligence_profiles to service_role;

create table if not exists public.customer_intelligence_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_id uuid,
  project_id uuid references public.customer_projects(id) on delete set null,
  asset_id uuid references public.studio_assets(id) on delete set null,
  signal_type text not null check(signal_type in (
    'asset_approved','asset_rejected','revision_requested','reference_selected',
    'brand_updated','plan_approved','plan_rejected','performance_observed'
  )),
  dimension text not null check(dimension in (
    'business','audience','product','creative','marketing','performance','commercial','experience'
  )),
  signal jsonb not null default '{}'::jsonb check(jsonb_typeof(signal)='object'),
  provenance text not null check(provenance in ('customer_confirmed','system_observed','ai_inferred')),
  confidence numeric(4,3) check(confidence between 0 and 1),
  created_at timestamptz not null default now(),
  foreign key(brand_id,user_id) references public.customer_brands(id,user_id) on delete cascade
);
create index if not exists customer_intelligence_events_user_idx
  on public.customer_intelligence_events(user_id,brand_id,created_at desc);
alter table public.customer_intelligence_events enable row level security;
revoke all on public.customer_intelligence_events from public, anon, authenticated;
grant select, insert on public.customer_intelligence_events to service_role;

-- Customer-approved recurring creative plans. Generation never starts production.
create table if not exists public.customer_monthly_creative_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_id uuid,
  period_start date not null,
  status text not null default 'awaiting_approval'
    check(status in ('awaiting_approval','approved','rejected','in_production','completed')),
  plan jsonb not null check(jsonb_typeof(plan)='object'),
  evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(evidence)='object'),
  approved_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(brand_id,user_id) references public.customer_brands(id,user_id) on delete cascade
);
create unique index if not exists customer_monthly_creative_plan_period_once
  on public.customer_monthly_creative_plans(user_id,coalesce(brand_id,'00000000-0000-0000-0000-000000000000'::uuid),period_start);
alter table public.customer_monthly_creative_plans enable row level security;
revoke all on public.customer_monthly_creative_plans from public, anon, authenticated;
grant select, insert, update on public.customer_monthly_creative_plans to service_role;

-- Evidence-backed growth opportunities remain drafts until an owner approves them.
create table if not exists public.customer_growth_opportunities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null,
  customer_user_id uuid references auth.users(id) on delete set null,
  opportunity_type text not null check(opportunity_type in (
    'service_expansion','plan_upgrade','retention','renewal','re_engagement'
  )),
  title text not null check(length(trim(title)) between 1 and 200),
  rationale text not null check(length(trim(rationale)) between 1 and 2000),
  evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(evidence)='object'),
  expected_revenue_cents integer check(expected_revenue_cents>=0),
  estimated_cost_cents integer check(estimated_cost_cents>=0),
  status text not null default 'draft'
    check(status in ('draft','approved','rejected','converted','expired')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(client_id,workspace_id) references public.clients(id,workspace_id) on delete cascade
);
create index if not exists customer_growth_opportunities_queue_idx
  on public.customer_growth_opportunities(workspace_id,status,created_at desc);
alter table public.customer_growth_opportunities enable row level security;
revoke all on public.customer_growth_opportunities from public, anon, authenticated;
grant select, insert, update, delete on public.customer_growth_opportunities to service_role;

-- Provider, labour and infrastructure cost ledger. Basis distinguishes real costs
-- from estimates; estimated AI execution logs remain separate.
create table if not exists public.financial_cost_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  customer_user_id uuid references auth.users(id) on delete set null,
  client_id uuid,
  project_id uuid references public.projects(id) on delete set null,
  provider text not null check(length(trim(provider)) between 1 and 100),
  category text not null check(category in (
    'ai_model','media_generation','storage','labour','software','acquisition','refund','other'
  )),
  basis text not null check(basis in ('actual','estimated')),
  amount_cents integer not null check(amount_cents>=0),
  currency text not null default 'USD' check(currency='USD'),
  source_ref text,
  occurred_at timestamptz not null,
  metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
  recorded_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key(client_id,workspace_id) references public.clients(id,workspace_id)
);
create unique index if not exists financial_cost_source_once
  on public.financial_cost_entries(workspace_id,provider,source_ref)
  where source_ref is not null;
create index if not exists financial_cost_period_idx
  on public.financial_cost_entries(workspace_id,occurred_at,basis,category);
alter table public.financial_cost_entries enable row level security;
revoke all on public.financial_cost_entries from public, anon, authenticated;
grant select, insert, update, delete on public.financial_cost_entries to service_role;

-- Durable Apify run and evidence ingestion. Search snippets are untrusted evidence;
-- missing emails/contact details are never invented or imported as verified leads.
create table if not exists public.research_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  actor_id text not null,
  provider_run_id text not null unique,
  dataset_id text,
  segment text not null,
  query text not null,
  city text,
  status text not null default 'running'
    check(status in ('queued','running','succeeded','failed','unknown')),
  records_ingested integer not null default 0 check(records_ingested>=0),
  cache_fingerprint text,
  error_code text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists research_runs_workspace_idx
  on public.research_runs(workspace_id,created_at desc);
alter table public.research_runs enable row level security;
revoke all on public.research_runs from public, anon, authenticated;
grant select, insert, update on public.research_runs to service_role;

create table if not exists public.research_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  research_run_id uuid not null references public.research_runs(id) on delete cascade,
  source_url text not null check(source_url like 'https://%' or source_url like 'http://%'),
  domain text not null,
  company_name text not null,
  title text not null,
  snippet text not null default '',
  status text not null default 'needs_review'
    check(status in ('needs_review','qualified','imported','dismissed')),
  created_at timestamptz not null default now(),
  unique(workspace_id,source_url)
);
create index if not exists research_records_review_idx
  on public.research_records(workspace_id,status,created_at desc);
alter table public.research_records enable row level security;
revoke all on public.research_records from public, anon, authenticated;
grant select, insert, update, delete on public.research_records to service_role;

-- Persist completed provider media in private customer storage rather than relying
-- on expiring third-party URLs.
alter table public.studio_media_jobs
  add column if not exists status text not null default 'submitted'
    check(status in ('submitted','processing','completed','failed')),
  add column if not exists storage_path text,
  add column if not exists media_type text,
  add column if not exists size_bytes bigint check(size_bytes is null or size_bytes>=0),
  add column if not exists completed_at timestamptz,
  add column if not exists error_code text;
create index if not exists studio_media_jobs_status_idx
  on public.studio_media_jobs(user_id,status,created_at desc);
update storage.buckets
  set public=false,file_size_limit=104857600,
      allowed_mime_types=array['image/png','image/jpeg','image/webp','video/mp4','video/webm']
  where id='customer-assets';

-- Integration health observations separate credential presence from live connectivity.
create table if not exists public.integration_health_checks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  status text not null check(status in ('unconfigured','healthy','degraded','failed')),
  latency_ms integer check(latency_ms is null or latency_ms>=0),
  error_code text,
  checked_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb check(jsonb_typeof(details)='object')
);
create index if not exists integration_health_provider_idx
  on public.integration_health_checks(workspace_id,provider,checked_at desc);
alter table public.integration_health_checks enable row level security;
revoke all on public.integration_health_checks from public, anon, authenticated;
grant select, insert on public.integration_health_checks to service_role;

-- MUSE now combines agency and SaaS revenue and reports costs with their true basis.
create or replace function public.get_muse_business_snapshot(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  w public.workspaces%rowtype;
  local_day date;
  month_start timestamptz;
  day_start timestamptz;
  agency_collected bigint;
  saas_collected bigint;
  collected bigint;
  agency_mrr bigint;
  saas_mrr bigint;
  replies bigint;
  drafts bigint;
  uncertain bigint;
  overdue bigint;
  renewals bigint;
  qualified bigint;
  sends bigint;
  pending_graphs bigint;
  missing_cost bigint;
  eligible_upgrades bigint;
  ai_estimated bigint;
  direct_actual bigint;
begin
  if not exists(select 1 from public.workspace_members
    where workspace_id=p_workspace and user_id=p_actor and role='owner')
  then raise exception 'owner_required'; end if;
  select * into strict w from public.workspaces where id=p_workspace;
  local_day:=(now() at time zone w.timezone)::date;
  month_start:=date_trunc('month',local_day::timestamp) at time zone w.timezone;
  day_start:=local_day::timestamp at time zone w.timezone;

  select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0)
    into agency_collected from public.payments
    where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
  select coalesce(sum(i.amount_cents::bigint-i.refunded_cents),0)
    into saas_collected
    from public.customer_billing_invoices i
    join public.customer_billing_contracts c on c.id=i.contract_id
    join public.customer_identity_links l on l.user_id=c.user_id and l.workspace_id=p_workspace
    where i.paid_at>=month_start and i.paid_at<=now();
  collected:=agency_collected+saas_collected;

  select coalesce(sum(contracted_monthly_cents),0) into agency_mrr
    from public.subscriptions where workspace_id=p_workspace and status='active';
  select coalesce(sum(price_cents),0) into saas_mrr
    from public.customer_billing_contracts c
    join public.customer_identity_links l on l.user_id=c.user_id and l.workspace_id=p_workspace
    where c.status='active' and c.paid_through>now();
  select count(*) into eligible_upgrades from public.customer_billing_contracts c
    join public.customer_identity_links l on l.user_id=c.user_id and l.workspace_id=p_workspace
    where c.status='active' and c.paid_through>now() and c.plan_slug in ('spark','director');

  select count(*) into replies from public.prospects where workspace_id=p_workspace and status='replied';
  select count(*) into qualified from public.prospects where workspace_id=p_workspace and status='qualified';
  select count(*) into drafts from public.messages where workspace_id=p_workspace and status='draft' and (scheduled_for is null or scheduled_for<=now());
  select count(*) into uncertain from public.messages where workspace_id=p_workspace and status='sending' and updated_at<now()-interval '15 minutes';
  select count(*) into sends from public.messages where workspace_id=p_workspace and status='sent' and sent_at>=day_start and sent_at<=now();
  select count(*) into overdue from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<local_day;
  select count(*) into renewals from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
  select count(*) into pending_graphs from public.nexus_task_graphs where workspace_id=p_workspace and status='awaiting_approval';
  select count(*) into missing_cost from public.offers where active and estimated_internal_cost_cents is null;
  select coalesce(sum(coalesce(actual_cost_usd_cents,estimated_cost_usd_cents,0)),0)
    into ai_estimated from public.ai_execution_logs
    where workspace_id=p_workspace and created_at>=month_start and created_at<=now();
  select coalesce(sum(amount_cents),0) into direct_actual from public.financial_cost_entries
    where workspace_id=p_workspace and basis='actual' and occurred_at>=month_start and occurred_at<=now();

  return jsonb_build_object(
    'capturedAt',now(),'timezone',w.timezone,'localDay',local_day,
    'targetCents',w.monthly_revenue_target_cents,'collectedCents',collected,
    'agencyCollectedCents',agency_collected,'saasCollectedCents',saas_collected,
    'gapCents',greatest(0,w.monthly_revenue_target_cents-collected),
    'mrrCents',agency_mrr+saas_mrr,'agencyMrrCents',agency_mrr,'saasMrrCents',saas_mrr,
    'upgradeEligibleCount',eligible_upgrades,
    'replies',replies,'qualified',qualified,'drafts',drafts,'uncertain',uncertain,
    'overdue',overdue,'renewals',renewals,'sendsToday',sends,'sendCap',w.daily_send_cap,
    'pendingApprovals',pending_graphs,'missingCosts',missing_cost,
    'estimatedAiCostCents',ai_estimated,'recordedDirectCostCents',direct_actual,
    'recordedContributionCents',collected-direct_actual
  );
end $$;

-- Provider observation now includes durable research and n8n jobs. These jobs
-- still require owner cost reconciliation before downstream NEXUS steps continue.
create or replace function public.record_nexus_provider_observation(
  p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_request text,p_observation jsonb
) returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype;
begin
  if not exists(select 1 from public.workspace_members
    where workspace_id=p_workspace and user_id=p_actor and role='owner')
  then raise exception 'owner_required'; end if;
  select * into g from public.nexus_task_graphs
    where id=p_graph and workspace_id=p_workspace for update;
  if not found or g.status<>'waiting_provider' then return false; end if;
  select * into n from public.nexus_task_nodes
    where id=p_node and graph_id=p_graph and workspace_id=p_workspace for update;
  if not found or n.status<>'waiting_provider' or n.provider_request_id is distinct from p_request
    or p_request is null or n.capability_id not in ('ltx_video','fal_image','apify_research','n8n_workflows')
  then return false; end if;
  if jsonb_typeof(p_observation) is distinct from 'object'
    or coalesce(p_observation->>'state','') not in ('pending','result_available','provider_failed','unknown')
  then raise exception 'invalid_observation'; end if;
  if n.provider_observation->>'state' in ('result_available','provider_failed') then return false; end if;
  update public.nexus_task_nodes set provider_observation=p_observation,provider_checked_at=now()
    where id=n.id;
  return true;
end $$;

-- Research and n8n completions may not return a media URL. They are reconciled
-- against their stored provider job/dataset IDs and owner-confirmed cost evidence.
create or replace function public.resolve_nexus_provider_result(
  p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_cost integer,p_evidence text
) returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype; v_state text; v_total bigint;
begin
  if not exists(select 1 from public.workspace_members
    where workspace_id=p_workspace and user_id=p_actor and role='owner')
  then raise exception 'owner_required'; end if;
  if p_cost is null or p_cost not between 0 and 100000000
    or p_evidence is null or length(trim(p_evidence)) not between 3 and 500
  then raise exception 'cost_evidence_required'; end if;
  select * into g from public.nexus_task_graphs
    where id=p_graph and workspace_id=p_workspace for update;
  if not found or g.status<>'waiting_provider' then raise exception 'graph_unavailable'; end if;
  select * into n from public.nexus_task_nodes
    where id=p_node and workspace_id=p_workspace and graph_id=p_graph for update;
  if not found or n.status<>'waiting_provider' or n.provider_reconciled_at is not null
  then raise exception 'node_unavailable'; end if;
  v_state:=n.provider_observation->>'state';
  if coalesce(v_state,'') not in ('result_available','provider_failed')
  then raise exception 'terminal_provider_evidence_required'; end if;
  if v_state='result_available' and
    coalesce(n.provider_observation->>'resultUrl','') not like 'https://%'
    and n.capability_id not in ('apify_research','n8n_workflows')
  then raise exception 'result_required'; end if;
  if exists(select 1 from public.nexus_task_nodes x
    where x.graph_id=p_graph and x.workspace_id=p_workspace and x.id<>p_node
      and (x.status not in ('completed','queued','awaiting_approval')
        or (x.step_order<n.step_order and (x.status<>'completed' or x.actual_cost_cents is null))
        or (x.step_order>n.step_order and x.status='completed')))
  then raise exception 'unresolved_dependency'; end if;
  update public.nexus_task_nodes set
    status=case when v_state='result_available' then 'completed' else 'failed' end,
    actual_cost_cents=p_cost,provider_cost_cents=p_cost,provider_cost_evidence=trim(p_evidence),
    provider_reconciled_at=now(),provider_reconciled_by=p_actor,
    output_summary=coalesce(output_summary,'')||' · Provider outcome recorded; owner confirmed cost.'
    where id=n.id;
  insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
    values(p_workspace,'user:'||p_actor::text,'nexus_node',n.id,'nexus.provider_reconciled',
      jsonb_build_object('state',v_state,'cost_cents',p_cost,'evidence',trim(p_evidence)));
  if v_state='provider_failed' then
    update public.nexus_task_nodes set status='cancelled'
      where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval');
    select coalesce(sum(actual_cost_cents),0) into v_total
      from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
    update public.nexus_task_graphs set status='failed',actual_cost_cents=v_total,
      result_summary='Provider failure recorded; unstarted steps cancelled.',updated_at=now()
      where id=p_graph;
    update public.budget_reservations set status='reconciled',actual_cents=v_total
      where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
    return jsonb_build_object('status','failed','summary','Provider failure recorded. Unstarted steps cancelled.');
  end if;
  if exists(select 1 from public.nexus_task_nodes
    where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval'))
  then
    update public.nexus_task_graphs set result_summary='Provider result accepted. Remaining steps require explicit continuation.',updated_at=now()
      where id=p_graph;
    return jsonb_build_object('status','waiting_provider','summary','Result accepted. Continue remaining steps when ready.');
  end if;
  update public.nexus_task_graphs set status='running',updated_at=now() where id=p_graph;
  return public.finish_nexus_graph(p_workspace,p_graph);
end $$;

revoke all on function public.get_muse_business_snapshot(uuid,uuid),
  public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb),
  public.resolve_nexus_provider_result(uuid,uuid,uuid,uuid,integer,text)
  from public, anon, authenticated;
grant execute on function public.get_muse_business_snapshot(uuid,uuid),
  public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb),
  public.resolve_nexus_provider_result(uuid,uuid,uuid,uuid,integer,text)
  to service_role;

commit;
