-- Run after migrations 0045 and 0046 in a disposable/staging database.
begin;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.customer_intelligence_events'::regclass
      and conname='customer_intelligence_events_dimension_check'
  ) then
    raise exception 'Trinity DNA dimension constraint is missing';
  end if;

  if not exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid=c.conrelid
    join pg_namespace n on n.oid=t.relnamespace
    where n.nspname='public'
      and t.relname='customer_intelligence_events'
      and pg_get_constraintdef(c.oid) like '%brand%'
  ) then
    raise exception 'Brand DNA event dimension is not accepted';
  end if;

  if to_regprocedure('public.customer_service_entitlement_summary(uuid)') is null
    or to_regprocedure('public.reconcile_customer_service_usage(uuid)') is null
    or to_regprocedure('public.customer_studio_plan_allowed(uuid,text)') is null
    or to_regprocedure('public.customer_studio_allowed(uuid,text)') is null
    or to_regprocedure('public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer)') is null
    or to_regprocedure('public.prepare_cinema_scene_render(uuid,uuid,integer,integer)') is not null
  then
    raise exception 'Contracted studio/Cinema access functions are missing';
  end if;

  if not exists (
    select 1 from storage.buckets
    where id='customer-assets' and public=false
  ) then
    raise exception 'Customer media bucket must remain private';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='studio_assets' and column_name='storage_path'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='studio_media_jobs' and column_name='storage_path'
  ) then
    raise exception 'Private storage paths are missing from media records';
  end if;
end $$;

rollback;
