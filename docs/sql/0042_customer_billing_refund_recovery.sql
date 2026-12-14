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
