-- Staged SQL; apply to verified Trinity project only after migration review.
begin;
create table if not exists public.agency_inbound (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel text not null check(channel in ('instagram','instagram_comment','messenger','whatsapp')),
  external_id text not null,
  sender_id text not null,
  account_id text not null,
  body text not null check(length(body) between 1 and 4000),
  received_at timestamptz not null,
  status text not null default 'queued' check(status in ('queued','processing','draft','sent','escalated','stopped','uncertain')),
  reply text,
  provider_reply_id text,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,channel,account_id,external_id)
);
alter table public.agency_inbound enable row level security;
revoke all on public.agency_inbound from public,anon,authenticated;
grant select,insert,update,delete on public.agency_inbound to service_role;
create index if not exists agency_inbound_queue on public.agency_inbound(workspace_id,status,received_at);
create index if not exists agency_inbound_thread on public.agency_inbound(workspace_id,channel,account_id,sender_id,received_at desc);
create table if not exists public.agency_contact_optouts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel text not null,
  account_id text not null,
  sender_id text not null,
  created_at timestamptz not null default now(),
  primary key(workspace_id,channel,account_id,sender_id)
);
alter table public.agency_contact_optouts enable row level security;
revoke all on public.agency_contact_optouts from public,anon,authenticated;
grant select,insert,update,delete on public.agency_contact_optouts to service_role;
alter table public.support_inquiries add column if not exists agency_campaign_id uuid;
create index if not exists agency_inquiry_campaign on public.support_inquiries(agency_campaign_id,created_at) where agency_campaign_id is not null;
commit;
