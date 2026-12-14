begin;
create table if not exists public.acquisition_batches (
 workspace_id uuid not null references public.workspaces(id), request_id uuid not null,
 actor_id uuid not null references auth.users(id), evidence jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(workspace_id,request_id)
);
alter table public.acquisition_batches enable row level security;
revoke all on public.acquisition_batches from public,anon,authenticated;
grant select,insert on public.acquisition_batches to service_role;
create or replace function public.import_acquisition_evidence(p_workspace uuid,p_actor uuid,p_request uuid,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r jsonb; p uuid; existing public.acquisition_batches%rowtype; domain_value text; email_value text; offer_value text; score_total int; added int:=0; qualified int:=0; skipped int:=0; result jsonb; fit_value int;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_request is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 50 or length(p_rows::text)>200000 then raise exception 'invalid_batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('acquisition:'||p_workspace::text,0));
 select * into existing from public.acquisition_batches where workspace_id=p_workspace and request_id=p_request;
 if found then
  if existing.actor_id<>p_actor or existing.evidence is distinct from p_rows then raise exception 'request_conflict'; end if;
  return existing.result;
 end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  domain_value:=lower(trim(r->>'domain')); email_value:=lower(trim(r->>'email')); offer_value:=r->>'offerCode';
  if coalesce(domain_value,'') !~ '^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$' or coalesce(email_value,'') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(email_value)>320 or coalesce(length(trim(r->>'company')),0) not between 1 and 200 or coalesce(length(trim(r->>'opportunity')),0) not between 10 and 1000 or coalesce(length(trim(r->>'rationale')),0) not between 10 and 2000 or coalesce(r->>'sourceUrl','') not like 'https://%' or coalesce(r->>'contactSourceUrl','') not like 'https://%' or coalesce((r->>'designScore')::int,0) not between 1 and 5 or coalesce((r->>'opportunityScore')::int,0) not between 1 and 5 or coalesce(r->>'segment','') not in ('ecommerce','local_premium','launch_startup','agency','saas') then raise exception 'invalid_prospect_evidence'; end if;
  if exists(select 1 from public.suppression_list where workspace_id=p_workspace and value in(domain_value,email_value,split_part(email_value,'@',2))) or exists(select 1 from public.prospects where workspace_id=p_workspace and domain=domain_value) then skipped:=skipped+1; continue; end if;
  select case when estimated_internal_cost_cents is null then 2 when estimated_internal_cost_cents>=price_usd_cents then 1 when segment=r->>'segment' then 5 else 4 end into fit_value from public.offers where code=offer_value and active and segment in ('any',r->>'segment');
  if not found then raise exception 'offer_not_eligible'; end if;
  score_total:=(r->>'designScore')::int+(r->>'opportunityScore')::int+fit_value;
  insert into public.prospects(workspace_id,company_name,domain,website,segment,source,source_url,visible_opportunity,proposed_offer,status,next_action)
   values(p_workspace,trim(r->>'company'),domain_value,'https://'||domain_value,r->>'segment','manual',r->>'sourceUrl',r->>'opportunity',offer_value,case when score_total>=11 and fit_value>=4 then 'qualified' else 'new' end,'Review recorded evidence') returning id into p;
  insert into public.contact_channels(workspace_id,prospect_id,kind,value,source_url) values(p_workspace,p,'email',email_value,r->>'contactSourceUrl');
  insert into public.qualification_scores(prospect_id,workspace_id,design_score,opportunity_score,fit_score,rationale,model) values(p,p_workspace,(r->>'designScore')::int,(r->>'opportunityScore')::int,fit_value,left(r->>'rationale'||' | Fit derived from active offer segment and recorded estimated cost.',2200),'reviewed_evidence_v1');
  added:=added+1;
  if score_total>=11 and fit_value>=4 then qualified:=qualified+1; end if;
 end loop;
 result:=jsonb_build_object('added',added,'qualified',qualified,'skipped',skipped);
 insert into public.acquisition_batches(workspace_id,request_id,actor_id,evidence,result) values(p_workspace,p_request,p_actor,p_rows,result);
 insert into public.events(workspace_id,actor,entity,type,payload) values(p_workspace,'user:'||p_actor::text,'workspace','acquisition.evidence_imported',result);
 return result;
end $$;
create or replace function public.queue_acquisition_demos(p_workspace uuid,p_actor uuid,p_limit int,p_prospect uuid default null)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r record; n int:=0; available int; j uuid; d uuid; last_job uuid;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('acquisition:'||p_workspace::text,0));
 select * into strict w from public.workspaces where id=p_workspace;
 select greatest(0,w.daily_demo_quota-count(*))::int into available from public.demos where workspace_id=p_workspace and (created_at at time zone w.timezone)::date=(now() at time zone w.timezone)::date;
 for r in select p.id,p.company_name,p.visible_opportunity,p.proposed_offer from public.prospects p join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11 and q.fit_score>=4
 join public.offers o on o.code=p.proposed_offer and o.active and o.estimated_internal_cost_cents<o.price_usd_cents and o.segment in ('any',p.segment)
 where p.workspace_id=p_workspace and p.status='qualified' and (p_prospect is null or p.id=p_prospect) and not exists(select 1 from public.demos where prospect_id=p.id and workspace_id=p_workspace and status in ('queued','generating','ready','approved'))
 and exists(select 1 from public.contact_channels c where c.prospect_id=p.id and c.workspace_id=p_workspace and c.kind='email' and not exists(select 1 from public.suppression_list s where s.workspace_id=p_workspace and s.value in(c.value,split_part(c.value,'@',2),p.domain)))
 order by q.total desc,p.created_at,p.id limit least(available,p_limit) for update of p skip locked loop
  insert into public.demos(workspace_id,prospect_id,kind,generation_input) values(p_workspace,r.id,'spec_ad',jsonb_build_object('source','internal_acquisition','opportunity',r.visible_opportunity,'offer',r.proposed_offer)) returning id into d;
  insert into public.jobs(workspace_id,kind,idempotency_key,input) values(p_workspace,'demo.generate','acquisition-demo:'||d::text,jsonb_build_object('source','internal_acquisition','demo_id',d,'prospect_id',r.id)) returning id into j;
  insert into public.agent_tasks(workspace_id,agent,title,result_summary,source_job_id) values(p_workspace,'demo_director',left('Prepare spec concept: '||r.company_name,200),'Use recorded opportunity and agreed offer. Attach an actual reviewed creative file before outreach. Prospect '||r.id::text,j);
  update public.prospects set status='demo_queued' where id=r.id;
  n:=n+1;last_job:=j;
 end loop;
 return jsonb_build_object('queued',n,'jobId',last_job);
end $$;
create or replace function public.complete_acquisition_demo(p_workspace uuid,p_actor uuid,p_demo uuid,p_path text,p_score numeric)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare d public.demos%rowtype; p public.prospects%rowtype; j public.jobs%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_score is null or p_score<0.8 or p_score>1 or p_path is null or left(p_path,length(p_workspace::text||'/'||p_demo::text||'/'))<>p_workspace::text||'/'||p_demo::text||'/' then raise exception 'reviewed_demo_required'; end if;
 select * into d from public.demos where id=p_demo and workspace_id=p_workspace for update;
 if not found or d.status<>'queued' or d.generation_input->>'source' is distinct from 'internal_acquisition' then raise exception 'demo_unavailable'; end if;
 select * into p from public.prospects where id=d.prospect_id and workspace_id=p_workspace for update;
 if not found or p.status<>'demo_queued' then raise exception 'prospect_unavailable'; end if;
 select * into j from public.jobs where workspace_id=p_workspace and idempotency_key='acquisition-demo:'||d.id::text and status='queued' for update;
 if not found then raise exception 'job_unavailable'; end if;
 update public.demos set status='ready',storage_path=p_path,quality_score=p_score where id=d.id;
 update public.prospects set status='demo_ready' where id=p.id;
 update public.jobs set status='succeeded',finished_at=now(),output=jsonb_build_object('demo_id',d.id,'source','owner_reviewed_file','storage_path',p_path,'quality_score',p_score) where id=j.id;
 update public.agent_tasks set status='completed',result_summary='Owner-reviewed creative file saved privately.' where source_job_id=j.id and workspace_id=p_workspace;
 return true;
end $$;
revoke all on function public.import_acquisition_evidence(uuid,uuid,uuid,jsonb),public.queue_acquisition_demos(uuid,uuid,int,uuid),public.complete_acquisition_demo(uuid,uuid,uuid,text,numeric) from public,anon,authenticated;
grant execute on function public.import_acquisition_evidence(uuid,uuid,uuid,jsonb),public.queue_acquisition_demos(uuid,uuid,int,uuid),public.complete_acquisition_demo(uuid,uuid,uuid,text,numeric) to service_role;
create or replace function public.run_due_workspace_reviews()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; task record; succeeded integer:=0; failed integer:=0; skipped integer:=0; draft_result jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('trinity-review-scheduler',0)) then return jsonb_build_object('succeeded',0,'failed',0,'skipped',0,'busy',true); end if;
 for r in
  select s.*, (now() at time zone w.timezone)::date as day_local
  from public.workspace_review_schedules s join public.workspaces w on w.id=s.workspace_id join pg_timezone_names z on z.name=w.timezone
  where s.enabled and extract(hour from now() at time zone w.timezone)>=s.local_hour
   and s.last_run_day is distinct from (now() at time zone w.timezone)::date
   and (s.last_attempt_day is distinct from (now() at time zone w.timezone)::date or s.attempt_count<3)
   and (s.last_attempt_at is null or s.last_attempt_at<=now()-interval '15 minutes')
  order by s.last_attempt_at nulls first,s.workspace_id limit 10 for update of s skip locked
 loop
  update public.workspace_review_schedules set last_attempt_at=now(),last_attempt_day=r.day_local,attempt_count=case when r.last_attempt_day=r.day_local then r.attempt_count+1 else 1 end where workspace_id=r.workspace_id;
  if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
   update public.workspace_review_schedules set enabled=false,last_status='owner_required',last_error_code=null where workspace_id=r.workspace_id;
   skipped:=skipped+1;
   continue;
  end if;
  begin
   perform public.run_daily_operations_review(r.workspace_id,r.configured_by);
   for task in select id from public.agent_tasks where workspace_id=r.workspace_id and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8
   loop
    perform public.run_specialist_review(r.workspace_id,r.configured_by,task.id);
   end loop;
   if r.commercial_drafts_enabled then
    perform public.queue_acquisition_demos(r.workspace_id,r.configured_by,r.commercial_draft_limit,null);
    draft_result:=public.prepare_commercial_drafts(r.workspace_id,r.configured_by,r.commercial_draft_limit);
    update public.workspace_review_schedules set last_drafts_created=(draft_result->>'created')::int,last_drafts_at=now() where workspace_id=r.workspace_id;
   end if;
   update public.workspace_review_schedules set last_run_day=r.day_local,last_run_at=now(),last_status='succeeded',last_error_code=null where workspace_id=r.workspace_id;
   succeeded:=succeeded+1;
  exception when others then
   update public.workspace_review_schedules set last_status='failed',last_error_code=sqlstate where workspace_id=r.workspace_id;
   failed:=failed+1;
  end;
 end loop;
 insert into public.review_scheduler_health(singleton,last_tick_at,processed) values(true,now(),succeeded+failed+skipped)
 on conflict(singleton) do update set last_tick_at=excluded.last_tick_at,processed=excluded.processed;
 return jsonb_build_object('succeeded',succeeded,'failed',failed,'skipped',skipped,'busy',false);
end $$;


commit;
