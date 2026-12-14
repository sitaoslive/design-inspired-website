begin;
-- Preserve the existing primary profile. Additional brands have immutable IDs.
create table if not exists public.customer_brands (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 brand_name text not null check(length(trim(brand_name)) between 1 and 160),
 audience text not null default '',
 tone text not null default '',
 colors text not null default '',
 visual_style text not null default '',
 references_notes text not null default '',
 industry text not null default 'other',
 discovery jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 unique(id,user_id)
);
alter table public.customer_brands enable row level security;
revoke all on public.customer_brands from public,anon,authenticated;
grant select,insert,update,delete on public.customer_brands to service_role;
create index if not exists customer_brands_owner_idx on public.customer_brands(user_id,created_at);
alter table public.customer_projects add column if not exists brand_id uuid;
alter table public.studio_jobs add column if not exists brand_id uuid;
alter table public.studio_assets add column if not exists brand_id uuid;
alter table public.customer_projects drop constraint if exists customer_projects_brand_owner_fkey;
alter table public.customer_projects add constraint customer_projects_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
alter table public.studio_jobs drop constraint if exists studio_jobs_brand_owner_fkey;
alter table public.studio_jobs add constraint studio_jobs_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
alter table public.studio_assets drop constraint if exists studio_assets_brand_owner_fkey;
alter table public.studio_assets add constraint studio_assets_brand_owner_fkey foreign key(brand_id,user_id) references public.customer_brands(id,user_id);
-- Generated asset ownership and attribution must not be changed through the public API.
revoke insert,update on public.studio_assets from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('brand-materials','brand-materials',false,5242880,array['image/png','image/jpeg','image/webp','application/pdf'])
 on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;
commit;
