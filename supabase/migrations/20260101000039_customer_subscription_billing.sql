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
