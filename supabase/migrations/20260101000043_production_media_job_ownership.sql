-- Apply before deploying the corresponding studio server change.
create table if not exists public.studio_media_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  studio_job_id uuid not null,
  provider text not null check (provider in ('ltx_studio','fal_ai')),
  provider_job_id text not null,
  model_id text not null,
  created_at timestamptz not null default now(),
  unique(provider, provider_job_id)
);
alter table public.studio_media_jobs enable row level security;
revoke all on public.studio_media_jobs from anon, authenticated;
grant select, insert, update, delete on public.studio_media_jobs to service_role;
create index if not exists studio_media_jobs_owner_idx on public.studio_media_jobs(user_id);
