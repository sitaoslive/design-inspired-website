begin;
-- Aggregate recorded commercial evidence without exposing customer identities.
create or replace function public.get_trinity_hq_offer_metrics(p_workspace uuid,p_actor uuid,p_codes text[])
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner')
 or not exists(select 1 from public.trinity_hq_binding where workspace_id=p_workspace and owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 if p_codes is null or cardinality(p_codes) not between 1 and 30 then raise exception 'invalid_offer_selection'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.code),'[]'::jsonb) into result from (
  select c.code,
   coalesce(p.payment_count,0) as "paymentCount",coalesce(p.net_cents,0) as "netCollectedCents",
   coalesce(p.refund_cents,0) as "refundCents",coalesce(j.project_count,0) as "projectCount",
   coalesce(j.delivered_count,0) as "deliveredProjects",coalesce(j.open_count,0) as "openProjects"
  from (select distinct unnest(p_codes) as code) c
  left join lateral (
   select count(*) filter(where amount_usd_cents>0) as payment_count,
    sum(amount_usd_cents-refunded_usd_cents) as net_cents,sum(refunded_usd_cents) as refund_cents
   from public.payments where workspace_id=p_workspace and offer_code=c.code
  ) p on true
  left join lateral (
   select count(*) as project_count,count(*) filter(where status='delivered') as delivered_count,
    count(*) filter(where status in ('onboarding','in_production','in_review','revision')) as open_count
   from public.projects where workspace_id=p_workspace and offer_code=c.code
  ) j on true
 ) x;
 return result;
end $$;
revoke all on function public.get_trinity_hq_offer_metrics(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.get_trinity_hq_offer_metrics(uuid,uuid,text[]) to service_role;
commit;
