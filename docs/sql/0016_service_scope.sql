begin;
alter table public.offers add column if not exists service_description text not null default '' check(length(service_description)<=2000);
alter table public.offers add column if not exists included_deliverables text[] not null default '{}' check(cardinality(included_deliverables)<=30);
alter table public.offers add column if not exists intake_requirements text[] not null default '{}' check(cardinality(intake_requirements)<=30);
-- Existing agreements must not inherit new scope or current prices retrospectively.
alter table public.deals add column if not exists service_scope_snapshot jsonb;
create or replace function public.capture_deal_service_scope()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.offers%rowtype;
begin
 if tg_op='UPDATE' then
  if new.service_scope_snapshot is distinct from old.service_scope_snapshot then raise exception 'deal_scope_is_immutable'; end if;
  return new;
 end if;
 select * into strict o from public.offers where code=new.offer_code and active for share;
 if new.amount_usd_cents<>o.price_usd_cents then raise exception 'offer_price_changed'; end if;
 new.service_scope_snapshot:=jsonb_build_object('offerCode',o.code,'offerName',o.name,'description',o.service_description,'deliverables',o.included_deliverables,'intakeRequirements',o.intake_requirements,'priceCents',new.amount_usd_cents,'creditCents',new.credit_usd_cents,'billing',o.billing,'deliveryDays',o.delivery_business_days,'revisionRounds',o.revision_rounds);
 return new;
end $$;
drop trigger if exists capture_deal_service_scope on public.deals;
create trigger capture_deal_service_scope before insert or update of service_scope_snapshot on public.deals for each row execute function public.capture_deal_service_scope();
commit;
