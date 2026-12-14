\set ON_ERROR_STOP on
-- Run after daily_operations_regression.sql in disposable fixture.
alter table public.offers add column code text unique,add column name text,add column price_usd_cents int,add column billing text,add column delivery_business_days int,add column revision_rounds int;
create table public.deals(id uuid primary key default gen_random_uuid(),offer_code text,amount_usd_cents int,credit_usd_cents int);
\ir ../0016_service_scope.sql
insert into public.offers(active,code,name,price_usd_cents,billing,delivery_business_days,revision_rounds,service_description,included_deliverables,intake_requirements)
values(true,'test_scope','Test scope',10000,'one_time',7,2,'Approved description',array['Film'],array['Logo']);
insert into public.deals(offer_code,amount_usd_cents,credit_usd_cents) values('test_scope',10000,0);
update public.offers set price_usd_cents=20000,included_deliverables=array['New film'] where code='test_scope';
do $$
declare s jsonb;
begin
 select service_scope_snapshot into strict s from public.deals;
 if (s->>'priceCents')::int<>10000 or s->'deliverables'<> '["Film"]'::jsonb then raise exception 'saved scope changed'; end if;
 begin
  update public.deals set service_scope_snapshot='{}';
  raise exception 'expected immutable scope';
 exception when others then if sqlerrm<>'deal_scope_is_immutable' then raise; end if;
 end;
 begin
  insert into public.deals(offer_code,amount_usd_cents,credit_usd_cents) values('test_scope',10000,0);
  raise exception 'expected price changed';
 exception when others then if sqlerrm<>'offer_price_changed' then raise; end if;
 end;
end $$;
insert into public.deals(offer_code,amount_usd_cents,credit_usd_cents) values('test_scope',20000,0);
select 'Service scope regression checks passed' as result;
