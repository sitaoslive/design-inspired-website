-- Fresh-install bundle only. Existing environments must apply only missing migrations after backup and staging verification.
-- Includes customer plans, console migrations, and Trinity operating-system migrations through 0049.
create table if not exists public.plans (
  slug text primary key,
  name text not null,
  monthly_price_cents integer,
  tagline text not null default '',
  features text[] not null default '{}',
  featured boolean not null default false,
  sort_order integer not null default 0
);
alter table public.plans enable row level security;
drop policy if exists "Plans are public" on public.plans;
create policy "Plans are public" on public.plans for select to anon, authenticated using (true);
grant select on public.plans to anon, authenticated;

insert into public.plans (slug, name, monthly_price_cents, tagline, features, featured, sort_order) values
('spark','Spark',4900,'Creators and small brands getting started', array['Image & Social Studios','Trinity DNA brand profile','Monthly creative credits','Email support'], false, 1),
('director','Director',9900,'Growing brands producing every week', array['Everything in Spark','Cinema & Website Studios','Campaign Studio','Priority rendering'], true, 2),
('studio','Studio',19900,'Marketing teams and multi-brand companies', array['Everything in Director','Sound Lab & 3D Studio','Team seats & roles','Industry Intelligence'], false, 3) on conflict (slug) do nothing;

create table if not exists public.plan_selections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_slug text not null references public.plans(slug),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists plan_selections_plan_slug_idx on public.plan_selections (plan_slug);
alter table public.plan_selections enable row level security;
drop policy if exists "Own selection read" on public.plan_selections;
create policy "Own selection read" on public.plan_selections for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Own selection insert" on public.plan_selections;
create policy "Own selection insert" on public.plan_selections for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Own selection update" on public.plan_selections;
create policy "Own selection update" on public.plan_selections for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.plan_selections to authenticated;

create or replace function public.handle_new_user_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare p text := new.raw_user_meta_data->>'plan';
begin
  if p is not null and exists (select 1 from public.plans where slug = p) then
    insert into public.plan_selections (user_id, plan_slug) values (new.id, p) on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.handle_new_user_plan() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_plan on auth.users;
create trigger on_auth_user_created_plan after insert on auth.users for each row execute function public.handle_new_user_plan();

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
-- Trinity Studio Console Guardrails, RLS, Storage, and Views
-- Apply via Lovable / Supabase SQL Editor after 0001_core.sql.

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists prospects_touch on public.prospects;
create trigger prospects_touch before update on public.prospects for each row execute function public.touch_updated_at();
drop trigger if exists demos_touch on public.demos;
create trigger demos_touch before update on public.demos for each row execute function public.touch_updated_at();
drop trigger if exists messages_touch on public.messages;
create trigger messages_touch before update on public.messages for each row execute function public.touch_updated_at();
drop trigger if exists deals_touch on public.deals;
create trigger deals_touch before update on public.deals for each row execute function public.touch_updated_at();
drop trigger if exists subscriptions_touch on public.subscriptions;
create trigger subscriptions_touch before update on public.subscriptions for each row execute function public.touch_updated_at();
drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects for each row execute function public.touch_updated_at();
drop trigger if exists brain_touch on public.company_brain_entries;
create trigger brain_touch before update on public.company_brain_entries for each row execute function public.touch_updated_at();
drop trigger if exists goals_touch on public.studio_goals;
create trigger goals_touch before update on public.studio_goals for each row execute function public.touch_updated_at();

-- Guardrail: suppression, do-not-contact, and daily send cap enforced at DB level
create or replace function public.enforce_message_guardrails()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_value text;
  v_kind text;
  v_cap int;
  v_tz text;
  v_sent_today int;
begin
  if new.status in ('approved','sending','sent')
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then

    select lower(c.value), c.kind into v_value, v_kind
    from contact_channels c where c.id = new.channel_id;

    if exists (
      select 1 from suppression_list s
      where s.workspace_id = new.workspace_id
        and (s.value = v_value
             or (v_kind = 'email' and s.value = split_part(v_value, '@', 2)))
    ) then
      raise exception 'recipient_suppressed' using errcode = 'P0001';
    end if;

    if exists (select 1 from prospects p
               where p.id = new.prospect_id and p.status = 'do_not_contact') then
      raise exception 'prospect_do_not_contact' using errcode = 'P0001';
    end if;

    if new.status = 'sending' then
      perform pg_advisory_xact_lock(hashtext(new.workspace_id::text));
      select daily_send_cap, timezone into v_cap, v_tz
      from workspaces where id = new.workspace_id;
      select count(*) into v_sent_today
      from messages m
      where m.workspace_id = new.workspace_id
        and m.id <> new.id
        and m.status in ('sending','sent')
        and (coalesce(m.sent_at, m.updated_at) at time zone v_tz)::date
            = (now() at time zone v_tz)::date;
      if v_sent_today >= v_cap then
        raise exception 'daily_send_cap_reached' using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists messages_guardrails on public.messages;
create trigger messages_guardrails before insert or update on public.messages
for each row execute function public.enforce_message_guardrails();

-- Opt-out, bounce, or complaint cancels pending messages and stops all contact
create or replace function public.apply_suppression()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update messages m set status = 'cancelled'
  from contact_channels c
  where m.channel_id = c.id
    and m.workspace_id = new.workspace_id
    and m.status in ('draft','approved')
    and (lower(c.value) = new.value
         or (c.kind = 'email' and split_part(lower(c.value), '@', 2) = new.value));

  update prospects p set status = 'do_not_contact'
  from contact_channels c
  where c.prospect_id = p.id
    and p.workspace_id = new.workspace_id
    and (lower(c.value) = new.value
         or (c.kind = 'email' and split_part(lower(c.value), '@', 2) = new.value));

  insert into events (workspace_id, actor, entity, type, payload)
  values (new.workspace_id, 'system', 'suppression', 'suppression.added',
          jsonb_build_object('value', new.value, 'reason', new.reason));
  return new;
end;
$$;

drop trigger if exists suppression_apply on public.suppression_list;
create trigger suppression_apply after insert on public.suppression_list
for each row execute function public.apply_suppression();

-- Revision rounds counted by DB; extra rounds flagged billable automatically
create or replace function public.count_revision()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_used int;
  v_included int;
begin
  update projects
     set revision_rounds_used = revision_rounds_used + 1, status = 'revision'
   where id = new.project_id
  returning revision_rounds_used, revision_rounds_included into v_used, v_included;
  new.round := v_used;
  new.billable := v_used > v_included;
  return new;
end;
$$;

drop trigger if exists revision_count on public.revision_requests;
create trigger revision_count before insert on public.revision_requests
for each row execute function public.count_revision();

-- RLS on all working tables
do $$
declare t text;
begin
  foreach t in array array[
    'prospects','contact_channels','qualification_scores','demos','suppression_list',
    'messages','deals','clients','subscriptions','projects','deliverables',
    'revision_requests','project_time_logs','jobs','company_brain_entries','studio_goals','model_usage_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_member_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))',
      t || '_member_all', t);
  end loop;
end;
$$;

-- Suppression integrity: opt-outs cannot be deleted from UI/authenticated role
revoke delete on public.suppression_list from authenticated;

-- Read-only for members; written only server-side with service role
alter table public.payments enable row level security;
drop policy if exists payments_member_read on public.payments;
create policy payments_member_read on public.payments for select to authenticated using (public.is_member(workspace_id));

alter table public.events enable row level security;
drop policy if exists events_member_read on public.events;
create policy events_member_read on public.events for select to authenticated using (public.is_member(workspace_id));

alter table public.workspaces enable row level security;
drop policy if exists workspaces_member_read on public.workspaces;
create policy workspaces_member_read on public.workspaces for select to authenticated using (public.is_member(id));

alter table public.workspace_members enable row level security;
drop policy if exists members_self_read on public.workspace_members;
create policy members_self_read on public.workspace_members for select to authenticated using (user_id = auth.uid());

alter table public.offers enable row level security;
drop policy if exists offers_read on public.offers;
create policy offers_read on public.offers for select to authenticated using (true);

alter table public.webhook_receipts enable row level security;

-- Private storage buckets, foldered by workspace id
insert into storage.buckets (id, name, public) values
  ('demos','demos', false), ('deliverables','deliverables', false)
on conflict (id) do nothing;

drop policy if exists storage_member_read on storage.objects;
create policy storage_member_read on storage.objects for select to authenticated
  using (bucket_id in ('demos','deliverables')
         and public.is_member(((storage.foldername(name))[1])::uuid));

-- Daily metrics view (last 90 days)
create or replace view public.v_daily_metrics with (security_invoker = true) as
select
  w.id as workspace_id,
  d::date as day,
  (select count(*) from demos x
    where x.workspace_id = w.id and x.approved_at is not null
      and (x.approved_at at time zone w.timezone)::date = d::date) as demos_approved,
  (select count(*) from messages m
    where m.workspace_id = w.id and m.status = 'sent'
      and (m.sent_at at time zone w.timezone)::date = d::date) as messages_sent,
  (select count(*) from events e
    where e.workspace_id = w.id and e.type = 'prospect.replied'
      and (e.created_at at time zone w.timezone)::date = d::date) as replies,
  (select count(*) from deals k
    where k.workspace_id = w.id and k.stage = 'won'
      and (k.won_at at time zone w.timezone)::date = d::date) as deals_won,
  (select coalesce(sum(p.amount_usd_cents - p.refunded_usd_cents), 0) from payments p
    where p.workspace_id = w.id
      and (p.paid_at at time zone w.timezone)::date = d::date) as revenue_usd_cents
from public.workspaces w
cross join generate_series((current_date - 89)::timestamp, current_date::timestamp, interval '1 day') as d;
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


-- Source: 0007_atomic_studio_credits.sql
begin;
alter table public.credit_ledger add column if not exists studio_job_id uuid references public.studio_jobs(id);
create unique index if not exists credit_ledger_studio_job_once on public.credit_ledger(studio_job_id) where studio_job_id is not null;
create or replace function public.reserve_studio_credits(p_user uuid, p_job uuid, p_cost integer)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_cost is null or p_cost <= 0 then raise exception 'Invalid credit cost'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (select 1 from public.studio_jobs where id=p_job and user_id=p_user and estimated_credits=p_cost and status='running') then return false; end if;
  if exists (select 1 from public.credit_ledger where studio_job_id=p_job) then return false; end if;
  if (select coalesce(sum(delta),0) from public.credit_ledger where user_id=p_user) < p_cost then return false; end if;
  insert into public.credit_ledger(user_id,delta,reason,studio,studio_job_id)
    select p_user,-p_cost,'studio_generation:' || studio,studio,p_job from public.studio_jobs where id=p_job;
  return true;
end;
$$;
revoke all on function public.reserve_studio_credits(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_studio_credits(uuid,uuid,integer) to service_role;
commit;


-- Source: 0008_atomic_nexus_budget.sql
begin;
create or replace function public.reserve_nexus_budget(p_workspace uuid,p_graph uuid,p_cents integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare cfg public.neokens_gateway_config%rowtype; reserved bigint; spent bigint; rid uuid; period_start timestamptz; lim integer;
begin
 if p_cents is null or p_cents < 0 then return jsonb_build_object('reserved',false,'reason','invalid_cost'); end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into cfg from public.neokens_gateway_config where workspace_id=p_workspace for update;
 if not found or cfg.daily_limit_cents=0 or cfg.weekly_limit_cents=0 or cfg.monthly_limit_cents=0 then return jsonb_build_object('reserved',false,'reason','budget_disabled_or_unconfigured'); end if;
 if p_graph is not null and not exists(select 1 from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace) then return jsonb_build_object('reserved',false,'reason','invalid_graph'); end if;
 select coalesce(sum(reserved_cents),0) into reserved from public.budget_reservations where workspace_id=p_workspace and status='reserved';
 for period_start,lim in select * from (values (date_trunc('day',now(),'UTC'),cfg.daily_limit_cents),(date_trunc('week',now(),'UTC'),cfg.weekly_limit_cents),(date_trunc('month',now(),'UTC'),cfg.monthly_limit_cents)) as periods(start_at,cap)
 loop
 select coalesce(sum(coalesce(actual_cost_usd_cents,estimated_cost_usd_cents,0)),0) into spent from public.ai_execution_logs where workspace_id=p_workspace and created_at>=period_start;
 if spent+reserved+p_cents>lim then return jsonb_build_object('reserved',false,'reason','budget_limit_exceeded'); end if;
 end loop;
 if p_cents=0 then return jsonb_build_object('reserved',true); end if;
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents,status) values(p_workspace,p_graph,p_cents,'reserved') returning id into rid;
 return jsonb_build_object('reserved',true,'reservationId',rid);
end;
$$;
revoke all on function public.reserve_nexus_budget(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_nexus_budget(uuid,uuid,integer) to service_role;
commit;


-- Source: production_media_job_ownership.sql
-- Apply before deploying the corresponding studio server change.
create table if not exists public.studio_media_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  studio_job_id uuid not null,
  provider text not null check (provider in ('ltx_studio','fal_ai')),
  provider_job_id text not null,
  model_id text not null,
  created_at timestamptz not null default now(),
  unique(provider, provider_job_id)
);
alter table public.studio_media_jobs enable row level security;
revoke all on public.studio_media_jobs from anon, authenticated;
grant select, insert, update, delete on public.studio_media_jobs to service_role;
create index if not exists studio_media_jobs_owner_idx on public.studio_media_jobs(user_id);


-- Source: 0009_studio_credit_refunds.sql
begin;
alter table public.credit_ledger add column if not exists refund_for_job_id uuid references public.studio_jobs(id);
create unique index if not exists credit_ledger_refund_once on public.credit_ledger(refund_for_job_id) where refund_for_job_id is not null;
create or replace function public.refund_studio_credits(p_user uuid,p_job uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 if not exists(select 1 from public.studio_jobs where id=p_job and user_id=p_user and status='failed') then return false; end if;
 if exists(select 1 from public.studio_assets where job_id=p_job) then return false; end if;
 if exists(select 1 from public.credit_ledger where refund_for_job_id=p_job) then return true; end if;
 insert into public.credit_ledger(user_id,delta,reason,studio,refund_for_job_id)
 select user_id,-delta,'studio_generation_refund',studio,p_job from public.credit_ledger
 where studio_job_id=p_job and user_id=p_user and delta<0;
 return found;
end;
$$;
revoke all on function public.refund_studio_credits(uuid,uuid) from public,anon,authenticated;
grant execute on function public.refund_studio_credits(uuid,uuid) to service_role;
-- Job status is authoritative for refunds; only server code may mutate jobs.
revoke insert,update,delete on public.studio_jobs from authenticated,anon;
commit;


-- Source: 0010_brand_discovery.sql
alter table public.brand_dna add column if not exists discovery jsonb not null default '{}'::jsonb;


-- Source: 0011_internal_authority.sql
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


-- Source: 0012_commercial_settings.sql
begin;
alter table public.workspaces add column if not exists monthly_revenue_target_cents integer not null default 4000000 check(monthly_revenue_target_cents>0);
alter table public.offers add column if not exists estimated_internal_cost_cents integer check(estimated_internal_cost_cents>=0);
-- Existing offers deliberately have unknown costs until approved by the owner.
commit;


-- Source: 0013_customer_credit_administration.sql
begin;
-- All ledger writers must share the customer advisory lock.
alter table public.credit_ledger add column if not exists admin_request_id uuid;
alter table public.credit_ledger add column if not exists adjusted_by uuid references auth.users(id);
create unique index if not exists credit_ledger_admin_request_once on public.credit_ledger(admin_request_id) where admin_request_id is not null;

create or replace function public.customer_credit_balance(p_user uuid)
returns bigint language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce(sum(delta),0) from public.credit_ledger where user_id=p_user;
$$;
revoke all on function public.customer_credit_balance(uuid) from public,anon,authenticated;
grant execute on function public.customer_credit_balance(uuid) to service_role;

create or replace function public.adjust_customer_credits(p_workspace uuid,p_actor uuid,p_user uuid,p_request uuid,p_delta integer,p_reason text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_balance bigint; v_existing public.credit_ledger%rowtype;
begin
 if p_request is null or p_user is null or p_delta is null or p_delta=0 or p_delta not between -100000 and 100000 or p_reason is null or length(trim(p_reason)) not between 1 and 500 then
   raise exception 'invalid_credit_adjustment';
 end if;
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into v_existing from public.credit_ledger where admin_request_id=p_request;
 if found then
   if v_existing.user_id<>p_user or v_existing.adjusted_by is distinct from p_actor or v_existing.delta<>p_delta or v_existing.reason<>trim(p_reason) then raise exception 'request_conflict'; end if;
   return jsonb_build_object('balance',public.customer_credit_balance(p_user),'duplicate',true);
 end if;
 v_balance:=public.customer_credit_balance(p_user);
 if v_balance+p_delta<0 then raise exception 'insufficient_credits'; end if;
 insert into public.credit_ledger(user_id,delta,reason,admin_request_id,adjusted_by) values(p_user,p_delta,trim(p_reason),p_request,p_actor);
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
 values(p_workspace,'user:'||p_actor::text,'customer',p_user,'credits.adjusted',jsonb_build_object('delta',p_delta,'reason',trim(p_reason),'request_id',p_request));
 return jsonb_build_object('balance',v_balance+p_delta,'duplicate',false);
end $$;
revoke all on function public.adjust_customer_credits(uuid,uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.adjust_customer_credits(uuid,uuid,uuid,uuid,integer,text) to service_role;
commit;


-- Source: 0014_multibrand_workspace.sql
begin;
-- Preserve the existing primary profile. Additional brands have immutable IDs.
create table if not exists public.customer_brands (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 brand_name text not null check(length(trim(brand_name)) between 1 and 160),
 audience text not null default '',
 tone text not null default '',
 colors text not null default '',
 visual_style text not null default '',
 references_notes text not null default '',
 industry text not null default 'other',
 discovery jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 unique(id,user_id)
);
alter table public.customer_brands enable row level security;
revoke all on public.customer_brands from public,anon,authenticated;
grant select,insert,update,delete on public.customer_brands to service_role;
create index if not exists customer_brands_owner_idx on public.customer_brands(user_id,created_at);
alter table public.customer_projects add column if not exists brand_id uuid;
alter table public.studio_jobs add column if not exists brand_id uuid;
alter table public.studio_assets add column if not exists brand_id uuid;
alter table public.customer_projects drop constraint if exists customer_projects_brand_owner_fkey;
alter table public.customer_projects add constraint customer_projects_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
alter table public.studio_jobs drop constraint if exists studio_jobs_brand_owner_fkey;
alter table public.studio_jobs add constraint studio_jobs_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
alter table public.studio_assets drop constraint if exists studio_assets_brand_owner_fkey;
alter table public.studio_assets add constraint studio_assets_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
-- Generated asset ownership and attribution must not be changed through the public API.
revoke insert,update on public.studio_assets from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('brand-materials','brand-materials',false,5242880,array['image/png','image/jpeg','image/webp','application/pdf'])
 on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;
commit;


-- Source: 0015_daily_operations_review.sql
begin;
create table if not exists public.daily_operations_reviews (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 review_day date not null,
 captured_at timestamptz not null default now(),
 snapshot jsonb not null,
 unique(workspace_id,review_day)
);
alter table public.daily_operations_reviews enable row level security;
revoke all on public.daily_operations_reviews from public,anon,authenticated;
grant select,insert on public.daily_operations_reviews to service_role;
alter table public.agent_tasks add column if not exists review_id uuid references public.daily_operations_reviews(id);
alter table public.agent_tasks add column if not exists review_kind text;
create unique index if not exists agent_tasks_review_kind_once on public.agent_tasks(review_id,review_kind) where review_id is not null;
revoke insert,update,delete on public.agent_tasks from public,anon,authenticated;

create or replace function public.run_daily_operations_review(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r public.daily_operations_reviews%rowtype; day_local date; month_start timestamptz; collected bigint; replies bigint; drafts bigint; overdue bigint; renewals bigint; uncertain bigint; qualified bigint; gap bigint; missing_cost bigint;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('daily-review:'||p_workspace::text,0));
 select * into strict w from public.workspaces where id=p_workspace;
 day_local:=(now() at time zone w.timezone)::date;
 select * into r from public.daily_operations_reviews where workspace_id=p_workspace and review_day=day_local;
 if found then return to_jsonb(r); end if;
 month_start:=date_trunc('month',day_local::timestamp) at time zone w.timezone;
 select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0) into collected from public.payments where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
 gap:=greatest(0,w.monthly_revenue_target_cents-collected);
 select count(*) into replies from public.prospects where workspace_id=p_workspace and status='replied';
 select count(*) into qualified from public.prospects where workspace_id=p_workspace and status='qualified';
 select count(*) into drafts from public.messages where workspace_id=p_workspace and status='draft' and (scheduled_for is null or scheduled_for<=now());
 select count(*) into uncertain from public.messages where workspace_id=p_workspace and status='sending' and updated_at<now()-interval '15 minutes';
 select count(*) into overdue from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<day_local;
 select count(*) into renewals from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
 select count(*) into missing_cost from public.offers where active and estimated_internal_cost_cents is null;
 insert into public.daily_operations_reviews(workspace_id,review_day,snapshot)
 values(p_workspace,day_local,jsonb_build_object('targetCents',w.monthly_revenue_target_cents,'collectedCents',collected,'gapCents',gap,'replies',replies,'qualified',qualified,'drafts',drafts,'uncertain',uncertain,'overdue',overdue,'renewals',renewals,'missingCosts',missing_cost,'timezone',w.timezone))
 returning * into r;
 insert into public.agent_tasks(workspace_id,agent,title,status,result_summary,review_id,review_kind)
 select p_workspace,v.agent,v.title,'queued',v.detail,r.id,v.kind from (values
 ('closer','reply','Review waiting prospect replies',replies,'Review existing replies in Pipeline. No message sent.'),
 ('closer','draft','Review due outreach drafts',drafts,'Review each draft in Queue before authorizing any send.'),
 ('trinity_ceo','reconcile','Reconcile uncertain sends',uncertain,'Check provider delivery evidence before retrying.'),
 ('delivery_lead','overdue','Resolve overdue production projects',overdue,'Review project deadlines and communicate a recovery plan.'),
 ('delivery_lead','renewal','Review upcoming or overdue subscription periods',renewals,'Verify billing and renewal status before making changes.'),
 ('demo_director','qualified','Review qualified prospects for production capacity',qualified,'Prioritize eligible prospects; no demos automatically generated.'),
 ('trinity_ceo','gap','Plan revenue recovery',gap,'Use the approved service catalogue and verified delivery capacity. This is not a sales forecast.'),
 ('trinity_ceo','cost','Complete missing service cost estimates',missing_cost,'Enter approved cost assumptions in Business Settings.')
 ) as v(agent,kind,title,quantity,detail)
 where v.quantity>0 and not exists(select 1 from public.agent_tasks t where t.workspace_id=p_workspace and t.review_kind=v.kind and t.status in ('queued','running'));
 return to_jsonb(r);
end $$;
revoke all on function public.run_daily_operations_review(uuid,uuid) from public,anon,authenticated;
grant execute on function public.run_daily_operations_review(uuid,uuid) to service_role;
commit;


-- Source: 0016_service_scope.sql
begin;
alter table public.offers add column if not exists service_description text not null default '' check(length(service_description)<=2000);
alter table public.offers add column if not exists included_deliverables text[] not null default '{}' check(cardinality(included_deliverables)<=30);
alter table public.offers add column if not exists intake_requirements text[] not null default '{}' check(cardinality(intake_requirements)<=30);
-- Existing agreements must not inherit new scope or current prices retrospectively.
alter table public.deals add column if not exists service_scope_snapshot jsonb;
create or replace function public.capture_deal_service_scope()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.offers%rowtype;
begin
 if tg_op='UPDATE' then
  if new.service_scope_snapshot is distinct from old.service_scope_snapshot then raise exception 'deal_scope_is_immutable'; end if;
  return new;
 end if;
 select * into strict o from public.offers where code=new.offer_code and active for share;
 if new.amount_usd_cents<>o.price_usd_cents then raise exception 'offer_price_changed'; end if;
 new.service_scope_snapshot:=jsonb_build_object('offerCode',o.code,'offerName',o.name,'description',o.service_description,'deliverables',o.included_deliverables,'intakeRequirements',o.intake_requirements,'priceCents',new.amount_usd_cents,'creditCents',new.credit_usd_cents,'billing',o.billing,'deliveryDays',o.delivery_business_days,'revisionRounds',o.revision_rounds);
 return new;
end $$;
drop trigger if exists capture_deal_service_scope on public.deals;
create trigger capture_deal_service_scope before insert or update of service_scope_snapshot on public.deals for each row execute function public.capture_deal_service_scope();
commit;


-- Source: 0017_project_intake.sql
begin;
create table if not exists public.project_intakes (
 project_id uuid primary key references public.projects(id) on delete cascade,
 brief text not null check(length(trim(brief)) between 1 and 5000),
 answers jsonb not null check(jsonb_typeof(answers)='array'),
 version integer not null default 1 check(version>0),
 submitted_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id)
);
alter table public.project_intakes enable row level security;
revoke all on public.project_intakes from public,anon,authenticated;
grant select,insert,update on public.project_intakes to service_role;

create or replace function public.submit_project_intake(p_hash text,p_brief text,p_answers jsonb,p_expected_version integer)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; requirements jsonb; current_version integer; next_version integer;
begin
 select * into p from public.projects where portal_token_hash=p_hash and portal_token_expires_at>now() for update;
 if not found or p.status<>'onboarding' then raise exception 'onboarding_unavailable'; end if;
 select coalesce(d.service_scope_snapshot->'intakeRequirements','[]'::jsonb) into requirements from public.deals d where d.id=p.deal_id and d.workspace_id=p.workspace_id and d.offer_code=p.offer_code;
 requirements:=coalesce(requirements,'[]'::jsonb);
 if p_brief is null or length(trim(p_brief)) not between 1 and 5000 or p_answers is null or jsonb_typeof(p_answers)<>'array' then raise exception 'invalid_intake'; end if;
 if jsonb_array_length(p_answers)<>jsonb_array_length(requirements) or exists(select 1 from jsonb_array_elements(p_answers) a where jsonb_typeof(a)<>'string' or length(trim(a#>>'{}')) not between 1 and 2000) then raise exception 'incomplete_intake'; end if;
 select version into current_version from public.project_intakes where project_id=p.id;
 if coalesce(current_version,0) is distinct from p_expected_version then raise exception 'intake_changed'; end if;
 insert into public.project_intakes(project_id,brief,answers) values(p.id,trim(p_brief),p_answers)
 on conflict(project_id) do update set brief=excluded.brief,answers=excluded.answers,version=project_intakes.version+1,submitted_at=now(),reviewed_at=null,reviewed_by=null
 returning version into next_version;
 return next_version;
end $$;

create or replace function public.accept_project_intake(p_workspace uuid,p_actor uuid,p_project uuid,p_version integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into p from public.projects where id=p_project and workspace_id=p_workspace for update;
 if not found or p.status<>'onboarding' then return false; end if;
 update public.project_intakes set reviewed_at=now(),reviewed_by=p_actor where project_id=p.id and version=p_version and reviewed_at is null;
 if not found then return false; end if;
 update public.projects set status='in_production',updated_at=now() where id=p.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'project',p.id,'project.intake_accepted',jsonb_build_object('version',p_version));
 return true;
end $$;
revoke all on function public.submit_project_intake(text,text,jsonb,integer),public.accept_project_intake(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.submit_project_intake(text,text,jsonb,integer),public.accept_project_intake(uuid,uuid,uuid,integer) to service_role;
commit;


-- Source: 0018_delivery_release.sql
begin;
alter table public.deliverables drop constraint if exists deliverables_status_check;
alter table public.deliverables add constraint deliverables_status_check check(status in ('draft','in_review','approved','changes_requested'));
alter table public.deliverables add column if not exists mime_type text;
alter table public.deliverables add column if not exists file_size_bytes bigint;
revoke insert,update,delete on public.deliverables,public.projects,public.revision_requests from public,anon,authenticated;

create or replace function public.stage_project_deliverable(p_workspace uuid,p_actor uuid,p_project uuid,p_title text,p_path text,p_mime text,p_bytes integer)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; v int; result_id uuid; requirements jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into p from public.projects where id=p_project and workspace_id=p_workspace for update;
 if not found or p.status not in ('in_production','revision') then raise exception 'production_unavailable'; end if;
 if p_title is null or length(trim(p_title)) not between 1 and 300 or p_path is null or left(p_path,length(p_workspace::text||'/'||p_project::text||'/'))<>p_workspace::text||'/'||p_project::text||'/' or p_bytes is null or p_bytes not between 1 and 5242880 or p_mime is null or p_mime not in ('image/png','image/jpeg','image/webp','application/pdf','video/mp4') then raise exception 'invalid_deliverable'; end if;
 select coalesce(service_scope_snapshot->'deliverables','[]'::jsonb) into requirements from public.deals where id=p.deal_id and workspace_id=p.workspace_id and offer_code=p.offer_code;
 if jsonb_array_length(coalesce(requirements,'[]'::jsonb))>0 and not exists(select 1 from jsonb_array_elements_text(requirements) r where r=trim(p_title)) then raise exception 'deliverable_not_in_scope'; end if;
 select coalesce(max(version),0)+1 into v from public.deliverables where project_id=p.id and workspace_id=p.workspace_id and title=trim(p_title);
 insert into public.deliverables(workspace_id,project_id,title,storage_path,version,status,mime_type,file_size_bytes) values(p_workspace,p_project,trim(p_title),p_path,v,'draft',p_mime,p_bytes) returning id into result_id;
 return result_id;
end $$;

create or replace function public.publish_project_deliverables(p_workspace uuid,p_actor uuid,p_project uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.projects%rowtype; requirements jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into p from public.projects where id=p_project and workspace_id=p_workspace for update;
 if not found or p.status not in ('in_production','revision') then raise exception 'production_unavailable'; end if;
 select coalesce(service_scope_snapshot->'deliverables','[]'::jsonb) into requirements from public.deals where id=p.deal_id and workspace_id=p.workspace_id and offer_code=p.offer_code;
 if exists(select 1 from jsonb_array_elements_text(coalesce(requirements,'[]'::jsonb)) r where not exists(select 1 from public.deliverables d where d.project_id=p.id and d.workspace_id=p.workspace_id and d.title=r)) then raise exception 'scope_incomplete'; end if;
 if exists(select 1 from public.deliverables d where d.project_id=p.id and d.workspace_id=p.workspace_id and d.status='changes_requested' and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version)) then raise exception 'revision_incomplete'; end if;
 update public.deliverables d set status='in_review' where d.project_id=p.id and d.workspace_id=p.workspace_id and d.status='draft'
 and not exists(select 1 from public.deliverables n where n.project_id=d.project_id and n.title=d.title and n.version>d.version);
 if not found then raise exception 'no_new_deliverables'; end if;
 update public.projects set status='in_review',updated_at=now() where id=p.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'project',p.id,'project.deliverables_published','{}'::jsonb);
 return true;
end $$;
revoke all on function public.stage_project_deliverable(uuid,uuid,uuid,text,text,text,integer),public.publish_project_deliverables(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.stage_project_deliverable(uuid,uuid,uuid,text,text,text,integer),public.publish_project_deliverables(uuid,uuid,uuid) to service_role;
commit;


-- Source: 0019_specialist_evidence.sql
begin;
alter table public.agent_tasks add column if not exists evidence jsonb;
alter table public.agent_tasks add column if not exists evidence_at timestamptz;
-- Read-only, zero-token execution of a known internal specialist review.
-- A completed analysis is distinct from completion of the recommended action.
create or replace function public.run_specialist_review(p_workspace uuid,p_actor uuid,p_task uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare t public.agent_tasks%rowtype; w public.workspaces%rowtype; report jsonb; records jsonb:='[]'; n bigint:=0; collected bigint:=0; v_next_action text; day_local date; month_start timestamptz;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into t from public.agent_tasks where id=p_task and workspace_id=p_workspace for update;
 if not found or t.status not in ('queued','running') or t.review_kind is null then raise exception 'review_unavailable'; end if;
 select * into strict w from public.workspaces where id=p_workspace;
 day_local:=(now() at time zone w.timezone)::date;
 month_start:=date_trunc('month',day_local::timestamp) at time zone w.timezone;
 case t.review_kind
 when 'reply','qualified' then
  select count(*) into n from public.prospects where workspace_id=p_workspace and status=case when t.review_kind='reply' then 'replied' else 'qualified' end;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select id,company_name as label,coalesce(next_action,'Review prospect') as detail from public.prospects where workspace_id=p_workspace and status=case when t.review_kind='reply' then 'replied' else 'qualified' end order by next_action_at nulls last,created_at limit 20) r;
  v_next_action:='Review matching prospects in Pipeline or Prospects. No message or demo was generated.';
 when 'draft','reconcile' then
  select count(*) into n from public.messages where workspace_id=p_workspace and ((t.review_kind='draft' and status='draft' and (scheduled_for is null or scheduled_for<=now())) or (t.review_kind='reconcile' and status='sending' and updated_at<now()-interval '15 minutes'));
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select m.id,coalesce(p.company_name,'Prospect') as label,case when t.review_kind='draft' then 'Draft due for review' else 'Uncertain delivery — do not resend' end as detail from public.messages m join public.prospects p on p.id=m.prospect_id and p.workspace_id=m.workspace_id where m.workspace_id=p_workspace and ((t.review_kind='draft' and m.status='draft' and (m.scheduled_for is null or m.scheduled_for<=now())) or (t.review_kind='reconcile' and m.status='sending' and m.updated_at<now()-interval '15 minutes')) order by m.updated_at limit 20) r;
  v_next_action:='Review in Queue; verify uncertain delivery before any retry.';
 when 'overdue' then
  select count(*) into n from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<day_local;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select p.id,c.name as label,('Due '||p.due_on::text||' · '||p.status) as detail from public.projects p join public.clients c on c.id=p.client_id and c.workspace_id=p.workspace_id where p.workspace_id=p_workspace and p.status not in ('delivered','closed') and p.due_on<day_local order by p.due_on limit 20) r;
  v_next_action:='Review delivery deadlines and agree recovery priorities in Pipeline.';
 when 'renewal' then
  select count(*) into n from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select s.id,c.name as label,(s.status||' · period ends '||s.current_period_end::date::text) as detail from public.subscriptions s join public.clients c on c.id=s.client_id and c.workspace_id=s.workspace_id where s.workspace_id=p_workspace and s.status in ('active','trialing','past_due') and s.current_period_end<=now()+interval '7 days' order by s.current_period_end limit 20) r;
  v_next_action:='Verify recorded subscription periods against billing before renewal actions.';
 when 'gap' then
  select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0) into collected from public.payments where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
  n:=greatest(0,w.monthly_revenue_target_cents-collected);
  v_next_action:='Use verified delivery capacity in the revenue planner. Gap is in cents, not a forecast.';
 when 'cost' then
  select count(*) into n from public.offers where active and estimated_internal_cost_cents is null;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into records from (select code as id,name as label,'Missing approved cost estimate' as detail from public.offers where active and estimated_internal_cost_cents is null order by name limit 20) r;
  v_next_action:='Enter approved delivery estimates in Business Settings. Do not invent margins.';
 else raise exception 'unsupported_review';
 end case;
 report:=jsonb_build_object('kind',t.review_kind,'value',n,'unit',case when t.review_kind='gap' then 'cents' else 'records' end,'records',records,'nextAction',v_next_action,'capturedAt',now(),'collectedCents',case when t.review_kind='gap' then collected else null end);
 update public.agent_tasks set evidence=report,evidence_at=now(),updated_at=now() where id=t.id and workspace_id=p_workspace;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'agent_task',t.id,'agent.review_completed',jsonb_build_object('kind',t.review_kind,'value',n));
 return report;
end $$;
revoke all on function public.run_specialist_review(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.run_specialist_review(uuid,uuid,uuid) to service_role;
commit;


-- Source: 0020_daily_review_scheduler.sql
begin;
create table if not exists public.workspace_review_schedules (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 enabled boolean not null default false,
 local_hour integer not null default 8 check(local_hour between 0 and 23),
 configured_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 last_attempt_at timestamptz,
 last_attempt_day date,
 attempt_count integer not null default 0 check(attempt_count between 0 and 3),
 last_run_day date,
 last_run_at timestamptz,
 last_status text not null default 'never_run' check(last_status in ('never_run','succeeded','failed','owner_required')),
 last_error_code text
);
create table if not exists public.review_scheduler_health (
 singleton boolean primary key default true check(singleton),
 last_tick_at timestamptz not null,
 processed integer not null default 0
);
alter table public.workspace_review_schedules enable row level security;
alter table public.review_scheduler_health enable row level security;
revoke all on public.workspace_review_schedules,public.review_scheduler_health from public,anon,authenticated;
grant select,insert,update on public.workspace_review_schedules,public.review_scheduler_health to service_role;

create or replace function public.save_workspace_review_schedule(p_workspace uuid,p_actor uuid,p_enabled boolean,p_hour integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_enabled is null or p_hour is null or p_hour not between 0 and 23 then raise exception 'invalid_schedule'; end if;
 if not exists(select 1 from public.workspaces w join pg_timezone_names z on z.name=w.timezone where w.id=p_workspace) then raise exception 'invalid_timezone'; end if;
 insert into public.workspace_review_schedules(workspace_id,enabled,local_hour,configured_by)
 values(p_workspace,p_enabled,p_hour,p_actor)
 on conflict(workspace_id) do update set enabled=excluded.enabled,local_hour=excluded.local_hour,configured_by=excluded.configured_by,updated_at=now();
 return true;
end $$;

-- One bounded database-only worker tick. Never sends, buys, publishes or invokes a provider.
create or replace function public.run_due_workspace_reviews()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; task record; succeeded integer:=0; failed integer:=0; skipped integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('trinity-review-scheduler',0)) then return jsonb_build_object('succeeded',0,'failed',0,'skipped',0,'busy',true); end if;
 for r in
  select s.*, (now() at time zone w.timezone)::date as day_local
  from public.workspace_review_schedules s join public.workspaces w on w.id=s.workspace_id join pg_timezone_names z on z.name=w.timezone
  where s.enabled and extract(hour from now() at time zone w.timezone)>=s.local_hour
   and s.last_run_day is distinct from (now() at time zone w.timezone)::date
   and (s.last_attempt_day is distinct from (now() at time zone w.timezone)::date or s.attempt_count<3)
   and (s.last_attempt_at is null or s.last_attempt_at<=now()-interval '15 minutes')
  order by s.last_attempt_at nulls first,s.workspace_id limit 10 for update of s skip locked
 loop
  update public.workspace_review_schedules set last_attempt_at=now(),last_attempt_day=r.day_local,attempt_count=case when r.last_attempt_day=r.day_local then r.attempt_count+1 else 1 end where workspace_id=r.workspace_id;
  if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
   update public.workspace_review_schedules set enabled=false,last_status='owner_required',last_error_code=null where workspace_id=r.workspace_id;
   skipped:=skipped+1;
   continue;
  end if;
  begin
   perform public.run_daily_operations_review(r.workspace_id,r.configured_by);
   for task in select id from public.agent_tasks where workspace_id=r.workspace_id and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8
   loop
    perform public.run_specialist_review(r.workspace_id,r.configured_by,task.id);
   end loop;
   update public.workspace_review_schedules set last_run_day=r.day_local,last_run_at=now(),last_status='succeeded',last_error_code=null where workspace_id=r.workspace_id;
   succeeded:=succeeded+1;
  exception when others then
   update public.workspace_review_schedules set last_status='failed',last_error_code=sqlstate where workspace_id=r.workspace_id;
   failed:=failed+1;
  end;
 end loop;
 insert into public.review_scheduler_health(singleton,last_tick_at,processed) values(true,now(),succeeded+failed+skipped)
 on conflict(singleton) do update set last_tick_at=excluded.last_tick_at,processed=excluded.processed;
 return jsonb_build_object('succeeded',succeeded,'failed',failed,'skipped',skipped,'busy',false);
end $$;
revoke all on function public.save_workspace_review_schedule(uuid,uuid,boolean,integer),public.run_due_workspace_reviews() from public,anon,authenticated;
grant execute on function public.save_workspace_review_schedule(uuid,uuid,boolean,integer),public.run_due_workspace_reviews() to service_role;
commit;


-- Source: 0021_nexus_transactional_outcomes.sql
begin;
-- Completion is derived from persisted step states, never from a client claim.
create or replace function public.finish_nexus_graph(p_workspace uuid,p_graph uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n integer; pending integer; active integer; failed integer; waiting integer; total bigint; result_status text; summary text;
begin
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'running' then raise exception 'graph_not_running'; end if;
 select count(*),count(*) filter(where status in ('queued','awaiting_approval')),count(*) filter(where status='running'),count(*) filter(where status in ('failed','blocked','cancelled')),count(*) filter(where status='waiting_provider'),coalesce(sum(actual_cost_cents),0),
 string_agg('Step '||step_order||' ['||capability_id||' · '||status||']: '||coalesce(output_summary,'Not executed'),E'\n\n' order by step_order)
 into n,pending,active,failed,waiting,total,summary from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
 if n=0 or active>0 then raise exception 'execution_unresolved'; end if;
 if failed>0 then result_status:='failed';
 elsif waiting>0 then result_status:='waiting_provider';
 elsif pending=0 then result_status:='completed';
 else raise exception 'execution_unresolved'; end if;
 update public.nexus_task_graphs set status=result_status,actual_cost_cents=total,result_summary=summary,updated_at=now() where id=p_graph;
 -- For uncertain results keep the original spending reservation.
 if result_status='completed' then
  update public.budget_reservations set status='reconciled',actual_cents=total where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
 end if;
 return jsonb_build_object('status',result_status,'summary',summary);
end $$;

create or replace function public.cancel_unstarted_nexus_graph(p_workspace uuid,p_actor uuid,p_graph uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.mode<>'EXECUTE' or g.status<>'awaiting_approval' then return false; end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and status not in ('queued','awaiting_approval')) then return false; end if;
 update public.nexus_task_nodes set status='cancelled' where graph_id=p_graph and workspace_id=p_workspace;
 update public.nexus_task_graphs set status='cancelled',result_summary='Cancelled before execution.',updated_at=now() where id=p_graph;
 update public.budget_reservations set status='released' where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'nexus_graph',p_graph,'nexus.cancelled','{}');
 return true;
end $$;
revoke all on function public.finish_nexus_graph(uuid,uuid),public.cancel_unstarted_nexus_graph(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.finish_nexus_graph(uuid,uuid),public.cancel_unstarted_nexus_graph(uuid,uuid,uuid) to service_role;
commit;


-- Source: 0022_nexus_atomic_preparation.sql
begin;
-- Prepare the graph, nodes and budget as one transaction. An approval cannot
-- become visible before the budget reservation is ready.
create or replace function public.prepare_nexus_execution(p_workspace uuid,p_actor uuid,p_objective text,p_steps jsonb,p_context text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g uuid; s jsonb; n integer:=0; cents bigint:=0; approval boolean:=false; reserve_result jsonb; v_status text;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_objective is null or length(trim(p_objective)) not between 1 and 4000 or p_context is null or length(p_context)>30000 or jsonb_typeof(p_steps) is distinct from 'array' then raise exception 'invalid_plan'; end if;
 if jsonb_array_length(p_steps) not between 1 and 20 then raise exception 'invalid_plan'; end if;
 for s in select value from jsonb_array_elements(p_steps)
 loop
  n:=n+1;
  if jsonb_typeof(s) is distinct from 'object'
   or (s->>'stepOrder')::int is distinct from n
   or coalesce(s->>'capabilityId','') not in ('deterministic_engine','neokens_inference','ltx_video','fal_image','apify_research','framer_web','ghl_crm','gmail_inbox','stripe_billing','n8n_workflows')
   or coalesce(length(s->>'assignedAgent'),0) not between 1 and 100
   or coalesce(length(s->>'description'),0) not between 1 and 2000
   or coalesce((s->>'tier')::int,-1) not between 0 and 4
   or coalesce((s->>'estimatedCostCents')::int,-1) not between 0 and 10000000
   or jsonb_typeof(s->'requiresApproval') is distinct from 'boolean'
   then raise exception 'invalid_step'; end if;
  cents:=cents+(s->>'estimatedCostCents')::int;
  approval:=approval or (s->>'requiresApproval')::boolean or (s->>'capabilityId') in ('ltx_video','framer_web','ghl_crm','gmail_inbox','stripe_billing');
 end loop;
 v_status:=case when approval then 'awaiting_approval' else 'running' end;
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status,estimated_cost_cents,requires_approval,plan_summary)
 values(p_workspace,trim(p_objective),'EXECUTE',v_status,cents,approval,jsonb_build_object('steps',p_steps,'context',p_context)) returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,step_order,capability_id,assigned_agent,tier,status,input_summary,estimated_cost_cents)
 select p_workspace,g,(x->>'stepOrder')::int,x->>'capabilityId',x->>'assignedAgent',(x->>'tier')::int,case when approval then 'awaiting_approval' else 'queued' end,x->>'description',(x->>'estimatedCostCents')::int
 from jsonb_array_elements(p_steps) x;
 reserve_result:=public.reserve_nexus_budget(p_workspace,g,cents::int);
 if reserve_result->>'reserved' is distinct from 'true' then raise exception 'budget_gate_blocked: %',coalesce(reserve_result->>'reason','unknown'); end if;
 return jsonb_build_object('graphId',g,'status',v_status,'estimatedCents',cents,'requiresApproval',approval);
end $$;
revoke all on function public.prepare_nexus_execution(uuid,uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.prepare_nexus_execution(uuid,uuid,text,jsonb,text) to service_role;
commit;


-- Source: 0023_cinema_reference_profiles.sql
begin;
create table if not exists public.brand_reference_profiles (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 brand_id uuid,
 storage_path text not null unique,
 file_name text not null,
 width integer not null check(width between 1 and 20000),
 height integer not null check(height between 1 and 20000),
 palette text[] not null check(cardinality(palette) between 1 and 6),
 brightness integer not null check(brightness between 0 and 255),
 created_at timestamptz not null default now(),
 foreign key(brand_id,user_id) references public.customer_brands(id,user_id)
);
alter table public.brand_reference_profiles enable row level security;
revoke all on public.brand_reference_profiles from public,anon,authenticated;
grant select,insert,update,delete on public.brand_reference_profiles to service_role;
alter table public.video_production_bibles add column if not exists brand_id uuid;
alter table public.video_production_bibles add column if not exists revision integer not null default 1;
alter table public.video_production_bibles add column if not exists reference_ids uuid[] not null default '{}';
alter table public.video_production_bibles drop constraint if exists video_bible_brand_owner_fkey;
alter table public.video_production_bibles add constraint video_bible_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
revoke insert,update,delete on public.video_production_bibles from public,anon,authenticated;
commit;


-- Source: 0024_provider_and_commercial_recovery.sql
begin;
alter table public.nexus_task_nodes add column if not exists provider_request_id text;
alter table public.nexus_task_nodes add column if not exists provider_model_id text;
alter table public.nexus_task_nodes add column if not exists provider_observation jsonb;
alter table public.nexus_task_nodes add column if not exists provider_checked_at timestamptz;
-- Never infer an external completion from a handoff or replay a submission.
-- Keep unknown provider costs reserved until independently reconciled.
create or replace function public.record_nexus_provider_observation(p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_request text,p_observation jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' then return false; end if;
 select * into n from public.nexus_task_nodes where id=p_node and graph_id=p_graph and workspace_id=p_workspace for update;
 if not found or n.status<>'waiting_provider' or n.provider_request_id is distinct from p_request or p_request is null or n.capability_id not in ('ltx_video','fal_image') then return false; end if;
 if jsonb_typeof(p_observation) is distinct from 'object' or coalesce(p_observation->>'state','') not in ('pending','result_available','provider_failed','unknown') then raise exception 'invalid_observation'; end if;
 if n.provider_observation->>'state' in ('result_available','provider_failed') then return false; end if;
 update public.nexus_task_nodes set provider_observation=p_observation,provider_checked_at=now() where id=n.id;
 return true;
end $$;
revoke all on function public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb) to service_role;

-- Commercial assistant: prepare a bounded batch of drafts for existing,
-- qualified prospects with verified ready demos and published email channels.
-- No external request, automatic sending or invented demo is permitted.
create or replace function public.prepare_commercial_drafts(p_workspace uuid,p_actor uuid,p_limit integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r record; created_count integer:=0; allowed_count integer; existing_count integer;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_limit'; end if;
 perform pg_advisory_xact_lock(hashtextextended('commercial-drafts:'||p_workspace::text,0));
 select * into strict w from public.workspaces where id=p_workspace;
 select count(*) into existing_count from public.messages where workspace_id=p_workspace and status in ('draft','approved','sending');
 allowed_count:=greatest(0,least(p_limit,w.daily_demo_quota,w.daily_send_cap-existing_count));
 for r in
 select p.id as prospect_id,p.company_name,d.id as demo_id,c.id as channel_id
 from public.prospects p
 join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11
 join lateral(select id from public.demos where prospect_id=p.id and workspace_id=p.workspace_id and status='ready' and storage_path is not null and quality_score>=0.8 order by created_at desc limit 1)d on true
 join lateral(select id,value from public.contact_channels c where c.prospect_id=p.id and c.workspace_id=p.workspace_id and c.kind='email' and c.value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and c.source_url like 'https://%' and not exists(select 1 from public.suppression_list s where s.workspace_id=p_workspace and s.value in (lower(c.value),split_part(lower(c.value),'@',2))) order by c.created_at limit 1)c on true
 where p.workspace_id=p_workspace and p.status='demo_ready' and not exists(select 1 from public.messages m where m.workspace_id=p_workspace and m.prospect_id=p.id)
 order by q.total desc,p.created_at,p.id limit allowed_count for update of p skip locked
 loop
 insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,subject,body,status)
 values(p_workspace,r.prospect_id,r.channel_id,r.demo_id,gen_random_uuid(),0,'Creative concept for '||left(regexp_replace(r.company_name,'[[:cntrl:]]',' ','g'),120),'Hi, we prepared a speculative creative concept for your business. If you are interested, we would be happy to share the direction and discuss whether it fits your goals. No obligation.','draft');
 created_count:=created_count+1;
 end loop;
 insert into public.events(workspace_id,actor,entity,type,payload) values(p_workspace,'user:'||p_actor::text,'workspace','commercial.drafts_prepared',jsonb_build_object('created',created_count));
 return jsonb_build_object('created',created_count,'remainingQueueCapacity',greatest(0,w.daily_send_cap-existing_count-created_count));
end $$;
revoke all on function public.prepare_commercial_drafts(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.prepare_commercial_drafts(uuid,uuid,integer) to service_role;
revoke insert,update,delete on public.messages from public,anon,authenticated;
commit;


-- Source: 0025_cinema_scene_render_jobs.sql
begin;
alter table public.studio_jobs add column if not exists cinema_bible_id uuid references public.video_production_bibles(id) on delete restrict;
alter table public.studio_jobs add column if not exists cinema_scene_number int;
alter table public.studio_jobs add column if not exists cinema_plan_revision int;
create unique index if not exists studio_cinema_scene_version_once on public.studio_jobs(cinema_bible_id,cinema_scene_number,cinema_plan_revision) where cinema_bible_id is not null;
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text;
begin
 if not exists(select 1 from public.customer_access_grants where user_id=p_user and plan_slug in ('director','studio') and expires_at>now()) then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and cinema_plan_revision=p_revision) then raise exception 'scene_already_submitted'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',5,'running',b.id,p_scene,p_revision) returning id into j;
 if not public.reserve_studio_credits(p_user,j,5) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;
revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) to service_role;
commit;


-- Source: 0026_scheduled_commercial_preparation.sql
begin;
alter table public.workspace_review_schedules add column if not exists commercial_drafts_enabled boolean not null default false;
alter table public.workspace_review_schedules add column if not exists commercial_draft_limit integer not null default 5 check(commercial_draft_limit between 1 and 5);
alter table public.workspace_review_schedules add column if not exists last_drafts_created integer;
alter table public.workspace_review_schedules add column if not exists last_drafts_at timestamptz;
create or replace function public.save_commercial_draft_schedule(p_workspace uuid,p_actor uuid,p_enabled boolean,p_limit integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_enabled is null or p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_schedule'; end if;
 -- Saving draft preferences does not start the scheduler.
 insert into public.workspace_review_schedules(workspace_id,configured_by,commercial_drafts_enabled,commercial_draft_limit)
 values(p_workspace,p_actor,p_enabled,p_limit)
 on conflict(workspace_id) do update set commercial_drafts_enabled=excluded.commercial_drafts_enabled,commercial_draft_limit=excluded.commercial_draft_limit,configured_by=excluded.configured_by,updated_at=now();
 return true;
end $$;
create or replace function public.run_due_workspace_reviews()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; task record; succeeded integer:=0; failed integer:=0; skipped integer:=0; draft_result jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('trinity-review-scheduler',0)) then return jsonb_build_object('succeeded',0,'failed',0,'skipped',0,'busy',true); end if;
 for r in
  select s.*, (now() at time zone w.timezone)::date as day_local
  from public.workspace_review_schedules s join public.workspaces w on w.id=s.workspace_id join pg_timezone_names z on z.name=w.timezone
  where s.enabled and extract(hour from now() at time zone w.timezone)>=s.local_hour
   and s.last_run_day is distinct from (now() at time zone w.timezone)::date
   and (s.last_attempt_day is distinct from (now() at time zone w.timezone)::date or s.attempt_count<3)
   and (s.last_attempt_at is null or s.last_attempt_at<=now()-interval '15 minutes')
  order by s.last_attempt_at nulls first,s.workspace_id limit 10 for update of s skip locked
 loop
  update public.workspace_review_schedules set last_attempt_at=now(),last_attempt_day=r.day_local,attempt_count=case when r.last_attempt_day=r.day_local then r.attempt_count+1 else 1 end where workspace_id=r.workspace_id;
  if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
   update public.workspace_review_schedules set enabled=false,last_status='owner_required',last_error_code=null where workspace_id=r.workspace_id;
   skipped:=skipped+1;
   continue;
  end if;
  begin
   perform public.run_daily_operations_review(r.workspace_id,r.configured_by);
   for task in select id from public.agent_tasks where workspace_id=r.workspace_id and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8
   loop
    perform public.run_specialist_review(r.workspace_id,r.configured_by,task.id);
   end loop;
   if r.commercial_drafts_enabled then
    draft_result:=public.prepare_commercial_drafts(r.workspace_id,r.configured_by,r.commercial_draft_limit);
    update public.workspace_review_schedules set last_drafts_created=(draft_result->>'created')::int,last_drafts_at=now() where workspace_id=r.workspace_id;
   end if;
   update public.workspace_review_schedules set last_run_day=r.day_local,last_run_at=now(),last_status='succeeded',last_error_code=null where workspace_id=r.workspace_id;
   succeeded:=succeeded+1;
  exception when others then
   update public.workspace_review_schedules set last_status='failed',last_error_code=sqlstate where workspace_id=r.workspace_id;
   failed:=failed+1;
  end;
 end loop;
 insert into public.review_scheduler_health(singleton,last_tick_at,processed) values(true,now(),succeeded+failed+skipped)
 on conflict(singleton) do update set last_tick_at=excluded.last_tick_at,processed=excluded.processed;
 return jsonb_build_object('succeeded',succeeded,'failed',failed,'skipped',skipped,'busy',false);
end $$;

revoke all on function public.save_commercial_draft_schedule(uuid,uuid,boolean,integer),public.run_due_workspace_reviews() from public,anon,authenticated;
grant execute on function public.save_commercial_draft_schedule(uuid,uuid,boolean,integer),public.run_due_workspace_reviews() to service_role;
commit;


-- Source: 0027_nexus_provider_resolution.sql
begin;
alter table public.nexus_task_nodes add column if not exists provider_cost_cents integer check(provider_cost_cents>=0);
alter table public.nexus_task_nodes add column if not exists provider_reconciled_at timestamptz;
alter table public.nexus_task_nodes add column if not exists provider_reconciled_by uuid references auth.users(id);
alter table public.nexus_task_nodes add column if not exists provider_cost_evidence text;
create or replace function public.reserve_nexus_budget(p_workspace uuid,p_graph uuid,p_cents integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare cfg public.neokens_gateway_config%rowtype; reserved bigint; spent bigint; provider_spent bigint; rid uuid; period_start timestamptz; lim integer;
begin
 if p_cents is null or p_cents < 0 then return jsonb_build_object('reserved',false,'reason','invalid_cost'); end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select * into cfg from public.neokens_gateway_config where workspace_id=p_workspace for update;
 if not found or cfg.daily_limit_cents=0 or cfg.weekly_limit_cents=0 or cfg.monthly_limit_cents=0 then return jsonb_build_object('reserved',false,'reason','budget_disabled_or_unconfigured'); end if;
 if p_graph is not null and not exists(select 1 from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace) then return jsonb_build_object('reserved',false,'reason','invalid_graph'); end if;
 select coalesce(sum(reserved_cents),0) into reserved from public.budget_reservations where workspace_id=p_workspace and status='reserved';
 for period_start,lim in select * from (values (date_trunc('day',now(),'UTC'),cfg.daily_limit_cents),(date_trunc('week',now(),'UTC'),cfg.weekly_limit_cents),(date_trunc('month',now(),'UTC'),cfg.monthly_limit_cents)) as periods(start_at,cap)
 loop
 select coalesce(sum(coalesce(actual_cost_usd_cents,estimated_cost_usd_cents,0)),0) into spent from public.ai_execution_logs where workspace_id=p_workspace and created_at>=period_start;
 select coalesce(sum(provider_cost_cents),0) into provider_spent from public.nexus_task_nodes where workspace_id=p_workspace and provider_reconciled_at>=period_start;
 if spent+provider_spent+reserved+p_cents>lim then return jsonb_build_object('reserved',false,'reason','budget_limit_exceeded'); end if;
 end loop;
 if p_cents=0 then return jsonb_build_object('reserved',true); end if;
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents,status) values(p_workspace,p_graph,p_cents,'reserved') returning id into rid;
 return jsonb_build_object('reserved',true,'reservationId',rid);
end;
$$;
revoke all on function public.reserve_nexus_budget(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_nexus_budget(uuid,uuid,integer) to service_role;

create or replace function public.resolve_nexus_provider_result(p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_cost integer,p_evidence text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype; v_state text; v_total bigint;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_cost is null or p_cost not between 0 and 100000000 or p_evidence is null or length(trim(p_evidence)) not between 3 and 500 then raise exception 'cost_evidence_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' then raise exception 'graph_unavailable'; end if;
 select * into n from public.nexus_task_nodes where id=p_node and workspace_id=p_workspace and graph_id=p_graph for update;
 if not found or n.status<>'waiting_provider' or n.provider_reconciled_at is not null then raise exception 'node_unavailable'; end if;
 v_state:=n.provider_observation->>'state';
 if coalesce(v_state,'') not in ('result_available','provider_failed') then raise exception 'terminal_provider_evidence_required'; end if;
 if v_state='result_available' and coalesce(n.provider_observation->>'resultUrl','') not like 'https://%' then raise exception 'result_required'; end if;
 if exists(select 1 from public.nexus_task_nodes x where x.graph_id=p_graph and x.workspace_id=p_workspace and x.id<>p_node and (x.status not in ('completed','queued','awaiting_approval') or (x.step_order<n.step_order and (x.status<>'completed' or x.actual_cost_cents is null)) or (x.step_order>n.step_order and x.status='completed'))) then raise exception 'unresolved_dependency'; end if;
 update public.nexus_task_nodes set status=case when v_state='result_available' then 'completed' else 'failed' end,actual_cost_cents=p_cost,provider_cost_cents=p_cost,provider_cost_evidence=trim(p_evidence),provider_reconciled_at=now(),provider_reconciled_by=p_actor,output_summary=coalesce(output_summary,'')||' · Provider outcome recorded; owner confirmed cost.' where id=n.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'nexus_node',n.id,'nexus.provider_reconciled',jsonb_build_object('state',v_state,'cost_cents',p_cost,'evidence',trim(p_evidence)));
 if v_state='provider_failed' then
  update public.nexus_task_nodes set status='cancelled' where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval');
  select coalesce(sum(actual_cost_cents),0) into v_total from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
  update public.nexus_task_graphs set status='failed',actual_cost_cents=v_total,result_summary='Provider reported failure; documented cost reconciled. Unstarted steps cancelled.',updated_at=now() where id=p_graph;
  update public.budget_reservations set status='reconciled',actual_cents=v_total where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
  return jsonb_build_object('status','failed','summary','Provider failure recorded. Unstarted steps cancelled.');
 end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval')) then
  update public.nexus_task_graphs set result_summary='Provider result accepted. Remaining steps require explicit continuation.',updated_at=now() where id=p_graph;
  return jsonb_build_object('status','waiting_provider','summary','Result accepted. Continue remaining steps when ready.');
 end if;
 update public.nexus_task_graphs set status='running',updated_at=now() where id=p_graph;
 return public.finish_nexus_graph(p_workspace,p_graph);
end $$;
create or replace function public.claim_nexus_remaining(p_workspace uuid,p_actor uuid,p_graph uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; steps jsonb; required_cents bigint; reserved_cents_total bigint; budget jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' or g.mode<>'EXECUTE' or (g.requires_approval and g.approved_at is null) then raise exception 'graph_unavailable'; end if;
 if exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and (status not in ('completed','queued','awaiting_approval') or (status='completed' and actual_cost_cents is null))) then raise exception 'unresolved_dependency'; end if;
 if not exists(select 1 from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and provider_reconciled_at is not null) then raise exception 'no_reconciled_result'; end if;
 select jsonb_agg(jsonb_build_object('stepOrder',step_order,'capabilityId',capability_id,'assignedAgent',assigned_agent,'tier',tier,'requiresApproval',g.requires_approval,'estimatedCostCents',estimated_cost_cents,'description',input_summary) order by step_order) into steps from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace and status in ('queued','awaiting_approval');
 if steps is null then raise exception 'no_remaining_steps'; end if;
 if exists(select 1 from public.nexus_task_nodes x join public.nexus_task_nodes y on y.graph_id=x.graph_id and y.workspace_id=x.workspace_id where x.graph_id=p_graph and x.workspace_id=p_workspace and x.status in ('queued','awaiting_approval') and y.status='completed' and y.step_order>x.step_order) then raise exception 'invalid_step_order'; end if;
 select coalesce(sum(case when status='completed' then actual_cost_cents else estimated_cost_cents end),0) into required_cents from public.nexus_task_nodes where graph_id=p_graph and workspace_id=p_workspace;
 select coalesce(sum(reserved_cents),0) into reserved_cents_total from public.budget_reservations where graph_id=p_graph and workspace_id=p_workspace and status='reserved';
 if required_cents>reserved_cents_total then raise exception 'reservation_insufficient'; end if;
 budget:=public.reserve_nexus_budget(p_workspace,p_graph,0);
 if budget->>'reserved' is distinct from 'true' then raise exception 'budget_gate_blocked'; end if;
 update public.nexus_task_graphs set status='running',updated_at=now() where id=p_graph;
 return jsonb_build_object('objective',g.objective,'context',coalesce(g.plan_summary->>'context','No saved context. Do not invent business facts.'),'steps',steps);
end $$;
revoke all on function public.resolve_nexus_provider_result(uuid,uuid,uuid,uuid,integer,text),public.claim_nexus_remaining(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.resolve_nexus_provider_result(uuid,uuid,uuid,uuid,integer,text),public.claim_nexus_remaining(uuid,uuid,uuid) to service_role;
commit;


-- Source: 0028_visual_reference_semantics.sql
begin;
alter table public.brand_reference_profiles add column if not exists semantic_analysis jsonb;
alter table public.brand_reference_profiles add column if not exists analysis_model text;
alter table public.brand_reference_profiles add column if not exists analyzed_at timestamptz;
alter table public.brand_reference_profiles add column if not exists analysis_job_id uuid references public.studio_jobs(id);
alter table public.brand_reference_profiles add column if not exists analysis_status text not null default 'not_started' check(analysis_status in ('not_started','running','completed','needs_review'));
alter table public.brand_reference_profiles add column if not exists use_in_context boolean not null default false;
create or replace function public.prepare_visual_reference_analysis(p_user uuid,p_reference uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.brand_reference_profiles%rowtype; j uuid;
begin
 select * into r from public.brand_reference_profiles where id=p_reference and user_id=p_user for update;
 if not found or r.analysis_job_id is not null or r.analysis_status<>'not_started' then raise exception 'reference_unavailable_or_already_analyzed'; end if;
 if left(r.storage_path,length(p_user::text||'/'||coalesce(r.brand_id::text,'primary')||'/'))<>p_user::text||'/'||coalesce(r.brand_id::text,'primary')||'/' then raise exception 'invalid_reference_path'; end if;
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status)
 values(p_user,r.brand_id,'Visual Reference Analysis','Inspect saved reference image','openai/gpt-6.1-sol','lovable_gateway',1,'running') returning id into j;
 if not public.reserve_studio_credits(p_user,j,1) then raise exception 'insufficient_credits'; end if;
 update public.brand_reference_profiles set analysis_job_id=j,analysis_status='running' where id=r.id;
 return j;
end $$;
create or replace function public.finish_visual_reference_analysis(p_user uuid,p_reference uuid,p_job uuid,p_result jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if jsonb_typeof(p_result) is distinct from 'object' or length(p_result::text)>12000 or not (p_result ?& array['subjects','materials','lighting','composition','creativeDirection','limitations']) then raise exception 'invalid_analysis'; end if;
 update public.brand_reference_profiles set semantic_analysis=p_result,analysis_model='openai/gpt-6.1-sol',analyzed_at=now(),analysis_status='completed'
 where id=p_reference and user_id=p_user and analysis_job_id=p_job and analysis_status='running';
 if not found then return false; end if;
 update public.studio_jobs set status='succeeded',output_text=p_result::text,updated_at=now() where id=p_job and user_id=p_user and status='running';
 if not found then raise exception 'analysis_job_unavailable'; end if;
 return true;
end $$;
revoke all on function public.prepare_visual_reference_analysis(uuid,uuid),public.finish_visual_reference_analysis(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.prepare_visual_reference_analysis(uuid,uuid),public.finish_visual_reference_analysis(uuid,uuid,uuid,jsonb) to service_role;
commit;


-- Source: 0029_legacy_reference_profiles.sql
begin;
create or replace function public.prepare_visual_reference_analysis(p_user uuid,p_reference uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.brand_reference_profiles%rowtype; j uuid;
begin
 select * into r from public.brand_reference_profiles where id=p_reference and user_id=p_user for update;
 if not found or r.analysis_job_id is not null or r.analysis_status<>'not_started' then raise exception 'reference_unavailable_or_already_analyzed'; end if;
 if split_part(r.storage_path,'/',1)<>p_user::text or r.storage_path ~ '(^|/)(\.|\.\.)(/|$)' or not (case when r.brand_id is null then cardinality(string_to_array(r.storage_path,'/'))=2 or (cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)='primary') else cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)=r.brand_id::text end) then raise exception 'invalid_reference_path'; end if;
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status)
 values(p_user,r.brand_id,'Visual Reference Analysis','Inspect saved reference image','openai/gpt-6.1-sol','lovable_gateway',1,'running') returning id into j;
 if not public.reserve_studio_credits(p_user,j,1) then raise exception 'insufficient_credits'; end if;
 update public.brand_reference_profiles set analysis_job_id=j,analysis_status='running' where id=r.id;
 return j;
end $$;

revoke all on function public.prepare_visual_reference_analysis(uuid,uuid) from public,anon,authenticated;
grant execute on function public.prepare_visual_reference_analysis(uuid,uuid) to service_role;
commit;


-- Source: 0030_cinema_stable_scene_versions.sql
begin;
alter table public.studio_jobs add column if not exists cinema_render_snapshot jsonb;
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text; v_snapshot jsonb;
begin
 if not exists(select 1 from public.customer_access_grants where user_id=p_user and plan_slug in ('director','studio') and expires_at>now()) then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 v_snapshot:=jsonb_build_object('prompt',s->>'prompt','durationSec',s->'durationSec','aspectRatio',b.aspect_ratio);
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and (cinema_plan_revision=p_revision or cinema_render_snapshot=v_snapshot or (cinema_render_snapshot is null and prompt=s->>'prompt'))) then raise exception 'scene_already_submitted'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',5,'running',b.id,p_scene,p_revision,v_snapshot) returning id into j;
 if not public.reserve_studio_credits(p_user,j,5) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;

revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) to service_role;
commit;


-- Source: 0031_authoritative_catalogue_prices.sql
begin;
alter table public.offers add column if not exists catalogue_revision integer not null default 1;
alter table public.plans add column if not exists catalogue_revision integer not null default 1;
create or replace function public.bump_catalogue_revision() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 new.catalogue_revision:=old.catalogue_revision+1;
 return new;
end $$;
drop trigger if exists bump_offer_revision on public.offers;
create trigger bump_offer_revision before update on public.offers for each row execute function public.bump_catalogue_revision();
drop trigger if exists bump_plan_revision on public.plans;
create trigger bump_plan_revision before update on public.plans for each row execute function public.bump_catalogue_revision();
create table if not exists public.studio_credit_prices (
 operation text primary key,
 credits integer not null check(credits between 1 and 1000),
 revision integer not null default 1,
 updated_at timestamptz not null default now()
);
alter table public.studio_credit_prices enable row level security;
revoke all on public.studio_credit_prices from public,anon,authenticated;
grant select,insert,update on public.studio_credit_prices to service_role;
insert into public.studio_credit_prices(operation,credits) values
 ('AI Creative Director',1),('Creative Director',1),('Campaign Studio',2),('Social Studio',1),('Website Studio',2),('Image Studio',3),('Cinema Studio',5),('Sound Lab',3),('3D Studio',4),('Cinema Scene Render',5),('Visual Reference Analysis',1) on conflict do nothing;
create or replace function public.guard_studio_credit_price() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_cost integer;
begin
 select credits into v_cost from public.studio_credit_prices where operation=case when new.cinema_bible_id is not null then 'Cinema Scene Render' else new.studio end for share;
 if not found or new.estimated_credits is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 return new;
end $$;
drop trigger if exists guard_studio_credit_price on public.studio_jobs;
create trigger guard_studio_credit_price before insert on public.studio_jobs for each row execute function public.guard_studio_credit_price();
drop function public.prepare_cinema_scene_render(uuid,uuid,integer,integer);
drop function public.prepare_visual_reference_analysis(uuid,uuid);
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer,p_expected integer default 5)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text; v_snapshot jsonb; v_cost integer;
begin
 if not exists(select 1 from public.customer_access_grants where user_id=p_user and plan_slug in ('director','studio') and expires_at>now()) then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 v_snapshot:=jsonb_build_object('prompt',s->>'prompt','durationSec',s->'durationSec','aspectRatio',b.aspect_ratio);
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and (cinema_plan_revision=p_revision or cinema_render_snapshot=v_snapshot or (cinema_render_snapshot is null and prompt=s->>'prompt'))) then raise exception 'scene_already_submitted'; end if;
 select credits into strict v_cost from public.studio_credit_prices where operation='Cinema Scene Render' for share;
 if p_expected is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',v_cost,'running',b.id,p_scene,p_revision,v_snapshot) returning id into j;
 if not public.reserve_studio_credits(p_user,j,v_cost) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;


create or replace function public.prepare_visual_reference_analysis(p_user uuid,p_reference uuid,p_expected integer default 1)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.brand_reference_profiles%rowtype; j uuid; v_cost integer;
begin
 select * into r from public.brand_reference_profiles where id=p_reference and user_id=p_user for update;
 if not found or r.analysis_job_id is not null or r.analysis_status<>'not_started' then raise exception 'reference_unavailable_or_already_analyzed'; end if;
 if split_part(r.storage_path,'/',1)<>p_user::text or r.storage_path ~ '(^|/)(\.|\.\.)(/|$)' or not (case when r.brand_id is null then cardinality(string_to_array(r.storage_path,'/'))=2 or (cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)='primary') else cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)=r.brand_id::text end) then raise exception 'invalid_reference_path'; end if;
 select credits into strict v_cost from public.studio_credit_prices where operation='Visual Reference Analysis' for share;
 if p_expected is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status)
 values(p_user,r.brand_id,'Visual Reference Analysis','Inspect saved reference image','openai/gpt-6.1-sol','lovable_gateway',v_cost,'running') returning id into j;
 if not public.reserve_studio_credits(p_user,j,v_cost) then raise exception 'insufficient_credits'; end if;
 update public.brand_reference_profiles set analysis_job_id=j,analysis_status='running' where id=r.id;
 return j;
end $$;


revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer),public.prepare_visual_reference_analysis(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer),public.prepare_visual_reference_analysis(uuid,uuid,integer) to service_role;
create or replace function public.update_studio_credit_price(p_workspace uuid,p_actor uuid,p_operation text,p_credits integer,p_revision integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_credits is null or p_credits not between 1 and 1000 then raise exception 'invalid_credit_price'; end if;
 update public.studio_credit_prices set credits=p_credits,revision=revision+1,updated_at=now() where operation=p_operation and revision=p_revision;
 if not found then return false; end if;
 -- The server additionally checks the designated platform-owner identity.
 insert into public.events(workspace_id,actor,entity,type,payload) values(p_workspace,'user:'||p_actor::text,'catalogue','studio.credit_price_changed',jsonb_build_object('operation',p_operation,'credits',p_credits));
 return true;
end $$;
revoke all on function public.update_studio_credit_price(uuid,uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.update_studio_credit_price(uuid,uuid,text,integer,integer) to service_role;
commit;


-- Source: 0032_brand_knowledge_versions.sql
begin;
create table if not exists public.brand_knowledge_versions (
 user_id uuid not null references auth.users(id) on delete cascade,
 brand_id uuid,
 brand_key text not null,
 revision integer not null check(revision>0),
 facts jsonb not null,
 created_at timestamptz not null default now(),
 primary key(user_id,brand_key,revision),
 foreign key(brand_id,user_id) references public.customer_brands(id,user_id) on delete cascade,
 check(brand_key=coalesce(brand_id::text,'primary')),
 check(jsonb_typeof(facts)='array' and jsonb_array_length(facts)<=12 and length(facts::text)<=30000)
);
alter table public.brand_knowledge_versions enable row level security;
revoke all on public.brand_knowledge_versions from public,anon,authenticated;
grant select,insert on public.brand_knowledge_versions to service_role;
alter table public.studio_jobs add column if not exists dna_knowledge_revision integer;
alter table public.video_production_bibles add column if not exists dna_knowledge_revision integer;

create or replace function public.save_brand_knowledge(p_user uuid,p_brand uuid,p_revision integer,p_facts jsonb)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare k text:=coalesce(p_brand::text,'primary'); v integer; f jsonb;
begin
 if not exists(select 1 from auth.users where id=p_user) then raise exception 'brand_unavailable'; end if;
 if p_brand is not null and not exists(select 1 from public.customer_brands where id=p_brand and user_id=p_user) then raise exception 'brand_unavailable'; end if;
 if p_brand is null and not exists(select 1 from public.brand_dna where user_id=p_user) then raise exception 'brand_unavailable'; end if;
 if p_facts is null or jsonb_typeof(p_facts)<>'array' then raise exception 'invalid_knowledge'; end if;
 if jsonb_array_length(p_facts)>12 or length(p_facts::text)>30000 then raise exception 'invalid_knowledge'; end if;
 for f in select value from jsonb_array_elements(p_facts) loop
  if jsonb_typeof(f)<>'object' or coalesce(f->>'layer','') not in ('business','brand','audience','product','visual','cinematic','website','marketing','commercial','competitive','creative_memory','performance')
   or coalesce(f->>'status','') not in ('confirmed','suggested')
   or coalesce(length(trim(f->>'text')),0) not between 1 and 1500
   or coalesce(length(trim(f->>'source')),0) not between 1 and 500 then raise exception 'invalid_knowledge'; end if;
 end loop;
 if (select count(distinct value->>'layer') from jsonb_array_elements(p_facts))<>jsonb_array_length(p_facts) then raise exception 'duplicate_layer'; end if;
 perform pg_advisory_xact_lock(hashtextextended('brand-knowledge:'||p_user::text||':'||k,0));
 select coalesce(max(revision),0) into v from public.brand_knowledge_versions where user_id=p_user and brand_key=k;
 if p_revision is distinct from v then raise exception 'knowledge_changed'; end if;
 insert into public.brand_knowledge_versions(user_id,brand_id,brand_key,revision,facts) values(p_user,p_brand,k,v+1,p_facts);
 return v+1;
end $$;
revoke all on function public.save_brand_knowledge(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_brand_knowledge(uuid,uuid,integer,jsonb) to service_role;
commit;


-- Source: 0033_muse_business_actions.sql
begin;
-- Exact aggregates in workspace-local time; no provider call, no inferred MRR.
create or replace function public.get_muse_business_snapshot(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; local_day date; month_start timestamptz; day_start timestamptz; collected bigint; replies bigint; drafts bigint; uncertain bigint; overdue bigint; renewals bigint; qualified bigint; sends bigint; pending_graphs bigint; missing_cost bigint;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into strict w from public.workspaces where id=p_workspace;
 local_day:=(now() at time zone w.timezone)::date;
 month_start:=date_trunc('month',local_day::timestamp) at time zone w.timezone;
 day_start:=local_day::timestamp at time zone w.timezone;
 select coalesce(sum(amount_usd_cents::bigint-refunded_usd_cents),0) into collected from public.payments where workspace_id=p_workspace and paid_at>=month_start and paid_at<=now();
 select count(*) into replies from public.prospects where workspace_id=p_workspace and status='replied';
 select count(*) into qualified from public.prospects where workspace_id=p_workspace and status='qualified';
 select count(*) into drafts from public.messages where workspace_id=p_workspace and status='draft' and (scheduled_for is null or scheduled_for<=now());
 select count(*) into uncertain from public.messages where workspace_id=p_workspace and status='sending' and updated_at<now()-interval '15 minutes';
 select count(*) into sends from public.messages where workspace_id=p_workspace and status='sent' and sent_at>=day_start and sent_at<=now();
 select count(*) into overdue from public.projects where workspace_id=p_workspace and status not in ('delivered','closed') and due_on<local_day;
 select count(*) into renewals from public.subscriptions where workspace_id=p_workspace and status in ('active','trialing','past_due') and current_period_end<=now()+interval '7 days';
 select count(*) into pending_graphs from public.nexus_task_graphs where workspace_id=p_workspace and status='awaiting_approval';
 select count(*) into missing_cost from public.offers where active and estimated_internal_cost_cents is null;
 return jsonb_build_object('capturedAt',now(),'timezone',w.timezone,'localDay',local_day,'targetCents',w.monthly_revenue_target_cents,'collectedCents',collected,'gapCents',greatest(0,w.monthly_revenue_target_cents-collected),'replies',replies,'qualified',qualified,'drafts',drafts,'uncertain',uncertain,'overdue',overdue,'renewals',renewals,'sendsToday',sends,'sendCap',w.daily_send_cap,'pendingApprovals',pending_graphs,'missingCosts',missing_cost);
end $$;
create table if not exists public.muse_internal_actions (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 conversation_id uuid not null references public.muse_conversations(id) on delete cascade,
 action text not null check(action in ('snapshot','daily_review','prepare_drafts')),
 draft_limit integer not null,
 result jsonb not null,
 created_at timestamptz not null default now(),
 primary key(workspace_id,actor_id,request_id)
);
alter table public.muse_internal_actions enable row level security;
revoke all on public.muse_internal_actions from public,anon,authenticated;
grant select,insert on public.muse_internal_actions to service_role;
-- Private executive conversations are server-mediated, not writable by editors via REST.
revoke all on public.muse_conversations,public.muse_messages from public,anon,authenticated;
grant select,insert,update on public.muse_conversations,public.muse_messages to service_role;
create or replace function public.run_muse_internal_action(p_workspace uuid,p_actor uuid,p_request uuid,p_conversation uuid,p_action text,p_limit integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare existing public.muse_internal_actions%rowtype; conv uuid; snapshot jsonb; result jsonb; action_result jsonb; title text; message text; action_mode text;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_request is null or p_action is null or p_action not in ('snapshot','daily_review','prepare_drafts') or p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_action'; end if;
 perform pg_advisory_xact_lock(hashtextextended('muse-action:'||p_workspace::text||':'||p_actor::text||':'||p_request::text,0));
 select * into existing from public.muse_internal_actions where workspace_id=p_workspace and actor_id=p_actor and request_id=p_request;
 if found then
  if existing.action<>p_action or existing.draft_limit<>p_limit or (p_conversation is not null and existing.conversation_id<>p_conversation) then raise exception 'request_conflict'; end if;
  return existing.result;
 end if;
 if p_conversation is not null then
  select id into conv from public.muse_conversations where id=p_conversation and workspace_id=p_workspace and owner_user_id=p_actor for update;
  if not found then raise exception 'conversation_unavailable'; end if;
 end if;
 title:=case p_action when 'snapshot' then 'Check live business snapshot' when 'daily_review' then 'Prepare daily specialist review' else 'Prepare qualified outreach drafts' end;
 if conv is null then insert into public.muse_conversations(workspace_id,owner_user_id,title) values(p_workspace,p_actor,title) returning id into conv; end if;
 action_mode:=case when p_action='snapshot' then 'ASK' else 'EXECUTE' end;
 if p_action='daily_review' then
  action_result:=public.run_daily_operations_review(p_workspace,p_actor);
 elsif p_action='prepare_drafts' then
  action_result:=public.prepare_commercial_drafts(p_workspace,p_actor,p_limit);
 else action_result:='{}'::jsonb;
 end if;
 snapshot:=public.get_muse_business_snapshot(p_workspace,p_actor);
 message:=case p_action
  when 'snapshot' then 'Current database snapshot.'
  when 'daily_review' then 'Daily specialist review recorded (or previously recorded review retrieved). Open CEO & Brain for tasks.'
  else 'Prepared '||coalesce(action_result->>'created','0')||' review drafts. No messages sent. Open Queue to approve.' end;
 -- Parenthesize JSON field extraction explicitly in concatenations.
 message:=case p_action when 'snapshot' then 'Current database snapshot.' when 'daily_review' then 'Daily specialist review available. Open CEO & Brain for tasks.' else 'Prepared '||(action_result->>'created')||' review drafts. No messages sent. Open Queue to approve.' end
 || E'\n\nRecorded net collected (USD): '||to_char((snapshot->>'collectedCents')::numeric/100,'FM999999999999990.00')
 || E'\nMonthly target (USD): '||to_char((snapshot->>'targetCents')::numeric/100,'FM999999999999990.00')
 || E'\nRemaining gap (USD): '||to_char((snapshot->>'gapCents')::numeric/100,'FM999999999999990.00')
 || E'\nWaiting replies: '||(snapshot->>'replies')
 || E'\nDue review drafts: '||(snapshot->>'drafts')
 || E'\nUncertain sends: '||(snapshot->>'uncertain')
 || E'\nOverdue projects: '||(snapshot->>'overdue')
 || E'\nRecorded renewals due: '||(snapshot->>'renewals')
 || E'\nAs of: '||(snapshot->>'capturedAt')||' ('||(snapshot->>'timezone')||')'
 || E'\nThese figures reflect Trinity records, not independently reconciled provider balances.';
 insert into public.muse_messages(conversation_id,workspace_id,role,mode,content,metadata) values
 (conv,p_workspace,'owner',action_mode,title,jsonb_build_object('requestId',p_request)),
 (conv,p_workspace,'muse',action_mode,message,jsonb_build_object('source','database','snapshot',snapshot,'action',p_action));
 update public.muse_conversations set updated_at=now() where id=conv;
 result:=jsonb_build_object('conversationId',conv,'action',p_action,'snapshot',snapshot,'message',message,'actionResult',action_result);
 insert into public.muse_internal_actions(workspace_id,actor_id,request_id,conversation_id,action,draft_limit,result) values(p_workspace,p_actor,p_request,conv,p_action,p_limit,result);
 return result;
end $$;
revoke all on function public.get_muse_business_snapshot(uuid,uuid),public.run_muse_internal_action(uuid,uuid,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.get_muse_business_snapshot(uuid,uuid),public.run_muse_internal_action(uuid,uuid,uuid,uuid,text,integer) to service_role;
commit;


-- Source: 0034_editable_plan_entitlements.sql
begin;
alter table public.plans add column if not exists allowed_studios text[];
alter table public.plans add column if not exists delivery_model text;
alter table public.plans add column if not exists allow_manual_quality_selection boolean;
update public.plans set
 allowed_studios=case when slug='spark' then array['Image Studio','Social Studio','Campaign Studio','AI Creative Director','Creative Director'] else array['Cinema Studio','Image Studio','Website Studio','Campaign Studio','Social Studio','Sound Lab','3D Studio','AI Creative Director','Creative Director'] end,
 delivery_model=case when slug='studio' then 'hybrid' else 'self_service' end,
 allow_manual_quality_selection=slug<>'spark'
 where allowed_studios is null or delivery_model is null or allow_manual_quality_selection is null;
alter table public.plans alter column allowed_studios set not null;
alter table public.plans alter column delivery_model set not null;
alter table public.plans alter column allow_manual_quality_selection set not null;
alter table public.plans drop constraint if exists plan_delivery_policy_check;
alter table public.plans add constraint plan_delivery_policy_check check(delivery_model in ('self_service','managed','hybrid') and allowed_studios <@ array['Cinema Studio','Image Studio','Website Studio','Campaign Studio','Social Studio','Sound Lab','3D Studio','AI Creative Director','Creative Director']::text[] and array_position(allowed_studios,null) is null);
create or replace function public.customer_studio_allowed(p_user uuid,p_studio text)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce((select p.delivery_model<>'managed' and p_studio=any(p.allowed_studios) from public.plans p where p.slug=coalesce((select plan_slug from public.customer_access_grants where user_id=p_user and expires_at>now()),'spark')),false)
$$;
revoke all on function public.customer_studio_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.customer_studio_allowed(uuid,text) to service_role;
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer,p_expected integer default 5)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text; v_snapshot jsonb; v_cost integer;
begin
 if not public.customer_studio_allowed(p_user,'Cinema Studio') then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 v_snapshot:=jsonb_build_object('prompt',s->>'prompt','durationSec',s->'durationSec','aspectRatio',b.aspect_ratio);
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and (cinema_plan_revision=p_revision or cinema_render_snapshot=v_snapshot or (cinema_render_snapshot is null and prompt=s->>'prompt'))) then raise exception 'scene_already_submitted'; end if;
 select credits into strict v_cost from public.studio_credit_prices where operation='Cinema Scene Render' for share;
 if p_expected is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',v_cost,'running',b.id,p_scene,p_revision,v_snapshot) returning id into j;
 if not public.reserve_studio_credits(p_user,j,v_cost) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;



-- Final authorization check at the credit-charging boundary. Existing running jobs
-- can be recovered even when an administrator changes the plan afterward.
create or replace function public.guard_studio_credit_price() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_cost integer;
begin
 select credits into v_cost from public.studio_credit_prices where operation=case when new.cinema_bible_id is not null then 'Cinema Scene Render' else new.studio end for share;
 if not found or new.estimated_credits is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 if new.studio<>'Visual Reference Analysis' and not public.customer_studio_allowed(new.user_id,new.studio) then raise exception 'studio_access_required'; end if;
 return new;
end $$;
commit;


-- Source: 0035_confirmed_creative_memory.sql
begin;
alter table public.studio_assets add column if not exists review_status text not null default 'unreviewed' check(review_status in ('unreviewed','approved','rejected'));
alter table public.studio_assets add column if not exists reuse_scope text not null default 'none' check(reuse_scope in ('none','project','brand'));
alter table public.studio_assets add column if not exists creative_feedback text not null default '' check(length(creative_feedback)<=1500);
alter table public.studio_assets add column if not exists review_revision integer not null default 0;
alter table public.studio_assets add constraint studio_asset_reuse_review_check check(reuse_scope='none' or (review_status='approved' and length(trim(creative_feedback))>0));
create table if not exists public.studio_asset_review_history (
 asset_id uuid not null references public.studio_assets(id) on delete cascade,
 revision integer not null check(revision>0),
 user_id uuid not null references auth.users(id) on delete cascade,
 review_status text not null,
 reuse_scope text not null,
 creative_feedback text not null,
 created_at timestamptz not null default now(),
 primary key(asset_id,revision)
);
alter table public.studio_asset_review_history enable row level security;
revoke all on public.studio_asset_review_history from public,anon,authenticated;
grant select,insert on public.studio_asset_review_history to service_role;
create or replace function public.review_studio_asset(p_user uuid,p_asset uuid,p_revision integer,p_status text,p_scope text,p_feedback text)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.studio_assets%rowtype;
begin
 if p_status is null or p_status not in ('approved','rejected','unreviewed') or p_scope is null or p_scope not in ('none','project','brand') or p_feedback is null or length(p_feedback)>1500 or (p_scope<>'none' and (p_status<>'approved' or length(trim(p_feedback))=0)) then raise exception 'invalid_review'; end if;
 select * into a from public.studio_assets where id=p_asset and user_id=p_user for update;
 if not found then raise exception 'asset_unavailable'; end if;
 if p_revision is distinct from a.review_revision then raise exception 'review_changed'; end if;
 if p_scope='brand' and a.brand_id is null and a.project_id is not null and not exists(select 1 from public.customer_projects p join public.brand_dna b on b.user_id=p.user_id where p.id=a.project_id and p.user_id=p_user and lower(trim(p.brand_name))=lower(trim(b.brand_name))) then raise exception 'brand_scope_unavailable'; end if;
 update public.studio_assets set review_status=p_status,reuse_scope=p_scope,creative_feedback=trim(p_feedback),review_revision=a.review_revision+1 where id=a.id and user_id=p_user;
 insert into public.studio_asset_review_history(asset_id,revision,user_id,review_status,reuse_scope,creative_feedback) values(a.id,a.review_revision+1,p_user,p_status,p_scope,trim(p_feedback));
 return a.review_revision+1;
end $$;
revoke all on function public.review_studio_asset(uuid,uuid,integer,text,text,text) from public,anon,authenticated;
grant execute on function public.review_studio_asset(uuid,uuid,integer,text,text,text) to service_role;
commit;


-- Source: 0036_transactional_stripe_fulfilment.sql
begin;
alter table public.subscriptions alter column current_period_end drop not null;
alter table public.subscriptions add column if not exists contracted_monthly_cents integer check(contracted_monthly_cents>0);
alter table public.subscriptions add column if not exists checkout_deal_id uuid references public.deals(id);
alter table public.subscriptions add column if not exists initial_invoice_id text;
alter table public.subscriptions add column if not exists last_stripe_state_at timestamptz;
alter table public.payments add column if not exists stripe_checkout_session_id text;
create unique index if not exists payment_checkout_once on public.payments(stripe_checkout_session_id) where stripe_checkout_session_id is not null;
create unique index if not exists subscription_checkout_deal_once on public.subscriptions(checkout_deal_id) where checkout_deal_id is not null;
revoke insert,update,delete on public.deals,public.clients,public.subscriptions,public.payments,public.projects,public.jobs,public.webhook_receipts from public,anon,authenticated;
grant select,insert,update on public.deals,public.clients,public.subscriptions,public.payments,public.projects,public.jobs,public.webhook_receipts to service_role;
-- Only a verified stored checkout and immutable agreement can produce a project.
create or replace function public.fulfil_paid_deal(p_deal uuid,p_client uuid,p_subscription uuid,p_paid_at timestamptz)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare d public.deals%rowtype; p uuid; count_projects bigint;
begin
 select * into strict d from public.deals where id=p_deal for update;
 if d.service_scope_snapshot is null or d.stage not in ('proposal_sent','checkout_sent','won') then raise exception 'deal_requires_review'; end if;
 if not exists(select 1 from public.clients where id=p_client and workspace_id=d.workspace_id) then raise exception 'client_mismatch'; end if;
 select count(*) into count_projects from public.projects where deal_id=d.id;
 if count_projects>1 then raise exception 'duplicate_legacy_projects'; end if;
 select id into p from public.projects where deal_id=d.id and workspace_id=d.workspace_id and client_id=p_client and subscription_id is not distinct from p_subscription;
 if count_projects=1 and p is null then raise exception 'project_mismatch'; end if;
 if p is null then
  if d.stage='won' then raise exception 'legacy_fulfilment_requires_review'; end if;
  insert into public.projects(workspace_id,client_id,deal_id,subscription_id,offer_code,revision_rounds_included)
  values(d.workspace_id,p_client,d.id,p_subscription,d.offer_code,(d.service_scope_snapshot->>'revisionRounds')::int) returning id into p;
 end if;
 update public.deals set stage='won',won_at=coalesce(won_at,p_paid_at) where id=d.id;
 -- Never remove a suppression decision in response to payment.
 update public.prospects set status='won' where id=d.prospect_id and workspace_id=d.workspace_id and status in ('replied','proposal_sent','won');
 insert into public.jobs(workspace_id,kind,idempotency_key,input) values(d.workspace_id,'onboarding.start','onboarding:'||p::text,jsonb_build_object('project_id',p)) on conflict(idempotency_key) do nothing;
 return p;
end $$;
create or replace function public.apply_stripe_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare d public.deals%rowtype; s public.subscriptions%rowtype; pay public.payments%rowtype; ws uuid; c uuid; p uuid; event_obj_id text; email_value text; stripe_customer text; stripe_sub text; invoice_id text; pi text; amt integer; billed integer; period_end timestamptz; state_value text; initial boolean; result_status text:='ignored'; line jsonb;
begin
 if p_event is null or length(p_event) not between 1 and 200 or p_created is null or p_created>now()+interval '5 minutes' or jsonb_typeof(p_object) is distinct from 'object' then raise exception 'invalid_event'; end if;
 insert into public.webhook_receipts(provider,event_id) values('stripe',p_event) on conflict do nothing;
 if not found then return jsonb_build_object('status','duplicate'); end if;
 event_obj_id:=p_object->>'id';
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded') then
  if p_object->'metadata'->>'deal_id' is null then return jsonb_build_object('status','unrelated'); end if;
  if p_object->>'payment_status' is distinct from 'paid' then return jsonb_build_object('status','unpaid'); end if;
  select * into d from public.deals where id=(p_object->'metadata'->>'deal_id')::uuid and workspace_id=(p_object->'metadata'->>'workspace_id')::uuid for update;
  if not found or d.stage not in ('proposal_sent','checkout_sent','won') or d.stripe_checkout_session_id is distinct from event_obj_id or d.offer_code is distinct from p_object->'metadata'->>'offer_code' or d.service_scope_snapshot is null then raise exception 'checkout_agreement_mismatch'; end if;
  if p_object->>'currency' is distinct from 'usd' or p_object->>'mode' is distinct from (case when d.service_scope_snapshot->>'billing'='monthly' then 'subscription' else 'payment' end) then raise exception 'checkout_terms_mismatch'; end if;
  amt:=(p_object->>'amount_total')::integer;
  if amt is distinct from d.amount_usd_cents-d.credit_usd_cents then raise exception 'checkout_amount_mismatch'; end if;
  ws:=d.workspace_id;
  email_value:=lower(trim(coalesce(p_object->'customer_details'->>'email',p_object->>'customer_email','')));
  if length(email_value) not between 3 and 254 or position('@' in email_value)=0 then raise exception 'checkout_email_required'; end if;
  stripe_customer:=p_object->>'customer';
  insert into public.clients(workspace_id,prospect_id,name,email,stripe_customer_id) values(ws,d.prospect_id,left(coalesce(nullif(p_object->'customer_details'->>'name',''),email_value),160),email_value,stripe_customer)
  on conflict(workspace_id,email) do update set stripe_customer_id=coalesce(clients.stripe_customer_id,excluded.stripe_customer_id)
   where clients.stripe_customer_id is null or excluded.stripe_customer_id is null or clients.stripe_customer_id=excluded.stripe_customer_id
  returning id into c;
  if c is null then raise exception 'stripe_customer_mismatch'; end if;
  if d.service_scope_snapshot->>'billing'='monthly' then
   stripe_sub:=p_object->>'subscription'; invoice_id:=p_object->>'invoice';
   if stripe_sub is null or invoice_id is null or stripe_customer is null or d.credit_usd_cents<>0 then raise exception 'subscription_checkout_incomplete'; end if;
   insert into public.subscriptions(workspace_id,client_id,offer_code,stripe_subscription_id,status,current_period_end,contracted_monthly_cents,checkout_deal_id,initial_invoice_id)
   values(ws,c,d.offer_code,stripe_sub,'incomplete',null,d.amount_usd_cents,d.id,invoice_id) on conflict(stripe_subscription_id) do nothing;
   select * into strict s from public.subscriptions where stripe_subscription_id=stripe_sub;
   if s.workspace_id<>ws or s.client_id<>c or s.checkout_deal_id is distinct from d.id or s.initial_invoice_id is distinct from invoice_id then raise exception 'subscription_binding_mismatch'; end if;
   result_status:='awaiting_invoice';
  else
   pi:=p_object->>'payment_intent';
   if pi is null then raise exception 'payment_intent_required'; end if;
   select * into pay from public.payments where stripe_payment_intent_id=pi or stripe_checkout_session_id=event_obj_id for update;
   if found then
    if pay.workspace_id<>ws or pay.client_id<>c or pay.deal_id is distinct from d.id or pay.amount_usd_cents<>amt then raise exception 'payment_binding_mismatch'; end if;
    if not exists(select 1 from public.projects where deal_id=d.id and workspace_id=ws and client_id=c) then raise exception 'legacy_payment_requires_review'; end if;
    return jsonb_build_object('status','duplicate_payment');
   end if;
   if exists(select 1 from public.payments where deal_id=d.id) then raise exception 'second_payment_requires_review'; end if;
   insert into public.payments(workspace_id,client_id,deal_id,offer_code,stripe_payment_intent_id,stripe_checkout_session_id,amount_usd_cents,paid_at)
   values(ws,c,d.id,d.offer_code,pi,event_obj_id,amt,p_created);
   p:=public.fulfil_paid_deal(d.id,c,null,p_created);
   result_status:='fulfilled';
  end if;
 elsif p_kind='invoice.paid' then
  stripe_sub:=coalesce(p_object->>'subscription',p_object->'parent'->'subscription_details'->>'subscription');
  if stripe_sub is null then return jsonb_build_object('status','unrelated'); end if;
  select * into s from public.subscriptions where stripe_subscription_id=stripe_sub for update;
  if not found then raise exception 'subscription_not_bound_retry'; end if;
  if s.checkout_deal_id is null or s.contracted_monthly_cents is null then raise exception 'legacy_subscription_requires_review'; end if;
  select * into strict d from public.deals where id=s.checkout_deal_id and workspace_id=s.workspace_id for update;
  ws:=s.workspace_id; c:=s.client_id; invoice_id:=event_obj_id;
  if p_object->>'currency' is distinct from 'usd' or p_object->>'status' is distinct from 'paid' or invoice_id is null then raise exception 'invoice_not_verified'; end if;
  if not exists(select 1 from public.clients where id=c and workspace_id=ws and stripe_customer_id=p_object->>'customer') then raise exception 'invoice_customer_mismatch'; end if;
  initial:=invoice_id=s.initial_invoice_id;
  if (initial and p_object->>'billing_reason' is distinct from 'subscription_create') or (not initial and p_object->>'billing_reason' is distinct from 'subscription_cycle') then raise exception 'invoice_adjustment_requires_review'; end if;
  amt:=(p_object->>'amount_paid')::integer;
  if amt is distinct from s.contracted_monthly_cents then raise exception 'invoice_amount_requires_review'; end if;
  if jsonb_typeof(p_object->'lines'->'data') is distinct from 'array' or jsonb_array_length(p_object->'lines'->'data')<>1 or coalesce((p_object->'lines'->>'has_more')::boolean,false) then raise exception 'invoice_lines_require_review'; end if;
  line:=p_object->'lines'->'data'->0;
  period_end:=to_timestamp((line->'period'->>'end')::bigint);
  if period_end is null or line->'period'->>'start' is null or period_end<=to_timestamp((line->'period'->>'start')::bigint) then raise exception 'invoice_period_required'; end if;
  pi:=p_object->>'payment_intent';
  select * into pay from public.payments where stripe_invoice_id=invoice_id for update;
  if found then
   if pay.subscription_id is distinct from s.id or pay.amount_usd_cents<>amt then raise exception 'invoice_binding_mismatch'; end if;
   return jsonb_build_object('status','duplicate_invoice');
  end if;
  if not initial and not exists(select 1 from public.payments where subscription_id=s.id and stripe_invoice_id=s.initial_invoice_id) then raise exception 'initial_invoice_not_processed'; end if;
  insert into public.payments(workspace_id,client_id,deal_id,subscription_id,offer_code,stripe_invoice_id,stripe_payment_intent_id,amount_usd_cents,paid_at)
  values(ws,c,case when initial then d.id else null end,s.id,s.offer_code,invoice_id,pi,amt,coalesce(to_timestamp((p_object->'status_transitions'->>'paid_at')::bigint),p_created));
  update public.subscriptions set current_period_end=greatest(current_period_end,period_end),status=case when status='canceled' or last_stripe_state_at>p_created then status else 'active' end where id=s.id;
  if initial then
   p:=public.fulfil_paid_deal(d.id,c,s.id,p_created);
   result_status:='fulfilled';
  else
   select id into strict p from public.projects where subscription_id=s.id and deal_id=d.id and workspace_id=ws;
   insert into public.jobs(workspace_id,kind,idempotency_key,input) values(ws,'engine.monthly','engine:'||invoice_id,jsonb_build_object('project_id',p,'invoice_id',invoice_id,'period_end',period_end)) on conflict(idempotency_key) do nothing;
   result_status:='renewal_recorded';
  end if;
 elsif p_kind in ('customer.subscription.updated','customer.subscription.deleted') then
  select * into s from public.subscriptions where stripe_subscription_id=event_obj_id for update;
  if not found then raise exception 'subscription_not_bound_retry'; end if;
  ws:=s.workspace_id;
  if s.last_stripe_state_at is not null and p_created<=s.last_stripe_state_at then return jsonb_build_object('status','older_state_ignored'); end if;
  state_value:=case when p_kind='customer.subscription.deleted' then 'canceled' when p_object->>'status' in ('active','trialing','past_due','canceled','incomplete') then p_object->>'status' when p_object->>'status' in ('unpaid','paused','incomplete_expired') then 'past_due' else null end;
  if state_value is null then raise exception 'unsupported_subscription_state'; end if;
  if s.status='canceled' then state_value:='canceled'; end if;
  if state_value='active' and s.current_period_end is null then state_value:='incomplete'; end if;
  update public.subscriptions set status=state_value,last_stripe_state_at=p_created where id=s.id;
  result_status:='subscription_state_recorded';
 elsif p_kind='charge.refunded' then
  pi:=p_object->>'payment_intent';
  if pi is null then raise exception 'refund_requires_reconciliation'; end if;
  select * into pay from public.payments where stripe_payment_intent_id=pi for update;
  if not found then raise exception 'refund_payment_not_bound'; end if;
  ws:=pay.workspace_id;
  amt:=(p_object->>'amount_refunded')::integer;
  if p_object->>'currency' is distinct from 'usd' or amt is null or amt<0 or amt>pay.amount_usd_cents then raise exception 'refund_amount_mismatch'; end if;
  update public.payments set refunded_usd_cents=greatest(refunded_usd_cents,amt) where id=pay.id;
  result_status:='refund_recorded';
 end if;
 if ws is not null then insert into public.events(workspace_id,actor,entity,type,payload) values(ws,'stripe','payment','stripe.'||result_status,jsonb_build_object('event_id',p_event,'kind',p_kind,'object_id',event_obj_id)); end if;
 return jsonb_build_object('status',result_status,'projectId',p);
end $$;
revoke all on function public.fulfil_paid_deal(uuid,uuid,uuid,timestamptz),public.apply_stripe_event(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.fulfil_paid_deal(uuid,uuid,uuid,timestamptz),public.apply_stripe_event(text,text,timestamptz,jsonb) to service_role;
commit;


-- Source: 0037_paid_delivery_job_worker.sql
begin;
alter table public.agent_tasks add column if not exists source_job_id uuid references public.jobs(id) on delete restrict;
create unique index if not exists paid_delivery_task_once on public.agent_tasks(source_job_id) where source_job_id is not null;
-- A paid preparation job creates an actionable internal task, not a claim that
-- onboarding email was sent or that recurring creative production is complete.
create or replace function public.run_paid_delivery_jobs(p_workspace uuid,p_actor uuid,p_limit integer default 10)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare j public.jobs%rowtype; p public.projects%rowtype; d public.deals%rowtype; payment public.payments%rowtype; task_id uuid; title_value text; details text; succeeded integer:=0; failed integer:=0;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_limit is null or p_limit not between 1 and 20 then raise exception 'invalid_batch'; end if;
 for j in select * from public.jobs where workspace_id=p_workspace and kind in ('onboarding.start','engine.monthly') and
  (status='queued' or (status='failed' and finished_at<now()-interval '15 minutes')) and attempts<3
  order by created_at,id limit p_limit for update skip locked
 loop
  begin
   select * into p from public.projects where id=(j.input->>'project_id')::uuid and workspace_id=p_workspace;
   if not found then raise exception 'project_unavailable'; end if;
   select * into d from public.deals where id=p.deal_id and workspace_id=p_workspace and stage='won';
   if not found or d.service_scope_snapshot is null then raise exception 'agreement_unavailable'; end if;
   if j.kind='onboarding.start' then
    if j.idempotency_key<>'onboarding:'||p.id::text then raise exception 'invalid_job_identity'; end if;
    select * into payment from public.payments where workspace_id=p_workspace and deal_id=d.id and client_id=p.client_id and amount_usd_cents>refunded_usd_cents order by paid_at limit 1;
    if not found then raise exception 'payment_unavailable'; end if;
    if p.status='closed' then raise exception 'project_closed'; end if;
    title_value:=left('Paid client onboarding: '||(d.service_scope_snapshot->>'offerName'),200);
    details:='Verified recorded payment '||payment.id::text||'. Project '||p.id::text||'. Review the agreed scope, generate the private portal link and share it through the approved client channel. No email sent.';
   else
    if j.input->>'invoice_id' is null or j.idempotency_key<>'engine:'||(j.input->>'invoice_id') then raise exception 'invalid_job_identity'; end if;
    select * into payment from public.payments where workspace_id=p_workspace and subscription_id=p.subscription_id and client_id=p.client_id and stripe_invoice_id=j.input->>'invoice_id' and amount_usd_cents>refunded_usd_cents;
    if not found then raise exception 'renewal_payment_unavailable'; end if;
    if p.status='closed' or not exists(select 1 from public.subscriptions s where s.id=p.subscription_id and s.workspace_id=p_workspace and s.status='active') then raise exception 'subscription_requires_review'; end if;
    title_value:=left('Paid recurring production: '||(d.service_scope_snapshot->>'offerName'),200);
    details:='Verified recorded invoice '||payment.stripe_invoice_id||'. Project '||p.id::text||'. Review scope and capacity, prepare the next production cycle and obtain required approvals. No media generated or published.';
   end if;
   insert into public.agent_tasks(workspace_id,agent,title,status,result_summary,source_job_id) values(p_workspace,'delivery_lead',title_value,'queued',details,j.id)
    on conflict(source_job_id) where source_job_id is not null do nothing returning id into task_id;
   if task_id is null then select id into strict task_id from public.agent_tasks where source_job_id=j.id and workspace_id=p_workspace; end if;
   update public.jobs set status='succeeded',attempts=attempts+1,started_at=coalesce(started_at,now()),finished_at=now(),last_error=null,output=jsonb_build_object('stage','owner_task_prepared','task_id',task_id,'project_id',p.id,'payment_id',payment.id) where id=j.id;
   insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'job',j.id,'job.paid_delivery_prepared',jsonb_build_object('task_id',task_id,'project_id',p.id));
   succeeded:=succeeded+1;
  exception when others then
   update public.jobs set status='failed',attempts=attempts+1,finished_at=now(),last_error=case when sqlstate='P0001' then left(sqlerrm,150) else 'internal_preparation_failed:'||sqlstate end where id=j.id;
   failed:=failed+1;
  end;
 end loop;
 return jsonb_build_object('prepared',succeeded,'failed',failed);
end $$;
revoke all on function public.run_paid_delivery_jobs(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.run_paid_delivery_jobs(uuid,uuid,integer) to service_role;
grant delete on public.webhook_receipts to service_role;
commit;


-- Source: 0038_transactional_outreach.sql
begin;
alter table public.messages add column if not exists approved_body text;
revoke insert,update,delete on public.messages,public.suppression_list,public.contact_channels,public.prospects,public.demos from public,anon,authenticated;
grant select,insert,update on public.messages,public.suppression_list,public.contact_channels,public.prospects,public.demos to service_role;
create or replace function public.claim_approved_message(p_workspace uuid,p_actor uuid,p_message uuid,p_expected timestamptz,p_body text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare m public.messages%rowtype; c public.contact_channels%rowtype; p public.prospects%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into m from public.messages where id=p_message and workspace_id=p_workspace for update;
 if not found or m.status<>'draft' or m.updated_at is distinct from p_expected then raise exception 'draft_changed'; end if;
 if m.scheduled_for>now() then raise exception 'followup_not_due'; end if;
 select * into p from public.prospects where id=m.prospect_id and workspace_id=p_workspace for update;
 if not found or (m.sequence_step=0 and p.status<>'demo_ready') or (m.sequence_step>0 and p.status<>'contacted') then raise exception 'prospect_not_eligible'; end if;
 select * into c from public.contact_channels where id=m.channel_id and workspace_id=p_workspace and prospect_id=p.id and kind='email';
 if not found or position('@' in c.value)=0 then raise exception 'recipient_unavailable'; end if;
 if m.sequence_step>0 and not exists(select 1 from public.messages where workspace_id=p_workspace and sequence_id=m.sequence_id and sequence_step=m.sequence_step-1 and status='sent') then raise exception 'previous_message_not_sent'; end if;
 if m.sequence_step=0 and not exists(select 1 from public.demos where id=m.demo_id and workspace_id=p_workspace and prospect_id=p.id and status in ('ready','approved') and storage_path is not null) then raise exception 'demo_unavailable'; end if;
 if p_body is null or length(p_body)>15000 or length(trim(p_body))<10 or position('Unsubscribe: https://' in p_body)=0 or position('{{unsubscribe' in p_body)>0 then raise exception 'footer_not_verified'; end if;
 update public.messages set status='sending',approved_body=p_body,footer_included=true,approved_at=now(),approved_by=p_actor,error=null where id=m.id;
 return jsonb_build_object('email',c.value,'subject',coalesce(m.subject,'Spec concept for your brand'),'body',p_body,'idempotencyKey',m.idempotency_key);
end $$;
create or replace function public.confirm_approved_message(p_workspace uuid,p_message uuid,p_provider_id text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare m public.messages%rowtype; p public.prospects%rowtype; sent_time timestamptz:=now();
begin
 if p_provider_id is null or length(trim(p_provider_id)) not between 1 and 300 then raise exception 'provider_id_required'; end if;
 select * into m from public.messages where id=p_message and workspace_id=p_workspace for update;
 if not found then raise exception 'message_unavailable'; end if;
 if m.status='sent' then return m.ghl_message_id=p_provider_id; end if;
 if m.status<>'sending' or m.approved_body is null then raise exception 'send_not_claimed'; end if;
 update public.messages set status='sent',sent_at=sent_time,ghl_message_id=p_provider_id,error=null where id=m.id;
 select * into p from public.prospects where id=m.prospect_id and workspace_id=p_workspace for update;
 if not found then raise exception 'prospect_unavailable'; end if;
 if m.sequence_step=0 then
  update public.demos set status='approved',approved_at=coalesce(approved_at,sent_time) where id=m.demo_id and workspace_id=p_workspace and prospect_id=p.id and status='ready';
  update public.prospects set status='contacted' where id=p.id and workspace_id=p_workspace and status='demo_ready';
  if p.status in ('demo_ready','contacted') then
   insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,subject,body,scheduled_for)
   values(p_workspace,p.id,m.channel_id,m.demo_id,m.sequence_id,1,'Re: '||coalesce(m.subject,'Spec concept'),'Following up on the concept we shared. Happy to discuss whether it fits your next campaign.',sent_time+interval '4 days'),
         (p_workspace,p.id,m.channel_id,m.demo_id,m.sequence_id,2,'Re: '||coalesce(m.subject,'Spec concept'),'A final check-in. If the timing is not right, no worries.',sent_time+interval '10 days')
   on conflict(sequence_id,sequence_step) do nothing;
  end if;
 end if;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'ghl','message',m.id,'message.sent',jsonb_build_object('ghl_message_id',p_provider_id));
 return true;
end $$;
create or replace function public.apply_ghl_contact_event(p_workspace uuid,p_event text,p_kind text,p_email text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare p record; n integer:=0; reason_value text;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace) or p_event is null or length(p_event) not between 1 and 200 or p_email is null or position('@' in p_email)=0 or p_kind not in ('inbound_reply','bounce','complaint','opt_out','unsubscribe') then raise exception 'invalid_contact_event'; end if;
 insert into public.webhook_receipts(provider,event_id) values('ghl',p_event) on conflict do nothing;
 if not found then return jsonb_build_object('duplicate',true); end if;
 if p_kind='inbound_reply' then
  for p in select distinct x.id from public.prospects x join public.contact_channels c on c.prospect_id=x.id and c.workspace_id=x.workspace_id where x.workspace_id=p_workspace and c.kind='email' and c.value=lower(trim(p_email)) loop
   update public.prospects set status='replied' where id=p.id and workspace_id=p_workspace and status='contacted';
   update public.messages set status='cancelled' where workspace_id=p_workspace and prospect_id=p.id and status in ('draft','approved');
   insert into public.events(workspace_id,actor,entity,entity_id,type) values(p_workspace,'ghl','prospect',p.id,'prospect.replied');
   n:=n+1;
  end loop;
 else
  reason_value:=case when p_kind='bounce' then 'bounce' when p_kind='complaint' then 'complaint' else 'opt_out' end;
  insert into public.suppression_list(workspace_id,value,reason) values(p_workspace,lower(trim(p_email)),reason_value) on conflict(workspace_id,value) do nothing;
 end if;
 return jsonb_build_object('duplicate',false,'matchedProspects',n);
end $$;
revoke all on function public.claim_approved_message(uuid,uuid,uuid,timestamptz,text),public.confirm_approved_message(uuid,uuid,text),public.apply_ghl_contact_event(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_approved_message(uuid,uuid,uuid,timestamptz,text),public.confirm_approved_message(uuid,uuid,text),public.apply_ghl_contact_event(uuid,text,text,text) to service_role;
commit;


-- Source: 0039_customer_subscription_billing.sql
begin;
alter table public.plans add column if not exists stripe_monthly_price_id text unique;
alter table public.plans add column if not exists monthly_credits integer not null default 0 check(monthly_credits between 0 and 100000);
alter table public.plans add column if not exists checkout_enabled boolean not null default false;
create table if not exists public.customer_billing_contracts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 plan_slug text not null references public.plans(slug),
 price_id text not null, price_cents integer not null check(price_cents>0),
 monthly_credits integer not null check(monthly_credits>=0),
 status text not null default 'pending' check(status in ('pending','awaiting_invoice','active','past_due','canceled','expired','review')),
 session_id text unique, checkout_url text, stripe_customer_id text, stripe_subscription_id text unique,
 first_invoice_id text, paid_through timestamptz, last_state_at timestamptz,
 created_at timestamptz not null default now()
);
create unique index if not exists customer_one_billing_contract on public.customer_billing_contracts(user_id) where status not in ('canceled','expired');
create table if not exists public.customer_billing_invoices (
 invoice_id text primary key, contract_id uuid not null references public.customer_billing_contracts(id) on delete restrict,
 period_start timestamptz not null, period_end timestamptz not null check(period_end>period_start),
 amount_cents integer not null check(amount_cents>0), credits integer not null check(credits>=0),
 payment_intent_id text unique, paid_at timestamptz not null, refunded_cents integer not null default 0 check(refunded_cents>=0 and refunded_cents<=amount_cents),
 unique(contract_id,period_start)
);
alter table public.credit_ledger add column if not exists billing_invoice_id text references public.customer_billing_invoices(invoice_id);
create unique index if not exists credit_invoice_once on public.credit_ledger(billing_invoice_id) where billing_invoice_id is not null;
alter table public.customer_billing_contracts enable row level security;
alter table public.customer_billing_invoices enable row level security;
revoke all on public.customer_billing_contracts,public.customer_billing_invoices from public,anon,authenticated;
grant select,insert,update on public.customer_billing_contracts,public.customer_billing_invoices to service_role;
create or replace function public.effective_customer_plan(p_user uuid)
returns text language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce((select plan_slug from public.customer_billing_contracts where user_id=p_user and status in ('active','past_due') and paid_through>now()),(select plan_slug from public.customer_access_grants where user_id=p_user and expires_at>now()),'spark')
$$;
create or replace function public.customer_studio_allowed(p_user uuid,p_studio text)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce((select p.delivery_model<>'managed' and p_studio=any(p.allowed_studios) from public.plans p where p.slug=public.effective_customer_plan(p_user)),false)
$$;
create or replace function public.prepare_customer_checkout(p_user uuid,p_plan text,p_revision integer)
returns public.customer_billing_contracts language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.customer_billing_contracts%rowtype; p public.plans%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into c from public.customer_billing_contracts where user_id=p_user and status not in ('canceled','expired') for update;
 if found then
  if c.status='pending' and c.plan_slug=p_plan and c.created_at>now()-interval '23 hours' then return c; end if;
  raise exception 'existing_billing_contract';
 end if;
 select * into p from public.plans where slug=p_plan and catalogue_revision=p_revision and checkout_enabled and stripe_monthly_price_id is not null and monthly_price_cents>0 and monthly_credits>0 for share;
 if not found then raise exception 'plan_checkout_unavailable'; end if;
 insert into public.customer_billing_contracts(user_id,plan_slug,price_id,price_cents,monthly_credits) values(p_user,p.slug,p.stripe_monthly_price_id,p.monthly_price_cents,p.monthly_credits) returning * into c;
 return c;
end $$;
-- Returns NULL for events outside the customer subscription system, allowing the
-- existing agency fulfilment transaction to handle them. Signed events only.
create or replace function public.apply_customer_billing_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.customer_billing_contracts%rowtype; inv public.customer_billing_invoices%rowtype; sub text; cid text; invoice text; pi text; line jsonb; start_at timestamptz; end_at timestamptz; amt integer; state text; first_payment boolean; provider_price text;
begin
 if p_event is null or length(p_event) not between 1 and 200 or p_created is null or p_created>now()+interval '5 minutes' then raise exception 'invalid_event'; end if;
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired') then
  cid:=p_object->'metadata'->>'trinity_customer_contract';
  if cid is null then return null; end if;
  select * into c from public.customer_billing_contracts where id=cid::uuid for update;
  if not found then raise exception 'contract_unavailable'; end if;
 elsif p_kind in ('invoice.paid','invoice.payment_failed') then
  sub:=coalesce(p_object->>'subscription',p_object->'parent'->'subscription_details'->>'subscription');
  select * into c from public.customer_billing_contracts where stripe_subscription_id=sub for update;
  if not found then
   if coalesce(p_object->'subscription_details'->'metadata'->>'trinity_customer_contract',p_object->'parent'->'subscription_details'->'metadata'->>'trinity_customer_contract') is not null then raise exception 'customer_checkout_not_bound_retry'; end if;
   return null;
  end if;
 elsif p_kind in ('customer.subscription.updated','customer.subscription.deleted') then
  select * into c from public.customer_billing_contracts where stripe_subscription_id=p_object->>'id' for update;
  if not found then
   if p_object->'metadata'->>'trinity_customer_contract' is not null then raise exception 'customer_checkout_not_bound_retry'; end if;
   return null;
  end if;
 elsif p_kind='charge.refunded' then
  select * into inv from public.customer_billing_invoices where payment_intent_id=p_object->>'payment_intent' for update;
  if not found then
   if exists(select 1 from public.customer_billing_contracts where stripe_customer_id=p_object->>'customer') then raise exception 'customer_refund_requires_review'; end if;
   return null;
  end if;
  select * into strict c from public.customer_billing_contracts where id=inv.contract_id for update;
 else return null;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(c.user_id::text,0));
 insert into public.webhook_receipts(provider,event_id) values('stripe',p_event) on conflict do nothing;
 if not found then return jsonb_build_object('status','duplicate'); end if;
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired') then
  if c.session_id is distinct from p_object->>'id' or p_object->'metadata'->>'trinity_customer_contract' is distinct from c.id::text then raise exception 'customer_session_mismatch'; end if;
  if p_kind='checkout.session.expired' then
   update public.customer_billing_contracts set status='expired' where id=c.id and status='pending';
   return jsonb_build_object('status','expired');
  end if;
  if p_object->>'payment_status' is distinct from 'paid' then return jsonb_build_object('status','unpaid'); end if;
  if p_object->>'currency' is distinct from 'usd' or p_object->>'mode' is distinct from 'subscription' or (p_object->>'amount_total')::int is distinct from c.price_cents or p_object->>'customer' is null or p_object->>'subscription' is null or p_object->>'invoice' is null then raise exception 'customer_checkout_terms_mismatch'; end if;
  if c.status='pending' then
   update public.customer_billing_contracts set stripe_customer_id=p_object->>'customer',stripe_subscription_id=p_object->>'subscription',first_invoice_id=p_object->>'invoice',status='awaiting_invoice' where id=c.id;
  elsif c.stripe_subscription_id is distinct from p_object->>'subscription' or c.stripe_customer_id is distinct from p_object->>'customer' then raise exception 'customer_binding_mismatch';
  end if;
  return jsonb_build_object('status','awaiting_invoice');
 elsif p_kind='invoice.paid' then
  invoice:=p_object->>'id'; amt:=(p_object->>'amount_paid')::int;
  first_payment:=invoice=c.first_invoice_id;
  if c.status in ('canceled','expired','review') or p_object->>'customer' is distinct from c.stripe_customer_id or p_object->>'currency' is distinct from 'usd' or p_object->>'status' is distinct from 'paid' or amt is distinct from c.price_cents or invoice is null then raise exception 'customer_invoice_requires_review'; end if;
  if (first_payment and p_object->>'billing_reason' is distinct from 'subscription_create') or (not first_payment and p_object->>'billing_reason' is distinct from 'subscription_cycle') then raise exception 'customer_invoice_adjustment'; end if;
  if jsonb_typeof(p_object->'lines'->'data') is distinct from 'array' or jsonb_array_length(p_object->'lines'->'data')<>1 or coalesce((p_object->'lines'->>'has_more')::boolean,false) then raise exception 'customer_invoice_lines'; end if;
  line:=p_object->'lines'->'data'->0;
  provider_price:=coalesce(line->'price'->>'id',line->'pricing'->'price_details'->>'price');
  if provider_price is distinct from c.price_id or (line->>'quantity')::int is distinct from 1 then raise exception 'customer_invoice_price_mismatch'; end if;
  start_at:=to_timestamp((line->'period'->>'start')::bigint); end_at:=to_timestamp((line->'period'->>'end')::bigint);
  if start_at is null or end_at is null or end_at<=start_at or end_at>start_at+interval '32 days' then raise exception 'customer_invoice_period'; end if;
  select * into inv from public.customer_billing_invoices where invoice_id=invoice;
  if found then
   if inv.contract_id<>c.id or inv.amount_cents<>amt or inv.period_start<>start_at or inv.period_end<>end_at then raise exception 'customer_invoice_binding'; end if;
   return jsonb_build_object('status','duplicate_invoice');
  end if;
  if not first_payment and (c.paid_through is null or start_at<c.paid_through) then raise exception 'customer_invoice_period_overlap'; end if;
  if first_payment and c.paid_through is not null then raise exception 'customer_initial_invoice_conflict'; end if;
  pi:=p_object->>'payment_intent';
  insert into public.customer_billing_invoices(invoice_id,contract_id,period_start,period_end,amount_cents,credits,payment_intent_id,paid_at)
   values(invoice,c.id,start_at,end_at,amt,c.monthly_credits,pi,p_created);
  insert into public.credit_ledger(user_id,delta,reason,billing_invoice_id) values(c.user_id,c.monthly_credits,'Paid subscription monthly credits',invoice);
  update public.customer_billing_contracts set paid_through=end_at,status=case when last_state_at>p_created and status='past_due' then status else 'active' end where id=c.id;
  return jsonb_build_object('status','customer_credits_granted');
 elsif p_kind='charge.refunded' then
  amt:=(p_object->>'amount_refunded')::int;
  if p_object->>'currency' is distinct from 'usd' or amt is null or amt<0 or amt>inv.amount_cents then raise exception 'customer_refund_mismatch'; end if;
  update public.customer_billing_invoices set refunded_cents=greatest(refunded_cents,amt) where invoice_id=inv.invoice_id;
  if amt>0 and c.status not in ('canceled','expired') then update public.customer_billing_contracts set status='review' where id=c.id; end if;
  return jsonb_build_object('status','refund_review');
 else
  if c.last_state_at is not null and c.last_state_at>=p_created then return jsonb_build_object('status','older_state_ignored'); end if;
  state:=case when p_kind='customer.subscription.deleted' or p_object->>'status'='canceled' then 'canceled' when p_kind='invoice.payment_failed' or p_object->>'status' in ('past_due','unpaid','paused','incomplete_expired') then 'past_due' else c.status end;
  if c.status in ('canceled','expired','review') then state:=c.status; end if;
  update public.customer_billing_contracts set status=state,last_state_at=p_created where id=c.id;
  return jsonb_build_object('status','customer_state_recorded');
 end if;
end $$;
create or replace function public.apply_trinity_stripe_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 result:=public.apply_customer_billing_event(p_event,p_kind,p_created,p_object);
 if result is not null then return result; end if;
 return public.apply_stripe_event(p_event,p_kind,p_created,p_object);
end $$;
revoke all on function public.effective_customer_plan(uuid),public.prepare_customer_checkout(uuid,text,integer),public.apply_customer_billing_event(text,text,timestamptz,jsonb),public.apply_trinity_stripe_event(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.effective_customer_plan(uuid),public.prepare_customer_checkout(uuid,text,integer),public.apply_customer_billing_event(text,text,timestamptz,jsonb),public.apply_trinity_stripe_event(text,text,timestamptz,jsonb) to service_role;
commit;


-- Source: 0040_acquisition_evidence_pipeline.sql
begin;
create table if not exists public.acquisition_batches (
 workspace_id uuid not null references public.workspaces(id), request_id uuid not null,
 actor_id uuid not null references auth.users(id), evidence jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(workspace_id,request_id)
);
alter table public.acquisition_batches enable row level security;
revoke all on public.acquisition_batches from public,anon,authenticated;
grant select,insert on public.acquisition_batches to service_role;
create or replace function public.import_acquisition_evidence(p_workspace uuid,p_actor uuid,p_request uuid,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r jsonb; p uuid; existing public.acquisition_batches%rowtype; domain_value text; email_value text; offer_value text; score_total int; added int:=0; qualified int:=0; skipped int:=0; result jsonb; fit_value int;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_request is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 50 or length(p_rows::text)>200000 then raise exception 'invalid_batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('acquisition:'||p_workspace::text,0));
 select * into existing from public.acquisition_batches where workspace_id=p_workspace and request_id=p_request;
 if found then
  if existing.actor_id<>p_actor or existing.evidence is distinct from p_rows then raise exception 'request_conflict'; end if;
  return existing.result;
 end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  domain_value:=lower(trim(r->>'domain')); email_value:=lower(trim(r->>'email')); offer_value:=r->>'offerCode';
  if coalesce(domain_value,'') !~ '^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$' or coalesce(email_value,'') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(email_value)>320 or coalesce(length(trim(r->>'company')),0) not between 1 and 200 or coalesce(length(trim(r->>'opportunity')),0) not between 10 and 1000 or coalesce(length(trim(r->>'rationale')),0) not between 10 and 2000 or coalesce(r->>'sourceUrl','') not like 'https://%' or coalesce(r->>'contactSourceUrl','') not like 'https://%' or coalesce((r->>'designScore')::int,0) not between 1 and 5 or coalesce((r->>'opportunityScore')::int,0) not between 1 and 5 or coalesce(r->>'segment','') not in ('ecommerce','local_premium','launch_startup','agency','saas') then raise exception 'invalid_prospect_evidence'; end if;
  if exists(select 1 from public.suppression_list where workspace_id=p_workspace and value in(domain_value,email_value,split_part(email_value,'@',2))) or exists(select 1 from public.prospects where workspace_id=p_workspace and domain=domain_value) then skipped:=skipped+1; continue; end if;
  select case when estimated_internal_cost_cents is null then 2 when estimated_internal_cost_cents>=price_usd_cents then 1 when segment=r->>'segment' then 5 else 4 end into fit_value from public.offers where code=offer_value and active and segment in ('any',r->>'segment');
  if not found then raise exception 'offer_not_eligible'; end if;
  score_total:=(r->>'designScore')::int+(r->>'opportunityScore')::int+fit_value;
  insert into public.prospects(workspace_id,company_name,domain,website,segment,source,source_url,visible_opportunity,proposed_offer,status,next_action)
   values(p_workspace,trim(r->>'company'),domain_value,'https://'||domain_value,r->>'segment','manual',r->>'sourceUrl',r->>'opportunity',offer_value,case when score_total>=11 and fit_value>=4 then 'qualified' else 'new' end,'Review recorded evidence') returning id into p;
  insert into public.contact_channels(workspace_id,prospect_id,kind,value,source_url) values(p_workspace,p,'email',email_value,r->>'contactSourceUrl');
  insert into public.qualification_scores(prospect_id,workspace_id,design_score,opportunity_score,fit_score,rationale,model) values(p,p_workspace,(r->>'designScore')::int,(r->>'opportunityScore')::int,fit_value,left(r->>'rationale'||' | Fit derived from active offer segment and recorded estimated cost.',2200),'reviewed_evidence_v1');
  added:=added+1;
  if score_total>=11 and fit_value>=4 then qualified:=qualified+1; end if;
 end loop;
 result:=jsonb_build_object('added',added,'qualified',qualified,'skipped',skipped);
 insert into public.acquisition_batches(workspace_id,request_id,actor_id,evidence,result) values(p_workspace,p_request,p_actor,p_rows,result);
 insert into public.events(workspace_id,actor,entity,type,payload) values(p_workspace,'user:'||p_actor::text,'workspace','acquisition.evidence_imported',result);
 return result;
end $$;
create or replace function public.queue_acquisition_demos(p_workspace uuid,p_actor uuid,p_limit int,p_prospect uuid default null)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r record; n int:=0; available int; j uuid; d uuid; last_job uuid;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('acquisition:'||p_workspace::text,0));
 select * into strict w from public.workspaces where id=p_workspace;
 select greatest(0,w.daily_demo_quota-count(*))::int into available from public.demos where workspace_id=p_workspace and (created_at at time zone w.timezone)::date=(now() at time zone w.timezone)::date;
 for r in select p.id,p.company_name,p.visible_opportunity,p.proposed_offer from public.prospects p join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11 and q.fit_score>=4
 join public.offers o on o.code=p.proposed_offer and o.active and o.estimated_internal_cost_cents<o.price_usd_cents and o.segment in ('any',p.segment)
 where p.workspace_id=p_workspace and p.status='qualified' and (p_prospect is null or p.id=p_prospect) and not exists(select 1 from public.demos where prospect_id=p.id and workspace_id=p_workspace and status in ('queued','generating','ready','approved'))
 and exists(select 1 from public.contact_channels c where c.prospect_id=p.id and c.workspace_id=p_workspace and c.kind='email' and not exists(select 1 from public.suppression_list s where s.workspace_id=p_workspace and s.value in(c.value,split_part(c.value,'@',2),p.domain)))
 order by q.total desc,p.created_at,p.id limit least(available,p_limit) for update of p skip locked loop
  insert into public.demos(workspace_id,prospect_id,kind,generation_input) values(p_workspace,r.id,'spec_ad',jsonb_build_object('source','internal_acquisition','opportunity',r.visible_opportunity,'offer',r.proposed_offer)) returning id into d;
  insert into public.jobs(workspace_id,kind,idempotency_key,input) values(p_workspace,'demo.generate','acquisition-demo:'||d::text,jsonb_build_object('source','internal_acquisition','demo_id',d,'prospect_id',r.id)) returning id into j;
  insert into public.agent_tasks(workspace_id,agent,title,result_summary,source_job_id) values(p_workspace,'demo_director',left('Prepare spec concept: '||r.company_name,200),'Use recorded opportunity and agreed offer. Attach an actual reviewed creative file before outreach. Prospect '||r.id::text,j);
  update public.prospects set status='demo_queued' where id=r.id;
  n:=n+1;last_job:=j;
 end loop;
 return jsonb_build_object('queued',n,'jobId',last_job);
end $$;
create or replace function public.complete_acquisition_demo(p_workspace uuid,p_actor uuid,p_demo uuid,p_path text,p_score numeric)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare d public.demos%rowtype; p public.prospects%rowtype; j public.jobs%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_score is null or p_score<0.8 or p_score>1 or p_path is null or left(p_path,length(p_workspace::text||'/'||p_demo::text||'/'))<>p_workspace::text||'/'||p_demo::text||'/' then raise exception 'reviewed_demo_required'; end if;
 select * into d from public.demos where id=p_demo and workspace_id=p_workspace for update;
 if not found or d.status<>'queued' or d.generation_input->>'source' is distinct from 'internal_acquisition' then raise exception 'demo_unavailable'; end if;
 select * into p from public.prospects where id=d.prospect_id and workspace_id=p_workspace for update;
 if not found or p.status<>'demo_queued' then raise exception 'prospect_unavailable'; end if;
 select * into j from public.jobs where workspace_id=p_workspace and idempotency_key='acquisition-demo:'||d.id::text and status='queued' for update;
 if not found then raise exception 'job_unavailable'; end if;
 update public.demos set status='ready',storage_path=p_path,quality_score=p_score where id=d.id;
 update public.prospects set status='demo_ready' where id=p.id;
 update public.jobs set status='succeeded',finished_at=now(),output=jsonb_build_object('demo_id',d.id,'source','owner_reviewed_file','storage_path',p_path,'quality_score',p_score) where id=j.id;
 update public.agent_tasks set status='completed',result_summary='Owner-reviewed creative file saved privately.' where source_job_id=j.id and workspace_id=p_workspace;
 return true;
end $$;
revoke all on function public.import_acquisition_evidence(uuid,uuid,uuid,jsonb),public.queue_acquisition_demos(uuid,uuid,int,uuid),public.complete_acquisition_demo(uuid,uuid,uuid,text,numeric) from public,anon,authenticated;
grant execute on function public.import_acquisition_evidence(uuid,uuid,uuid,jsonb),public.queue_acquisition_demos(uuid,uuid,int,uuid),public.complete_acquisition_demo(uuid,uuid,uuid,text,numeric) to service_role;
create or replace function public.run_due_workspace_reviews()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; task record; succeeded integer:=0; failed integer:=0; skipped integer:=0; draft_result jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('trinity-review-scheduler',0)) then return jsonb_build_object('succeeded',0,'failed',0,'skipped',0,'busy',true); end if;
 for r in
  select s.*, (now() at time zone w.timezone)::date as day_local
  from public.workspace_review_schedules s join public.workspaces w on w.id=s.workspace_id join pg_timezone_names z on z.name=w.timezone
  where s.enabled and extract(hour from now() at time zone w.timezone)>=s.local_hour
   and s.last_run_day is distinct from (now() at time zone w.timezone)::date
   and (s.last_attempt_day is distinct from (now() at time zone w.timezone)::date or s.attempt_count<3)
   and (s.last_attempt_at is null or s.last_attempt_at<=now()-interval '15 minutes')
  order by s.last_attempt_at nulls first,s.workspace_id limit 10 for update of s skip locked
 loop
  update public.workspace_review_schedules set last_attempt_at=now(),last_attempt_day=r.day_local,attempt_count=case when r.last_attempt_day=r.day_local then r.attempt_count+1 else 1 end where workspace_id=r.workspace_id;
  if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
   update public.workspace_review_schedules set enabled=false,last_status='owner_required',last_error_code=null where workspace_id=r.workspace_id;
   skipped:=skipped+1;
   continue;
  end if;
  begin
   perform public.run_daily_operations_review(r.workspace_id,r.configured_by);
   for task in select id from public.agent_tasks where workspace_id=r.workspace_id and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8
   loop
    perform public.run_specialist_review(r.workspace_id,r.configured_by,task.id);
   end loop;
   if r.commercial_drafts_enabled then
    perform public.queue_acquisition_demos(r.workspace_id,r.configured_by,r.commercial_draft_limit,null);
    draft_result:=public.prepare_commercial_drafts(r.workspace_id,r.configured_by,r.commercial_draft_limit);
    update public.workspace_review_schedules set last_drafts_created=(draft_result->>'created')::int,last_drafts_at=now() where workspace_id=r.workspace_id;
   end if;
   update public.workspace_review_schedules set last_run_day=r.day_local,last_run_at=now(),last_status='succeeded',last_error_code=null where workspace_id=r.workspace_id;
   succeeded:=succeeded+1;
  exception when others then
   update public.workspace_review_schedules set last_status='failed',last_error_code=sqlstate where workspace_id=r.workspace_id;
   failed:=failed+1;
  end;
 end loop;
 insert into public.review_scheduler_health(singleton,last_tick_at,processed) values(true,now(),succeeded+failed+skipped)
 on conflict(singleton) do update set last_tick_at=excluded.last_tick_at,processed=excluded.processed;
 return jsonb_build_object('succeeded',succeeded,'failed',failed,'skipped',skipped,'busy',false);
end $$;


commit;


-- Source: 0041_service_factory_workflows.sql
begin;
alter table public.offers add column if not exists production_workflow jsonb not null default '[]';
create or replace function public.valid_service_workflow(p_steps jsonb,p_deliverables text[])
returns boolean language plpgsql immutable security invoker set search_path=public,pg_temp as $$
declare s jsonb;
begin
 if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps)>20 or length(p_steps::text)>24000 then return false; end if;
 for s in select value from jsonb_array_elements(p_steps) loop
  if jsonb_typeof(s) is distinct from 'object' or coalesce(length(trim(s->>'title')),0) not between 1 and 160 or coalesce(s->>'role','') not in ('strategy','creative','production','quality','delivery') or coalesce(length(trim(s->>'instructions')),0) not between 1 and 1000 or coalesce(s->>'minutes','') !~ '^[0-9]{1,5}$' or (s->>'minutes')::int not between 1 and 10080 then return false; end if;
  if s->>'deliverable' is not null and not coalesce((s->>'deliverable')=any(p_deliverables),false) then return false; end if;
 end loop;
 return true;
end $$;
alter table public.offers add constraint offer_production_workflow_valid check(public.valid_service_workflow(production_workflow,included_deliverables));
create or replace function public.capture_deal_service_scope()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.offers%rowtype;
begin
 if tg_op='UPDATE' then
  if new.service_scope_snapshot is distinct from old.service_scope_snapshot then raise exception 'deal_scope_is_immutable'; end if;
  return new;
 end if;
 select * into strict o from public.offers where code=new.offer_code and active for share;
 if new.amount_usd_cents<>o.price_usd_cents then raise exception 'offer_price_changed'; end if;
 new.service_scope_snapshot:=jsonb_build_object('offerCode',o.code,'offerName',o.name,'description',o.service_description,'deliverables',o.included_deliverables,'intakeRequirements',o.intake_requirements,'priceCents',new.amount_usd_cents,'creditCents',new.credit_usd_cents,'billing',o.billing,'deliveryDays',o.delivery_business_days,'revisionRounds',o.revision_rounds,'workflow',o.production_workflow,'catalogueRevision',o.catalogue_revision,'estimatedCostCents',o.estimated_internal_cost_cents);
 return new;
end $$;

create table if not exists public.project_service_steps (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete restrict,
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 step_number integer not null check(step_number>0),
 title text not null, role text not null, instructions text not null, planned_minutes integer not null check(planned_minutes>0),
 required_deliverable text, status text not null default 'pending' check(status in ('pending','completed')),
 evidence text, deliverable_id uuid references public.deliverables(id), completed_by uuid references auth.users(id), completed_at timestamptz,
 unique(project_id,step_number),
 check(status<>'completed' or (completed_by is not null and completed_at is not null and length(trim(evidence))>0 and (required_deliverable is null or deliverable_id is not null)))
);
alter table public.project_service_steps enable row level security;
revoke all on public.project_service_steps from public,anon,authenticated;
grant select,insert,update on public.project_service_steps to service_role;
create or replace function public.initialize_project_workflow()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare steps jsonb; s record;
begin
 if new.status='in_production' and old.status='onboarding' then
  select service_scope_snapshot->'workflow' into steps from public.deals where id=new.deal_id and workspace_id=new.workspace_id;
  for s in select value,ordinality from jsonb_array_elements(coalesce(steps,'[]'::jsonb)) with ordinality loop
   insert into public.project_service_steps(project_id,workspace_id,step_number,title,role,instructions,planned_minutes,required_deliverable)
   values(new.id,new.workspace_id,s.ordinality,s.value->>'title',s.value->>'role',s.value->>'instructions',(s.value->>'minutes')::int,s.value->>'deliverable') on conflict(project_id,step_number) do nothing;
  end loop;
 end if;
 if new.status='in_review' and old.status is distinct from new.status then
  if exists(select 1 from public.project_service_steps where project_id=new.id and workspace_id=new.workspace_id and status<>'completed') then raise exception 'production_workflow_incomplete'; end if;
  if exists(select 1 from public.project_service_steps step_row join public.deliverables d on d.id=step_row.deliverable_id where step_row.project_id=new.id and step_row.workspace_id=new.workspace_id and exists(select 1 from public.deliverables n where n.project_id=new.id and n.workspace_id=new.workspace_id and n.title=d.title and n.version>d.version)) then raise exception 'production_evidence_outdated'; end if;
 end if;
 return new;
end $$;
drop trigger if exists project_workflow_transition on public.projects;
create trigger project_workflow_transition after update of status on public.projects for each row execute function public.initialize_project_workflow();
create or replace function public.complete_project_service_step(p_workspace uuid,p_actor uuid,p_step uuid,p_note text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare s public.project_service_steps%rowtype; p public.projects%rowtype; evidence_file uuid;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_note is null or length(trim(p_note)) not between 1 and 2000 then raise exception 'completion_evidence_required'; end if;
 select * into s from public.project_service_steps where id=p_step and workspace_id=p_workspace;
 if not found then raise exception 'step_unavailable'; end if;
 select * into p from public.projects where id=s.project_id and workspace_id=p_workspace for update;
 if not found or p.status not in ('in_production','revision') then raise exception 'production_unavailable'; end if;
 select * into strict s from public.project_service_steps where id=p_step and workspace_id=p_workspace for update;
 if exists(select 1 from public.project_service_steps where project_id=p.id and workspace_id=p_workspace and step_number<s.step_number and status<>'completed') then raise exception 'previous_steps_required'; end if;
 if s.required_deliverable is not null then
  select id into evidence_file from public.deliverables where project_id=p.id and workspace_id=p_workspace and title=s.required_deliverable and status in ('draft','in_review','approved') order by version desc limit 1;
  if evidence_file is null then raise exception 'required_file_missing'; end if;
  if exists(select 1 from public.deliverables d join public.deliverables selected on selected.id=evidence_file where d.project_id=p.id and d.title=s.required_deliverable and d.version>selected.version) then raise exception 'latest_file_required'; end if;
 end if;
 if s.status='completed' and s.deliverable_id is not distinct from evidence_file and s.evidence=trim(p_note) then return true; end if;
 update public.project_service_steps set status='completed',evidence=trim(p_note),deliverable_id=evidence_file,completed_by=p_actor,completed_at=now() where id=s.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'project',p.id,'project.workflow_step_completed',jsonb_build_object('step_id',s.id,'step_number',s.step_number,'deliverable_id',evidence_file));
 return true;
end $$;
revoke all on function public.complete_project_service_step(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.complete_project_service_step(uuid,uuid,uuid,text) to service_role;
commit;


-- Source: 0042_customer_billing_refund_recovery.sql
begin;
alter table public.customer_billing_invoices add column if not exists credits_reversed integer not null default 0 check(credits_reversed between 0 and credits);
alter table public.credit_ledger add column if not exists billing_refund_event_id text;
create unique index if not exists billing_refund_credit_once on public.credit_ledger(billing_refund_event_id) where billing_refund_event_id is not null;
create or replace function public.apply_customer_billing_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.customer_billing_contracts%rowtype; inv public.customer_billing_invoices%rowtype; sub text; cid text; invoice text; pi text; line jsonb; start_at timestamptz; end_at timestamptz; amt integer; state text; first_payment boolean; provider_price text; refund_total integer; new_reversal integer;
begin
 if p_event is null or length(p_event) not between 1 and 200 or p_created is null or p_created>now()+interval '5 minutes' then raise exception 'invalid_event'; end if;
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired') then
  cid:=p_object->'metadata'->>'trinity_customer_contract';
  if cid is null then return null; end if;
  select * into c from public.customer_billing_contracts where id=cid::uuid;
  if not found then raise exception 'contract_unavailable'; end if;
 elsif p_kind in ('invoice.paid','invoice.payment_failed') then
  sub:=coalesce(p_object->>'subscription',p_object->'parent'->'subscription_details'->>'subscription');
  select * into c from public.customer_billing_contracts where stripe_subscription_id=sub;
  if not found then
   if coalesce(p_object->'subscription_details'->'metadata'->>'trinity_customer_contract',p_object->'parent'->'subscription_details'->'metadata'->>'trinity_customer_contract') is not null then raise exception 'customer_checkout_not_bound_retry'; end if;
   return null;
  end if;
 elsif p_kind in ('customer.subscription.updated','customer.subscription.deleted') then
  select * into c from public.customer_billing_contracts where stripe_subscription_id=p_object->>'id';
  if not found then
   if p_object->'metadata'->>'trinity_customer_contract' is not null then raise exception 'customer_checkout_not_bound_retry'; end if;
   return null;
  end if;
 elsif p_kind='charge.refunded' then
  select * into inv from public.customer_billing_invoices where payment_intent_id=p_object->>'payment_intent';
  if not found then
   if exists(select 1 from public.customer_billing_contracts where stripe_customer_id=p_object->>'customer') then raise exception 'customer_refund_requires_review'; end if;
   return null;
  end if;
  select * into strict c from public.customer_billing_contracts where id=inv.contract_id;
 else return null;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(c.user_id::text,0));
 select * into strict c from public.customer_billing_contracts where id=c.id for update;
 if p_kind='charge.refunded' then select * into strict inv from public.customer_billing_invoices where invoice_id=inv.invoice_id and contract_id=c.id for update; end if;
 insert into public.webhook_receipts(provider,event_id) values('stripe',p_event) on conflict do nothing;
 if not found then return jsonb_build_object('status','duplicate'); end if;
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired') then
  if c.session_id is distinct from p_object->>'id' or p_object->'metadata'->>'trinity_customer_contract' is distinct from c.id::text then raise exception 'customer_session_mismatch'; end if;
  if p_kind='checkout.session.expired' then
   update public.customer_billing_contracts set status='expired' where id=c.id and status='pending';
   return jsonb_build_object('status','expired');
  end if;
  if p_object->>'payment_status' is distinct from 'paid' then return jsonb_build_object('status','unpaid'); end if;
  if p_object->>'currency' is distinct from 'usd' or p_object->>'mode' is distinct from 'subscription' or (p_object->>'amount_total')::int is distinct from c.price_cents or p_object->>'customer' is null or p_object->>'subscription' is null or p_object->>'invoice' is null then raise exception 'customer_checkout_terms_mismatch'; end if;
  if c.status='pending' then
   update public.customer_billing_contracts set stripe_customer_id=p_object->>'customer',stripe_subscription_id=p_object->>'subscription',first_invoice_id=p_object->>'invoice',status='awaiting_invoice' where id=c.id;
  elsif c.stripe_subscription_id is distinct from p_object->>'subscription' or c.stripe_customer_id is distinct from p_object->>'customer' then raise exception 'customer_binding_mismatch';
  end if;
  return jsonb_build_object('status','awaiting_invoice');
 elsif p_kind='invoice.paid' then
  invoice:=p_object->>'id'; amt:=(p_object->>'amount_paid')::int;
  first_payment:=invoice=c.first_invoice_id;
  if c.status in ('canceled','expired','review') or p_object->>'customer' is distinct from c.stripe_customer_id or p_object->>'currency' is distinct from 'usd' or p_object->>'status' is distinct from 'paid' or amt is distinct from c.price_cents or invoice is null then raise exception 'customer_invoice_requires_review'; end if;
  if (first_payment and p_object->>'billing_reason' is distinct from 'subscription_create') or (not first_payment and p_object->>'billing_reason' is distinct from 'subscription_cycle') then raise exception 'customer_invoice_adjustment'; end if;
  if jsonb_typeof(p_object->'lines'->'data') is distinct from 'array' or jsonb_array_length(p_object->'lines'->'data')<>1 or coalesce((p_object->'lines'->>'has_more')::boolean,false) then raise exception 'customer_invoice_lines'; end if;
  line:=p_object->'lines'->'data'->0;
  provider_price:=coalesce(line->'price'->>'id',line->'pricing'->'price_details'->>'price');
  if provider_price is distinct from c.price_id or (line->>'quantity')::int is distinct from 1 then raise exception 'customer_invoice_price_mismatch'; end if;
  start_at:=to_timestamp((line->'period'->>'start')::bigint); end_at:=to_timestamp((line->'period'->>'end')::bigint);
  if start_at is null or end_at is null or end_at<=start_at or end_at>start_at+interval '32 days' then raise exception 'customer_invoice_period'; end if;
  select * into inv from public.customer_billing_invoices where invoice_id=invoice;
  if found then
   if inv.contract_id<>c.id or inv.amount_cents<>amt or inv.period_start<>start_at or inv.period_end<>end_at then raise exception 'customer_invoice_binding'; end if;
   return jsonb_build_object('status','duplicate_invoice');
  end if;
  if not first_payment and (c.paid_through is null or start_at<c.paid_through) then raise exception 'customer_invoice_period_overlap'; end if;
  if first_payment and c.paid_through is not null then raise exception 'customer_initial_invoice_conflict'; end if;
  pi:=p_object->>'payment_intent';
  insert into public.customer_billing_invoices(invoice_id,contract_id,period_start,period_end,amount_cents,credits,payment_intent_id,paid_at)
   values(invoice,c.id,start_at,end_at,amt,c.monthly_credits,pi,p_created);
  insert into public.credit_ledger(user_id,delta,reason,billing_invoice_id) values(c.user_id,c.monthly_credits,'Paid subscription monthly credits',invoice);
  update public.customer_billing_contracts set paid_through=end_at,status=case when last_state_at>p_created and status='past_due' then status else 'active' end where id=c.id;
  return jsonb_build_object('status','customer_credits_granted');
 elsif p_kind='charge.refunded' then
  amt:=(p_object->>'amount_refunded')::int;
  if p_object->>'currency' is distinct from 'usd' or amt is null or amt<0 or amt>inv.amount_cents then raise exception 'customer_refund_mismatch'; end if;
  refund_total:=greatest(inv.refunded_cents,amt);
  new_reversal:=floor(inv.credits::numeric*refund_total/inv.amount_cents)::integer-inv.credits_reversed;
  if new_reversal>0 then
   insert into public.credit_ledger(user_id,delta,reason,billing_refund_event_id) values(c.user_id,-new_reversal,'Subscription refund credit reversal',p_event);
  end if;
  update public.customer_billing_invoices set refunded_cents=refund_total,credits_reversed=credits_reversed+greatest(0,new_reversal) where invoice_id=inv.invoice_id;
  if amt>0 and c.status not in ('canceled','expired') then update public.customer_billing_contracts set status='review' where id=c.id; end if;
  return jsonb_build_object('status','refund_review','creditsReversed',greatest(0,new_reversal));
 else
  if c.last_state_at is not null and c.last_state_at>=p_created then return jsonb_build_object('status','older_state_ignored'); end if;
  state:=case when p_kind='customer.subscription.deleted' or p_object->>'status'='canceled' then 'canceled' when p_kind='invoice.payment_failed' or p_object->>'status' in ('past_due','unpaid','paused','incomplete_expired') then 'past_due' else c.status end;
  if c.status in ('canceled','expired','review') then state:=c.status; end if;
  update public.customer_billing_contracts set status=state,last_state_at=p_created where id=c.id;
  return jsonb_build_object('status','customer_state_recorded');
 end if;
end $$;

-- Do not display a negative balance as usable credits. The negative ledger
-- balance is retained for reconciliation; it is not a monetary debt or charge.
commit;

-- Source: 0043_production_media_job_ownership.sql
-- Apply before deploying the corresponding studio server change.
create table if not exists public.studio_media_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  studio_job_id uuid not null,
  provider text not null check (provider in ('ltx_studio','fal_ai')),
  provider_job_id text not null,
  model_id text not null,
  created_at timestamptz not null default now(),
  unique(provider, provider_job_id)
);
alter table public.studio_media_jobs enable row level security;
revoke all on public.studio_media_jobs from anon, authenticated;
grant select, insert, update, delete on public.studio_media_jobs to service_role;
create index if not exists studio_media_jobs_owner_idx on public.studio_media_jobs(user_id);

-- Source: 0044_session_inactivity_policy.sql
-- Server-enforced 7-day idle-session timeout across owner and customer sessions.
create table if not exists public.user_session_activity (
  session_key text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create index if not exists idx_user_session_activity_user_expires
  on public.user_session_activity (user_id, expires_at);

alter table public.user_session_activity enable row level security;

revoke all on table public.user_session_activity from anon, authenticated;

create or replace function public.touch_user_session_activity(
  p_user uuid,
  p_session_key text,
  p_idle_seconds integer default 604800
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.user_session_activity%rowtype;
  v_now timestamptz := now();
  v_expires timestamptz;
begin
  if p_user is null or length(trim(coalesce(p_session_key, ''))) < 16 or p_idle_seconds is null or p_idle_seconds <= 0 then
    return false;
  end if;

  v_expires := v_now + make_interval(secs => p_idle_seconds);

  delete from public.user_session_activity
  where user_id = p_user
    and expires_at <= v_now;

  select *
  into v_row
  from public.user_session_activity
  where session_key = p_session_key
  for update;

  if found then
    if v_row.user_id <> p_user
       or v_row.last_active_at < (v_now - make_interval(secs => p_idle_seconds))
       or v_row.expires_at <= v_now then
      delete from public.user_session_activity where session_key = p_session_key;
      return false;
    end if;

    update public.user_session_activity
    set last_active_at = v_now,
        expires_at = v_expires
    where session_key = p_session_key;

    return true;
  end if;

  insert into public.user_session_activity (session_key, user_id, last_active_at, expires_at)
  values (p_session_key, p_user, v_now, v_expires)
  on conflict (session_key) do nothing;

  return exists (
    select 1
    from public.user_session_activity
    where session_key = p_session_key
      and user_id = p_user
      and expires_at > v_now
  );
end;
$$;

revoke all on function public.touch_user_session_activity(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.touch_user_session_activity(uuid, text, integer) to service_role;

-- Source: 0045_trinity_operating_system.sql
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

-- Source: 0046_trinity_completion.sql
-- Trinity completion: enforce contracted studio access, persist private media
-- and support the ninth (Brand) DNA dimension.
begin;

alter table public.customer_intelligence_events
  drop constraint if exists customer_intelligence_events_dimension_check;
alter table public.customer_intelligence_events
  add constraint customer_intelligence_events_dimension_check
  check (dimension in (
    'business','brand','audience','product','creative','marketing',
    'performance','commercial','experience'
  ));

create index if not exists customer_intelligence_events_project_created_idx
  on public.customer_intelligence_events(project_id,created_at desc)
  where project_id is not null;
create index if not exists studio_media_jobs_owner_job_idx
  on public.studio_media_jobs(user_id,studio_job_id,provider,status);
create index if not exists studio_assets_private_storage_idx
  on public.studio_assets(user_id,created_at desc)
  where storage_path is not null;

alter table public.studio_assets
  add column if not exists storage_path text;
alter table public.studio_media_jobs
  add column if not exists status text not null default 'submitted'
    check(status in ('submitted','processing','completed','failed')),
  add column if not exists storage_path text,
  add column if not exists media_type text,
  add column if not exists size_bytes bigint check(size_bytes is null or size_bytes>=0),
  add column if not exists completed_at timestamptz,
  add column if not exists error_code text;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'customer-assets',
  'customer-assets',
  false,
  104857600,
  array['image/png','image/jpeg','image/webp','video/mp4','video/webm']
)
on conflict(id) do update set
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

-- Plan access and individual contracted access remain separate.
create or replace function public.customer_studio_plan_allowed(
  p_user uuid,
  p_studio text
)
returns boolean
language sql
stable
security invoker
set search_path=public,pg_temp
as $$
  select coalesce((
    select p.delivery_model <> 'managed'
      and p_studio = any(p.allowed_studios)
    from public.plans p
    where p.slug = public.effective_customer_plan(p_user)
  ),false)
$$;

create or replace function public.customer_studio_allowed(
  p_user uuid,
  p_studio text
)
returns boolean
language sql
stable
security invoker
set search_path=public,pg_temp
as $$
  select public.customer_studio_plan_allowed(p_user,p_studio)
    or exists(
      select 1
      from public.customer_service_entitlements e
      where e.user_id=p_user
        and e.status='active'
        and (e.expires_at is null or e.expires_at>now())
        and e.service_key=case p_studio
          when 'Cinema Studio' then 'cinema_studio'
          when 'Image Studio' then 'image_studio'
          when 'Website Studio' then 'website_studio'
          when 'Campaign Studio' then 'campaign_studio'
          when 'Social Studio' then 'social_studio'
          when 'Sound Lab' then 'sound_lab'
          when '3D Studio' then 'studio_3d'
          when 'AI Creative Director' then 'creative_director'
          when 'Creative Director' then 'creative_director'
          else ''
        end
    )
$$;

revoke all on function public.customer_studio_plan_allowed(uuid,text)
  from public,anon,authenticated;
revoke all on function public.customer_studio_allowed(uuid,text)
  from public,anon,authenticated;
grant execute on function public.customer_studio_plan_allowed(uuid,text)
  to service_role;
grant execute on function public.customer_studio_allowed(uuid,text)
  to service_role;

-- Remove the legacy four-argument RPC so no server caller can bypass the
-- current catalogue price and contracted service-unit reservation.
drop function if exists public.prepare_cinema_scene_render(uuid,uuid,integer,integer);

-- Live catalogue pricing is read and checked inside the same transaction as
-- the job, service-unit reservation and credit reservation.
create or replace function public.prepare_cinema_scene_render(
  p_user uuid,
  p_bible uuid,
  p_scene integer,
  p_revision integer,
  p_expected integer default 5
)
returns jsonb
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
declare
  b public.video_production_bibles%rowtype;
  s jsonb;
  j uuid;
  shot_prompt text;
  v_snapshot jsonb;
  v_cost integer;
  v_plan_allowed boolean;
  v_usage jsonb;
begin
  v_plan_allowed:=public.customer_studio_plan_allowed(p_user,'Cinema Studio');
  if not v_plan_allowed and not exists(
    select 1 from public.customer_service_entitlements e
    where e.user_id=p_user
      and e.service_key='cinema_studio'
      and e.status='active'
      and (e.expires_at is null or e.expires_at>now())
  ) then
    raise exception 'cinema_access_required';
  end if;

  select *
    into b
    from public.video_production_bibles
    where id=p_bible and user_id=p_user
    for update;
  if not found or b.revision<>p_revision then
    raise exception 'plan_changed';
  end if;
  if b.aspect_ratio not in ('16:9','9:16','1:1') then
    raise exception 'invalid_aspect_ratio';
  end if;

  select value
    into s
    from jsonb_array_elements(b.scenes)
    where (value->>'sceneNumber')::integer=p_scene;
  if not found
    or s->>'status' is distinct from 'approved'
    or coalesce(length(s->>'prompt'),0) not between 1 and 8000
  then
    raise exception 'scene_not_approved';
  end if;

  v_snapshot:=jsonb_build_object(
    'prompt',s->>'prompt',
    'durationSec',s->'durationSec',
    'aspectRatio',b.aspect_ratio
  );
  if exists(
    select 1
    from public.studio_jobs
    where cinema_bible_id=b.id
      and cinema_scene_number=p_scene
      and (
        cinema_plan_revision=p_revision
        or cinema_render_snapshot=v_snapshot
        or (cinema_render_snapshot is null and prompt=s->>'prompt')
      )
  ) then
    raise exception 'scene_already_submitted';
  end if;

  select credits
    into strict v_cost
    from public.studio_credit_prices
    where operation='Cinema Scene Render'
    for share;
  if p_expected is distinct from v_cost then
    raise exception 'credit_price_changed';
  end if;

  shot_prompt:=s->>'prompt';
  insert into public.studio_jobs(
    user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,
    cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot
  ) values(
    p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',
    v_cost,'running',b.id,p_scene,p_revision,v_snapshot
  ) returning id into j;

  if not v_plan_allowed then
    v_usage:=public.reserve_customer_service_usage(
      p_user,
      'cinema_studio',
      1,
      'cinema-render:'||j::text,
      null,
      j
    );
    if coalesce((v_usage->>'allowed')::boolean,false) is distinct from true
      or coalesce((v_usage->>'tracked')::boolean,false) is distinct from true
    then
      raise exception 'service_allowance_exhausted';
    end if;
  end if;

  if not public.reserve_studio_credits(p_user,j,v_cost) then
    raise exception 'insufficient_credits';
  end if;

  return jsonb_build_object(
    'jobId',j,
    'prompt',shot_prompt,
    'aspectRatio',b.aspect_ratio,
    'durationSec',s->'durationSec'
  );
end
$$;

revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer)
  from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer)
  to service_role;

-- Reusable reservations remain idempotent after expiry/release. This prevents a
-- retry of the same job from colliding with the unique idempotency key.
create or replace function public.reserve_customer_service_usage(
  p_user uuid,
  p_service text,
  p_units integer,
  p_idempotency text,
  p_project uuid default null,
  p_job uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
declare
  e public.customer_service_entitlements%rowtype;
  existing public.customer_service_usage%rowtype;
  used_units bigint;
  has_grant boolean:=false;
  remaining_units bigint;
begin
  if p_user is null or p_service is null or p_service !~ '^[a-z][a-z0-9_]{1,79}$'
    or p_units is null or p_units not between 1 and 1000
    or p_idempotency is null or length(p_idempotency) not between 1 and 200
  then
    raise exception 'invalid_service_usage';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('service-usage:'||p_user::text||':'||p_service,0)
  );

  select *
    into existing
    from public.customer_service_usage
    where user_id=p_user and idempotency_key=p_idempotency
    for update;

  if found then
    if existing.service_key<>p_service or existing.units<>p_units then
      raise exception 'service_usage_idempotency_conflict';
    end if;
    if existing.status='consumed'
      or (existing.status='reserved' and existing.reservation_expires_at>now())
    then
      return jsonb_build_object(
        'allowed',true,'tracked',true,'usageId',existing.id,
        'status',existing.status,'idempotent',true
      );
    end if;
    if existing.status='reserved' then
      update public.customer_service_usage
        set status='released',updated_at=now()
        where id=existing.id;
    end if;
  end if;

  for e in
    select *
      from public.customer_service_entitlements
      where user_id=p_user
        and service_key=p_service
        and status='active'
        and (expires_at is null or expires_at>now())
      order by created_at,id
      for update
  loop
    has_grant:=true;
    if e.period_unit='monthly' then
      select coalesce(sum(u.units),0)
        into used_units
        from public.customer_service_usage u
        where u.entitlement_id=e.id
          and (
            u.status='consumed'
            or (
              u.status='reserved'
              and (
                u.reservation_expires_at>now()
                or exists(
                  select 1 from public.studio_jobs j
                  where j.id=u.studio_job_id and j.status='running'
                )
              )
            )
          )
          and u.created_at>=(date_trunc('month',now() at time zone 'UTC') at time zone 'UTC');
    else
      select coalesce(sum(u.units),0)
        into used_units
        from public.customer_service_usage u
        where u.entitlement_id=e.id
          and (
            u.status='consumed'
            or (
              u.status='reserved'
              and (
                u.reservation_expires_at>now()
                or exists(
                  select 1 from public.studio_jobs j
                  where j.id=u.studio_job_id and j.status='running'
                )
              )
            )
          );
    end if;

    if used_units+p_units<=e.allowance_units then
      remaining_units:=e.allowance_units-used_units-p_units;
      if existing.id is not null then
        update public.customer_service_usage
          set entitlement_id=e.id,
              project_id=p_project,
              studio_job_id=p_job,
              status='reserved',
              reservation_expires_at=now()+interval '2 hours',
              created_at=now(),
              updated_at=now()
          where id=existing.id
          returning id into existing.id;
      else
        insert into public.customer_service_usage(
          entitlement_id,user_id,service_key,idempotency_key,units,
          project_id,studio_job_id
        ) values(
          e.id,p_user,p_service,p_idempotency,p_units,p_project,p_job
        ) returning id into existing.id;
      end if;
      return jsonb_build_object(
        'allowed',true,'tracked',true,'usageId',existing.id,
        'remaining',remaining_units,'periodUnit',e.period_unit,'idempotent',false
      );
    end if;
  end loop;

  if not has_grant then
    return jsonb_build_object(
      'allowed',true,'tracked',false,'reason','plan_entitlement_applies'
    );
  end if;
  return jsonb_build_object(
    'allowed',false,'tracked',true,'reason','service_allowance_exhausted'
  );
end
$$;

create or replace function public.release_customer_service_usage(
  p_user uuid,
  p_idempotency text
)
returns boolean
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
begin
  update public.customer_service_usage
    set status='released',updated_at=now()
    where user_id=p_user
      and idempotency_key=p_idempotency
      and status='reserved';
  if found then return true; end if;
  return exists(
    select 1
      from public.customer_service_usage
      where user_id=p_user
        and idempotency_key=p_idempotency
        and status='released'
  );
end
$$;

-- Repair reservation state from durable deliverable/job records. This makes
-- transient confirmation/release RPC failures self-healing on workspace reads.
create or replace function public.reconcile_customer_service_usage(p_user uuid)
returns jsonb
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
declare
  v_consumed integer:=0;
  v_released integer:=0;
  v_extended integer:=0;
begin
  update public.customer_service_usage u
    set reservation_expires_at=now()+interval '2 hours',updated_at=now()
    where u.user_id=p_user
      and u.status='reserved'
      and u.reservation_expires_at<=now()
      and exists(
        select 1 from public.studio_jobs j
        where j.id=u.studio_job_id
          and j.user_id=u.user_id
          and j.status='running'
      );
  get diagnostics v_extended=row_count;

  update public.customer_service_usage u
    set status='consumed',updated_at=now()
    where u.user_id=p_user
      and u.status='reserved'
      and u.studio_job_id is not null
      and exists(
        select 1
          from public.studio_assets a
          where a.job_id=u.studio_job_id
            and a.user_id=u.user_id
      );
  get diagnostics v_consumed=row_count;

  update public.customer_service_usage u
    set status='released',updated_at=now()
    where u.user_id=p_user
      and u.status='reserved'
      and u.studio_job_id is not null
      and exists(
        select 1
          from public.studio_jobs j
          where j.id=u.studio_job_id
            and j.user_id=u.user_id
            and (
              j.status='failed'
              or (j.status='succeeded' and u.reservation_expires_at<=now())
            )
      )
      and not exists(
        select 1
          from public.studio_assets a
          where a.job_id=u.studio_job_id
            and a.user_id=u.user_id
      );
  get diagnostics v_released=row_count;

  return jsonb_build_object('consumed',v_consumed,'released',v_released,'extended',v_extended);
end
$$;

revoke all on function public.reconcile_customer_service_usage(uuid)
  from public,anon,authenticated;
grant execute on function public.reconcile_customer_service_usage(uuid)
  to service_role;

-- Server-side aggregation keeps the customer workspace from loading the entire
-- service-usage ledger just to display each active grant's remaining units.
create or replace function public.customer_service_entitlement_summary(p_user uuid)
returns table(
  id uuid,
  service_key text,
  allowance_units integer,
  used_units bigint,
  remaining_units bigint,
  period_unit text,
  expires_at timestamptz,
  reason text
)
language sql
stable
security invoker
set search_path=public,pg_temp
as $$
  select
    e.id,
    e.service_key,
    e.allowance_units,
    usage_totals.used_units,
    greatest(0,e.allowance_units::bigint-usage_totals.used_units)::bigint as remaining_units,
    e.period_unit,
    e.expires_at,
    e.reason
  from public.customer_service_entitlements e
  cross join lateral (
    select coalesce(sum(u.units),0)::bigint as used_units
    from public.customer_service_usage u
    where u.entitlement_id=e.id
      and (
        u.status='consumed'
        or (u.status='reserved' and u.reservation_expires_at>now())
      )
      and (
        e.period_unit='lifetime'
        or u.created_at>=(date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')
      )
  ) usage_totals
  where e.user_id=p_user
    and e.status='active'
    and (e.expires_at is null or e.expires_at>now())
  order by e.created_at desc,e.id
$$;
revoke all on function public.customer_service_entitlement_summary(uuid)
  from public,anon,authenticated;
grant execute on function public.customer_service_entitlement_summary(uuid)
  to service_role;

commit;


-- Migration 0047: Customer Business OS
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

-- Source: 0047_customer_business_os.sql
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

-- Source: 0048_paid_research_acquisition.sql
-- Paid public research acquisition and durable run idempotency.
begin;

alter table public.prospects
  drop constraint if exists prospects_source_check;
alter table public.prospects
  add constraint prospects_source_check
  check (source in (
    'google_places',
    'meta_ad_library',
    'kickstarter',
    'indiegogo',
    'product_hunt',
    'manual',
    'apify_research'
  ));

alter table public.research_runs
  add column if not exists country_code text;
alter table public.research_runs
  drop constraint if exists research_runs_country_code_check;
alter table public.research_runs
  add constraint research_runs_country_code_check
  check (country_code is null or country_code in ('us','co','mx','ca','gb','au'));

do $$
begin
  if exists (
    select 1
    from public.research_runs
    where status in ('queued','running')
      and cache_fingerprint is not null
    group by workspace_id,cache_fingerprint
    having count(*)>1
  ) then
    raise exception 'Duplicate active research fingerprints exist; reconcile active Apify runs before migration 0048.';
  end if;
end $$;

create unique index if not exists research_runs_active_fingerprint_unique
  on public.research_runs(workspace_id,cache_fingerprint)
  where status in ('queued','running') and cache_fingerprint is not null;

create index if not exists research_records_review_created_idx
  on public.research_records(workspace_id,status,created_at desc);

commit;


-- Source: 0049_session_inactivity_tombstones.sql
-- Prevent expired Supabase sessions from being resurrected after their activity row is purged.
-- Expired session rows are retained as tombstones: a new login receives a new session_id.

create or replace function public.touch_user_session_activity(
  p_user uuid,
  p_session_key text,
  p_idle_seconds integer default 604800
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.user_session_activity%rowtype;
  v_now timestamptz := now();
  v_expires timestamptz;
begin
  if p_user is null
     or length(trim(coalesce(p_session_key, ''))) < 16
     or p_idle_seconds is null
     or p_idle_seconds <= 0
     or p_idle_seconds > 604800 then
    return false;
  end if;

  v_expires := v_now + make_interval(secs => p_idle_seconds);

  select *
    into v_row
    from public.user_session_activity
    where session_key = p_session_key
    for update;

  if found then
    if v_row.user_id <> p_user
       or v_row.last_active_at < (v_now - make_interval(secs => p_idle_seconds))
       or v_row.expires_at <= v_now then
      -- Keep this expired row as a tombstone. Deleting it would allow the same
      -- still-valid Supabase refresh session to insert itself again.
      return false;
    end if;

    update public.user_session_activity
      set last_active_at = v_now,
          expires_at = v_expires
      where session_key = p_session_key;

    return true;
  end if;

  insert into public.user_session_activity (
    session_key,
    user_id,
    last_active_at,
    expires_at
  )
  values (
    p_session_key,
    p_user,
    v_now,
    v_expires
  )
  on conflict (session_key) do nothing;

  if found then
    return true;
  end if;

  -- A concurrent request may have inserted the key after the initial read.
  select *
    into v_row
    from public.user_session_activity
    where session_key = p_session_key
    for update;

  if not found
     or v_row.user_id <> p_user
     or v_row.last_active_at < (v_now - make_interval(secs => p_idle_seconds))
     or v_row.expires_at <= v_now then
    return false;
  end if;

  update public.user_session_activity
    set last_active_at = v_now,
        expires_at = v_expires
    where session_key = p_session_key;

  return true;
end;
$$;

revoke all on function public.touch_user_session_activity(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.touch_user_session_activity(uuid, text, integer)
  to service_role;


-- Migration 0050: Business assistant access and atomic approvals
begin;

-- Manual, time-limited Business OS access. Independent of payment and creative credits.
create table public.customer_business_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  monthly_requests integer not null check (monthly_requests between 1 and 10000),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  reason text not null check (length(trim(reason)) between 1 and 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.customer_business_request_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index customer_business_request_attempts_user_time_idx
  on public.customer_business_request_attempts(user_id, created_at);
create index customer_business_request_attempts_time_idx
  on public.customer_business_request_attempts(created_at);

alter table public.customer_business_access enable row level security;
alter table public.customer_business_request_attempts enable row level security;
revoke all on public.customer_business_access, public.customer_business_request_attempts
  from public, anon, authenticated;
grant select, insert, update on public.customer_business_access to service_role;
grant select, insert on public.customer_business_request_attempts to service_role;

create function public.read_business_assistant_access(p_user uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_grant public.customer_business_access%rowtype;
  v_used integer;
  v_month timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  select * into v_grant from public.customer_business_access where user_id = p_user;
  select count(*) into v_used from public.customer_business_request_attempts
    where user_id = p_user and created_at >= v_month;
  return jsonb_build_object(
    'status', case when v_grant.user_id is null then 'not_granted'
      when v_grant.revoked_at is not null then 'revoked'
      when v_grant.expires_at <= now() then 'expired'
      when v_used >= v_grant.monthly_requests then 'exhausted'
      else 'active' end,
    'monthlyLimit', coalesce(v_grant.monthly_requests, 0),
    'used', v_used,
    'remaining', greatest(0, coalesce(v_grant.monthly_requests, 0) - v_used),
    'expiresAt', v_grant.expires_at,
    'resetsAt', (date_trunc('month', now() at time zone 'UTC') + interval '1 month') at time zone 'UTC'
  );
end;
$$;

-- Serialized short transaction; counts attempts BEFORE a paid model can be invoked.
-- Failed/unknown provider outcomes consume the allowance conservatively.
create function public.reserve_business_assistant_request(p_user uuid, p_daily_limit integer)
returns text language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_access jsonb;
  v_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_user is null or p_daily_limit is null or p_daily_limit not between 1 and 100000 then
    return 'disabled';
  end if;
  perform pg_advisory_xact_lock(75814201::bigint);
  v_access := public.read_business_assistant_access(p_user);
  if v_access->>'status' <> 'active' then return v_access->>'status'; end if;
  if (select count(*) from public.customer_business_request_attempts
      where user_id = p_user and created_at >= now() - interval '1 hour') >= 30 then
    return 'hourly_limit';
  end if;
  if (select count(*) from public.customer_business_request_attempts
      where created_at >= v_day) >= p_daily_limit then
    return 'platform_daily_limit';
  end if;
  insert into public.customer_business_request_attempts(user_id) values(p_user);
  return 'reserved';
end;
$$;

-- Called only by the server after its designated platform-owner check.
-- A grant/revoke and its audit entry commit together. No invoice or payment is created.
create function public.set_business_assistant_access(
  p_user uuid, p_actor uuid, p_monthly_requests integer, p_days integer,
  p_reason text, p_revoke boolean
)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_user is null or p_actor is null or p_revoke is null
    or p_monthly_requests is null or p_monthly_requests not between 1 and 10000
    or p_days is null or p_days not between 1 and 365
    or length(trim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'invalid_access_change';
  end if;
  perform pg_advisory_xact_lock(75814201::bigint);
  if p_revoke then
    update public.customer_business_access set revoked_at = now(), reason = trim(p_reason),
      updated_by = p_actor, updated_at = now() where user_id = p_user;
    if not found then return false; end if;
  else
    insert into public.customer_business_access(user_id, monthly_requests, expires_at, reason, updated_by)
      values (p_user, p_monthly_requests, now() + make_interval(days => p_days), trim(p_reason), p_actor)
    on conflict (user_id) do update set monthly_requests = excluded.monthly_requests,
      expires_at = excluded.expires_at, reason = excluded.reason, updated_by = excluded.updated_by,
      revoked_at = null, updated_at = now();
  end if;
  insert into public.customer_business_activity(user_id,event_type,title,summary,metadata)
    values(p_user, 'assistant_access_changed',
      case when p_revoke then 'MUSE access revoked' else 'MUSE access granted' end,
      trim(p_reason), jsonb_build_object('source','manual','actor',p_actor,
        'monthly_requests',p_monthly_requests,'days',p_days,'revoked',p_revoke));
  return true;
end;
$$;

-- A decision is an authorization, NOT execution. Reject even with no connection.
-- Row locks and one transaction avoid conflicting decisions and half-written tasks.
create function public.decide_business_approval(
  p_user uuid, p_approval uuid, p_decision text, p_note text
)
returns text language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_approval public.customer_business_approvals%rowtype;
  v_task public.customer_business_tasks%rowtype;
  v_execution text;
begin
  if p_user is null or p_approval is null or p_decision is null
    or p_decision not in ('approved','rejected') or length(coalesce(p_note,'')) > 1000 then
    raise exception 'invalid_decision';
  end if;
  -- Use the same task-then-approval lock order as connection activation.
  select t.* into v_task from public.customer_business_tasks t
    join public.customer_business_approvals a on a.task_id=t.id and a.user_id=t.user_id
    where a.id=p_approval and a.user_id=p_user for update of t;
  if not found then raise exception 'approval_unavailable'; end if;
  select * into v_approval from public.customer_business_approvals
    where id=p_approval and user_id=p_user for update;
  if not found or not v_task.requires_approval
    or v_task.approval_status <> v_approval.status
    or v_task.status not in ('awaiting_approval','blocked')
    or v_approval.status not in ('pending','needs_connection') then
    raise exception 'approval_unavailable';
  end if;
  if p_decision = 'approved' then
    if v_approval.status <> 'pending' or v_approval.connector_key is null then
      raise exception 'connection_required';
    end if;
    perform 1 from public.customer_business_connections
      where user_id=p_user and provider_key=v_approval.connector_key and status='connected' for share;
    if not found then raise exception 'connection_required'; end if;
  end if;
  v_execution := case when p_decision='approved' then 'awaiting_connector_handler' else 'not_started' end;
  update public.customer_business_approvals set status=p_decision, execution_status=v_execution,
    decision_note=nullif(trim(coalesce(p_note,'')),''), reviewed_by=p_user,
    reviewed_at=now(), updated_at=now() where id=p_approval and user_id=p_user;
  update public.customer_business_tasks set status=case when p_decision='approved' then 'blocked' else 'cancelled' end,
    approval_status=p_decision, blocked_reason=case when p_decision='approved'
      then 'Approved. No external action has run; a verified connector handler is required.'
      else 'Rejected by the business owner.' end, updated_at=now()
    where id=v_task.id and user_id=p_user;
  insert into public.customer_business_activity(user_id,event_type,title,summary,metadata)
    values(p_user,case when p_decision='approved' then 'action_authorised' else 'action_rejected' end,
      case when p_decision='approved' then 'Action authorised' else 'Action rejected' end,
      case when p_decision='approved' then 'Authorisation recorded; no external action was executed.'
      else 'The proposed external action was rejected.' end,
      jsonb_build_object('approval_id',p_approval,'task_id',v_task.id));
  return v_execution;
end;
$$;

revoke all on function public.read_business_assistant_access(uuid),
  public.reserve_business_assistant_request(uuid,integer),
  public.set_business_assistant_access(uuid,uuid,integer,integer,text,boolean),
  public.decide_business_approval(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.read_business_assistant_access(uuid),
  public.reserve_business_assistant_request(uuid,integer),
  public.set_business_assistant_access(uuid,uuid,integer,integer,text,boolean),
  public.decide_business_approval(uuid,uuid,text,text) to service_role;

commit;

-- Migration 0051: Customer daily intelligence
begin;

-- One real, evidence-backed daily review per business and local day.
create table public.customer_business_review_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  local_hour integer not null default 8 check (local_hour between 0 and 23),
  last_run_day date,
  updated_at timestamptz not null default now()
);
create table public.customer_business_briefings (
  user_id uuid not null references auth.users(id) on delete cascade,
  local_day date not null,
  observed_at timestamptz not null default now(),
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  primary key (user_id, local_day)
);
alter table public.customer_business_review_settings enable row level security;
alter table public.customer_business_briefings enable row level security;
revoke all on public.customer_business_review_settings, public.customer_business_briefings
  from public, anon, authenticated;
grant select, insert, update on public.customer_business_review_settings,
  public.customer_business_briefings to service_role;

create function public.save_customer_review_settings(p_user uuid, p_enabled boolean, p_hour integer)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_user is null or p_enabled is null or p_hour is null or p_hour not between 0 and 23
    or not exists (select 1 from public.customer_business_profiles where user_id=p_user)
  then raise exception 'invalid_review_settings'; end if;
  perform pg_advisory_xact_lock(hashtextextended('customer-review:' || p_user::text,0));
  insert into public.customer_business_review_settings(user_id,enabled,local_hour)
    values(p_user,p_enabled,p_hour)
  on conflict (user_id) do update set enabled=excluded.enabled,
    local_hour=excluded.local_hour,updated_at=now();
  return true;
end;
$$;

-- Specialist work is an actual database read, not an invented model result.
-- It never sends, buys, publishes, changes CRM records, or calls a paid provider.
create function public.refresh_customer_business_briefing(p_user uuid)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_zone text;
  v_day date;
  v_evidence jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('customer-review:' || p_user::text,0));
  select p.timezone into v_zone from public.customer_business_profiles p
    join pg_timezone_names z on z.name=p.timezone where p.user_id=p_user;
  if not found then raise exception 'business_profile_required'; end if;
  v_day := (now() at time zone v_zone)::date;
  select jsonb_build_object(
    'goals', (select count(*) from public.customer_business_goals where user_id=p_user and status='active'),
    'overdueGoals', (select count(*) from public.customer_business_goals where user_id=p_user and status='active' and due_date<v_day),
    'openTasks', (select count(*) from public.customer_business_tasks where user_id=p_user and status not in ('completed','cancelled')),
    'overdueTasks', (select count(*) from public.customer_business_tasks where user_id=p_user and status not in ('completed','cancelled') and due_at<now()),
    'pendingApprovals', (select count(*) from public.customer_business_approvals where user_id=p_user and status='pending'),
    'blockedApprovals', (select count(*) from public.customer_business_approvals where user_id=p_user and status='needs_connection'),
    'connectedApps', (select count(*) from public.customer_business_connections where user_id=p_user and status='connected'),
    'unhealthyApps', (select count(*) from public.customer_business_connections where user_id=p_user and status in ('degraded','failed')),
    'completedToday', (select count(*) from public.customer_business_tasks where user_id=p_user and status='completed' and (completed_at at time zone v_zone)::date=v_day),
    'nextTasks', coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'department',department,'status',status))
      from (select id,title,department,status from public.customer_business_tasks where user_id=p_user
        and status not in ('completed','cancelled') order by
        case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
        due_at nulls last,created_at,id limit 5) t), '[]'::jsonb)
  ) into v_evidence;
  insert into public.customer_business_briefings(user_id,local_day,evidence)
    values(p_user,v_day,v_evidence)
  on conflict (user_id,local_day) do update set observed_at=now(), evidence=excluded.evidence;
  update public.customer_business_review_settings set last_run_day=v_day where user_id=p_user;
  return v_evidence;
end;
$$;

create function public.run_due_customer_business_reviews()
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  r record;
  done_count integer:=0;
  failure_count integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('customer-review-scheduler',0)) then
    return jsonb_build_object('processed',0,'failed',0,'busy',true);
  end if;
  for r in
    select s.user_id from public.customer_business_review_settings s
      join public.customer_business_profiles p on p.user_id=s.user_id
      join pg_timezone_names z on z.name=p.timezone
    where s.enabled and extract(hour from now() at time zone p.timezone)>=s.local_hour
      and s.last_run_day is distinct from (now() at time zone p.timezone)::date
    order by s.last_run_day nulls first,s.user_id limit 50
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('customer-review:' || r.user_id::text,0)) then continue; end if;
    -- Recheck after obtaining the same per-customer lock as the settings function.
    if not exists (
      select 1 from public.customer_business_review_settings s
      join public.customer_business_profiles p on p.user_id=s.user_id
      where s.user_id=r.user_id and s.enabled
        and extract(hour from now() at time zone p.timezone)>=s.local_hour
        and s.last_run_day is distinct from (now() at time zone p.timezone)::date
    ) then continue; end if;
    begin
      perform public.refresh_customer_business_briefing(r.user_id);
      done_count:=done_count+1;
    exception when others then failure_count:=failure_count+1;
    end;
  end loop;
  return jsonb_build_object('processed',done_count,'failed',failure_count,'busy',false);
end;
$$;

revoke all on function public.save_customer_review_settings(uuid,boolean,integer),
  public.refresh_customer_business_briefing(uuid), public.run_due_customer_business_reviews()
  from public,anon,authenticated;
grant execute on function public.save_customer_review_settings(uuid,boolean,integer),
  public.refresh_customer_business_briefing(uuid), public.run_due_customer_business_reviews()
  to service_role;
commit;

-- Migration 0052: Customer specialist drafts
begin;

-- A specialist draft is a separate, durable artifact, never proof that an external
-- business outcome occurred. A unique task key prevents duplicate model submissions.
create table public.customer_business_deliverables (
  task_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('running','ready','reconciliation_required')),
  content text check (content is null or length(content) between 1 and 16000),
  provider text,
  model_id text,
  request_id text,
  estimated_cost_cents integer check (estimated_cost_cents is null or estimated_cost_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(task_id,user_id) references public.customer_business_tasks(id,user_id) on delete cascade,
  check (status <> 'ready' or (content is not null and request_id is not null and model_id is not null))
);
create index customer_business_deliverables_user_idx on public.customer_business_deliverables(user_id,updated_at desc);
alter table public.customer_business_deliverables enable row level security;
revoke all on public.customer_business_deliverables from public,anon,authenticated;
grant select,insert,update on public.customer_business_deliverables to service_role;

create function public.claim_customer_specialist_draft(p_user uuid,p_task uuid,p_daily_limit integer)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  v_task public.customer_business_tasks%rowtype;
  v_status text;
begin
  select * into v_task from public.customer_business_tasks
    where id=p_task and user_id=p_user for update;
  if not found or v_task.action_type<>'internal_task' or v_task.requires_approval
    or v_task.status not in ('open','in_progress')
  then return 'unavailable'; end if;
  if exists(select 1 from public.customer_business_deliverables where task_id=p_task and user_id=p_user)
    then return 'already_claimed'; end if;
  v_status:=public.reserve_business_assistant_request(p_user,p_daily_limit);
  if v_status<>'reserved' then return v_status; end if;
  insert into public.customer_business_deliverables(task_id,user_id,status) values(p_task,p_user,'running');
  return 'claimed';
end;
$$;

create function public.finish_customer_specialist_draft(
  p_user uuid,p_task uuid,p_content text,p_provider text,p_model text,p_request text,p_cost integer
)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if length(trim(coalesce(p_content,''))) not between 1 and 16000
    or length(trim(coalesce(p_model,'')))=0 or length(trim(coalesce(p_request,'')))=0
    or length(trim(coalesce(p_provider,'')))=0 then raise exception 'invalid_draft'; end if;
  update public.customer_business_deliverables set status='ready',content=trim(p_content),
    provider=p_provider,model_id=p_model,request_id=p_request,estimated_cost_cents=p_cost,
    updated_at=now() where task_id=p_task and user_id=p_user and status='running';
  if not found then return false; end if;
  insert into public.customer_business_activity(user_id,event_type,title,summary,metadata)
    values(p_user,'specialist_draft_ready','Specialist draft ready',
      'A draft artifact was saved for review. No external action was performed.',
      jsonb_build_object('task_id',p_task,'request_id',p_request,'provider',p_provider,'model',p_model));
  return true;
end;
$$;
revoke all on function public.claim_customer_specialist_draft(uuid,uuid,integer),
  public.finish_customer_specialist_draft(uuid,uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.claim_customer_specialist_draft(uuid,uuid,integer),
  public.finish_customer_specialist_draft(uuid,uuid,text,text,text,text,integer) to service_role;
commit;

-- Migration 0053: Owner revenue pilot
begin;

-- Owner-approved commercial pilot. No new provider run, send, charge or publication.
create table public.owner_revenue_pilots (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  configured_by uuid not null references auth.users(id),
  enabled boolean not null default false,
  offer_code text not null,
  batch_limit integer not null default 3 check (batch_limit between 1 and 5),
  last_attempt_at timestamptz,
  last_status text not null default 'never_run' check (last_status in ('never_run','succeeded','failed','owner_required')),
  updated_at timestamptz not null default now()
);
create table public.owner_revenue_pilot_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  offer_code text not null,
  started_at timestamptz not null default now(),
  status text not null check (status in ('succeeded','failed')),
  result jsonb not null check (jsonb_typeof(result)='object')
);
create index owner_revenue_pilot_runs_recent on public.owner_revenue_pilot_runs(workspace_id,started_at desc);
alter table public.owner_revenue_pilots enable row level security;
alter table public.owner_revenue_pilot_runs enable row level security;
revoke all on public.owner_revenue_pilots,public.owner_revenue_pilot_runs from public,anon,authenticated;
grant select,insert,update on public.owner_revenue_pilots to service_role;
grant select,insert on public.owner_revenue_pilot_runs to service_role;

create function public.save_owner_revenue_pilot(p_workspace uuid,p_actor uuid,p_enabled boolean,p_offer text,p_limit integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
  if p_enabled is null or p_limit is null or p_limit not between 1 and 5 or length(trim(coalesce(p_offer,''))) not between 1 and 120 then raise exception 'invalid_pilot'; end if;
  if p_enabled and not exists(select 1 from public.offers where code=p_offer and active and price_usd_cents>0 and estimated_internal_cost_cents>=0 and estimated_internal_cost_cents<price_usd_cents) then raise exception 'profitable_active_offer_required'; end if;
  insert into public.owner_revenue_pilots(workspace_id,configured_by,enabled,offer_code,batch_limit)
  values(p_workspace,p_actor,p_enabled,p_offer,p_limit)
  on conflict(workspace_id) do update set configured_by=excluded.configured_by,enabled=excluded.enabled,offer_code=excluded.offer_code,batch_limit=excluded.batch_limit,updated_at=now();
  return true;
end $$;

-- Same commercial lock and queue cap as the existing manual draft preparation path.
create function public.prepare_pilot_offer_drafts(p_workspace uuid,p_actor uuid,p_offer text,p_limit integer)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r record; n integer:=0; capacity integer;
begin
  if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
  if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_limit'; end if;
  perform pg_advisory_xact_lock(hashtextextended('commercial-drafts:'||p_workspace::text,0));
  select * into strict w from public.workspaces where id=p_workspace;
  select greatest(0,least(p_limit,w.daily_demo_quota,w.daily_send_cap-count(*)))::integer into capacity from public.messages where workspace_id=p_workspace and status in ('draft','approved','sending');
  for r in
    select p.id as prospect_id,p.company_name,d.id as demo_id,c.id as channel_id,o.name as offer_name
    from public.prospects p
    join public.offers o on o.code=p.proposed_offer and o.code=p_offer and o.active and o.price_usd_cents>0 and o.estimated_internal_cost_cents>=0 and o.estimated_internal_cost_cents<o.price_usd_cents and o.segment in ('any',p.segment)
    join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11 and q.fit_score>=4
    join lateral(select id from public.demos where prospect_id=p.id and workspace_id=p.workspace_id and status='ready' and storage_path is not null and quality_score>=0.8 and generation_input->>'offer'=p_offer order by created_at desc limit 1)d on true
    join lateral(select id from public.contact_channels c where c.prospect_id=p.id and c.workspace_id=p.workspace_id and c.kind='email' and c.value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and c.source_url like 'https://%' and not exists(select 1 from public.suppression_list s where s.workspace_id=p_workspace and s.value in (lower(c.value),split_part(lower(c.value),'@',2),p.domain)) order by c.created_at limit 1)c on true
    where p.workspace_id=p_workspace and p.status='demo_ready' and not exists(select 1 from public.messages m where m.workspace_id=p_workspace and m.prospect_id=p.id)
    order by q.total desc,p.created_at,p.id limit capacity for update of p skip locked
  loop
    insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,subject,body,status)
      values(p_workspace,r.prospect_id,r.channel_id,r.demo_id,gen_random_uuid(),0,
      'Creative concept for '||left(regexp_replace(r.company_name,'[[:cntrl:]]',' ','g'),120),
      'Hi, we prepared a speculative creative concept for your business. If you are interested, we would be happy to share the direction and discuss our '||left(regexp_replace(r.offer_name,'[[:cntrl:]]',' ','g'),120)||' offering. No obligation.','draft');
    n:=n+1;
  end loop;
  return n;
end $$;

-- Atomic per-workspace tick, with bounded work and a persisted evidence receipt.
-- The same transaction protects the owner's pause setting and the work it authorizes.
create function public.run_owner_revenue_pilot(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare s public.owner_revenue_pilots%rowtype; prospect record; task record; snapshot jsonb; delivery jsonb; outcome jsonb; queued integer:=0; drafts integer:=0; reviews integer:=0;
begin
  if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
  select * into s from public.owner_revenue_pilots where workspace_id=p_workspace for update;
  if not found or not s.enabled or s.configured_by<>p_actor then return jsonb_build_object('status','paused'); end if;
  if s.last_attempt_at is not null and s.last_attempt_at>now()-interval '15 minutes' then return jsonb_build_object('status','recently_run'); end if;
  update public.owner_revenue_pilots set last_attempt_at=now() where workspace_id=p_workspace;
  begin
    if not exists(select 1 from public.offers where code=s.offer_code and active and price_usd_cents>0 and estimated_internal_cost_cents>=0 and estimated_internal_cost_cents<price_usd_cents) then raise exception 'offer_no_longer_eligible'; end if;
    snapshot:=public.get_muse_business_snapshot(p_workspace,p_actor);
    perform public.run_daily_operations_review(p_workspace,p_actor);
    for task in select id from public.agent_tasks where workspace_id=p_workspace and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8 loop
      perform public.run_specialist_review(p_workspace,p_actor,task.id);
      reviews:=reviews+1;
    end loop;
    -- Avoid creating new acquisition work while uncertain sends or overdue delivery need attention.
    if (snapshot->>'gapCents')::bigint>0 and (snapshot->>'uncertain')::integer=0 and (snapshot->>'overdue')::integer=0 then
      for prospect in select p.id from public.prospects p
        join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11 and q.fit_score>=4
        where p.workspace_id=p_workspace and p.status='qualified' and p.proposed_offer=s.offer_code
        order by q.total desc,p.created_at,p.id limit s.batch_limit
      loop
        queued:=queued+coalesce((public.queue_acquisition_demos(p_workspace,p_actor,1,prospect.id)->>'queued')::integer,0);
      end loop;
      drafts:=public.prepare_pilot_offer_drafts(p_workspace,p_actor,s.offer_code,s.batch_limit);
    end if;
    delivery:=public.run_paid_delivery_jobs(p_workspace,p_actor,s.batch_limit);
    outcome:=jsonb_build_object('status','succeeded','snapshot',snapshot,'demosQueued',queued,'draftsPrepared',drafts,'specialistReviews',reviews,'deliveryPrepared',delivery->'prepared','deliveryFailed',delivery->'failed');
    update public.owner_revenue_pilots set last_status='succeeded' where workspace_id=p_workspace;
    insert into public.owner_revenue_pilot_runs(workspace_id,offer_code,status,result) values(p_workspace,s.offer_code,'succeeded',outcome);
    return outcome;
  exception when others then
    outcome:=jsonb_build_object('status','failed','errorCode',case when sqlerrm='offer_no_longer_eligible' then 'offer_no_longer_eligible' else sqlstate end);
    update public.owner_revenue_pilots set last_status='failed' where workspace_id=p_workspace;
    insert into public.owner_revenue_pilot_runs(workspace_id,offer_code,status,result) values(p_workspace,s.offer_code,'failed',outcome);
    return outcome;
  end;
end $$;

create function public.run_due_owner_revenue_pilots()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; outcome jsonb; processed integer:=0; failed integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('owner-revenue-pilot-scheduler',0)) then return jsonb_build_object('processed',0,'failed',0,'busy',true); end if;
  for r in select workspace_id,configured_by from public.owner_revenue_pilots where enabled and (last_attempt_at is null or last_attempt_at<=now()-interval '15 minutes') order by last_attempt_at nulls first,workspace_id limit 10 for update skip locked
  loop
    if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
      update public.owner_revenue_pilots set enabled=false,last_status='owner_required' where workspace_id=r.workspace_id;
      continue;
    end if;
    outcome:=public.run_owner_revenue_pilot(r.workspace_id,r.configured_by);
    if outcome->>'status'='succeeded' then processed:=processed+1; elsif outcome->>'status'='failed' then failed:=failed+1; end if;
  end loop;
  return jsonb_build_object('processed',processed,'failed',failed,'busy',false);
end $$;
revoke all on function public.save_owner_revenue_pilot(uuid,uuid,boolean,text,integer),public.prepare_pilot_offer_drafts(uuid,uuid,text,integer),public.run_owner_revenue_pilot(uuid,uuid),public.run_due_owner_revenue_pilots() from public,anon,authenticated;
grant execute on function public.save_owner_revenue_pilot(uuid,uuid,boolean,text,integer),public.prepare_pilot_offer_drafts(uuid,uuid,text,integer),public.run_owner_revenue_pilot(uuid,uuid),public.run_due_owner_revenue_pilots() to service_role;
commit;
