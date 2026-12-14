begin;
alter table public.trinity_inbound_sales add column if not exists prospect_id uuid references public.prospects(id) on delete restrict;
alter table public.trinity_inbound_sales add column if not exists deal_id uuid references public.deals(id) on delete restrict;
create unique index if not exists trinity_inquiry_deal_once on public.trinity_inbound_sales(deal_id) where deal_id is not null;

-- Owner explicitly verifies the business domain and fit. No fake company domain,
-- duplicate prospect, qualification score, contact permission or message send.
create or replace function public.promote_trinity_inquiry(p_workspace uuid,p_actor uuid,p_id uuid,p_company text,p_domain text,p_segment text,p_offer text,p_source_url text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.trinity_inbound_sales%rowtype; s public.support_inquiries%rowtype; p uuid; e text; d text;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 select * into i from public.trinity_inbound_sales where id=p_id and workspace_id=p_workspace for update;
 if not found then raise exception 'inquiry_unavailable'; end if;
 if i.prospect_id is not null then return i.prospect_id; end if;
 if i.status not in ('new','reviewed') then raise exception 'inquiry_unavailable'; end if;
 select * into strict s from public.support_inquiries where id=i.id;
 e:=lower(trim(s.email)); d:=lower(trim(p_domain));
 if length(trim(coalesce(p_company,''))) not between 1 and 200 or coalesce(d,'') !~ '^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$' or length(d)>253 or p_segment not in ('ecommerce','local_premium','launch_startup','agency','saas') or p_source_url not like 'https://%' then raise exception 'invalid_prospect_evidence'; end if;
 if not exists(select 1 from public.offers where code=p_offer and active and segment in ('any',p_segment)) then raise exception 'offer_not_eligible'; end if;
 if exists(select 1 from public.suppression_list where workspace_id=p_workspace and value in(e,d,split_part(e,'@',2))) then raise exception 'recipient_suppressed'; end if;
 -- Never override an existing prospect's lifecycle or contact permissions.
 if exists(select 1 from public.prospects where workspace_id=p_workspace and domain=d) then raise exception 'existing_prospect_requires_review'; end if;
 insert into public.prospects(workspace_id,company_name,domain,website,segment,source,source_url,visible_opportunity,proposed_offer,status,next_action)
 values(p_workspace,trim(p_company),d,'https://'||d,p_segment,'manual',p_source_url,left(s.message,1000),p_offer,'replied','Inbound enquiry: prepare an agreed proposal') returning id into p;
 insert into public.contact_channels(workspace_id,prospect_id,kind,value,source_url) values(p_workspace,p,'email',e,p_source_url);
 update public.trinity_inbound_sales set prospect_id=p,status='reviewed',reviewed_at=coalesce(reviewed_at,now()),owner_note='Verified business and promoted to sales pipeline' where id=i.id;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor,'inquiry',i.id,'inquiry.promoted',jsonb_build_object('prospect_id',p));
 return p;
end $$;
revoke all on function public.promote_trinity_inquiry(uuid,uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.promote_trinity_inquiry(uuid,uuid,uuid,text,text,text,text,text) to service_role;

-- An explicit link is required for service-sale attribution; do not credit every
-- subsequent purchase by a prospect to the first marketing touch.
create or replace function public.link_trinity_inquiry_deal(p_workspace uuid,p_actor uuid,p_id uuid,p_deal uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.trinity_inbound_sales%rowtype;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 select * into i from public.trinity_inbound_sales where id=p_id and workspace_id=p_workspace for update;
 if not found or i.prospect_id is null then raise exception 'inquiry_not_promoted'; end if;
 if not exists(select 1 from public.deals where id=p_deal and workspace_id=p_workspace and prospect_id=i.prospect_id) then raise exception 'deal_mismatch'; end if;
 if i.deal_id is not null and i.deal_id<>p_deal then raise exception 'attribution_already_assigned'; end if;
 update public.trinity_inbound_sales set deal_id=p_deal where id=i.id;
 return true;
end $$;
revoke all on function public.link_trinity_inquiry_deal(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.link_trinity_inquiry_deal(uuid,uuid,uuid,uuid) to service_role;

create or replace function public.get_trinity_campaign_metrics(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 with evidence as (
  select coalesce(nullif(i.attribution->>'utm_source',''),'unattributed') source,coalesce(nullif(i.attribution->>'utm_campaign',''),'unattributed') campaign,
   1::bigint inquiries,0::bigint orders,0::bigint paid_orders,0::bigint sprint_net,
   coalesce((select sum(p.amount_usd_cents-p.refunded_usd_cents) from public.payments p where p.workspace_id=p_workspace and p.deal_id=i.deal_id),0) service_net
  from public.trinity_inbound_sales i where i.workspace_id=p_workspace
  union all
  select coalesce(nullif(o.attribution->>'utm_source',''),'unattributed'),coalesce(nullif(o.attribution->>'utm_campaign',''),'unattributed'),
   0,1,case when o.paid_at is not null then 1 else 0 end,case when o.paid_at is not null then o.price_cents-o.refund_cents else 0 end,0
  from public.trinity_sprint_orders o where o.workspace_id=p_workspace and o.live_mode
 ), grouped as (
  select source,campaign,sum(inquiries) as inquiries,sum(orders) as "checkoutStarts",sum(paid_orders) as "paidOrders",sum(sprint_net) as "sprintNetCents",sum(service_net) as "serviceNetCents" from evidence group by source,campaign
 )
 select coalesce(jsonb_agg(to_jsonb(g) order by ("sprintNetCents"+"serviceNetCents") desc,inquiries desc,source,campaign),'[]'::jsonb) into result from (
 select * from grouped order by ("sprintNetCents"+"serviceNetCents") desc,inquiries desc,source,campaign limit 30
 ) g;
 return result;
end $$;
revoke all on function public.get_trinity_campaign_metrics(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_trinity_campaign_metrics(uuid,uuid) to service_role;
commit;
