create table public.plans (
  slug text primary key,
  name text not null,
  monthly_price_cents integer,
  tagline text not null default '',
  features text[] not null default '{}',
  featured boolean not null default false,
  sort_order integer not null default 0
);
alter table public.plans enable row level security;
create policy "Plans are public" on public.plans for select to anon, authenticated using (true);
grant select on public.plans to anon, authenticated;

insert into public.plans (slug, name, monthly_price_cents, tagline, features, featured, sort_order) values
('spark','Spark',4900,'Creators and small brands getting started', array['Image & Social Studios','Trinity DNA brand profile','Monthly creative credits','Email support'], false, 1),
('director','Director',9900,'Growing brands producing every week', array['Everything in Spark','Cinema & Website Studios','Campaign Studio','Priority rendering'], true, 2),
('studio','Studio',19900,'Marketing teams and multi-brand companies', array['Everything in Director','Sound Lab & 3D Studio','Team seats & roles','Industry Intelligence'], false, 3);

create table public.plan_selections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_slug text not null references public.plans(slug),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.plan_selections (plan_slug);
alter table public.plan_selections enable row level security;
create policy "Own selection read" on public.plan_selections for select to authenticated using (user_id = (select auth.uid()));
create policy "Own selection insert" on public.plan_selections for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Own selection update" on public.plan_selections for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.plan_selections to authenticated;

create or replace function public.handle_new_user_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare p text := new.raw_user_meta_data->>'plan';
begin
  if p is not null and exists (select 1 from public.plans where slug = p) then
    insert into public.plan_selections (user_id, plan_slug) values (new.id, p) on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.handle_new_user_plan() from public, anon, authenticated;
create trigger on_auth_user_created_plan after insert on auth.users for each row execute function public.handle_new_user_plan();