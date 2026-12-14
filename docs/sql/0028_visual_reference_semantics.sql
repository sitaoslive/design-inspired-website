begin;
alter table public.brand_reference_profiles add column if not exists semantic_analysis jsonb;
alter table public.brand_reference_profiles add column if not exists analysis_model text;
alter table public.brand_reference_profiles add column if not exists analyzed_at timestamptz;
alter table public.brand_reference_profiles add column if not exists analysis_job_id uuid references public.studio_jobs(id);
alter table public.brand_reference_profiles add column if not exists analysis_status text not null default 'not_started' check(analysis_status in ('not_started','running','completed','needs_review'));
alter table public.brand_reference_profiles add column if not exists use_in_context boolean not null default false;
create or replace function public.prepare_visual_reference_analysis(p_user uuid,p_reference uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.brand_reference_profiles%rowtype; j uuid;
begin
 select * into r from public.brand_reference_profiles where id=p_reference and user_id=p_user for update;
 if not found or r.analysis_job_id is not null or r.analysis_status<>'not_started' then raise exception 'reference_unavailable_or_already_analyzed'; end if;
 if left(r.storage_path,length(p_user::text||'/'||coalesce(r.brand_id::text,'primary')||'/'))<>p_user::text||'/'||coalesce(r.brand_id::text,'primary')||'/' then raise exception 'invalid_reference_path'; end if;
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status)
 values(p_user,r.brand_id,'Visual Reference Analysis','Inspect saved reference image','openai/gpt-6.1-sol','lovable_gateway',1,'running') returning id into j;
 if not public.reserve_studio_credits(p_user,j,1) then raise exception 'insufficient_credits'; end if;
 update public.brand_reference_profiles set analysis_job_id=j,analysis_status='running' where id=r.id;
 return j;
end $$;
create or replace function public.finish_visual_reference_analysis(p_user uuid,p_reference uuid,p_job uuid,p_result jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if jsonb_typeof(p_result) is distinct from 'object' or length(p_result::text)>12000 or not (p_result ?& array['subjects','materials','lighting','composition','creativeDirection','limitations']) then raise exception 'invalid_analysis'; end if;
 update public.brand_reference_profiles set semantic_analysis=p_result,analysis_model='openai/gpt-6.1-sol',analyzed_at=now(),analysis_status='completed'
 where id=p_reference and user_id=p_user and analysis_job_id=p_job and analysis_status='running';
 if not found then return false; end if;
 update public.studio_jobs set status='succeeded',output_text=p_result::text,updated_at=now() where id=p_job and user_id=p_user and status='running';
 if not found then raise exception 'analysis_job_unavailable'; end if;
 return true;
end $$;
revoke all on function public.prepare_visual_reference_analysis(uuid,uuid),public.finish_visual_reference_analysis(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.prepare_visual_reference_analysis(uuid,uuid),public.finish_visual_reference_analysis(uuid,uuid,uuid,jsonb) to service_role;
commit;
