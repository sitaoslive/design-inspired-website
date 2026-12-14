begin;
alter table public.studio_jobs add column if not exists cinema_bible_id uuid references public.video_production_bibles(id) on delete restrict;
alter table public.studio_jobs add column if not exists cinema_scene_number int;
alter table public.studio_jobs add column if not exists cinema_plan_revision int;
create unique index if not exists studio_cinema_scene_version_once on public.studio_jobs(cinema_bible_id,cinema_scene_number,cinema_plan_revision) where cinema_bible_id is not null;
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text;
begin
 if not exists(select 1 from public.customer_access_grants where user_id=p_user and plan_slug in ('director','studio') and expires_at>now()) then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and cinema_plan_revision=p_revision) then raise exception 'scene_already_submitted'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',5,'running',b.id,p_scene,p_revision) returning id into j;
 if not public.reserve_studio_credits(p_user,j,5) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;
revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) to service_role;
commit;
