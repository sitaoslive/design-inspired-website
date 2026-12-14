-- Prevent expired Supabase sessions from being resurrected after their activity row is purged.
-- Expired session rows are retained as tombstones: a new login receives a new session_id.

create or replace function public.touch_user_session_activity(
  p_user uuid,
  p_session_key text,
  p_idle_seconds integer default 604800
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.user_session_activity%rowtype;
  v_now timestamptz := now();
  v_expires timestamptz;
begin
  if p_user is null
     or length(trim(coalesce(p_session_key, ''))) < 16
     or p_idle_seconds is null
     or p_idle_seconds <= 0
     or p_idle_seconds > 604800 then
    return false;
  end if;

  v_expires := v_now + make_interval(secs => p_idle_seconds);

  select *
    into v_row
    from public.user_session_activity
    where session_key = p_session_key
    for update;

  if found then
    if v_row.user_id <> p_user
       or v_row.last_active_at < (v_now - make_interval(secs => p_idle_seconds))
       or v_row.expires_at <= v_now then
      -- Keep this expired row as a tombstone. Deleting it would allow the same
      -- still-valid Supabase refresh session to insert itself again.
      return false;
    end if;

    update public.user_session_activity
      set last_active_at = v_now,
          expires_at = v_expires
      where session_key = p_session_key;

    return true;
  end if;

  insert into public.user_session_activity (
    session_key,
    user_id,
    last_active_at,
    expires_at
  )
  values (
    p_session_key,
    p_user,
    v_now,
    v_expires
  )
  on conflict (session_key) do nothing;

  if found then
    return true;
  end if;

  -- A concurrent request may have inserted the key after the initial read.
  select *
    into v_row
    from public.user_session_activity
    where session_key = p_session_key
    for update;

  if not found
     or v_row.user_id <> p_user
     or v_row.last_active_at < (v_now - make_interval(secs => p_idle_seconds))
     or v_row.expires_at <= v_now then
    return false;
  end if;

  update public.user_session_activity
    set last_active_at = v_now,
        expires_at = v_expires
    where session_key = p_session_key;

  return true;
end;
$$;

revoke all on function public.touch_user_session_activity(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.touch_user_session_activity(uuid, text, integer)
  to service_role;
