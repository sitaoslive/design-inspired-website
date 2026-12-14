begin;
alter table public.studio_jobs add column if not exists cinema_render_snapshot jsonb;
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text; v_snapshot jsonb;
begin
 if not exists(select 1 from public.customer_access_grants where user_id=p_user and plan_slug in ('director','studio') and expires_at>now()) then raise exception 'cinema_access_required'; end if;
 select * into b from public.video_production_bibles where id=p_bible and user_id=p_user for update;
 if not found or b.revision<>p_revision then raise exception 'plan_changed'; end if;
 if b.aspect_ratio not in ('16:9','9:16','1:1') then raise exception 'invalid_aspect_ratio'; end if;
 select value into s from jsonb_array_elements(b.scenes) where (value->>'sceneNumber')::int=p_scene;
 if not found or s->>'status' is distinct from 'approved' or coalesce(length(s->>'prompt'),0) not between 1 and 8000 then raise exception 'scene_not_approved'; end if;
 v_snapshot:=jsonb_build_object('prompt',s->>'prompt','durationSec',s->'durationSec','aspectRatio',b.aspect_ratio);
 if exists(select 1 from public.studio_jobs where cinema_bible_id=b.id and cinema_scene_number=p_scene and (cinema_plan_revision=p_revision or cinema_render_snapshot=v_snapshot or (cinema_render_snapshot is null and prompt=s->>'prompt'))) then raise exception 'scene_already_submitted'; end if;
 shot_prompt:=s->>'prompt';
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status,cinema_bible_id,cinema_scene_number,cinema_plan_revision,cinema_render_snapshot)
 values(p_user,b.brand_id,'Cinema Studio',shot_prompt,'ltx-video','ltx_studio',5,'running',b.id,p_scene,p_revision,v_snapshot) returning id into j;
 if not public.reserve_studio_credits(p_user,j,5) then raise exception 'insufficient_credits'; end if;
 return jsonb_build_object('jobId',j,'prompt',shot_prompt,'aspectRatio',b.aspect_ratio,'durationSec',s->'durationSec');
end $$;

revoke all on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_cinema_scene_render(uuid,uuid,integer,integer) to service_role;
commit;
