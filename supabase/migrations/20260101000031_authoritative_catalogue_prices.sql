begin;
alter table public.offers add column if not exists catalogue_revision integer not null default 1;
alter table public.plans add column if not exists catalogue_revision integer not null default 1;
create or replace function public.bump_catalogue_revision() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 new.catalogue_revision:=old.catalogue_revision+1;
 return new;
end $$;
drop trigger if exists bump_offer_revision on public.offers;
create trigger bump_offer_revision before update on public.offers for each row execute function public.bump_catalogue_revision();
drop trigger if exists bump_plan_revision on public.plans;
create trigger bump_plan_revision before update on public.plans for each row execute function public.bump_catalogue_revision();
create table if not exists public.studio_credit_prices (
 operation text primary key,
 credits integer not null check(credits between 1 and 1000),
 revision integer not null default 1,
 updated_at timestamptz not null default now()
);
alter table public.studio_credit_prices enable row level security;
revoke all on public.studio_credit_prices from public,anon,authenticated;
grant select,insert,update on public.studio_credit_prices to service_role;
insert into public.studio_credit_prices(operation,credits) values
 ('AI Creative Director',1),('Creative Director',1),('Campaign Studio',2),('Social Studio',1),('Website Studio',2),('Image Studio',3),('Cinema Studio',5),('Sound Lab',3),('3D Studio',4),('Cinema Scene Render',5),('Visual Reference Analysis',1) on conflict do nothing;
create or replace function public.guard_studio_credit_price() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_cost integer;
begin
 select credits into v_cost from public.studio_credit_prices where operation=case when new.cinema_bible_id is not null then 'Cinema Scene Render' else new.studio end for share;
 if not found or new.estimated_credits is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 return new;
end $$;
drop trigger if exists guard_studio_credit_price on public.studio_jobs;
create trigger guard_studio_credit_price before insert on public.studio_jobs for each row execute function public.guard_studio_credit_price();
drop function public.prepare_cinema_scene_render(uuid,uuid,integer,integer);
drop function public.prepare_visual_reference_analysis(uuid,uuid);
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer,p_expected integer default 5)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text; v_snapshot jsonb; v_cost integer;
begin
 if not exists(select 1 from public.customer_access_grants where user_id=p_user and plan_slug in ('director','studio') and expires_at>now()) then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 v_snapshot:=jsonb_build_object('prompt',s->>'prompt','durationSec',s->'durationSec','aspectRatio',b.aspect_ratio);
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and (cinema_plan_revision=p_revision or cinema_render_snapshot=v_snapshot or (cinema_render_snapshot is null and prompt=s->>'prompt'))) then raise exception 'scene_already_submitted'; end if;
 select credits into strict v_cost from public.studio_credit_prices where operation='Cinema Scene Render' for share;
 if p_expected is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',v_cost,'running',b.id,p_scene,p_revision,v_snapshot) returning id into j;
 if not public.reserve_studio_credits(p_user,j,v_cost) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;


create or replace function public.prepare_visual_reference_analysis(p_user uuid,p_reference uuid,p_expected integer default 1)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.brand_reference_profiles%rowtype; j uuid; v_cost integer;
begin
 select * into r from public.brand_reference_profiles where id=p_reference and user_id=p_user for update;
 if not found or r.analysis_job_id is not null or r.analysis_status<>'not_started' then raise exception 'reference_unavailable_or_already_analyzed'; end if;
 if split_part(r.storage_path,'/',1)<>p_user::text or r.storage_path ~ '(^|/)(\.|\.\.)(/|$)' or not (case when r.brand_id is null then cardinality(string_to_array(r.storage_path,'/'))=2 or (cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)='primary') else cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)=r.brand_id::text end) then raise exception 'invalid_reference_path'; end if;
 select credits into strict v_cost from public.studio_credit_prices where operation='Visual Reference Analysis' for share;
 if p_expected is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status)
 values(p_user,r.brand_id,'Visual Reference Analysis','Inspect saved reference image','openai/gpt-6.1-sol','lovable_gateway',v_cost,'running') returning id into j;
 if not public.reserve_studio_credits(p_user,j,v_cost) then raise exception 'insufficient_credits'; end if;
 update public.brand_reference_profiles set analysis_job_id=j,analysis_status='running' where id=r.id;
 return j;
end $$;


revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer),public.prepare_visual_reference_analysis(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer),public.prepare_visual_reference_analysis(uuid,uuid,integer) to service_role;
create or replace function public.update_studio_credit_price(p_workspace uuid,p_actor uuid,p_operation text,p_credits integer,p_revision integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_credits is null or p_credits not between 1 and 1000 then raise exception 'invalid_credit_price'; end if;
 update public.studio_credit_prices set credits=p_credits,revision=revision+1,updated_at=now() where operation=p_operation and revision=p_revision;
 if not found then return false; end if;
 -- The server additionally checks the designated platform-owner identity.
 insert into public.events(workspace_id,actor,entity,type,payload) values(p_workspace,'user:'||p_actor::text,'catalogue','studio.credit_price_changed',jsonb_build_object('operation',p_operation,'credits',p_credits));
 return true;
end $$;
revoke all on function public.update_studio_credit_price(uuid,uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.update_studio_credit_price(uuid,uuid,text,integer,integer) to service_role;
commit;
