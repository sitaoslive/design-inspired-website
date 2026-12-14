begin;
-- Each pilot business is scoped to its existing private assistant and verified customer.
create table if not exists public.trinity_client_products (
 id uuid primary key default gen_random_uuid(),
 agent_id uuid not null references public.trinity_hosted_agents(id) on delete restrict,
 customer_id uuid not null references auth.users(id) on delete restrict,
 sku text not null check(sku ~ '^[A-Z0-9][A-Z0-9_-]{0,39}$'),
 title text not null check(length(trim(title)) between 1 and 150),
 details text not null default '' check(length(details)<=1000),
 currency text not null check(currency in ('USD','EUR','GBP','COP')),
 price_minor integer not null check(price_minor between 1 and 1000000000),
 stock integer not null check(stock between 0 and 100000),
 state text not null default 'draft' check(state in ('draft','available','archived')),
 revision integer not null default 1 check(revision>=1),
 updated_at timestamptz not null default now(),
 unique(agent_id,sku)
);
alter table public.trinity_client_products enable row level security;
revoke all on public.trinity_client_products from public,anon,authenticated;
grant select,insert,update on public.trinity_client_products to service_role;
create index if not exists trinity_client_products_scope on public.trinity_client_products(customer_id,agent_id,state,updated_at desc);

create or replace function public.save_trinity_client_product(p_customer uuid,p_agent uuid,p_sku text,p_revision integer,p_title text,p_details text,p_currency text,p_price integer,p_stock integer,p_state text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.trinity_hosted_agents%rowtype; r public.trinity_client_products%rowtype; s text:=upper(trim(p_sku));
begin
 select * into a from public.trinity_hosted_agents where id=p_agent and customer_id=p_customer for update;
 if not found or a.expires_at<=now() or a.state not in ('draft','active') then raise exception 'agent_unavailable'; end if;
 if p_revision is null or p_revision<0 or s is null or s !~ '^[A-Z0-9][A-Z0-9_-]{0,39}$' then raise exception 'invalid_product'; end if;
 select * into r from public.trinity_client_products where agent_id=a.id and customer_id=p_customer and sku=s for update;
 if found then
  -- An identical retry of a previously saved payload returns its durable revision.
  if r.title=trim(p_title) and r.details=trim(p_details) and r.currency=p_currency and r.price_minor=p_price and r.stock=p_stock and r.state=p_state and r.revision in (p_revision,p_revision+1) then
   return jsonb_build_object('id',r.id,'revision',r.revision);
  end if;
  if r.revision<>p_revision then raise exception 'product_revision_conflict'; end if;
  update public.trinity_client_products set title=trim(p_title),details=trim(p_details),currency=p_currency,price_minor=p_price,stock=p_stock,state=p_state,revision=revision+1,updated_at=now() where id=r.id returning * into r;
 else
  if p_revision<>0 then raise exception 'product_revision_conflict'; end if;
  if (select count(*) from public.trinity_client_products where agent_id=a.id)>=100 then raise exception 'product_limit'; end if;
  insert into public.trinity_client_products(agent_id,customer_id,sku,title,details,currency,price_minor,stock,state)
  values(a.id,p_customer,s,trim(p_title),trim(p_details),p_currency,p_price,p_stock,p_state) returning * into r;
 end if;
 return jsonb_build_object('id',r.id,'revision',r.revision);
end $$;
revoke all on function public.save_trinity_client_product(uuid,uuid,text,integer,text,text,text,integer,integer,text) from public,anon,authenticated;
grant execute on function public.save_trinity_client_product(uuid,uuid,text,integer,text,text,text,integer,integer,text) to service_role;
commit;
