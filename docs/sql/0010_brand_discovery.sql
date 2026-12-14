alter table public.brand_dna add column if not exists discovery jsonb not null default '{}'::jsonb;
