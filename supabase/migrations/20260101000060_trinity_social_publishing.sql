begin;
create table if not exists public.trinity_social_posts (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 owner_id uuid not null references auth.users(id) on delete restrict,
 channel text not null check(channel in ('instagram','youtube')),
 account_id text not null check(length(account_id) between 1 and 200),
 title text not null check(length(title) between 1 and 100),
 caption text not null check(length(caption) between 1 and 2200),
 asset_url text not null check(length(asset_url) between 1 and 2000),
 campaign text not null check(length(campaign) between 1 and 100),
 privacy text not null check(privacy in ('public','unlisted','private')),
 made_for_kids boolean not null,
 synthetic_media boolean not null,
 scheduled_for timestamptz not null,
 status text not null default 'draft' check(status in ('draft','approved','running','waiting','posted','review','canceled')),
 approved_at timestamptz,
 provider_container_id text,
 provider_id text,
 lease_token uuid,
 lease_expires_at timestamptz,
 next_poll_at timestamptz,
 poll_count integer not null default 0 check(poll_count>=0),
 metrics jsonb,
 metrics_at timestamptz,
 error_code text,
 created_at timestamptz not null default now(),
 posted_at timestamptz,
 unique(workspace_id,channel,provider_id),
 check(channel<>'instagram' or privacy='public')
);
alter table public.trinity_social_posts enable row level security;
revoke all on public.trinity_social_posts from public,anon,authenticated;
grant select,insert,update on public.trinity_social_posts to service_role;
create index if not exists trinity_social_queue on public.trinity_social_posts(workspace_id,status,scheduled_for);
create or replace function public.claim_trinity_social(p_owner uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; p public.trinity_social_posts%rowtype; tok uuid;
begin
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 update public.trinity_social_posts set status='review',lease_token=null,error_code='submission_outcome_uncertain' where workspace_id=w and status='running' and lease_expires_at<now();
 select * into p from public.trinity_social_posts where workspace_id=w and owner_id=p_owner and approved_at is not null and ((status='approved' and scheduled_for<=now()) or (status='waiting' and next_poll_at<=now())) order by scheduled_for,id limit 1 for update skip locked;
 if not found then return null; end if;
 tok:=gen_random_uuid();
 update public.trinity_social_posts set status='running',lease_token=tok,lease_expires_at=now()+interval '5 minutes' where id=p.id;
 return to_jsonb(p)||jsonb_build_object('token',tok);
end $$;
revoke all on function public.claim_trinity_social(uuid) from public,anon,authenticated;
grant execute on function public.claim_trinity_social(uuid) to service_role;

create or replace function public.finish_trinity_social(p_id uuid,p_token uuid,p_status text,p_container text,p_provider text,p_error text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.trinity_social_posts%rowtype;
begin
 select * into p from public.trinity_social_posts where id=p_id for update;
 if not found or p.status<>'running' or p.lease_token is distinct from p_token then return false; end if;
 if p_status not in ('waiting','posted','review') or (p_status='waiting' and (p.channel<>'instagram' or coalesce(p_container,p.provider_container_id) is null)) or (p_status='posted' and coalesce(length(p_provider),0) not between 1 and 200) then raise exception 'invalid_social_outcome'; end if;
 if p.provider_container_id is not null and p_container is not null and p.provider_container_id<>p_container then raise exception 'container_mismatch'; end if;
 if p_status='waiting' and p.poll_count>=24 then p_status:='review'; p_error:='container_poll_limit'; end if;
 update public.trinity_social_posts set status=p_status,provider_container_id=coalesce(p_container,provider_container_id),provider_id=case when p_status='posted' then p_provider else provider_id end,posted_at=case when p_status='posted' then now() else posted_at end,lease_token=null,lease_expires_at=null,next_poll_at=case when p_status='waiting' then now()+interval '2 minutes' else null end,poll_count=poll_count+case when p_status='waiting' then 1 else 0 end,error_code=left(p_error,100) where id=p.id;
 return true;
end $$;
revoke all on function public.finish_trinity_social(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_trinity_social(uuid,uuid,text,text,text,text) to service_role;
commit;
