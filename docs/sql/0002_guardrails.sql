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
