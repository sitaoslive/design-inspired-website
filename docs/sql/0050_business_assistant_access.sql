begin;

-- Manual, time-limited Business OS access. Independent of payment and creative credits.
create table public.customer_business_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  monthly_requests integer not null check (monthly_requests between 1 and 10000),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  reason text not null check (length(trim(reason)) between 1 and 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.customer_business_request_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index customer_business_request_attempts_user_time_idx
  on public.customer_business_request_attempts(user_id, created_at);
create index customer_business_request_attempts_time_idx
  on public.customer_business_request_attempts(created_at);

alter table public.customer_business_access enable row level security;
alter table public.customer_business_request_attempts enable row level security;
revoke all on public.customer_business_access, public.customer_business_request_attempts
  from public, anon, authenticated;
grant select, insert, update on public.customer_business_access to service_role;
grant select, insert on public.customer_business_request_attempts to service_role;

create function public.read_business_assistant_access(p_user uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_grant public.customer_business_access%rowtype;
  v_used integer;
  v_month timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  select * into v_grant from public.customer_business_access where user_id = p_user;
  select count(*) into v_used from public.customer_business_request_attempts
    where user_id = p_user and created_at >= v_month;
  return jsonb_build_object(
    'status', case when v_grant.user_id is null then 'not_granted'
      when v_grant.revoked_at is not null then 'revoked'
      when v_grant.expires_at <= now() then 'expired'
      when v_used >= v_grant.monthly_requests then 'exhausted'
      else 'active' end,
    'monthlyLimit', coalesce(v_grant.monthly_requests, 0),
    'used', v_used,
    'remaining', greatest(0, coalesce(v_grant.monthly_requests, 0) - v_used),
    'expiresAt', v_grant.expires_at,
    'resetsAt', (date_trunc('month', now() at time zone 'UTC') + interval '1 month') at time zone 'UTC'
  );
end;
$$;

-- Serialized short transaction; counts attempts BEFORE a paid model can be invoked.
-- Failed/unknown provider outcomes consume the allowance conservatively.
create function public.reserve_business_assistant_request(p_user uuid, p_daily_limit integer)
returns text language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_access jsonb;
  v_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_user is null or p_daily_limit is null or p_daily_limit not between 1 and 100000 then
    return 'disabled';
  end if;
  perform pg_advisory_xact_lock(75814201::bigint);
  v_access := public.read_business_assistant_access(p_user);
  if v_access->>'status' <> 'active' then return v_access->>'status'; end if;
  if (select count(*) from public.customer_business_request_attempts
      where user_id = p_user and created_at >= now() - interval '1 hour') >= 30 then
    return 'hourly_limit';
  end if;
  if (select count(*) from public.customer_business_request_attempts
      where created_at >= v_day) >= p_daily_limit then
    return 'platform_daily_limit';
  end if;
  insert into public.customer_business_request_attempts(user_id) values(p_user);
  return 'reserved';
end;
$$;

-- Called only by the server after its designated platform-owner check.
-- A grant/revoke and its audit entry commit together. No invoice or payment is created.
create function public.set_business_assistant_access(
  p_user uuid, p_actor uuid, p_monthly_requests integer, p_days integer,
  p_reason text, p_revoke boolean
)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_user is null or p_actor is null or p_revoke is null
    or p_monthly_requests is null or p_monthly_requests not between 1 and 10000
    or p_days is null or p_days not between 1 and 365
    or length(trim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'invalid_access_change';
  end if;
  perform pg_advisory_xact_lock(75814201::bigint);
  if p_revoke then
    update public.customer_business_access set revoked_at = now(), reason = trim(p_reason),
      updated_by = p_actor, updated_at = now() where user_id = p_user;
    if not found then return false; end if;
  else
    insert into public.customer_business_access(user_id, monthly_requests, expires_at, reason, updated_by)
      values (p_user, p_monthly_requests, now() + make_interval(days => p_days), trim(p_reason), p_actor)
    on conflict (user_id) do update set monthly_requests = excluded.monthly_requests,
      expires_at = excluded.expires_at, reason = excluded.reason, updated_by = excluded.updated_by,
      revoked_at = null, updated_at = now();
  end if;
  insert into public.customer_business_activity(user_id,event_type,title,summary,metadata)
    values(p_user, 'assistant_access_changed',
      case when p_revoke then 'MUSE access revoked' else 'MUSE access granted' end,
      trim(p_reason), jsonb_build_object('source','manual','actor',p_actor,
        'monthly_requests',p_monthly_requests,'days',p_days,'revoked',p_revoke));
  return true;
end;
$$;

-- A decision is an authorization, NOT execution. Reject even with no connection.
-- Row locks and one transaction avoid conflicting decisions and half-written tasks.
create function public.decide_business_approval(
  p_user uuid, p_approval uuid, p_decision text, p_note text
)
returns text language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_approval public.customer_business_approvals%rowtype;
  v_task public.customer_business_tasks%rowtype;
  v_execution text;
begin
  if p_user is null or p_approval is null or p_decision is null
    or p_decision not in ('approved','rejected') or length(coalesce(p_note,'')) > 1000 then
    raise exception 'invalid_decision';
  end if;
  -- Use the same task-then-approval lock order as connection activation.
  select t.* into v_task from public.customer_business_tasks t
    join public.customer_business_approvals a on a.task_id=t.id and a.user_id=t.user_id
    where a.id=p_approval and a.user_id=p_user for update of t;
  if not found then raise exception 'approval_unavailable'; end if;
  select * into v_approval from public.customer_business_approvals
    where id=p_approval and user_id=p_user for update;
  if not found or not v_task.requires_approval
    or v_task.approval_status <> v_approval.status
    or v_task.status not in ('awaiting_approval','blocked')
    or v_approval.status not in ('pending','needs_connection') then
    raise exception 'approval_unavailable';
  end if;
  if p_decision = 'approved' then
    if v_approval.status <> 'pending' or v_approval.connector_key is null then
      raise exception 'connection_required';
    end if;
    perform 1 from public.customer_business_connections
      where user_id=p_user and provider_key=v_approval.connector_key and status='connected' for share;
    if not found then raise exception 'connection_required'; end if;
  end if;
  v_execution := case when p_decision='approved' then 'awaiting_connector_handler' else 'not_started' end;
  update public.customer_business_approvals set status=p_decision, execution_status=v_execution,
    decision_note=nullif(trim(coalesce(p_note,'')),''), reviewed_by=p_user,
    reviewed_at=now(), updated_at=now() where id=p_approval and user_id=p_user;
  update public.customer_business_tasks set status=case when p_decision='approved' then 'blocked' else 'cancelled' end,
    approval_status=p_decision, blocked_reason=case when p_decision='approved'
      then 'Approved. No external action has run; a verified connector handler is required.'
      else 'Rejected by the business owner.' end, updated_at=now()
    where id=v_task.id and user_id=p_user;
  insert into public.customer_business_activity(user_id,event_type,title,summary,metadata)
    values(p_user,case when p_decision='approved' then 'action_authorised' else 'action_rejected' end,
      case when p_decision='approved' then 'Action authorised' else 'Action rejected' end,
      case when p_decision='approved' then 'Authorisation recorded; no external action was executed.'
      else 'The proposed external action was rejected.' end,
      jsonb_build_object('approval_id',p_approval,'task_id',v_task.id));
  return v_execution;
end;
$$;

revoke all on function public.read_business_assistant_access(uuid),
  public.reserve_business_assistant_request(uuid,integer),
  public.set_business_assistant_access(uuid,uuid,integer,integer,text,boolean),
  public.decide_business_approval(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.read_business_assistant_access(uuid),
  public.reserve_business_assistant_request(uuid,integer),
  public.set_business_assistant_access(uuid,uuid,integer,integer,text,boolean),
  public.decide_business_approval(uuid,uuid,text,text) to service_role;

commit;
