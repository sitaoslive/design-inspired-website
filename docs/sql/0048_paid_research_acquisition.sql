-- Paid public research acquisition and durable run idempotency.
begin;

alter table public.prospects
  drop constraint if exists prospects_source_check;
alter table public.prospects
  add constraint prospects_source_check
  check (source in (
    'google_places',
    'meta_ad_library',
    'kickstarter',
    'indiegogo',
    'product_hunt',
    'manual',
    'apify_research'
  ));

alter table public.research_runs
  add column if not exists country_code text;
alter table public.research_runs
  drop constraint if exists research_runs_country_code_check;
alter table public.research_runs
  add constraint research_runs_country_code_check
  check (country_code is null or country_code in ('us','co','mx','ca','gb','au'));

do $$
begin
  if exists (
    select 1
    from public.research_runs
    where status in ('queued','running')
      and cache_fingerprint is not null
    group by workspace_id,cache_fingerprint
    having count(*)>1
  ) then
    raise exception 'Duplicate active research fingerprints exist; reconcile active Apify runs before migration 0048.';
  end if;
end $$;

create unique index if not exists research_runs_active_fingerprint_unique
  on public.research_runs(workspace_id,cache_fingerprint)
  where status in ('queued','running') and cache_fingerprint is not null;

create index if not exists research_records_review_created_idx
  on public.research_records(workspace_id,status,created_at desc);

commit;
