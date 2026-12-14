begin;
create or replace function public.prepare_visual_reference_analysis(p_user uuid,p_reference uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.brand_reference_profiles%rowtype; j uuid;
begin
 select * into r from public.brand_reference_profiles where id=p_reference and user_id=p_user for update;
 if not found or r.analysis_job_id is not null or r.analysis_status<>'not_started' then raise exception 'reference_unavailable_or_already_analyzed'; end if;
 if split_part(r.storage_path,'/',1)<>p_user::text or r.storage_path ~ '(^|/)(\.|\.\.)(/|$)' or not (case when r.brand_id is null then cardinality(string_to_array(r.storage_path,'/'))=2 or (cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)='primary') else cardinality(string_to_array(r.storage_path,'/'))=3 and split_part(r.storage_path,'/',2)=r.brand_id::text end) then raise exception 'invalid_reference_path'; end if;
 insert into public.studio_jobs(user_id,brand_id,studio,prompt,model,provider,estimated_credits,status)
 values(p_user,r.brand_id,'Visual Reference Analysis','Inspect saved reference image','openai/gpt-6.1-sol','lovable_gateway',1,'running') returning id into j;
 if not public.reserve_studio_credits(p_user,j,1) then raise exception 'insufficient_credits'; end if;
 update public.brand_reference_profiles set analysis_job_id=j,analysis_status='running' where id=r.id;
 return j;
end $$;

revoke all on function public.prepare_visual_reference_analysis(uuid,uuid) from public,anon,authenticated;
grant execute on function public.prepare_visual_reference_analysis(uuid,uuid) to service_role;
commit;
