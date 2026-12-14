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
