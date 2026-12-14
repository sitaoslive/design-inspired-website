-- Server-enforced 7-day idle-session timeout across owner and customer sessions.

create table if not exists public.user_session_activity (
  session_key text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create index if not exists idx_user_session_activity_user_expires
  on public.user_session_activity (user_id, expires_at);

alter table public.user_session_activity enable row level security;

revoke all on table public.user_session_activity from anon, authenticated;

create or replace function public.touch_user_session_activity(
  p_user uuid,
  p_session_key text,
  p_idle_seconds integer default 604800
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.user_session_activity%rowtype;
  v_now timestamptz := now();
  v_expires timestamptz;
begin
  if p_user is null or length(trim(coalesce(p_session_key, ''))) < 16 or p_idle_seconds is null or p_idle_seconds <= 0 then
    return false;
  end if;

  v_expires := v_now + make_interval(secs => p_idle_seconds);

  delete from public.user_session_activity
  where user_id = p_user
    and expires_at <= v_now;

  select *
  into v_row
  from public.user_session_activity
  where session_key = p_session_key
  for update;

  if found then
    if v_row.user_id <> p_user
       or v_row.last_active_at < (v_now - make_interval(secs => p_idle_seconds))
       or v_row.expires_at <= v_now then
      delete from public.user_session_activity where session_key = p_session_key;
      return false;
    end if;

    update public.user_session_activity
    set last_active_at = v_now,
        expires_at = v_expires
    where session_key = p_session_key;

    return true;
  end if;

  insert into public.user_session_activity (session_key, user_id, last_active_at, expires_at)
  values (p_session_key, p_user, v_now, v_expires)
  on conflict (session_key) do nothing;

  return exists (
    select 1
    from public.user_session_activity
    where session_key = p_session_key
      and user_id = p_user
      and expires_at > v_now
  );
end;
$$;

revoke all on function public.touch_user_session_activity(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.touch_user_session_activity(uuid, text, integer) to service_role;
