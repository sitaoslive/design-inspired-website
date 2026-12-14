-- Trinity completion: enforce contracted studio access, persist private media
-- and support the ninth (Brand) DNA dimension.
begin;

alter table public.customer_intelligence_events
  drop constraint if exists customer_intelligence_events_dimension_check;
alter table public.customer_intelligence_events
  add constraint customer_intelligence_events_dimension_check
  check (dimension in (
    'business','brand','audience','product','creative','marketing',
    'performance','commercial','experience'
  ));

create index if not exists customer_intelligence_events_project_created_idx
  on public.customer_intelligence_events(project_id,created_at desc)
  where project_id is not null;
create index if not exists studio_media_jobs_owner_job_idx
  on public.studio_media_jobs(user_id,studio_job_id,provider,status);
create index if not exists studio_assets_private_storage_idx
  on public.studio_assets(user_id,created_at desc)
  where storage_path is not null;

alter table public.studio_assets
  add column if not exists storage_path text;
alter table public.studio_media_jobs
  add column if not exists status text not null default 'submitted'
    check(status in ('submitted','processing','completed','failed')),
  add column if not exists storage_path text,
  add column if not exists media_type text,
  add column if not exists size_bytes bigint check(size_bytes is null or size_bytes>=0),
  add column if not exists completed_at timestamptz,
  add column if not exists error_code text;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'customer-assets',
  'customer-assets',
  false,
  104857600,
  array['image/png','image/jpeg','image/webp','video/mp4','video/webm']
)
on conflict(id) do update set
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

-- Plan access and individual contracted access remain separate.
create or replace function public.customer_studio_plan_allowed(
  p_user uuid,
  p_studio text
)
returns boolean
language sql
stable
security invoker
set search_path=public,pg_temp
as $$
  select coalesce((
    select p.delivery_model <> 'managed'
      and p_studio = any(p.allowed_studios)
    from public.plans p
    where p.slug = public.effective_customer_plan(p_user)
  ),false)
$$;

create or replace function public.customer_studio_allowed(
  p_user uuid,
  p_studio text
)
returns boolean
language sql
stable
security invoker
set search_path=public,pg_temp
as $$
  select public.customer_studio_plan_allowed(p_user,p_studio)
    or exists(
      select 1
      from public.customer_service_entitlements e
      where e.user_id=p_user
        and e.status='active'
        and (e.expires_at is null or e.expires_at>now())
        and e.service_key=case p_studio
          when 'Cinema Studio' then 'cinema_studio'
          when 'Image Studio' then 'image_studio'
          when 'Website Studio' then 'website_studio'
          when 'Campaign Studio' then 'campaign_studio'
          when 'Social Studio' then 'social_studio'
          when 'Sound Lab' then 'sound_lab'
          when '3D Studio' then 'studio_3d'
          when 'AI Creative Director' then 'creative_director'
          when 'Creative Director' then 'creative_director'
          else ''
        end
    )
$$;

revoke all on function public.customer_studio_plan_allowed(uuid,text)
  from public,anon,authenticated;
revoke all on function public.customer_studio_allowed(uuid,text)
  from public,anon,authenticated;
grant execute on function public.customer_studio_plan_allowed(uuid,text)
  to service_role;
grant execute on function public.customer_studio_allowed(uuid,text)
  to service_role;

-- Remove the legacy four-argument RPC so no server caller can bypass the
-- current catalogue price and contracted service-unit reservation.
drop function if exists public.prepare_cinema_scene_render(uuid,uuid,integer,integer);

-- Live catalogue pricing is read and checked inside the same transaction as
-- the job, service-unit reservation and credit reservation.
create or replace function public.prepare_cinema_scene_render(
  p_user uuid,
  p_bible uuid,
  p_scene integer,
  p_revision integer,
  p_expected integer default 5
)
returns jsonb
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
declare
  b public.video_production_bibles%rowtype;
  s jsonb;
  j uuid;
  shot_prompt text;
  v_snapshot jsonb;
  v_cost integer;
  v_plan_allowed boolean;
  v_usage jsonb;
begin
  v_plan_allowed:=public.customer_studio_plan_allowed(p_user,'Cinema Studio');
  if not v_plan_allowed and not exists(
    select 1 from public.customer_service_entitlements e
    where e.user_id=p_user
      and e.service_key='cinema_studio'
      and e.status='active'
      and (e.expires_at is null or e.expires_at>now())
  ) then
    raise exception 'cinema_access_required';
  end if;

  select *
    into b
    from public.video_production_bibles
    where id=p_bible and user_id=p_user
    for update;
  if not found or b.revision<>p_revision then
    raise exception 'plan_changed';
  end if;
  if b.aspect_ratio not in ('16:9','9:16','1:1') then
    raise exception 'invalid_aspect_ratio';
  end if;

  select value
    into s
    from jsonb_array_elements(b.scenes)
    where (value->>'sceneNumber')::integer=p_scene;
  if not found
    or s->>'status' is distinct from 'approved'
    or coalesce(length(s->>'prompt'),0) not between 1 and 8000
  then
    raise exception 'scene_not_approved';
  end if;

  v_snapshot:=jsonb_build_object(
    'prompt',s->>'prompt',
    'durationSec',s->'durationSec',
    'aspectRatio',b.aspect_ratio
  );
  if exists(
    select 1
    from public.studio_jobs
    where cinema_bible_id=b.id
      and cinema_scene_number=p_scene
      and (
        cinema_plan_revision=p_revision
        or cinema_render_snapshot=v_snapshot
        or (cinema_render_snapshot is null and prompt=s->>'prompt')
      )
  ) then
    raise exception 'scene_already_submitted';
  end if;

  select credits
    into strict v_cost
    from public.studio_credit_prices
    where operation='Cinema Scene Render'
    for share;
  if p_expected is distinct from v_cost then
    raise exception 'credit_price_changed';
  end if;

  shot_prompt:=s->>'prompt';
  insert into public.studio_jobs(
    user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,
    cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot
  ) values(
    p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',
    v_cost,'running',b.id,p_scene,p_revision,v_snapshot
  ) returning id into j;

  if not v_plan_allowed then
    v_usage:=public.reserve_customer_service_usage(
      p_user,
      'cinema_studio',
      1,
      'cinema-render:'||j::text,
      null,
      j
    );
    if coalesce((v_usage->>'allowed')::boolean,false) is distinct from true
      or coalesce((v_usage->>'tracked')::boolean,false) is distinct from true
    then
      raise exception 'service_allowance_exhausted';
    end if;
  end if;

  if not public.reserve_studio_credits(p_user,j,v_cost) then
    raise exception 'insufficient_credits';
  end if;

  return jsonb_build_object(
    'jobId',j,
    'prompt',shot_prompt,
    'aspectRatio',b.aspect_ratio,
    'durationSec',s->'durationSec'
  );
end
$$;

revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer)
  from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer)
  to service_role;

-- Reusable reservations remain idempotent after expiry/release. This prevents a
-- retry of the same job from colliding with the unique idempotency key.
create or replace function public.reserve_customer_service_usage(
  p_user uuid,
  p_service text,
  p_units integer,
  p_idempotency text,
  p_project uuid default null,
  p_job uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
declare
  e public.customer_service_entitlements%rowtype;
  existing public.customer_service_usage%rowtype;
  used_units bigint;
  has_grant boolean:=false;
  remaining_units bigint;
begin
  if p_user is null or p_service is null or p_service !~ '^[a-z][a-z0-9_]{1,79}$'
    or p_units is null or p_units not between 1 and 1000
    or p_idempotency is null or length(p_idempotency) not between 1 and 200
  then
    raise exception 'invalid_service_usage';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('service-usage:'||p_user::text||':'||p_service,0)
  );

  select *
    into existing
    from public.customer_service_usage
    where user_id=p_user and idempotency_key=p_idempotency
    for update;

  if found then
    if existing.service_key<>p_service or existing.units<>p_units then
      raise exception 'service_usage_idempotency_conflict';
    end if;
    if existing.status='consumed'
      or (existing.status='reserved' and existing.reservation_expires_at>now())
    then
      return jsonb_build_object(
        'allowed',true,'tracked',true,'usageId',existing.id,
        'status',existing.status,'idempotent',true
      );
    end if;
    if existing.status='reserved' then
      update public.customer_service_usage
        set status='released',updated_at=now()
        where id=existing.id;
    end if;
  end if;

  for e in
    select *
      from public.customer_service_entitlements
      where user_id=p_user
        and service_key=p_service
        and status='active'
        and (expires_at is null or expires_at>now())
      order by created_at,id
      for update
  loop
    has_grant:=true;
    if e.period_unit='monthly' then
      select coalesce(sum(u.units),0)
        into used_units
        from public.customer_service_usage u
        where u.entitlement_id=e.id
          and (
            u.status='consumed'
            or (
              u.status='reserved'
              and (
                u.reservation_expires_at>now()
                or exists(
                  select 1 from public.studio_jobs j
                  where j.id=u.studio_job_id and j.status='running'
                )
              )
            )
          )
          and u.created_at>=(date_trunc('month',now() at time zone 'UTC') at time zone 'UTC');
    else
      select coalesce(sum(u.units),0)
        into used_units
        from public.customer_service_usage u
        where u.entitlement_id=e.id
          and (
            u.status='consumed'
            or (
              u.status='reserved'
              and (
                u.reservation_expires_at>now()
                or exists(
                  select 1 from public.studio_jobs j
                  where j.id=u.studio_job_id and j.status='running'
                )
              )
            )
          );
    end if;

    if used_units+p_units<=e.allowance_units then
      remaining_units:=e.allowance_units-used_units-p_units;
      if existing.id is not null then
        update public.customer_service_usage
          set entitlement_id=e.id,
              project_id=p_project,
              studio_job_id=p_job,
              status='reserved',
              reservation_expires_at=now()+interval '2 hours',
              created_at=now(),
              updated_at=now()
          where id=existing.id
          returning id into existing.id;
      else
        insert into public.customer_service_usage(
          entitlement_id,user_id,service_key,idempotency_key,units,
          project_id,studio_job_id
        ) values(
          e.id,p_user,p_service,p_idempotency,p_units,p_project,p_job
        ) returning id into existing.id;
      end if;
      return jsonb_build_object(
        'allowed',true,'tracked',true,'usageId',existing.id,
        'remaining',remaining_units,'periodUnit',e.period_unit,'idempotent',false
      );
    end if;
  end loop;

  if not has_grant then
    return jsonb_build_object(
      'allowed',true,'tracked',false,'reason','plan_entitlement_applies'
    );
  end if;
  return jsonb_build_object(
    'allowed',false,'tracked',true,'reason','service_allowance_exhausted'
  );
end
$$;

create or replace function public.release_customer_service_usage(
  p_user uuid,
  p_idempotency text
)
returns boolean
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
begin
  update public.customer_service_usage
    set status='released',updated_at=now()
    where user_id=p_user
      and idempotency_key=p_idempotency
      and status='reserved';
  if found then return true; end if;
  return exists(
    select 1
      from public.customer_service_usage
      where user_id=p_user
        and idempotency_key=p_idempotency
        and status='released'
  );
end
$$;

-- Repair reservation state from durable deliverable/job records. This makes
-- transient confirmation/release RPC failures self-healing on workspace reads.
create or replace function public.reconcile_customer_service_usage(p_user uuid)
returns jsonb
language plpgsql
security invoker
set search_path=public,pg_temp
as $$
declare
  v_consumed integer:=0;
  v_released integer:=0;
  v_extended integer:=0;
begin
  update public.customer_service_usage u
    set reservation_expires_at=now()+interval '2 hours',updated_at=now()
    where u.user_id=p_user
      and u.status='reserved'
      and u.reservation_expires_at<=now()
      and exists(
        select 1 from public.studio_jobs j
        where j.id=u.studio_job_id
          and j.user_id=u.user_id
          and j.status='running'
      );
  get diagnostics v_extended=row_count;

  update public.customer_service_usage u
    set status='consumed',updated_at=now()
    where u.user_id=p_user
      and u.status='reserved'
      and u.studio_job_id is not null
      and exists(
        select 1
          from public.studio_assets a
          where a.job_id=u.studio_job_id
            and a.user_id=u.user_id
      );
  get diagnostics v_consumed=row_count;

  update public.customer_service_usage u
    set status='released',updated_at=now()
    where u.user_id=p_user
      and u.status='reserved'
      and u.studio_job_id is not null
      and exists(
        select 1
          from public.studio_jobs j
          where j.id=u.studio_job_id
            and j.user_id=u.user_id
            and (
              j.status='failed'
              or (j.status='succeeded' and u.reservation_expires_at<=now())
            )
      )
      and not exists(
        select 1
          from public.studio_assets a
          where a.job_id=u.studio_job_id
            and a.user_id=u.user_id
      );
  get diagnostics v_released=row_count;

  return jsonb_build_object('consumed',v_consumed,'released',v_released,'extended',v_extended);
end
$$;

revoke all on function public.reconcile_customer_service_usage(uuid)
  from public,anon,authenticated;
grant execute on function public.reconcile_customer_service_usage(uuid)
  to service_role;

-- Server-side aggregation keeps the customer workspace from loading the entire
-- service-usage ledger just to display each active grant's remaining units.
create or replace function public.customer_service_entitlement_summary(p_user uuid)
returns table(
  id uuid,
  service_key text,
  allowance_units integer,
  used_units bigint,
  remaining_units bigint,
  period_unit text,
  expires_at timestamptz,
  reason text
)
language sql
stable
security invoker
set search_path=public,pg_temp
as $$
  select
    e.id,
    e.service_key,
    e.allowance_units,
    usage_totals.used_units,
    greatest(0,e.allowance_units::bigint-usage_totals.used_units)::bigint as remaining_units,
    e.period_unit,
    e.expires_at,
    e.reason
  from public.customer_service_entitlements e
  cross join lateral (
    select coalesce(sum(u.units),0)::bigint as used_units
    from public.customer_service_usage u
    where u.entitlement_id=e.id
      and (
        u.status='consumed'
        or (u.status='reserved' and u.reservation_expires_at>now())
      )
      and (
        e.period_unit='lifetime'
        or u.created_at>=(date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')
      )
  ) usage_totals
  where e.user_id=p_user
    and e.status='active'
    and (e.expires_at is null or e.expires_at>now())
  order by e.created_at desc,e.id
$$;
revoke all on function public.customer_service_entitlement_summary(uuid)
  from public,anon,authenticated;
grant execute on function public.customer_service_entitlement_summary(uuid)
  to service_role;

commit;
