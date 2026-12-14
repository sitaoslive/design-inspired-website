begin;
-- One authorized HQ account. Snapshots are read-only evidence, never action authority.
create table if not exists public.trinity_instagram_insights (
 workspace_id uuid primary key references public.workspaces(id) on delete restrict,
 account_id text not null check(account_id ~ '^[0-9]{1,40}$'),
 last_attempt_at timestamptz not null default now(),
 lease_token uuid,
 lease_expires_at timestamptz,
 profile jsonb check(profile is null or jsonb_typeof(profile)='object'),
 profile_at timestamptz,
 daily jsonb check(daily is null or jsonb_typeof(daily)='array'),
 daily_at timestamptz,
 profile_error text,
 insights_error text
);
alter table public.trinity_instagram_insights enable row level security;
revoke all on public.trinity_instagram_insights from public,anon,authenticated;
grant select,insert,update on public.trinity_instagram_insights to service_role;

create or replace function public.claim_trinity_instagram_insights(p_owner uuid,p_account text,p_manual boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; tok uuid:=gen_random_uuid(); r public.trinity_instagram_insights%rowtype;
begin
 if coalesce(p_account,'') !~ '^[0-9]{1,40}$' then raise exception 'invalid_instagram_account'; end if;
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('instagram-insights:'||w::text,0));
 select * into r from public.trinity_instagram_insights where workspace_id=w for update;
 if found then
  if r.account_id<>p_account then raise exception 'instagram_account_changed'; end if;
  if r.lease_expires_at>now() or r.last_attempt_at>now()-(case when p_manual then interval '1 hour' else interval '6 hours' end) then return null; end if;
  update public.trinity_instagram_insights set last_attempt_at=now(),lease_token=tok,lease_expires_at=now()+interval '3 minutes' where workspace_id=w;
 else
  insert into public.trinity_instagram_insights(workspace_id,account_id,lease_token,lease_expires_at) values(w,p_account,tok,now()+interval '3 minutes');
 end if;
 return jsonb_build_object('workspaceId',w,'token',tok);
end $$;
revoke all on function public.claim_trinity_instagram_insights(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.claim_trinity_instagram_insights(uuid,text,boolean) to service_role;

create or replace function public.finish_trinity_instagram_insights(p_workspace uuid,p_token uuid,p_profile jsonb,p_daily jsonb,p_profile_error text,p_insights_error text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if p_profile is not null and (jsonb_typeof(p_profile)<>'object' or length(p_profile::text)>2000) then raise exception 'invalid_profile'; end if;
 if p_daily is not null and (jsonb_typeof(p_daily)<>'array' or length(p_daily::text)>10000) then raise exception 'invalid_daily'; end if;
 update public.trinity_instagram_insights set
 profile=coalesce(p_profile,profile),profile_at=case when p_profile is not null then now() else profile_at end,
 daily=coalesce(p_daily,daily),daily_at=case when p_daily is not null then now() else daily_at end,
 profile_error=left(p_profile_error,100),insights_error=left(p_insights_error,100),lease_token=null,lease_expires_at=null
 where workspace_id=p_workspace and lease_token=p_token and lease_expires_at>now();
 return found;
end $$;
revoke all on function public.finish_trinity_instagram_insights(uuid,uuid,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.finish_trinity_instagram_insights(uuid,uuid,jsonb,jsonb,text,text) to service_role;
commit;
