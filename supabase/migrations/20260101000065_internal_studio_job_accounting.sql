-- Internal workflow records are not billable studio-credit purchases. Child renders still use the authoritative price trigger and credit RPC.
begin;
create or replace function public.guard_studio_credit_price() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_cost integer;
begin
 if new.cinema_bible_id is null and (
   (new.studio='Social Production Batch' and new.provider='internal' and new.model='production-batch')
   or (new.studio='Instagram Publisher' and new.provider='meta_instagram' and new.model='instagram_graph')
   or (new.studio='Social Visual QA' and new.provider='neokens')
   or (new.studio='Social Picture Master' and new.provider='fal_ai' and new.model in ('fal-ai/ffmpeg-api/compose','fal-ai/ffmpeg-api/metadata','fal-ai/ffmpeg-api/extract-frame','fal-ai/ffmpeg-api/loudnorm','fal-ai/elevenlabs/tts/turbo-v2.5','fal-ai/stable-audio-25/text-to-audio'))
 ) then
   if current_user not in ('service_role','postgres') or new.estimated_credits<>0 then raise exception 'internal_job_authority_required'; end if;
   return new;
 end if;
 select credits into v_cost from public.studio_credit_prices where operation=case when new.cinema_bible_id is not null then 'Cinema Scene Render' else new.studio end for share;
 if not found or new.estimated_credits is distinct from v_cost then raise exception 'credit_price_changed'; end if;
 return new;
end $$;
commit;
