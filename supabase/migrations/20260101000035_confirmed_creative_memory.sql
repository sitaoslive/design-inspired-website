begin;
alter table public.studio_assets add column if not exists review_status text not null default 'unreviewed' check(review_status in ('unreviewed','approved','rejected'));
alter table public.studio_assets add column if not exists reuse_scope text not null default 'none' check(reuse_scope in ('none','project','brand'));
alter table public.studio_assets add column if not exists creative_feedback text not null default '' check(length(creative_feedback)<=1500);
alter table public.studio_assets add column if not exists review_revision integer not null default 0;
alter table public.studio_assets add constraint studio_asset_reuse_review_check check(reuse_scope='none' or (review_status='approved' and length(trim(creative_feedback))>0));
create table if not exists public.studio_asset_review_history (
 asset_id uuid not null references public.studio_assets(id) on delete cascade,
 revision integer not null check(revision>0),
 user_id uuid not null references auth.users(id) on delete cascade,
 review_status text not null,
 reuse_scope text not null,
 creative_feedback text not null,
 created_at timestamptz not null default now(),
 primary key(asset_id,revision)
);
alter table public.studio_asset_review_history enable row level security;
revoke all on public.studio_asset_review_history from public,anon,authenticated;
grant select,insert on public.studio_asset_review_history to service_role;
create or replace function public.review_studio_asset(p_user uuid,p_asset uuid,p_revision integer,p_status text,p_scope text,p_feedback text)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.studio_assets%rowtype;
begin
 if p_status is null or p_status not in ('approved','rejected','unreviewed') or p_scope is null or p_scope not in ('none','project','brand') or p_feedback is null or length(p_feedback)>1500 or (p_scope<>'none' and (p_status<>'approved' or length(trim(p_feedback))=0)) then raise exception 'invalid_review'; end if;
 select * into a from public.studio_assets where id=p_asset and user_id=p_user for update;
 if not found then raise exception 'asset_unavailable'; end if;
 if p_revision is distinct from a.review_revision then raise exception 'review_changed'; end if;
 if p_scope='brand' and a.brand_id is null and a.project_id is not null and not exists(select 1 from public.customer_projects p join public.brand_dna b on b.user_id=p.user_id where p.id=a.project_id and p.user_id=p_user and lower(trim(p.brand_name))=lower(trim(b.brand_name))) then raise exception 'brand_scope_unavailable'; end if;
 update public.studio_assets set review_status=p_status,reuse_scope=p_scope,creative_feedback=trim(p_feedback),review_revision=a.review_revision+1 where id=a.id and user_id=p_user;
 insert into public.studio_asset_review_history(asset_id,revision,user_id,review_status,reuse_scope,creative_feedback) values(a.id,a.review_revision+1,p_user,p_status,p_scope,trim(p_feedback));
 return a.review_revision+1;
end $$;
revoke all on function public.review_studio_asset(uuid,uuid,integer,text,text,text) from public,anon,authenticated;
grant execute on function public.review_studio_asset(uuid,uuid,integer,text,text,text) to service_role;
commit;
