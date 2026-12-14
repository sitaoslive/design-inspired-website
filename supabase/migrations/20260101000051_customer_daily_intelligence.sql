begin;

-- One real, evidence-backed daily review per business and local day.
create table public.customer_business_review_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  local_hour integer not null default 8 check (local_hour between 0 and 23),
  last_run_day date,
  updated_at timestamptz not null default now()
);
create table public.customer_business_briefings (
  user_id uuid not null references auth.users(id) on delete cascade,
  local_day date not null,
  observed_at timestamptz not null default now(),
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  primary key (user_id, local_day)
);
alter table public.customer_business_review_settings enable row level security;
alter table public.customer_business_briefings enable row level security;
revoke all on public.customer_business_review_settings, public.customer_business_briefings
  from public, anon, authenticated;
grant select, insert, update on public.customer_business_review_settings,
  public.customer_business_briefings to service_role;

create function public.save_customer_review_settings(p_user uuid, p_enabled boolean, p_hour integer)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_user is null or p_enabled is null or p_hour is null or p_hour not between 0 and 23
    or not exists (select 1 from public.customer_business_profiles where user_id=p_user)
  then raise exception 'invalid_review_settings'; end if;
  perform pg_advisory_xact_lock(hashtextextended('customer-review:' || p_user::text,0));
  insert into public.customer_business_review_settings(user_id,enabled,local_hour)
    values(p_user,p_enabled,p_hour)
  on conflict (user_id) do update set enabled=excluded.enabled,
    local_hour=excluded.local_hour,updated_at=now();
  return true;
end;
$$;

-- Specialist work is an actual database read, not an invented model result.
-- It never sends, buys, publishes, changes CRM records, or calls a paid provider.
create function public.refresh_customer_business_briefing(p_user uuid)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_zone text;
  v_day date;
  v_evidence jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('customer-review:' || p_user::text,0));
  select p.timezone into v_zone from public.customer_business_profiles p
    join pg_timezone_names z on z.name=p.timezone where p.user_id=p_user;
  if not found then raise exception 'business_profile_required'; end if;
  v_day := (now() at time zone v_zone)::date;
  select jsonb_build_object(
    'goals', (select count(*) from public.customer_business_goals where user_id=p_user and status='active'),
    'overdueGoals', (select count(*) from public.customer_business_goals where user_id=p_user and status='active' and due_date<v_day),
    'openTasks', (select count(*) from public.customer_business_tasks where user_id=p_user and status not in ('completed','cancelled')),
    'overdueTasks', (select count(*) from public.customer_business_tasks where user_id=p_user and status not in ('completed','cancelled') and due_at<now()),
    'pendingApprovals', (select count(*) from public.customer_business_approvals where user_id=p_user and status='pending'),
    'blockedApprovals', (select count(*) from public.customer_business_approvals where user_id=p_user and status='needs_connection'),
    'connectedApps', (select count(*) from public.customer_business_connections where user_id=p_user and status='connected'),
    'unhealthyApps', (select count(*) from public.customer_business_connections where user_id=p_user and status in ('degraded','failed')),
    'completedToday', (select count(*) from public.customer_business_tasks where user_id=p_user and status='completed' and (completed_at at time zone v_zone)::date=v_day),
    'nextTasks', coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'department',department,'status',status))
      from (select id,title,department,status from public.customer_business_tasks where user_id=p_user
        and status not in ('completed','cancelled') order by
        case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
        due_at nulls last,created_at,id limit 5) t), '[]'::jsonb)
  ) into v_evidence;
  insert into public.customer_business_briefings(user_id,local_day,evidence)
    values(p_user,v_day,v_evidence)
  on conflict (user_id,local_day) do update set observed_at=now(), evidence=excluded.evidence;
  update public.customer_business_review_settings set last_run_day=v_day where user_id=p_user;
  return v_evidence;
end;
$$;

create function public.run_due_customer_business_reviews()
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  r record;
  done_count integer:=0;
  failure_count integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('customer-review-scheduler',0)) then
    return jsonb_build_object('processed',0,'failed',0,'busy',true);
  end if;
  for r in
    select s.user_id from public.customer_business_review_settings s
      join public.customer_business_profiles p on p.user_id=s.user_id
      join pg_timezone_names z on z.name=p.timezone
    where s.enabled and extract(hour from now() at time zone p.timezone)>=s.local_hour
      and s.last_run_day is distinct from (now() at time zone p.timezone)::date
    order by s.last_run_day nulls first,s.user_id limit 50
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('customer-review:' || r.user_id::text,0)) then continue; end if;
    -- Recheck after obtaining the same per-customer lock as the settings function.
    if not exists (
      select 1 from public.customer_business_review_settings s
      join public.customer_business_profiles p on p.user_id=s.user_id
      where s.user_id=r.user_id and s.enabled
        and extract(hour from now() at time zone p.timezone)>=s.local_hour
        and s.last_run_day is distinct from (now() at time zone p.timezone)::date
    ) then continue; end if;
    begin
      perform public.refresh_customer_business_briefing(r.user_id);
      done_count:=done_count+1;
    exception when others then failure_count:=failure_count+1;
    end;
  end loop;
  return jsonb_build_object('processed',done_count,'failed',failure_count,'busy',false);
end;
$$;

revoke all on function public.save_customer_review_settings(uuid,boolean,integer),
  public.refresh_customer_business_briefing(uuid), public.run_due_customer_business_reviews()
  from public,anon,authenticated;
grant execute on function public.save_customer_review_settings(uuid,boolean,integer),
  public.refresh_customer_business_briefing(uuid), public.run_due_customer_business_reviews()
  to service_role;
commit;
