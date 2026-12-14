begin;
create table if not exists public.trinity_sprint_orders (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,
 email text not null,
 brief jsonb not null check(jsonb_typeof(brief)='object' and length(brief::text)<=6000),
 attribution jsonb not null default '{}'::jsonb check(jsonb_typeof(attribution)='object' and length(attribution::text)<=1500),
 price_id text not null,
 price_cents integer not null check(price_cents=2700),
 live_mode boolean not null,
 status text not null default 'pending' check(status in ('pending','expired','paid','generating','delivered','review','refunded')),
 stripe_session_id text unique,
 checkout_url text,
 stripe_payment_intent_id text unique,
 payment_id uuid unique references public.payments(id),
 paid_at timestamptz,
 refund_cents integer not null default 0 check(refund_cents between 0 and 2700),
 reservation_id uuid unique references public.budget_reservations(id),
 model_id text,
 input_price_cents integer,
 output_price_cents integer,
 generation_token uuid,
 generation_started_at timestamptz,
 result jsonb,
 error_code text,
 created_at timestamptz not null default now(),
 delivered_at timestamptz,
 unique(user_id,request_id)
);
alter table public.trinity_sprint_orders enable row level security;
revoke all on public.trinity_sprint_orders from public,anon,authenticated;
grant select,insert,update on public.trinity_sprint_orders to service_role;
create unique index if not exists trinity_one_pending_sprint on public.trinity_sprint_orders(user_id) where status='pending';
create index if not exists trinity_sprint_work_idx on public.trinity_sprint_orders(workspace_id,status,created_at);

create or replace function public.prepare_trinity_sprint(p_owner uuid,p_user uuid,p_request uuid,p_brief jsonb,p_attribution jsonb,p_live boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; e text; o public.offers%rowtype; r public.trinity_sprint_orders%rowtype;
begin
 if p_request is null or p_live is null or jsonb_typeof(p_brief) is distinct from 'object' or length(p_brief::text)>6000 or jsonb_typeof(p_attribution) is distinct from 'object' or length(p_attribution::text)>1500 then raise exception 'invalid_sprint_brief'; end if;
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_not_configured'; end if;
 select lower(trim(email)) into e from auth.users where id=p_user;
 if coalesce(length(e),0) not between 3 and 255 or position('@' in e)=0 then raise exception 'customer_email_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('sprint:'||p_user::text,0));
 select * into r from public.trinity_sprint_orders where user_id=p_user and request_id=p_request;
 if found then
  if r.workspace_id<>w or r.live_mode<>p_live or r.brief is distinct from p_brief or r.attribution is distinct from p_attribution then raise exception 'sprint_request_conflict'; end if;
  return to_jsonb(r);
 end if;
 select * into o from public.offers where code='content_sprint_7' and active and price_usd_cents=2700 and billing='one_time' and stripe_price_id is not null and estimated_internal_cost_cents between 0 and 2699;
 if not found or coalesce(jsonb_array_length(to_jsonb(o.included_deliverables)),0)=0 or coalesce(jsonb_array_length(o.production_workflow),0)=0 then raise exception 'sprint_not_ready'; end if;
 insert into public.trinity_sprint_orders(workspace_id,user_id,request_id,email,brief,attribution,price_id,price_cents,live_mode)
 values(w,p_user,p_request,e,p_brief,p_attribution,o.stripe_price_id,2700,p_live) returning * into r;
 return to_jsonb(r);
end $$;
revoke all on function public.prepare_trinity_sprint(uuid,uuid,uuid,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.prepare_trinity_sprint(uuid,uuid,uuid,jsonb,jsonb,boolean) to service_role;

-- Only a signed Stripe webhook calls this service-role RPC. Test payments never
-- enter the real commercial payment ledger. The payment and entitlement commit together.
create or replace function public.apply_trinity_sprint_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_sprint_orders%rowtype; c uuid; pay uuid; pi text; amount_ref integer;
begin
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired') and p_object->'metadata'->>'trinity_sprint_order' is not null then
  select * into r from public.trinity_sprint_orders where id=(p_object->'metadata'->>'trinity_sprint_order')::uuid for update;
  if not found or r.stripe_session_id is null or r.stripe_session_id is distinct from p_object->>'id' or r.live_mode is distinct from (p_object->>'livemode')::boolean then raise exception 'sprint_session_mismatch'; end if;
 elsif p_kind='charge.refunded' then
  select * into r from public.trinity_sprint_orders where stripe_payment_intent_id=p_object->>'payment_intent' for update;
  if not found then return null; end if;
  if r.live_mode is distinct from (p_object->>'livemode')::boolean then raise exception 'sprint_mode_mismatch'; end if;
 else return null;
 end if;
 if p_created is null or p_created>now()+interval '5 minutes' then raise exception 'invalid_event_time'; end if;
 insert into public.webhook_receipts(provider,event_id) values('stripe',p_event) on conflict do nothing;
 if not found then return jsonb_build_object('status','duplicate'); end if;
 if p_kind='checkout.session.expired' then
  update public.trinity_sprint_orders set status='expired' where id=r.id and status='pending';
  return jsonb_build_object('status','sprint_expired');
 elsif p_kind='charge.refunded' then
  amount_ref:=(p_object->>'amount_refunded')::integer;
  if p_object->>'currency' is distinct from 'usd' or amount_ref is null or amount_ref not between 0 and r.price_cents then raise exception 'sprint_refund_mismatch'; end if;
  update public.trinity_sprint_orders set refund_cents=greatest(refund_cents,amount_ref),status=case when amount_ref>0 then 'refunded' else status end where id=r.id;
  if r.payment_id is not null then update public.payments set refunded_usd_cents=greatest(refunded_usd_cents,amount_ref) where id=r.payment_id and workspace_id=r.workspace_id; end if;
  return jsonb_build_object('status','sprint_refund_recorded');
 end if;
 if p_object->>'payment_status' is distinct from 'paid' then return jsonb_build_object('status','sprint_unpaid'); end if;
 if p_object->>'currency' is distinct from 'usd' or p_object->>'mode' is distinct from 'payment' or (p_object->>'amount_total')::integer is distinct from r.price_cents or p_object->>'client_reference_id' is distinct from r.user_id::text then raise exception 'sprint_payment_mismatch'; end if;
 pi:=p_object->>'payment_intent';
 if coalesce(pi,'') not like 'pi_%' then raise exception 'sprint_payment_intent_required'; end if;
 if r.stripe_payment_intent_id is not null then
  if r.stripe_payment_intent_id<>pi then raise exception 'sprint_second_payment'; end if;
  return jsonb_build_object('status','sprint_duplicate_payment');
 end if;
 if r.status not in ('pending','expired') then raise exception 'sprint_order_requires_review'; end if;
 if r.live_mode then
  insert into public.clients(workspace_id,name,email) values(r.workspace_id,left(coalesce(nullif(p_object->'customer_details'->>'name',''),r.email),160),r.email)
  on conflict(workspace_id,email) do update set email=excluded.email returning id into c;
  insert into public.payments(workspace_id,client_id,offer_code,stripe_payment_intent_id,stripe_checkout_session_id,amount_usd_cents,paid_at)
  values(r.workspace_id,c,'content_sprint_7',pi,r.stripe_session_id,r.price_cents,p_created) returning id into pay;
 end if;
 update public.trinity_sprint_orders set status='paid',stripe_payment_intent_id=pi,payment_id=pay,paid_at=p_created where id=r.id;
 return jsonb_build_object('status','sprint_paid');
end $$;
revoke all on function public.apply_trinity_sprint_event(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.apply_trinity_sprint_event(text,text,timestamptz,jsonb) to service_role;
create or replace function public.apply_trinity_stripe_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 result:=public.apply_trinity_sprint_event(p_event,p_kind,p_created,p_object);
 if result is not null then return result; end if;
 result:=public.apply_customer_billing_event(p_event,p_kind,p_created,p_object);
 if result is not null then return result; end if;
 return public.apply_stripe_event(p_event,p_kind,p_created,p_object);
end $$;
revoke all on function public.apply_trinity_stripe_event(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.apply_trinity_stripe_event(text,text,timestamptz,jsonb) to service_role;
commit;
