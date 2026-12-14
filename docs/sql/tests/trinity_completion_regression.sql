-- Run after migrations 0045 through 0049 in a disposable/staging database.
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

  if not exists (
    select 1 from pg_constraint
    where conname='prospects_source_check'
      and pg_get_constraintdef(oid) like '%apify_research%'
  ) then
    raise exception 'Apify research source is not accepted by the prospect schema';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='research_runs'
      and column_name='country_code'
  ) then
    raise exception 'Research run country code is missing';
  end if;

  if to_regclass('public.research_runs_active_fingerprint_unique') is null then
    raise exception 'Active research fingerprint uniqueness is missing';
  end if;

  insert into auth.users(id)
    values ('00000000-0000-0000-0000-000000000049')
    on conflict (id) do nothing;

  if public.touch_user_session_activity(
    '00000000-0000-0000-0000-000000000049',
    'session-tombstone-regression-0001',
    604800
  ) is distinct from true then
    raise exception 'A new session should be registered';
  end if;

  update public.user_session_activity
    set last_active_at = now() - interval '8 days',
        expires_at = now() - interval '1 day'
    where session_key = 'session-tombstone-regression-0001';

  if public.touch_user_session_activity(
    '00000000-0000-0000-0000-000000000049',
    'session-tombstone-regression-0001',
    604800
  ) is distinct from false then
    raise exception 'An expired session must not be revived';
  end if;

  if not exists (
    select 1 from public.user_session_activity
    where session_key = 'session-tombstone-regression-0001'
      and expires_at <= now()
  ) then
    raise exception 'Expired session tombstone must be retained';
  end if;

  if public.touch_user_session_activity(
    '00000000-0000-0000-0000-000000000049',
    'session-tombstone-regression-0001',
    604800
  ) is distinct from false then
    raise exception 'A retained expired session tombstone must remain denied';
  end if;
end $$;

rollback;
select 'Trinity completion, paid research and session regression checks passed' as result;
