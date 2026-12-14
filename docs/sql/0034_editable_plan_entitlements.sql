begin;
alter table public.plans add column if not exists allowed_studios text[];
alter table public.plans add column if not exists delivery_model text;
alter table public.plans add column if not exists allow_manual_quality_selection boolean;
update public.plans set
 allowed_studios=case when slug='spark' then array['Image Studio','Social Studio','Campaign Studio','AI Creative Director','Creative Director'] else array['Cinema Studio','Image Studio','Website Studio','Campaign Studio','Social Studio','Sound Lab','3D Studio','AI Creative Director','Creative Director'] end,
 delivery_model=case when slug='studio' then 'hybrid' else 'self_service' end,
 allow_manual_quality_selection=slug<>'spark'
 where allowed_studios is null or delivery_model is null or allow_manual_quality_selection is null;
alter table public.plans alter column allowed_studios set not null;
alter table public.plans alter column delivery_model set not null;
alter table public.plans alter column allow_manual_quality_selection set not null;
alter table public.plans drop constraint if exists plan_delivery_policy_check;
alter table public.plans add constraint plan_delivery_policy_check check(delivery_model in ('self_service','managed','hybrid') and allowed_studios <@ array['Cinema Studio','Image Studio','Website Studio','Campaign Studio','Social Studio','Sound Lab','3D Studio','AI Creative Director','Creative Director']::text[] and array_position(allowed_studios,null) is null);
create or replace function public.customer_studio_allowed(p_user uuid,p_studio text)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce((select p.delivery_model<>'managed' and p_studio=any(p.allowed_studios) from public.plans p where p.slug=coalesce((select plan_slug from public.customer_access_grants where user_id=p_user and expires_at>now()),'spark')),false)
$$;
revoke all on function public.customer_studio_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.customer_studio_allowed(uuid,text) to service_role;
create or replace function public.prepare_cinema_scene_render(p_user uuid,p_bible uuid,p_scene integer,p_revision integer,p_expected integer default 5)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.video_production_bibles%rowtype; s jsonb; j uuid; shot_prompt text; v_snapshot jsonb; v_cost integer;
begin
 if not public.customer_studio_allowed(p_user,'Cinema Studio') then raise exception 'cinema_access_required'; end if;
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



-- Final authorization check at the credit-charging boundary. Existing running jobs
-- can be recovered even when an administrator changes the plan afterward.
create or replace function public.guard_studio_credit_price() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_cost integer;
begin
 select credits into v_cost from public.studio_credit_prices where operation=case when new.cinema_bible_id is not null then 'Cinema Scene Render' else new.studio end for share;
 if not found or new.estimated_credits is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 if new.studio<>'Visual Reference Analysis' and not public.customer_studio_allowed(new.user_id,new.studio) then raise exception 'studio_access_required'; end if;
 return new;
end $$;
commit;
