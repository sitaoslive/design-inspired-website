-- Staged for the verified Trinity database. Do not apply to a different project.
begin;
create table if not exists public.quick_product_orders (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id),
  user_id uuid not null references auth.users(id),
  offer_code text not null references public.offers(code),
  kind text not null check(kind in ('website','marketing')),
  brief jsonb not null,
  price_cents integer not null check(price_cents>0),
  live_mode boolean not null default false,
  stripe_price_id text not null,
  stripe_session_id text unique,
  stripe_payment_intent_id text unique,
  checkout_url text,
  campaign_id uuid,
  status text not null default 'checkout_pending' check(status in ('checkout_pending','awaiting_payment','paid','producing','delivered','review_required','refunded')),
  refund_cents integer not null default 0 check(refund_cents>=0 and refund_cents<=price_cents),
  output_text text,
  output_mime text check(output_mime in ('text/html','application/json')),
  error text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.quick_product_orders enable row level security;
revoke all on public.quick_product_orders from public,anon,authenticated;
grant select,insert,update on public.quick_product_orders to service_role;
create index if not exists quick_order_queue on public.quick_product_orders(workspace_id,status,created_at);
create index if not exists quick_order_owner on public.quick_product_orders(user_id,created_at desc);
create table if not exists public.quick_product_receipts (
  event_id text primary key,
  order_id uuid not null references public.quick_product_orders(id),
  created_at timestamptz not null default now()
);
alter table public.quick_product_receipts enable row level security;
revoke all on public.quick_product_receipts from public,anon,authenticated;
grant select,insert on public.quick_product_receipts to service_role;

create or replace function public.apply_quick_product_event(p_event text,p_kind text,p_created timestamptz,p_object jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.quick_product_orders%rowtype; oid uuid; pi text; refunded int;
begin
 oid:=nullif(p_object->'metadata'->>'quick_order_id','')::uuid;
 if oid is null then return jsonb_build_object('handled',false); end if;
 select * into strict o from public.quick_product_orders where id=oid for update;
 if jsonb_typeof(p_object->'livemode') is distinct from 'boolean' or (p_object->>'livemode')::boolean is distinct from o.live_mode then raise exception 'quick_event_mode_mismatch'; end if;
 if exists(select 1 from public.quick_product_receipts where event_id=p_event) then
   return jsonb_build_object('handled',true,'status','duplicate');
 end if;
 if p_kind in ('checkout.session.completed','checkout.session.async_payment_succeeded') then
   if o.stripe_session_id is null or o.stripe_session_id<>(p_object->>'id') then raise exception 'quick_checkout_not_linked'; end if;
   if p_object->>'payment_status'='paid' then
     pi:=p_object->>'payment_intent';
     if coalesce(p_object->>'currency','')<>'usd' or (p_object->>'amount_total')::int is distinct from o.price_cents or coalesce(p_object->>'mode','')<>'payment' or pi is null then raise exception 'quick_payment_mismatch'; end if;
     if o.stripe_payment_intent_id is not null and o.stripe_payment_intent_id<>pi then raise exception 'quick_payment_intent_mismatch'; end if;
     update public.quick_product_orders set stripe_payment_intent_id=pi,paid_at=coalesce(paid_at,p_created),
       status=case when status in ('checkout_pending','awaiting_payment') and refund_cents=0 then 'paid' else status end,updated_at=now()
       where id=oid;
   end if;
 elsif p_kind='charge.refunded' then
   pi:=p_object->>'payment_intent';
   refunded:=(p_object->>'amount_refunded')::int;
   if pi is null or refunded is null or refunded<0 or refunded>o.price_cents or coalesce(p_object->>'currency','')<>'usd' then raise exception 'quick_refund_mismatch'; end if;
   if o.stripe_payment_intent_id is not null and o.stripe_payment_intent_id<>pi then raise exception 'quick_refund_intent_mismatch'; end if;
   if refunded>0 then
     update public.quick_product_orders set stripe_payment_intent_id=pi, refund_cents=greatest(refund_cents,refunded),status='refunded',updated_at=now() where id=oid;
   end if;
 end if;
 insert into public.quick_product_receipts(event_id,order_id) values(p_event,oid);
 return jsonb_build_object('handled',true,'status','recorded');
end $$;
revoke all on function public.apply_quick_product_event(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.apply_quick_product_event(text,text,timestamptz,jsonb) to service_role;
-- Authoritative month-to-date totals, including direct campaign-tagged paid orders.
create or replace function public.quick_product_revenue_snapshot(p_workspace uuid,p_since timestamptz)
returns jsonb language sql security invoker set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'netCents',coalesce(sum(price_cents-refund_cents),0),
    'paidOrders',count(*),
    'campaigns',coalesce((select jsonb_agg(jsonb_build_object('campaignId',campaign_id,'orders',orders,'netCents',net_cents) order by net_cents desc)
      from (select campaign_id,count(*) orders,sum(price_cents-refund_cents) net_cents
        from public.quick_product_orders where workspace_id=p_workspace and live_mode and paid_at>=p_since and campaign_id is not null
        group by campaign_id order by net_cents desc limit 30) t),'[]'::jsonb)
  ) from public.quick_product_orders where workspace_id=p_workspace and live_mode and paid_at>=p_since;
$$;
revoke all on function public.quick_product_revenue_snapshot(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.quick_product_revenue_snapshot(uuid,timestamptz) to service_role;
commit;
