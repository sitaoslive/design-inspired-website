Trinity Studio Console — Antigravity build spec
Dec 13, 2026 · @Daniela
The Console is the one screen where Trinity AI Studio runs its sales and delivery: it queues prospects, shows each free demo with its draft message for one-click approval, tracks every deal to payment, and enforces the daily activity that produces revenue. No software can guarantee sales; this one is built so every screen drives a revenue action and nothing that loses money (unsent follow-ups, slow replies, compliance mistakes) can slip through.
1. Design review
The Console is a thin control layer: Supabase holds all data, n8n runs all background jobs, GoHighLevel sends all email, and Stripe takes all payments. The Console owns only the screens, the approval decisions and the rules that protect revenue and compliance.
Weaknesses found in the initial idea
Weakness
Why it matters
Resolution in this spec
Logic split between n8n, GoHighLevel and the app
The same rule (for example, "don't email an opted-out address") would live in three places and drift
Each rule has one owner. Compliance rules live in Postgres triggers, so no caller can bypass them
n8n and GHL can both send follow-ups
Duplicate emails, possible CAN-SPAM exposure
Only GHL sends. n8n only asks the Console to queue a message; the Console only hands approved messages to GHL
Webhooks arrive twice or out of order
Double revenue counts, double onboarding
Every webhook is recorded in webhook_receipts with a unique (provider, event_id) and processed once
Prices hard-coded in several places
A price change breaks sales pages, checkout and reports
One offers table is the source of truth; Stripe price IDs are stored there
Building a big platform delays revenue
Zero customers today
Milestone 1 ships the approval queue in about a week; everything else waits for the first payment
Alternatives compared
Design
Description
Verdict
A. Console + n8n + GHL + Stripe
Thin UI, existing services do the heavy work
Chosen. Fastest to revenue; every part can be swapped
B. All logic in Supabase Edge Functions, no n8n
One codebase, typed end to end
Rejected for now: you'd rebuild retries, scheduling and connectors that n8n already gives you. Revisit at 30K USD/month
C. Everything inside GoHighLevel
No custom app
Rejected: GHL can't show video demos side by side with drafts, can't enforce the rules as hard database constraints, and can't become a product later
D. Build the Console in Lovable
Faster UI scaffolding
Viable fallback. Antigravity is preferred because you already use it and want full code ownership
Decisions
1.  Single-tenant now, multi-tenant ready: every row carries workspace_id, so the Console can later be sold to other agencies without a migration.
2.  Postgres is the guardrail. Suppression, daily send caps and approval requirements are database triggers, not just UI checks.
3.  Everything is an event. Every state change writes an append-only row to events, which feeds the dashboard and the audit trail.
4.  Versioned contracts. All webhook paths are under /api/v1/; breaking changes go to /v2/ and both run until callers move.
2. Architecture
Five components, each with one job and one interface. Data flows one way: n8n writes facts into Supabase, the Console turns them into decisions, and decisions leave through GoHighLevel or Stripe.
Components
Component
Responsibility
Interface
Talks to
Must never
Console (Next.js on Vercel)
Screens, approvals, business rules in server actions, webhook receivers
HTTPS: /app/* for the UI, /api/v1/* for webhooks
Supabase (server-side only), n8n (outbound webhooks), GHL API, Stripe API
Hold business data outside Supabase; send email itself
Supabase
Source of truth: Postgres, Auth, private Storage for demos and deliverables, Realtime for the queue
SQL with Row Level Security; Storage signed URLs
Console, n8n (service key, server-side)
Be reachable with the service key from the browser
n8n
Background jobs: research, scoring, demo generation, scheduling of follow-ups
Inbound webhooks signed with HMAC; writes results to Supabase
Google Places, PageSpeed, Claude, video and image models, Supabase
Send email or change deal stages
GoHighLevel
The only email sender; opt-out handling; reply detection
GHL API (send), GHL webhooks (reply, opt-out, bounce)
Console
Send a message the Console hasn't approved
Stripe
Checkout, subscriptions, invoices
Checkout Sessions API; signed webhooks
Console
—
Tech stack
TypeScript everywhere · Next.js (current stable, App Router, server actions) · Tailwind and shadcn/ui · Supabase JS client (server) · Zod for every input · pino for JSON logs · OpenTelemetry for traces · Vitest for unit and integration tests · Playwright for end-to-end tests · Supabase CLI for local development and migrations.
Repository layout
trinity-console/
  app/
    (console)/queue/        approval queue
    (console)/prospects/    prospect list and detail
    (console)/pipeline/     deal board
    (console)/dashboard/    metrics
    portal/[token]/         phase 2: client review portal
    api/v1/webhooks/n8n/    job results
    api/v1/webhooks/stripe/ payments
    api/v1/webhooks/ghl/    replies, opt-outs, bounces
  domain/                   pure business logic, no I/O (state machines, pricing, quotas)
  services/                 one adapter per external system (supabase, n8n, ghl, stripe)
  lib/                      logging, tracing, hmac, zod schemas
  supabase/migrations/      SQL from section 4
  tests/unit | integration | e2e
domain/ imports nothing from services/, and services/ never imports from app/. That keeps dependencies one-way, with no cycles.
End-to-end data flow (one prospect, from search to payment)
1.  n8n's daily research job finds a business and inserts it into prospects, with its published contact channel and source URL.
2.  n8n scores it (PageSpeed and a Claude review of a homepage screenshot) and writes qualification_scores; the prospect moves to qualified or disqualified.
3.  The Console's daily planner picks the top 5 qualified prospects and calls n8n demo.generate for each.
4.  n8n generates the demo, uploads it to private Storage, sets the demo to ready and asks Claude for a draft message. The draft is inserted as a messages row with status draft.
5.  The demo and draft appear in the approval queue through Realtime. You press Approve.
6.  The Console checks the guardrails (suppression, daily cap, footer), sets the message to approved, and calls the GHL send API with the message's idempotency key.
7.  GHL confirms; the message becomes sent and the prospect contacted. Follow-up drafts for day 4 and day 10 are scheduled as drafts.
8.  GHL reports a reply by webhook. The prospect moves to replied, the scheduled follow-ups are cancelled, and a "reply within 1 hour" alert fires.
9.  You send a proposal from the Console. The Console creates a Stripe Checkout Session for the offer's price and moves the deal to checkout_sent.
10.  Stripe's checkout.session.completed webhook creates the client, the payment and the project, and starts onboarding in n8n.
Failure handling
Failure
Detection
Response
n8n job crashes or times out
Job stays running more than 15 minutes
Retried up to 3 times with exponential backoff, then marked failed and shown in the queue with a Retry button
Video model returns a bad result or an error
n8n checks the output; the vision score falls below the threshold
Regenerated once automatically; on a second failure the demo becomes failed, and the prospect returns to qualified
GHL send fails
Non-2xx response or timeout
The message stays approved, retried 3 times with the same idempotency key (no duplicates), then failed with the error shown
Duplicate or out-of-order webhooks
Unique key in webhook_receipts
Duplicates acknowledged with 200 and ignored; state transitions refuse invalid moves
Supabase unavailable
Errors on queries
The Console shows read-only mode; webhook receivers return 503 so Stripe and GHL retry later
Stripe webhook missed
Daily reconciliation job compares Stripe payments with the payments table
Missing rows are created; any difference is logged as an alert
3. Revenue mechanics built into the product
Each feature below exists to close a specific gap between activity and payment. If a feature doesn't move one of these numbers, it isn't in the first version.
#
Mechanic
Rule
Revenue gap it closes
Metric
1
Daily quota
The Console plans 5 demos a day and shows progress (for example, 3/5) at the top of every screen. Unmet quota carries to the next day only once
Inconsistent outreach is the most common reason a pipeline dries up
Demos approved per day
2
One-click approval
Demo and draft side by side; keys A (approve), R (regenerate), S (skip), E (edit)
Keeps your daily selling time to about 45 minutes, so it actually happens
Median seconds per approval
3
Automatic follow-ups
Day 4 and day 10 drafts are created on send and cancelled automatically on reply, opt-out or bounce
Most replies come after a follow-up; forgotten follow-ups lose them
Replies from follow-ups / all replies
4
Speed-to-reply alert
A reply triggers a Telegram or email alert and a red banner until you respond. Goal: under 1 hour
Interest cools fast
Median minutes from reply to response
5
Proposal in one click
From a replied prospect: pick the offer → PDF proposal with their demo and a Stripe Checkout link, both generated
Removes the delay between "interested" and "paid"
Reply-to-checkout rate
6
Checkout follow-up
Unpaid checkout after 48 hours → a reminder draft; after 7 days the deal is marked lost with a reason
Recovers stalled buyers
Checkout completion rate
7
Upgrade credit
WOW Reel buyers see "Upgrade to Campaign Pack, 497 USD credited" for 14 days, in delivery emails and the portal
Turns the entry offer into the next sale
WOW → Pack upgrade rate
8
Engine renewal watch
Creative Engine clients flagged 7 days before renewal if their review is overdue
Recurring revenue is where the 10K comes from
Monthly churn
9
Revenue by offer
Dashboard splits revenue, close rate and hours by offer
Shows which offer to push and which to drop
Effective USD per hour by offer
10
Win-back
Prospects marked lost with "timing" as the reason get one new demo after 60 days, unless they opted out
Reuses earlier research
Revenue from win-backs
Guardrails that also protect revenue: a hard block on sending to suppressed addresses, a daily send cap (default 20) to protect domain reputation, a required legal footer, and no message leaving without your approval. One spam complaint wave can cost more than a month of sales.
4. Data model (Supabase migrations)
The schema enforces the business rules itself: no message can be approved without the legal footer, sent to a suppressed address or sent past the daily cap, and no contact or decision-maker name can exist without the public page it came from. Money is stored in integer cents to avoid rounding errors. Every table carries workspace_id for Row Level Security and for future multi-tenancy.
Migration 0001 — core tables
create extension if not exists pgcrypto;

-- Workspaces and membership
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  daily_send_cap int not null default 20 check (daily_send_cap between 1 and 200),
  daily_demo_quota int not null default 5 check (daily_demo_quota between 1 and 50),
  timezone text not null default 'America/Bogota',
  created_at timestamptz not null default now()
);

create table public.workspace_members (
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

-- Offers: the single source of truth for prices
create table public.offers (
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
  ('brand_content_studio','Brand Content Studio','any',120000,'monthly',null,1);

-- Prospects: only public business information
create table public.prospects (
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
  -- a person's name is stored only if the business published it
  check (decision_maker_name is null or decision_maker_source_url is not null)
);
create index prospects_queue_idx on public.prospects (workspace_id, status, next_action_at);

-- Contact channels: each must cite the page where the business publishes it
create table public.contact_channels (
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

-- Qualification: design_score 5 = most dated site = biggest opportunity
create table public.qualification_scores (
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

create table public.demos (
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

create table public.suppression_list (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  value text not null check (value = lower(value)),   -- a full email or a bare domain
  reason text not null check (reason in ('opt_out','bounce','complaint','manual')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, value)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  channel_id uuid not null references public.contact_channels(id),
  demo_id uuid references public.demos(id),
  sequence_id uuid not null,              -- shared by a first message and its follow-ups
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
  -- nothing leaves without the footer and a recorded human approval
  check (status in ('draft','cancelled','failed')
         or (footer_included and approved_at is not null and approved_by is not null))
);
create index messages_due_idx on public.messages (workspace_id, status, scheduled_for);

create table public.deals (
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

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prospect_id uuid references public.prospects(id),
  name text not null,
  email text not null check (email = lower(email)),
  stripe_customer_id text unique,
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table public.subscriptions (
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

-- Payments: revenue source of truth, written only by the Stripe webhook
create table public.payments (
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

create table public.projects (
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

create table public.deliverables (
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

create table public.revision_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  deliverable_id uuid references public.deliverables(id),
  notes text not null check (length(notes) between 1 and 5000),
  round int not null default 0,
  billable boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.jobs (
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
create index jobs_stuck_idx on public.jobs (status, started_at);

-- Append-only audit log and event stream
create table public.events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor text not null,          -- 'user:<uuid>', 'n8n', 'stripe', 'ghl', 'system'
  entity text not null,
  entity_id uuid,
  type text not null,           -- e.g. 'message.sent', 'prospect.replied', 'deal.won'
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index events_type_idx on public.events (workspace_id, type, created_at);

-- Webhook idempotency
create table public.webhook_receipts (
  provider text not null check (provider in ('stripe','ghl','n8n')),
  event_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
Migration 0002 — guardrails, automation triggers, security, metrics
-- updated_at maintenance
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger prospects_touch before update on public.prospects for each row execute function public.touch_updated_at();
create trigger demos_touch before update on public.demos for each row execute function public.touch_updated_at();
create trigger messages_touch before update on public.messages for each row execute function public.touch_updated_at();
create trigger deals_touch before update on public.deals for each row execute function public.touch_updated_at();
create trigger subscriptions_touch before update on public.subscriptions for each row execute function public.touch_updated_at();
create trigger projects_touch before update on public.projects for each row execute function public.touch_updated_at();

-- Guardrail: suppression, do-not-contact and daily send cap, enforced for every caller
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
      -- serialize concurrent sends per workspace so the cap can't be overrun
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
create trigger messages_guardrails before insert or update on public.messages
for each row execute function public.enforce_message_guardrails();

-- An opt-out, bounce or complaint cancels pending messages and stops all contact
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
create trigger suppression_apply after insert on public.suppression_list
for each row execute function public.apply_suppression();

-- Revision rounds counted by the database; extra rounds become billable automatically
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
create trigger revision_count before insert on public.revision_requests
for each row execute function public.count_revision();

-- Row Level Security: members get full access to working tables
do $$
declare t text;
begin
  foreach t in array array[
    'prospects','contact_channels','qualification_scores','demos','suppression_list',
    'messages','deals','clients','subscriptions','projects','deliverables',
    'revision_requests','jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))',
      t || '_member_all', t);
  end loop;
end;
$$;

-- Read-only for members; written only server-side with the service role
alter table public.payments enable row level security;
create policy payments_member_read on public.payments for select to authenticated using (public.is_member(workspace_id));
alter table public.events enable row level security;
create policy events_member_read on public.events for select to authenticated using (public.is_member(workspace_id));
alter table public.workspaces enable row level security;
create policy workspaces_member_read on public.workspaces for select to authenticated using (public.is_member(id));
alter table public.workspace_members enable row level security;
create policy members_self_read on public.workspace_members for select to authenticated using (user_id = auth.uid());
alter table public.offers enable row level security;
create policy offers_read on public.offers for select to authenticated using (true);
alter table public.webhook_receipts enable row level security;   -- no policies: service role only

-- Private storage, foldered by workspace id
insert into storage.buckets (id, name, public) values
  ('demos','demos', false), ('deliverables','deliverables', false)
on conflict (id) do nothing;
create policy storage_member_read on storage.objects for select to authenticated
  using (bucket_id in ('demos','deliverables')
         and public.is_member(((storage.foldername(name))[1])::uuid));

-- Daily metrics for the dashboard (last 90 days)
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
Seed: after the first sign-in, insert one workspace ("Trinity AI Studio") and one workspace_members row with role owner. Fill offers.stripe_price_id once the products exist in Stripe.
5. State machines
Every status change goes through one pure function in domain/transitions.ts. It rejects any move not listed below, which is what makes duplicate or out-of-order webhooks harmless. Each accepted move writes one row to events.
Prospect
From
To
Triggered by
Side effects
new
qualified / disqualified
n8n prospect.score result (qualified when total ≥ 11 of 15)
—
qualified
demo_queued
Daily planner picks the top prospects up to the quota
demo.generate job created
demo_queued
demo_ready
Demo ready and draft message created
Appears in the approval queue
demo_ready
qualified
You press Skip or the demo fails twice
Demo rejected or failed
demo_ready
contacted
Message 0 sent
Follow-ups scheduled for day 4 and day 10
contacted
replied
GHL reply webhook
Pending follow-ups cancelled; reply alert
contacted
lost
Day 14 with no reply after both follow-ups
lost_reason = no_reply
replied
proposal_sent
You send a proposal
Deal created; checkout link generated
replied
lost
You mark not interested
lost_reason required
proposal_sent
won
Stripe checkout.session.completed
Client, payment, project; onboarding job
proposal_sent
lost
7 days unpaid, or you mark it
lost_reason required
lost (reason = timing)
qualified
Win-back after 60 days
New demo cycle
any
do_not_contact
Opt-out, bounce or complaint
Database trigger cancels all pending messages; terminal
Demo
queued → generating → ready → approved or rejected. From generating, a failure goes to failed: one automatic retry, then it stays failed and the prospect returns to qualified.
Message
draft → approved (you, with footer) → sending (Console, guardrails checked) → sent (GHL confirmed) or failed (after 3 attempts with the same idempotency key). draft or approved → cancelled (reply, opt-out or your choice). sent is terminal.
Project
onboarding (intake form) → in_production → in_review (deliverable uploaded, client notified) → delivered (client approves, or 5 business days with no response) → closed. in_review → revision (client requests changes; the database counts the round and flags extra rounds as billable) → in_production.
Reference implementation
// domain/transitions.ts — pure, no I/O, fully unit-tested
export type ProspectStatus =
  | 'new' | 'qualified' | 'disqualified' | 'demo_queued' | 'demo_ready'
  | 'contacted' | 'replied' | 'proposal_sent' | 'won' | 'lost' | 'do_not_contact';

const PROSPECT_MOVES: Record<ProspectStatus, readonly ProspectStatus[]> = {
  new: ['qualified', 'disqualified', 'do_not_contact'],
  qualified: ['demo_queued', 'do_not_contact'],
  disqualified: ['do_not_contact'],
  demo_queued: ['demo_ready', 'qualified', 'do_not_contact'],
  demo_ready: ['contacted', 'qualified', 'do_not_contact'],
  contacted: ['replied', 'lost', 'do_not_contact'],
  replied: ['proposal_sent', 'lost', 'do_not_contact'],
  proposal_sent: ['won', 'lost', 'do_not_contact'],
  won: ['do_not_contact'],
  lost: ['qualified', 'do_not_contact'],
  do_not_contact: [],
};

export class InvalidTransition extends Error {
  constructor(readonly from: string, readonly to: string) {
    super(`invalid_transition:${from}->${to}`);
  }
}

export type LostReason = 'no_reply' | 'not_interested' | 'timing' | 'budget' | 'competitor' | 'other';

export function moveProspect(
  from: ProspectStatus,
  to: ProspectStatus,
  ctx: { lostReason?: LostReason; lostAt?: Date; now: Date },
): ProspectStatus {
  // Same-state moves are no-ops so replayed webhooks succeed silently
  if (from === to) return from;
  if (!PROSPECT_MOVES[from].includes(to)) throw new InvalidTransition(from, to);
  if (to === 'lost' && !ctx.lostReason) throw new Error('lost_reason_required');
  if (from === 'lost' && to === 'qualified') {
    // Win-back only for timing losses, and only after 60 days
    const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
    if (ctx.lostReason !== 'timing' || !ctx.lostAt ||
        ctx.now.getTime() - ctx.lostAt.getTime() < sixtyDaysMs) {
      throw new Error('winback_not_eligible');
    }
  }
  return to;
}
The server action that applies a move runs inside one Postgres transaction: select ... for update on the row, moveProspect(), update, then insert into events. That way two simultaneous webhooks can't both apply.
6. API contracts
All contracts are JSON over HTTPS and versioned under v1. Each request carries an idempotency key, and each webhook is signed and processed once. n8n may only insert facts (prospects, contact channels, scores, files); every status change goes through the Console, so transitions have one owner.
Common rules
• Errors: {"error": {"code": "recipient_suppressed", "message": "...", "request_id": "..."}} with a matching HTTP status (400 invalid input, 401 bad signature, 409 invalid transition, 422 guardrail refused, 503 dependency down).
• Every request and log line carries request_id; jobs also carry job_id.
• Inputs are validated with Zod at the edge. Unknown fields are rejected.
Signing between the Console and n8n (HMAC-SHA256)
// lib/hmac.ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function sign(body: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  const mac = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${mac}`;
}

export function verify(
  header: string | null, body: string, secret: string,
  toleranceSec = 300, now = Math.floor(Date.now() / 1000),
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(',').map((p) => p.split('=', 2) as [string, string]),
  );
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1 || Math.abs(now - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const a = Buffer.from(v1, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
The header is X-Trinity-Signature. Requests older than 5 minutes are rejected, which stops replays.
Console → n8n (job requests)
Each job is first inserted into jobs with status queued, then posted to POST {N8N_BASE_URL}/webhook/v1/{kind}. n8n answers 202 {"accepted": true} immediately and reports back when done.
kind
Input
What n8n does
research.run
{segment, query, city?, limit}
Finds businesses, inserts prospects and published contact channels with source URLs
prospect.score
{prospect_id}
PageSpeed + screenshot + Claude review → inserts qualification_scores
demo.generate
{prospect_id, kind, inputs: {website, image_urls[], notes}}
Generates the demo, uploads to demos/{workspace_id}/{demo_id}.mp4, runs the vision quality check
message.draft
{prospect_id, demo_id, sequence_step}
Claude drafts subject and body from the prospect's facts only; returns text, sends nothing
onboarding.start
{project_id}
Sends the intake form link through GHL, creates the project folder
engine.monthly
{project_id, period}
Builds the month's 12 cuts from last month's winners
Example request:
{
  "job_id": "0b6f3a1e-6c2b-4a0e-9a49-1c2f0f1d8e11",
  "workspace_id": "4a1d2c3b-0000-4000-8000-000000000001",
  "kind": "demo.generate",
  "idempotency_key": "demo.generate:7c9e...:attempt1",
  "input": {
    "prospect_id": "7c9e2d44-1b0a-4d7e-8f60-5a2b3c4d5e6f",
    "kind": "spec_ad",
    "inputs": {
      "website": "https://example-brand.com",
      "image_urls": ["https://example-brand.com/products/hero.jpg"],
      "notes": "10 active ads, all white studio shots"
    }
  }
}
n8n → Console (job results)
POST /api/v1/webhooks/n8n, signed with the same HMAC.
{
  "event_id": "n8n-exec-48213",
  "job_id": "0b6f3a1e-6c2b-4a0e-9a49-1c2f0f1d8e11",
  "status": "succeeded",
  "attempt": 1,
  "output": {
    "demo_id": "e2a1...",
    "storage_path": "demos/4a1d.../e2a1....mp4",
    "quality_score": 0.86,
    "cost_usd_cents": 412
  }
}
The Console records the receipt, updates the job, applies the matching transition (for example demo ready, prospect demo_ready) and asks for the message draft. A failed status with attempt < 3 gets the job re-posted with backoff (1, 4, 16 minutes).
Console → GoHighLevel (send)
An adapter in services/ghl.ts exposes one function: sendEmail({ to, subject, html, idempotencyKey }) → { ghlMessageId }. Map it to GHL's API v2 conversations or messages endpoint; confirm the exact path, auth scopes and rate limits in GHL's developer docs before building, because I haven't verified them. The adapter must:
1.  Refuse to run unless the message row is already sending (the database guardrails have passed).
2.  Append the legal footer server-side: business name, physical address and an unsubscribe link handled by GHL.
3.  Retry 3 times on network errors or 5xx with the same idempotency key; never retry on 4xx.
GoHighLevel → Console (replies, opt-outs, bounces)
POST /api/v1/webhooks/ghl, verified with the signature or secret GHL provides (confirm the method in GHL's docs). The handler maps three event types:
GHL event
Console action
Inbound reply from a contact
Prospect → replied; cancel follow-ups; reply alert
Unsubscribe / do-not-disturb
Insert into suppression_list (reason opt_out); the trigger does the rest
Hard bounce or complaint
Insert into suppression_list (reason bounce or complaint)
Stripe (checkout and webhooks)
Checkout Sessions are created server-side with price = offers.stripe_price_id and metadata = {workspace_id, deal_id, offer_code}. A WOW Reel upgrade credit becomes a one-time coupon of 49,700 cents on the Campaign Pack session.
Stripe event
Console action
checkout.session.completed
Upsert client by email; insert payment; deal → won; prospect → won; create project; post onboarding.start
invoice.paid
Insert payment for the subscription; for Creative Engine, post engine.monthly
customer.subscription.updated / .deleted
Update subscriptions.status; alert on past_due or canceled
charge.refunded
Increase payments.refunded_usd_cents
// app/api/v1/webhooks/stripe/route.ts
export async function POST(req: Request) {
  const raw = await req.text();                       // raw body is required for verification
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      raw, req.headers.get('stripe-signature') ?? '', env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return Response.json({ error: { code: 'bad_signature' } }, { status: 400 });
  }
  const fresh = await receipts.claim('stripe', event.id);   // insert ... on conflict do nothing
  if (!fresh) return Response.json({ ok: true, duplicate: true });
  try {
    await handleStripeEvent(event);                    // one transaction per event
  } catch (err) {
    await receipts.release('stripe', event.id);        // let Stripe's retry process it again
    log.error({ err, stripe_event: event.id }, 'stripe_event_failed');
    return Response.json({ error: { code: 'processing_failed' } }, { status: 500 });
  }
  return Response.json({ ok: true });
}
A daily payments.reconcile job lists the last 48 hours of Stripe payments and inserts any that are missing, so a lost webhook can never hide revenue.
7. Screens
Four screens ship in the first version, each built for one daily job. Every screen shows the quota bar ("Demos today: 3/5 · Replies waiting: 1") at the top. Visual style: dark onyx background, bone text, gold accent for actions, Inter for UI, matching the brand system in the strategy doc.
1. Approval queue (/queue) — the main screen
• Purpose: approve the day's demos and messages in under 45 minutes.
• Layout: left, a list of items waiting, oldest first; center, the demo player (signed URL, 9:16 or 16:9); right, the draft message (subject, body, footer preview), the prospect facts with source links, and the qualification rationale.
• Actions: A approve and send · R regenerate the demo (new job, attempt + 1, max 2) · S skip (prospect back to qualified) · E edit the draft inline, then approve. Replies waiting sit pinned at the top in red.
• States: empty ("Quota met. Next batch tomorrow at 7:00") · loading skeleton · job failed (error and a Retry button) · guardrail refused (plain reason, for example "This address opted out on Dec 2").
• Done when: approving updates the row in under 1 second, the message reaches GHL, and the next item opens automatically; a suppressed or capped send shows the reason and sends nothing.
2. Prospects (/prospects)
• Purpose: see and steer the research pipeline.
• Table columns: company (links to website) · segment · source (link) · score /15 · visible opportunity · proposed offer · estimated value · status · next action and date.
• Filters: segment, status, score ≥ X, city, next action due.
• Detail drawer: all facts with their source URLs, contact channels with source pages, score breakdown, demos, message history, events timeline.
• Actions: queue a demo now (outside the daily plan) · mark disqualified with a reason · add to suppression (manual) · add a manual prospect (form requires source URL and the contact's source page).
• Done when: a prospect without a source URL can't be saved, and filtering 1,000 rows responds in under 300 ms.
3. Pipeline (/pipeline)
• Purpose: move every interested prospect to payment.
• Columns: Replied → Proposal sent → Checkout sent → Won → In production → Delivered. Cards show company, offer, value and days in stage; cards older than their target turn amber.
• Actions on a replied card: "Send proposal" → pick an offer (from offers), optional credit → generates the 6-slide PDF with their demo and a Checkout link → opens a draft reply in the approval flow. "Mark lost" requires a reason.
• Done when: a Stripe test payment moves the card to Won within 10 seconds of the webhook, and creates the client, payment and project exactly once even if the webhook is sent twice.
4. Dashboard (/dashboard)
• Purpose: the Monday review in 15 minutes.
• Tiles: revenue this month vs the 10,000 USD target · recurring revenue (active subscriptions) · demos sent · reply rate · reply-to-paid rate · median minutes to respond to a reply.
• Charts: daily demos and replies for 90 days (from v_daily_metrics); revenue by offer; effective USD per hour by offer (hours logged on projects).
• Rule callouts: "Reply rate under 5% after 50 demos → change the demo format", shown automatically when true.
• Done when: every number matches a SQL query in the test suite.
Phase 2 (after the first paying client)
• Client portal (/portal/[token]): no account needed. The link carries a random 32-byte token; only its SHA-256 hash is stored, and it expires after 90 days. Clients see their timeline, review deliverables (signed URLs), approve or request changes, see revision rounds used vs included ("Round 2 of 2; extra rounds are billed"), and see the upgrade offer when one applies.
• Creative Engine planner: each Engine client's month: last month's winners (entered by you or from their shared ad results), this month's 12 briefs, production status, renewal date.
• Time log: one-click start and stop on projects, which feeds the effective-rate charts.
8. Security, observability and testing
The service key never reaches the browser, every external call is signed and verified, and the test suite proves the money paths and compliance guardrails before each deploy.
Security
Area
Rule
Authentication
Supabase Auth with email magic link plus a passkey or TOTP second factor for the owner. Sessions expire after 7 days of inactivity
Authorization
Row Level Security on every table (section 4). The browser uses only the anon key and the user's session; the service key is used only in server actions and webhook routes
Secrets
Stored only in Vercel environment variables: SUPABASE_SERVICE_ROLE_KEY, N8N_BASE_URL, N8N_HMAC_SECRET, GHL_API_KEY, GHL_WEBHOOK_SECRET, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, ALERT_TELEGRAM_BOT_TOKEN, ALERT_TELEGRAM_CHAT_ID. Rotated every 90 days; never logged
Webhooks
HMAC for n8n, Stripe signature verification, GHL's signing method; replay window 5 minutes; idempotency in webhook_receipts
Input
Zod schemas on every server action and route; strings length-limited; URLs must be https; message bodies rendered as text, never raw HTML from a model
Storage
Private buckets; signed URLs valid for 1 hour; uploads only by the service role
Suppression integrity
Opt-outs can't be undone from the UI: revoke delete on public.suppression_list from authenticated; (add to migration 0002)
Rate limiting
60 requests per minute per IP on webhook routes; 10 per minute on portal token lookups
Transport and storage
TLS everywhere (Vercel and Supabase defaults); Supabase encrypts data at rest
Data minimization
Only public business data and published business channels; prospects marked do-not-contact keep only the domain and suppression record after 12 months
Headers
Strict Content-Security-Policy, frame-ancestors 'none', HSTS, Referrer-Policy: same-origin
Observability
• Logs: pino JSON, one line per event with request_id, job_id, workspace_id, route, duration_ms and outcome. No message bodies or emails in logs.
• Traces: OpenTelemetry spans for every server action, webhook and outbound call (Supabase, n8n, GHL, Stripe), exported to Vercel's observability or any OTLP endpoint.
• Metrics: demos generated, approved and failed · messages sent and refused by guardrail (by reason) · webhook latency and failures · job duration by kind · AI cost per demo.
• Alerts (Telegram): a prospect replied (immediate) · a job failed after 3 attempts · webhook error rate above 5% in 15 minutes · a payment received · a subscription went past_due · the reconciliation found a missing payment.
• Debugging in production: every screen shows the request_id on errors; the events timeline on each prospect reconstructs exactly what happened and who did it.
Tests (none of the code is done without them)
Layer
Tool
Must cover
Unit
Vitest
Every allowed and forbidden transition in moveProspect; win-back eligibility at 59 and 60 days; HMAC sign and verify, including expired timestamps and tampered bodies; price and credit calculation; quota planner picks the top-scored prospects and never more than the quota
Database
Supabase CLI + pgTAP or Vitest against local Postgres
Approving without a footer fails; sending to a suppressed email or domain raises recipient_suppressed; the 21st send of the day raises daily_send_cap_reached, including with 2 concurrent sends; inserting a suppression cancels drafts and marks the prospect do-not-contact; revision rounds increment and flag billable; RLS: a non-member reads zero rows; an authenticated user can't insert payments
Integration
Vitest + Stripe CLI + a mocked n8n and GHL
checkout.session.completed sent twice creates one client, one payment and one project; a failing handler releases the receipt so the retry succeeds; a GHL reply cancels both follow-ups; a GHL send timeout retries with the same idempotency key; an n8n result for an unknown job returns 404 and changes nothing
End to end
Playwright
Sign in → queue shows a seeded demo → press A → message sent in the mock → simulate a reply → send a proposal → pay with Stripe's test card → the card reaches Won, and the dashboard revenue increases by the offer price
Failure simulations
Vitest with fault injection
Supabase down → webhooks return 503; n8n job stuck over 15 minutes → retried, then failed and visible; video model returns an error twice → demo failed, prospect back to qualified
Tests run locally against supabase start (reproducible Docker environment) and in CI on every pull request. A failing test blocks deploy.
9. Build plan and Antigravity prompts
Six milestones, each shippable on its own and each with a test that proves it's done. The approval queue (M2) is usable before anything else is automated, so you can send hand-made demos through it from week 1.
Milestone
Scope
Done when
Rough effort
M0 Setup
Repo, Supabase project, migrations 0001–0002, auth, Vercel deploy, CI
Migrations apply cleanly; database tests pass; owner can sign in
1 day
M1 Prospects
Prospects screen, manual add with required sources, detail drawer
A prospect without a source URL can't be saved; RLS tests pass
1–2 days
M2 Approval queue
Queue, demo upload by hand, draft editing, guardrails, GHL send adapter
A hand-made demo is approved and sent through GHL; suppressed and capped sends are refused with a reason
2–3 days
M3 n8n jobs
Jobs table, HMAC contracts, research.run, prospect.score, demo.generate, message.draft
The daily planner fills the queue by itself with 5 scored demos
3–4 days
M4 Money path
Pipeline, proposals, Stripe Checkout, Stripe webhooks, reconciliation
A test payment creates one client, payment and project, even when the webhook is replayed
2–3 days
M5 Dashboard and alerts
Metrics view, charts, Telegram alerts
Every dashboard number matches its SQL test
1–2 days
The efforts are estimates for part-time work with Antigravity's agents, not commitments.
How to use the prompts
Export this doc as Markdown and save it in the repo as docs/SPEC.md. Antigravity's agents read files in the workspace, so every prompt points to the spec instead of repeating it. Paste the master prompt once, then one milestone prompt at a time, and review and test each milestone before starting the next.
Master prompt (paste first)
You are building "Trinity Studio Console", the internal sales and delivery console for
Trinity AI Studio. The full specification is in docs/SPEC.md. Treat it as the source of truth.

Non-negotiable rules:
1. Stack: TypeScript, Next.js (current stable, App Router, server actions), Tailwind,
   shadcn/ui, Supabase (Postgres, Auth, Storage, Realtime), Zod, pino, OpenTelemetry,
   Vitest, Playwright. Deploy target: Vercel.
2. Architecture: follow the repository layout in SPEC section 2. domain/ is pure and imports
   nothing from services/ or app/. services/ has one adapter per external system.
   No circular dependencies. No duplicated business logic: prices come only from the
   offers table; status changes only through domain/transitions.ts.
3. Security: the Supabase service role key is used only on the server. Validate every input
   with Zod. Verify every webhook signature. Never log message bodies, emails or secrets.
4. Compliance guardrails live in the database (SPEC section 4). Never bypass or duplicate them
   in a way that could disagree with the database.
5. No placeholders and no TODOs. If something can't be built because a credential or an
   external API detail is missing, stop and list exactly what is missing.
6. Every feature ships with the tests listed in SPEC section 8. A milestone is done only
   when its "Done when" criteria in SPEC section 9 pass.
7. Comment why a decision was made, not what the code does.

Start by reading docs/SPEC.md fully. Then summarize the plan for milestone M0 in 10 lines or
less and wait for my approval before writing code.
Milestone prompts
M0: Set up the repository per SPEC section 2. Create supabase/migrations/0001_core.sql and
0002_guardrails.sql exactly as in SPEC section 4, plus the suppression delete revoke from
section 8. Add the database tests from section 8 (footer, suppression, daily cap with two
concurrent sends, opt-out cascade, revision counting, RLS). Configure Supabase Auth with
magic link and a second factor for the owner. Add the seed for one workspace and owner.
Set up CI to run unit and database tests on every pull request. Deploy to Vercel.
M1: Build /prospects per SPEC section 7, screen 2. Server actions only, Zod-validated.
Manual add requires source_url, and every contact channel requires its source page.
Implement the detail drawer with the events timeline. Write unit and Playwright tests for
the "Done when" criteria.
M2: Build /queue per SPEC section 7, screen 1, with keyboard shortcuts A, R, S, E and
Realtime updates. Implement services/ghl.ts sendEmail per SPEC section 6: refuse unless the
row is "sending", append the legal footer server-side, retry 3 times with the same
idempotency key on network or 5xx errors, never on 4xx. Implement the GHL webhook for
replies, opt-outs and bounces. Before coding the GHL calls, list the exact GHL API v2
endpoints, scopes and webhook signature method you will use and ask me to confirm them.
M3: Implement the jobs flow per SPEC section 6: insert job, sign and post to n8n, verify
results on /api/v1/webhooks/n8n, apply transitions, retry with 1/4/16-minute backoff, mark
stuck jobs failed after 15 minutes. Add the daily planner that picks the top qualified
prospects up to workspaces.daily_demo_quota at 07:00 in the workspace timezone. Also write
docs/N8N.md describing each n8n workflow's input, output and the Supabase tables it may
insert into, so I can build the n8n side to match.
M4: Build /pipeline per SPEC section 7, screen 3. Proposal generation: a 6-slide PDF with
the prospect's demo and a Stripe Checkout Session using offers.stripe_price_id and
metadata {workspace_id, deal_id, offer_code}. Implement the Stripe webhook exactly as in
SPEC section 6, with receipt claim and release, and the daily payments.reconcile job. Test
with the Stripe CLI, including replayed events.
M5: Build /dashboard per SPEC section 7, screen 4, from v_daily_metrics and payments.
Add Telegram alerts per SPEC section 8. Write a SQL-backed test for every dashboard
number.
10. Tradeoffs and open decisions
The design trades some speed of setup for guardrails that are hard to break. The four open items below need your answer before M2 and M3 start.
Tradeoffs accepted
Choice
Gain
Cost
Revisit when
Rules as Postgres triggers
Impossible to bypass from any caller
Harder to read than app code; needs database tests
Never: this is the safety net
n8n for background jobs
Connectors, retries and scheduling for free
Two codebases; contracts must be kept in sync (docs/N8N.md)
Above roughly 30K USD/month or when n8n costs exceed a developer's time
GHL as the only sender
Compliance, unsubscribe and deliverability already solved
GHL API limits and costs; less control over templates
If deliverability drops or GHL limits block volume
Human approval on every send
Quality, legal safety, domain reputation
About 2 minutes a day
Never for cold outreach; client emails can be automated
Single-tenant with workspace_id
Ready to sell the Console later without migration
Slightly more complex queries
When the first external agency wants to use it
Open decisions
1.  GHL API details. Which GHL plan and API version you have, and its webhook signing method. The M2 prompt makes the agent list them for you to confirm.
2.  Sending domain. Register a separate outreach domain (for example get.trinityai.studio, or a second domain) and warm it up before M2 goes live.
3.  Legal footer. The physical postal address to use in every commercial email, which CAN-SPAM requires. A registered business address or a private mailbox service both work.
4.  Prices in Stripe. Create the Stripe products and prices matching the offers table, or tell me which prices change first; the table is the only place to update them.