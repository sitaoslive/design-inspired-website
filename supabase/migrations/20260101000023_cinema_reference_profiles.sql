begin;
create table if not exists public.brand_reference_profiles (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 brand_id uuid,
 storage_path text not null unique,
 file_name text not null,
 width integer not null check(width between 1 and 20000),
 height integer not null check(height between 1 and 20000),
 palette text[] not null check(cardinality(palette) between 1 and 6),
 brightness integer not null check(brightness between 0 and 255),
 created_at timestamptz not null default now(),
 foreign key(brand_id,user_id) references public.customer_brands(id,user_id)
);
alter table public.brand_reference_profiles enable row level security;
revoke all on public.brand_reference_profiles from public,anon,authenticated;
grant select,insert,update,delete on public.brand_reference_profiles to service_role;
alter table public.video_production_bibles add column if not exists brand_id uuid;
alter table public.video_production_bibles add column if not exists revision integer not null default 1;
alter table public.video_production_bibles add column if not exists reference_ids uuid[] not null default '{}';
alter table public.video_production_bibles drop constraint if exists video_bible_brand_owner_fkey;
alter table public.video_production_bibles add constraint video_bible_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
revoke insert,update,delete on public.video_production_bibles from public,anon,authenticated;
commit;
