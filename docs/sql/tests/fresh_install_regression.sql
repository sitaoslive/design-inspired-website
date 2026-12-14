\set ON_ERROR_STOP on
-- Fresh database only. Minimal auth/storage compatibility fixtures, not live Supabase.
create schema auth;
create table auth.users(id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:greatest(0,array_length(string_to_array(name,'/'),1)-1)]$$;
\ir ../ALL_MIGRATIONS_COMBINED.sql
do $$begin
 if to_regclass('public.project_intakes') is null or to_regclass('public.customer_brands') is null or to_regclass('public.daily_operations_reviews') is null then raise exception 'missing internal tables'; end if;
 if not exists(select 1 from pg_attribute where attrelid='public.deliverables'::regclass and attname='mime_type' and not attisdropped) then raise exception 'missing delivery fields'; end if;
 if has_function_privilege('authenticated','public.publish_project_deliverables(uuid,uuid,uuid)','execute') then raise exception 'unsafe publication privilege'; end if;
 if (select count(*) from public.plans)<>3 then raise exception 'default plans missing'; end if;
end $$;
select 'Full SQL installation regression checks passed' as result;

-- Exercise the actual complete schema, not the smaller credit fixtures.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000021'),('00000000-0000-4000-8000-000000000022');
insert into public.workspaces(id,name) values('00000000-0000-4000-8000-000000000023','Test workspace'),('00000000-0000-4000-8000-000000000024','Other workspace');
insert into public.workspace_members(workspace_id,user_id,role) values('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000021','owner');
insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values('00000000-0000-4000-8000-000000000023','Visible','visible.example','ecommerce','manual','https://visible.example','replied'),('00000000-0000-4000-8000-000000000024','Hidden','hidden.example','ecommerce','manual','https://hidden.example','replied');
insert into public.agent_tasks(id,workspace_id,agent,title,review_kind) values('00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000023','closer','Review replies','reply');
grant usage on schema public to service_role;
grant select on public.workspaces,public.workspace_members,public.prospects to service_role;
grant select,update on public.agent_tasks to service_role;
grant insert on public.events to service_role;
grant usage on all sequences in schema public to service_role;
set role service_role;
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; t uuid:='00000000-0000-4000-8000-000000000025'; e jsonb;
begin
 e:=public.run_specialist_review(w,a,t);
 if (e->>'value')::int<>1 or e->'records'->0->>'label'<>'Visible' then raise exception 'tenant isolation or review count failed'; end if;
 if (select status from public.agent_tasks where id=t)<>'queued' then raise exception 'analysis incorrectly completed action'; end if;
 if (select evidence from public.agent_tasks where id=t) is distinct from e then raise exception 'evidence not persisted'; end if;
 begin
  perform public.run_specialist_review(w,'00000000-0000-4000-8000-000000000022',t);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
end $$;
reset role;
do $$begin
 if has_function_privilege('authenticated','public.run_specialist_review(uuid,uuid,uuid)','execute') then raise exception 'unsafe specialist execution privilege'; end if;
end $$;
select 'Specialist evidence regression checks passed' as result;

insert into public.agent_tasks(id,workspace_id,agent,title,review_kind) values('00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000023','trinity_ceo','Review revenue','gap');
grant select on public.payments to service_role;
set role service_role;
do $$
declare e jsonb;
begin
 e:=public.run_specialist_review('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000026');
 if e->>'unit'<>'cents' or (e->>'value')::int<>4000000 or (e->>'collectedCents')::int<>0 then raise exception 'revenue evidence incorrect'; end if;
end $$;
reset role;
select 'Specialist revenue evidence regression checks passed' as result;

-- Scheduler operates on the full schema and must be opt-in and idempotent.
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; result jsonb;
begin
 result:=public.run_due_workspace_reviews();
 if (result->>'succeeded')::int<>0 then raise exception 'disabled scheduler performed work'; end if;
 if not public.save_workspace_review_schedule(w,a,true,0) then raise exception 'schedule not saved'; end if;
 result:=public.run_due_workspace_reviews();
 if (result->>'succeeded')::int<>1 or (result->>'failed')::int<>0 then raise exception 'scheduled review failed: %',result; end if;
 if not exists(select 1 from public.workspace_review_schedules where workspace_id=w and last_status='succeeded' and attempt_count=1) then raise exception 'scheduler status not recorded'; end if;
 result:=public.run_due_workspace_reviews();
 if (result->>'succeeded')::int<>0 then raise exception 'duplicate daily scheduled run'; end if;
 if not exists(select 1 from public.review_scheduler_health where singleton and last_tick_at is not null) then raise exception 'missing scheduler heartbeat'; end if;
 if has_function_privilege('authenticated','public.run_due_workspace_reviews()','execute') then raise exception 'unsafe scheduler privilege'; end if;
 perform public.save_workspace_review_schedule(w,a,false,0);
 if exists(select 1 from public.workspace_review_schedules where workspace_id=w and enabled) then raise exception 'schedule disable failed'; end if;
end $$;
select 'Scheduled daily review regression checks passed' as result;

-- Full-schema atomic workflow outcome tests.
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; g uuid; r jsonb;
begin
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status,estimated_cost_cents) values(w,'Cancellation','EXECUTE','awaiting_approval',10) returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,capability_id,assigned_agent,status) values(w,g,'test','trinity_ceo','queued');
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents) values(w,g,10);
 if not public.cancel_unstarted_nexus_graph(w,a,g) then raise exception 'cancel failed'; end if;
 if public.cancel_unstarted_nexus_graph(w,a,g) then raise exception 'duplicate cancellation'; end if;
 if not exists(select 1 from public.budget_reservations where graph_id=g and status='released') then raise exception 'budget not released'; end if;
 if not exists(select 1 from public.nexus_task_nodes where graph_id=g and status='cancelled') then raise exception 'steps not cancelled'; end if;
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status,estimated_cost_cents) values(w,'Completion','EXECUTE','running',10) returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,capability_id,assigned_agent,status,actual_cost_cents) values(w,g,'test','trinity_ceo','completed',2);
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents) values(w,g,10);
 r:=public.finish_nexus_graph(w,g);
 if r->>'status'<>'completed' or not exists(select 1 from public.budget_reservations where graph_id=g and status='reconciled' and actual_cents=2) then raise exception 'completion not reconciled'; end if;
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status,estimated_cost_cents) values(w,'Pending','EXECUTE','running',10) returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,capability_id,assigned_agent,status) values(w,g,'test','trinity_ceo','running');
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents) values(w,g,10);
 begin
  perform public.finish_nexus_graph(w,g);
  raise exception 'expected unresolved execution';
 exception when others then if sqlerrm<>'execution_unresolved' then raise; end if; end;
 update public.nexus_task_nodes set status='waiting_provider' where graph_id=g;
 r:=public.finish_nexus_graph(w,g);
 if r->>'status'<>'waiting_provider' or not exists(select 1 from public.budget_reservations where graph_id=g and status='reserved') then raise exception 'waiting provider reservation lost'; end if;
 if has_function_privilege('authenticated','public.finish_nexus_graph(uuid,uuid)','execute') then raise exception 'unsafe finalization privilege'; end if;
end $$;
select 'Nexus transactional outcome regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; g uuid; r jsonb; before_count int;
 plan jsonb:='[{"stepOrder":1,"capabilityId":"ltx_video","assignedAgent":"video_director","tier":3,"requiresApproval":false,"estimatedCostCents":10,"description":"Test render"}]';
begin
 insert into public.neokens_gateway_config(workspace_id,daily_limit_cents,weekly_limit_cents,monthly_limit_cents) values(w,10000,10000,10000);
 r:=public.prepare_nexus_execution(w,a,'Prepared test',plan,'Fixture');
 g:=(r->>'graphId')::uuid;
 if r->>'status'<>'awaiting_approval' then raise exception 'mandatory approval bypassed'; end if;
 if not exists(select 1 from public.nexus_task_nodes where graph_id=g and status='awaiting_approval') or not exists(select 1 from public.budget_reservations where graph_id=g and reserved_cents=10 and status='reserved') then raise exception 'incomplete preparation'; end if;
 update public.neokens_gateway_config set daily_limit_cents=0 where workspace_id=w;
 select count(*) into before_count from public.nexus_task_graphs where workspace_id=w;
 begin
  perform public.prepare_nexus_execution(w,a,'Blocked test',plan,'Fixture');
  raise exception 'expected budget gate';
 exception when others then if sqlerrm not like 'budget_gate_blocked:%' then raise; end if; end;
 if (select count(*) from public.nexus_task_graphs where workspace_id=w)<>before_count then raise exception 'budget rejection left an incomplete graph'; end if;
 if has_function_privilege('authenticated','public.prepare_nexus_execution(uuid,uuid,text,jsonb,text)','execute') then raise exception 'unsafe preparation privilege'; end if;
end $$;
select 'Nexus atomic preparation regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; g uuid; n uuid; p uuid; c uuid; d uuid; r jsonb;
begin
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status) values(w,'Provider check','EXECUTE','waiting_provider') returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,capability_id,assigned_agent,status,provider_request_id) values(w,g,'ltx_video','video_director','waiting_provider','fixture-request') returning id into n;
 if public.record_nexus_provider_observation(w,a,g,n,'wrong-request','{"state":"result_available"}') then raise exception 'incorrect request accepted'; end if;
 if not public.record_nexus_provider_observation(w,a,g,n,'fixture-request','{"state":"result_available","resultUrl":"https://example.com/test.mp4"}') then raise exception 'observation not saved'; end if;
 if (select status from public.nexus_task_graphs where id=g)<>'waiting_provider' then raise exception 'provider observation prematurely finalized'; end if;
 insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values(w,'Draft fixture','draft.example','ecommerce','manual','https://draft.example','demo_ready') returning id into p;
 insert into public.qualification_scores(prospect_id,workspace_id,design_score,opportunity_score,fit_score,rationale,model) values(p,w,4,4,4,'Fixture','test');
 insert into public.contact_channels(workspace_id,prospect_id,kind,value,source_url) values(w,p,'email','hello@draft.example','https://draft.example') returning id into c;
 insert into public.demos(workspace_id,prospect_id,kind,status,storage_path,quality_score) values(w,p,'spec_ad','ready','fixture/path.mp4',0.9) returning id into d;
 r:=public.prepare_commercial_drafts(w,a,5);
 if (r->>'created')::int<>1 or not exists(select 1 from public.messages where prospect_id=p and status='draft' and approved_at is null) then raise exception 'eligible draft not saved'; end if;
 r:=public.prepare_commercial_drafts(w,a,5);
 if (r->>'created')::int<>0 then raise exception 'duplicate commercial draft'; end if;
 if has_function_privilege('authenticated','public.prepare_commercial_drafts(uuid,uuid,integer)','execute') then raise exception 'unauthorized draft privilege'; end if;
end $$;
select 'Provider observation and commercial draft regression checks passed' as result;

do $$
declare a uuid:='00000000-0000-4000-8000-000000000021'; u uuid:='00000000-0000-4000-8000-000000000022'; b uuid; j uuid; r jsonb;
begin
 insert into public.customer_access_grants(user_id,plan_slug,granted_by,reason,expires_at) values(u,'director',a,'Fixture',now()+interval '1 day');
 insert into public.credit_ledger(user_id,delta,reason) values(u,10,'Fixture');
 insert into public.video_production_bibles(user_id,title,scenes) values(u,'Fixture film','[{"sceneNumber":1,"title":"Shot","prompt":"Test prompt","durationSec":5,"status":"approved"},{"sceneNumber":2,"title":"Draft","prompt":"Not approved","durationSec":5,"status":"planned"}]') returning id into b;
 begin
  perform public.prepare_cinema_scene_render(u,b,2,1);
  raise exception 'expected scene_not_approved';
 exception when others then if sqlerrm<>'scene_not_approved' then raise; end if; end;
 r:=public.prepare_cinema_scene_render(u,b,1,1);
 j:=(r->>'jobId')::uuid;
 if public.customer_credit_balance(u)<>5 or not exists(select 1 from public.studio_jobs where id=j and cinema_bible_id=b and status='running') then raise exception 'scene credit reservation failed'; end if;
 begin
  perform public.prepare_cinema_scene_render(u,b,1,1);
  raise exception 'expected duplicate render rejection';
 exception when others then if sqlerrm<>'scene_already_submitted' then raise; end if; end;
 if public.customer_credit_balance(u)<>5 then raise exception 'duplicate scene debit'; end if;
 if has_function_privilege('authenticated','public.prepare_cinema_scene_render(uuid,uuid,integer,integer,integer)','execute') then raise exception 'unsafe render preparation privilege'; end if;
end $$;
select 'Cinema scene render preparation regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; p uuid; r jsonb;
begin
 insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values(w,'Scheduled draft','scheduled.example','ecommerce','manual','https://scheduled.example','demo_ready') returning id into p;
 insert into public.qualification_scores(prospect_id,workspace_id,design_score,opportunity_score,fit_score,rationale,model) values(p,w,4,4,4,'Fixture','test');
 insert into public.contact_channels(workspace_id,prospect_id,kind,value,source_url) values(w,p,'email','hello@scheduled.example','https://scheduled.example');
 insert into public.demos(workspace_id,prospect_id,kind,status,storage_path,quality_score) values(w,p,'spec_ad','ready','fixture/path.mp4',0.9);
 perform public.save_commercial_draft_schedule(w,a,true,1);
 if (select enabled from public.workspace_review_schedules where workspace_id=w) then raise exception 'draft preference enabled scheduler'; end if;
 perform public.save_workspace_review_schedule(w,a,true,0);
 update public.workspace_review_schedules set last_run_day=null,last_attempt_at=null,last_attempt_day=null,attempt_count=0 where workspace_id=w;
 r:=public.run_due_workspace_reviews();
 if (r->>'succeeded')::int<>1 then raise exception 'scheduled commercial preparation failed'; end if;
 if not exists(select 1 from public.messages where prospect_id=p and status='draft' and approved_at is null and sent_at is null) then raise exception 'scheduled draft missing or sent'; end if;
 if not exists(select 1 from public.workspace_review_schedules where workspace_id=w and last_drafts_created=1) then raise exception 'scheduled result missing'; end if;
 perform public.run_due_workspace_reviews();
 if (select count(*) from public.messages where prospect_id=p)<>1 then raise exception 'duplicate scheduled draft'; end if;
end $$;
select 'Scheduled commercial draft preparation regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; g uuid; n uuid; r jsonb;
begin
 update public.neokens_gateway_config set daily_limit_cents=10000 where workspace_id=w;
 insert into public.nexus_task_graphs(workspace_id,objective,mode,status,estimated_cost_cents) values(w,'Recover result','EXECUTE','waiting_provider',100) returning id into g;
 insert into public.nexus_task_nodes(workspace_id,graph_id,step_order,capability_id,assigned_agent,status,estimated_cost_cents,provider_request_id,provider_observation) values(w,g,1,'ltx_video','video_director','waiting_provider',80,'req','{"state":"result_available","resultUrl":"https://example.com/result.mp4"}') returning id into n;
 insert into public.nexus_task_nodes(workspace_id,graph_id,step_order,capability_id,assigned_agent,status,estimated_cost_cents) values(w,g,2,'deterministic_engine','trinity_ceo','queued',0);
 insert into public.budget_reservations(workspace_id,graph_id,reserved_cents) values(w,g,100);
 r:=public.resolve_nexus_provider_result(w,a,g,n,70,'Fixture invoice');
 if r->>'status'<>'waiting_provider' or not exists(select 1 from public.nexus_task_nodes where id=n and status='completed' and provider_cost_cents=70) then raise exception 'provider reconciliation missing'; end if;
 r:=public.claim_nexus_remaining(w,a,g);
 if jsonb_array_length(r->'steps')<>1 or (r->'steps'->0->>'stepOrder')::int<>2 then raise exception 'recovery replayed completed steps'; end if;
 update public.nexus_task_nodes set status='completed',actual_cost_cents=0 where graph_id=g and step_order=2;
 r:=public.finish_nexus_graph(w,g);
 if r->>'status'<>'completed' or not exists(select 1 from public.budget_reservations where graph_id=g and status='reconciled' and actual_cents=70) then raise exception 'recovered graph not reconciled'; end if;
 if has_function_privilege('authenticated','public.claim_nexus_remaining(uuid,uuid,uuid)','execute') then raise exception 'unsafe resume privilege'; end if;
end $$;
select 'Nexus provider reconciliation and continuation regression checks passed' as result;

do $$
declare u uuid:='00000000-0000-4000-8000-000000000022'; a uuid:='00000000-0000-4000-8000-000000000021'; r uuid; j uuid;
begin
 insert into public.brand_reference_profiles(user_id,storage_path,file_name,width,height,palette,brightness) values(u,u::text||'/primary/fixture.png','fixture.png',10,10,array['#112233'],45) returning id into r;
 begin
  perform public.prepare_visual_reference_analysis(a,r);
  raise exception 'expected reference isolation';
 exception when others then if sqlerrm<>'reference_unavailable_or_already_analyzed' then raise; end if; end;
 j:=public.prepare_visual_reference_analysis(u,r);
 if public.customer_credit_balance(u)<>4 then raise exception 'visual analysis credit debit failed'; end if;
 if not public.finish_visual_reference_analysis(u,r,j,'{"subjects":["bottle"],"materials":["glass"],"lighting":"soft","composition":"centered","creativeDirection":"product close-up","limitations":["fixture"]}') then raise exception 'analysis result not persisted'; end if;
 if not exists(select 1 from public.brand_reference_profiles where id=r and analysis_status='completed' and semantic_analysis->'subjects'='["bottle"]' and use_in_context=false) then raise exception 'analysis or consent missing'; end if;
 begin
  perform public.prepare_visual_reference_analysis(u,r);
  raise exception 'expected repeat prevention';
 exception when others then if sqlerrm<>'reference_unavailable_or_already_analyzed' then raise; end if; end;
 if public.customer_credit_balance(u)<>4 then raise exception 'repeated analysis debit'; end if;
end $$;
select 'Visual reference semantic analysis regression checks passed' as result;

do $$
declare u uuid:='00000000-0000-4000-8000-000000000022'; r uuid; j uuid;
begin
 insert into public.brand_reference_profiles(user_id,storage_path,file_name,width,height,palette,brightness) values(u,u::text||'/legacy.png','legacy.png',10,10,array['#112233'],45) returning id into r;
 j:=public.prepare_visual_reference_analysis(u,r);
 if not exists(select 1 from public.brand_reference_profiles where id=r and analysis_job_id=j) then raise exception 'legacy reference not accepted'; end if;
 insert into public.brand_reference_profiles(user_id,storage_path,file_name,width,height,palette,brightness) values(u,'00000000-0000-4000-8000-000000000021/foreign.png','foreign.png',10,10,array['#112233'],45) returning id into r;
 begin
  perform public.prepare_visual_reference_analysis(u,r);
  raise exception 'expected foreign path rejection';
 exception when others then if sqlerrm<>'invalid_reference_path' then raise; end if; end;
end $$;
select 'Legacy reference path regression checks passed' as result;

do $$
declare u uuid:='00000000-0000-4000-8000-000000000022'; b uuid; r jsonb;
begin
 insert into public.credit_ledger(user_id,delta,reason) values(u,10,'Stable scene test');
 insert into public.video_production_bibles(user_id,title,scenes) values(u,'Stable film','[{"sceneNumber":1,"title":"Shot","prompt":"Unchanged","durationSec":5,"status":"approved"}]') returning id into b;
 r:=public.prepare_cinema_scene_render(u,b,1,1);
 update public.video_production_bibles set revision=2 where id=b;
 begin
  perform public.prepare_cinema_scene_render(u,b,1,2);
  raise exception 'expected unchanged scene protection';
 exception when others then if sqlerrm<>'scene_already_submitted' then raise; end if; end;
 if (select count(*) from public.studio_jobs where cinema_bible_id=b)<>1 then raise exception 'duplicate unchanged shot'; end if;
 update public.video_production_bibles set revision=3,scenes=jsonb_set(scenes,'{0,prompt}','"New shot"') where id=b;
 r:=public.prepare_cinema_scene_render(u,b,1,3);
 if (select count(*) from public.studio_jobs where cinema_bible_id=b)<>2 then raise exception 'changed shot not allowed'; end if;
end $$;
select 'Stable Cinema scene regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; u uuid:='00000000-0000-4000-8000-000000000022'; b uuid; before_count bigint; r jsonb;
begin
 if not public.update_studio_credit_price(w,a,'Cinema Scene Render',7,1) then raise exception 'price update failed'; end if;
 if public.update_studio_credit_price(w,a,'Cinema Scene Render',8,1) then raise exception 'stale price edit accepted'; end if;
 insert into public.credit_ledger(user_id,delta,reason) values(u,10,'Catalogue test');
 insert into public.video_production_bibles(user_id,title,scenes) values(u,'Price fixture','[{"sceneNumber":1,"title":"Shot","prompt":"Fixture","durationSec":5,"status":"approved"}]') returning id into b;
 before_count:=public.customer_credit_balance(u);
 begin
  perform public.prepare_cinema_scene_render(u,b,1,1,5);
  raise exception 'expected credit_price_changed';
 exception when others then if sqlerrm<>'credit_price_changed' then raise; end if; end;
 if public.customer_credit_balance(u)<>before_count then raise exception 'stale price charged'; end if;
 r:=public.prepare_cinema_scene_render(u,b,1,1,7);
 if public.customer_credit_balance(u)<>before_count-7 then raise exception 'updated price not enforced'; end if;
end $$;
select 'Authoritative catalogue price regression checks passed' as result;

do $$
declare u uuid:='00000000-0000-4000-8000-000000000022'; a uuid:='00000000-0000-4000-8000-000000000021'; b uuid; v integer;
begin
 insert into public.customer_brands(user_id,brand_name) values(u,'Knowledge fixture') returning id into b;
 v:=public.save_brand_knowledge(u,b,0,'[{"layer":"business","text":"Confirmed goal","source":"Client brief","status":"confirmed"}]');
 if v<>1 then raise exception 'knowledge revision missing'; end if;
 begin
  perform public.save_brand_knowledge(u,b,0,'[]');
  raise exception 'expected stale revision';
 exception when others then if sqlerrm<>'knowledge_changed' then raise; end if; end;
 begin
  perform public.save_brand_knowledge(a,b,1,'[]');
  raise exception 'expected brand isolation';
 exception when others then if sqlerrm<>'brand_unavailable' then raise; end if; end;
 v:=public.save_brand_knowledge(u,b,1,'[{"layer":"business","text":"Updated goal","source":"Client interview","status":"confirmed"}]');
 if v<>2 or (select count(*) from public.brand_knowledge_versions where user_id=u and brand_id=b)<>2 then raise exception 'knowledge history missing'; end if;
 if has_table_privilege('authenticated','public.brand_knowledge_versions','select') then raise exception 'knowledge exposed'; end if;
end $$;
select 'Brand knowledge version regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; u uuid:='00000000-0000-4000-8000-000000000022'; req uuid:=gen_random_uuid(); result jsonb; duplicate jsonb; conv uuid;
begin
 result:=public.run_muse_internal_action(w,a,req,null,'snapshot',1);
 conv:=(result->>'conversationId')::uuid;
 if result->'snapshot'->>'targetCents'<>'4000000' then raise exception 'incorrect business snapshot'; end if;
 duplicate:=public.run_muse_internal_action(w,a,req,null,'snapshot',1);
 if duplicate is distinct from result or (select count(*) from public.muse_messages where conversation_id=conv)<>2 then raise exception 'duplicate internal action'; end if;
 begin
  perform public.run_muse_internal_action(w,a,req,null,'prepare_drafts',1);
  raise exception 'expected request conflict';
 exception when others then if sqlerrm<>'request_conflict' then raise; end if; end;
 begin
  perform public.get_muse_business_snapshot(w,u);
  raise exception 'expected owner restriction';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 result:=public.run_muse_internal_action(w,a,gen_random_uuid(),conv,'daily_review',1);
 if result->>'conversationId'<>conv::text then raise exception 'action not saved to conversation'; end if;
 if has_table_privilege('authenticated','public.muse_messages','insert') then raise exception 'untrusted conversation write'; end if;
end $$;
select 'MUSE internal business action regression checks passed' as result;

do $$
declare u uuid:='00000000-0000-4000-8000-000000000022'; b uuid;
begin
 if not public.customer_studio_allowed(u,'Cinema Studio') then raise exception 'director default policy missing'; end if;
 update public.plans set delivery_model='managed' where slug='director';
 if public.customer_studio_allowed(u,'Cinema Studio') then raise exception 'managed policy ignored'; end if;
 insert into public.video_production_bibles(user_id,title,scenes) values(u,'Policy fixture','[{"sceneNumber":1,"title":"Shot","prompt":"Fixture","durationSec":5,"status":"approved"}]') returning id into b;
 begin
  perform public.prepare_cinema_scene_render(u,b,1,1,7);
  raise exception 'expected access refusal';
 exception when others then if sqlerrm<>'cinema_access_required' then raise; end if; end;
 update public.plans set delivery_model='self_service',allowed_studios=array['Image Studio'] where slug='director';
 if public.customer_studio_allowed(u,'Cinema Studio') or not public.customer_studio_allowed(u,'Image Studio') then raise exception 'editable studio permissions ignored'; end if;
end $$;
select 'Editable plan entitlement regression checks passed' as result;

do $$
declare u uuid:='00000000-0000-4000-8000-000000000022'; a uuid:='00000000-0000-4000-8000-000000000021'; b uuid; asset uuid; v integer;
begin
 insert into public.customer_brands(user_id,brand_name) values(u,'Creative feedback fixture') returning id into b;
 insert into public.studio_assets(user_id,brand_id,studio,title,asset_type,content_text) values(u,b,'Image Studio','Draft','text','Generated content') returning id into asset;
 begin
  perform public.review_studio_asset(a,asset,0,'approved','brand','Foreign review');
  raise exception 'expected asset isolation';
 exception when others then if sqlerrm<>'asset_unavailable' then raise; end if; end;
 v:=public.review_studio_asset(u,asset,0,'approved','brand','Natural light');
 if v<>1 or not exists(select 1 from public.studio_assets where id=asset and reuse_scope='brand' and creative_feedback='Natural light') then raise exception 'creative preference not saved'; end if;
 begin
  perform public.review_studio_asset(u,asset,0,'rejected','none','Stale');
  raise exception 'expected stale review';
 exception when others then if sqlerrm<>'review_changed' then raise; end if; end;
 v:=public.review_studio_asset(u,asset,1,'rejected','none','Do not reuse');
 if v<>2 or (select count(*) from public.studio_asset_review_history where asset_id=asset)<>2 then raise exception 'creative feedback history missing'; end if;
 if has_table_privilege('authenticated','public.studio_asset_review_history','insert') then raise exception 'unsafe memory write'; end if;
end $$;
select 'Confirmed creative memory regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; prospect uuid; d uuid; code text; amount integer; obj jsonb; res jsonb; monthly text; md uuid; initial jsonb; inv jsonb;
begin
 insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values(w,'Paid fixture','paid.example','ecommerce','manual','https://paid.example','proposal_sent') returning id into prospect;
 select o.code,o.price_usd_cents into code,amount from public.offers o where active and billing='one_time' order by o.code limit 1;
 insert into public.deals(workspace_id,prospect_id,offer_code,amount_usd_cents,stage,stripe_checkout_session_id) values(w,prospect,code,amount,'checkout_sent','cs_fixture') returning id into d;
 obj:=jsonb_build_object('id','cs_fixture','mode','payment','payment_status','paid','currency','usd','amount_total',amount,'payment_intent','pi_fixture','customer','cus_fixture','customer_details',jsonb_build_object('email','paid@example.com'),'metadata',jsonb_build_object('workspace_id',w,'deal_id',d,'offer_code',code));
 begin
  perform public.apply_stripe_event('evt_wrong','checkout.session.completed',now(),jsonb_set(obj,'{amount_total}',to_jsonb(amount+1)));
  raise exception 'expected checkout mismatch';
 exception when others then if sqlerrm<>'checkout_amount_mismatch' then raise; end if; end;
 if exists(select 1 from public.webhook_receipts where event_id='evt_wrong') then raise exception 'failed event acknowledged'; end if;
 res:=public.apply_stripe_event('evt_paid','checkout.session.completed',now(),obj);
 if res->>'status'<>'fulfilled' then raise exception 'payment not fulfilled'; end if;
 perform public.apply_stripe_event('evt_async','checkout.session.async_payment_succeeded',now(),obj);
 if (select count(*) from public.payments where deal_id=d)<>1 or (select count(*) from public.projects where deal_id=d)<>1 then raise exception 'duplicate fulfilment'; end if;
 if not exists(select 1 from public.jobs where idempotency_key='onboarding:'||(res->>'projectId')) then raise exception 'missing durable onboarding job'; end if;
 perform public.apply_stripe_event('evt_refund','charge.refunded',now(),jsonb_build_object('id','ch_fixture','currency','usd','payment_intent','pi_fixture','amount_refunded',50));
 perform public.apply_stripe_event('evt_old_refund','charge.refunded',now(),jsonb_build_object('id','ch_fixture','currency','usd','payment_intent','pi_fixture','amount_refunded',25));
 if (select refunded_usd_cents from public.payments where deal_id=d)<>50 then raise exception 'refund regressed'; end if;
 select o.code,o.price_usd_cents into monthly,amount from public.offers o where active and billing='monthly' order by o.code limit 1;
 insert into public.deals(workspace_id,prospect_id,offer_code,amount_usd_cents,stage,stripe_checkout_session_id) values(w,prospect,monthly,amount,'checkout_sent','cs_monthly_fixture') returning id into md;
 initial:=jsonb_build_object('id','cs_monthly_fixture','mode','subscription','payment_status','paid','currency','usd','amount_total',amount,'subscription','sub_fixture','invoice','in_first','customer','cus_fixture','customer_details',jsonb_build_object('email','paid@example.com'),'metadata',jsonb_build_object('workspace_id',w,'deal_id',md,'offer_code',monthly));
 inv:=jsonb_build_object('id','in_first','subscription','sub_fixture','customer','cus_fixture','status','paid','currency','usd','amount_paid',amount,'billing_reason','subscription_create','lines',jsonb_build_object('data',jsonb_build_array(jsonb_build_object('period',jsonb_build_object('start',extract(epoch from now())::bigint,'end',extract(epoch from now()+interval '1 month')::bigint)))));
 begin
  perform public.apply_stripe_event('evt_invoice_first','invoice.paid',now(),inv);
  raise exception 'expected unbound subscription';
 exception when others then if sqlerrm<>'subscription_not_bound_retry' then raise; end if; end;
 perform public.apply_stripe_event('evt_sub_checkout','checkout.session.completed',now(),initial);
 if exists(select 1 from public.payments where deal_id=md) then raise exception 'subscription checkout double-counted'; end if;
 res:=public.apply_stripe_event('evt_invoice_first','invoice.paid',now(),inv);
 if res->>'status'<>'fulfilled' or (select count(*) from public.payments where deal_id=md)<>1 then raise exception 'initial subscription fulfilment failed'; end if;
 inv:=jsonb_set(jsonb_set(inv,'{id}','"in_renewal"'),'{billing_reason}','"subscription_cycle"');
 perform public.apply_stripe_event('evt_renewal','invoice.paid',now(),inv);
 perform public.apply_stripe_event('evt_renewal_repeat','invoice.paid',now(),inv);
 if (select count(*) from public.payments where stripe_invoice_id='in_renewal')<>1 or (select count(*) from public.jobs where idempotency_key='engine:in_renewal')<>1 then raise exception 'duplicate renewal'; end if;
 if has_function_privilege('authenticated','public.apply_stripe_event(text,text,timestamptz,jsonb)','execute') then raise exception 'unsafe payment privilege'; end if;
end $$;
select 'Transactional Stripe fulfilment regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; u uuid:='00000000-0000-4000-8000-000000000022'; result jsonb; count_before bigint;
begin
 select count(*) into count_before from public.jobs where workspace_id=w and kind in ('onboarding.start','engine.monthly') and status='queued';
 if count_before<3 then raise exception 'missing payment fixtures'; end if;
 result:=public.run_paid_delivery_jobs(w,a,20);
 if (result->>'prepared')::int<>count_before or (result->>'failed')::int<>0 then raise exception 'paid preparation failed: %',result; end if;
 if (select count(*) from public.agent_tasks where workspace_id=w and source_job_id is not null)<>count_before then raise exception 'paid task missing'; end if;
 result:=public.run_paid_delivery_jobs(w,a,20);
 if (result->>'prepared')::int<>0 then raise exception 'duplicate paid preparation'; end if;
 begin
  perform public.run_paid_delivery_jobs(w,u,10);
  raise exception 'expected owner restriction';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 if has_function_privilege('authenticated','public.run_paid_delivery_jobs(uuid,uuid,integer)','execute') then raise exception 'unsafe paid preparation privilege'; end if;
end $$;
select 'Paid delivery task worker regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; other_w uuid:='00000000-0000-4000-8000-000000000024'; prospect uuid; channel uuid; demo uuid; message_id uuid; ts timestamptz; seq uuid:=gen_random_uuid();
begin
 insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values(w,'Outreach fixture','outreach.example','ecommerce','manual','https://outreach.example','demo_ready') returning id into prospect;
 insert into public.contact_channels(workspace_id,prospect_id,kind,value,source_url) values(w,prospect,'email','fixture@outreach.example','https://outreach.example') returning id into channel;
 insert into public.demos(workspace_id,prospect_id,kind,status,storage_path) values(w,prospect,'spec_ad','ready',w::text||'/fixture.mp4') returning id into demo;
 insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,body) values(w,prospect,channel,demo,seq,0,'Fixture draft') returning id,updated_at into message_id,ts;
 begin
  perform public.claim_approved_message(w,a,message_id,ts,'Fixture {{unsubscribe_link}}');
  raise exception 'expected missing footer';
 exception when others then if sqlerrm<>'footer_not_verified' then raise; end if; end;
 perform public.claim_approved_message(w,a,message_id,ts,E'Fixture approved body\nUnsubscribe: https://fixture.invalid/optout');
 if not public.confirm_approved_message(w,message_id,'ghl_fixture') then raise exception 'provider receipt not recorded'; end if;
 perform public.confirm_approved_message(w,message_id,'ghl_fixture');
 if (select count(*) from public.messages where sequence_id=seq)<>3 then raise exception 'followups duplicated or missing'; end if;
 perform public.apply_ghl_contact_event(other_w,'ghl_other','opt_out','fixture@outreach.example');
 if (select status from public.prospects where id=prospect)<>'contacted' then raise exception 'cross-tenant contact suppression'; end if;
 perform public.apply_ghl_contact_event(w,'ghl_reply','inbound_reply','fixture@outreach.example');
 if exists(select 1 from public.messages where sequence_id=seq and status='draft') then raise exception 'reply did not cancel followups'; end if;
 if has_function_privilege('authenticated','public.claim_approved_message(uuid,uuid,uuid,timestamptz,text)','execute') then raise exception 'unsafe send privilege'; end if;
end $$;
select 'Transactional outreach regression checks passed' as result;

do $$
declare u uuid:=gen_random_uuid(); c public.customer_billing_contracts%rowtype; r jsonb; obj jsonb; period_start bigint:=extract(epoch from now())::bigint; period_end bigint:=extract(epoch from now()+interval '30 days')::bigint;
begin
 insert into auth.users(id) values(u);
 update public.plans set monthly_price_cents=9900,monthly_credits=40,stripe_monthly_price_id='price_fixture',checkout_enabled=true where slug='director';
 c:=public.prepare_customer_checkout(u,'director',(select catalogue_revision from public.plans where slug='director'));
 if public.effective_customer_plan(u)<>'spark' then raise exception 'unpaid customer granted access'; end if;
 update public.customer_billing_contracts set session_id='cs_customer_fixture' where id=c.id;
 obj:=jsonb_build_object('id','cs_customer_fixture','mode','subscription','payment_status','paid','currency','usd','amount_total',9900,'customer','cus_customer_fixture','subscription','sub_customer_fixture','invoice','in_customer_first','metadata',jsonb_build_object('trinity_customer_contract',c.id));
 perform public.apply_trinity_stripe_event('evt_customer_checkout','checkout.session.completed',now(),obj);
 obj:=jsonb_build_object('id','in_customer_first','subscription','sub_customer_fixture','customer','cus_customer_fixture','currency','usd','status','paid','amount_paid',9900,'billing_reason','subscription_create','payment_intent','pi_customer_first','lines',jsonb_build_object('data',jsonb_build_array(jsonb_build_object('quantity',1,'price',jsonb_build_object('id','price_fixture'),'period',jsonb_build_object('start',period_start,'end',period_end)))));
 r:=public.apply_trinity_stripe_event('evt_customer_invoice','invoice.paid',now(),obj);
 if r->>'status'<>'customer_credits_granted' or public.customer_credit_balance(u)<>40 or public.effective_customer_plan(u)<>'director' then raise exception 'customer activation failed'; end if;
 perform public.apply_trinity_stripe_event('evt_customer_invoice_repeat','invoice.paid',now(),obj);
 if public.customer_credit_balance(u)<>40 then raise exception 'duplicate invoice credits'; end if;
 obj:=jsonb_set(jsonb_set(jsonb_set(jsonb_set(obj,'{id}','"in_customer_second"'),'{billing_reason}','"subscription_cycle"'),'{payment_intent}','"pi_customer_second"'),'{lines,data,0,period}',jsonb_build_object('start',period_end,'end',period_end+2592000));
 perform public.apply_trinity_stripe_event('evt_customer_renew','invoice.paid',now(),obj);
 if public.customer_credit_balance(u)<>80 then raise exception 'renewal credits missing'; end if;
 perform public.apply_trinity_stripe_event('evt_customer_refund','charge.refunded',now(),jsonb_build_object('payment_intent','pi_customer_first','currency','usd','amount_refunded',9900));
 if public.effective_customer_plan(u)<>'spark' then raise exception 'refund review did not suspend paid access'; end if;
 if has_function_privilege('authenticated','public.apply_customer_billing_event(text,text,timestamptz,jsonb)','execute') then raise exception 'billing privilege leak'; end if;
end $$;
select 'Customer subscription renewal regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000024'; a uuid:='00000000-0000-4000-8000-000000000021'; v_offer_code text; req uuid:=gen_random_uuid(); rows jsonb; r jsonb; d uuid;
begin
 insert into public.workspace_members(workspace_id,user_id,role) values(w,a,'owner') on conflict do nothing;
 select o.code into v_offer_code from public.offers o where active and segment in ('any','ecommerce') order by o.code limit 1;
 update public.offers set estimated_internal_cost_cents=1 where offers.code=v_offer_code;
 rows:=jsonb_build_array(jsonb_build_object('company','Acquisition fixture','domain','acquisition.example','email','sales@acquisition.example','sourceUrl','https://acquisition.example','contactSourceUrl','https://acquisition.example/contact','segment','ecommerce','offerCode',v_offer_code,'opportunity','Documented campaign need','designScore',5,'opportunityScore',5,'rationale','Owner reviewed published campaign evidence'));
 r:=public.import_acquisition_evidence(w,a,req,rows);
 if (r->>'qualified')::int<>1 then raise exception 'qualification failed'; end if;
 perform public.import_acquisition_evidence(w,a,req,rows);
 r:=public.import_acquisition_evidence(w,a,gen_random_uuid(),rows);
 if (r->>'skipped')::int<>1 then raise exception 'domain dedupe failed'; end if;
 r:=public.queue_acquisition_demos(w,a,5,null);
 if (r->>'queued')::int<>1 then raise exception 'demo queue failed'; end if;
 select id into d from public.demos where workspace_id=w and generation_input->>'source'='internal_acquisition';
 if not public.complete_acquisition_demo(w,a,d,w::text||'/'||d::text||'/fixture.png',0.9) then raise exception 'demo finalization failed'; end if;
 r:=public.prepare_commercial_drafts(w,a,5);
 if (r->>'created')::int<>1 then raise exception 'review draft not prepared'; end if;
 if has_function_privilege('authenticated','public.import_acquisition_evidence(uuid,uuid,uuid,jsonb)','execute') then raise exception 'unsafe acquisition privilege'; end if;
end $$;
select 'Acquisition evidence pipeline regression checks passed' as result;

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; v_code text; v_price integer; pr uuid; c uuid; d uuid; p uuid; st1 uuid; st2 uuid; recipe jsonb;
begin
 select code,price_usd_cents into v_code,v_price from public.offers where billing='one_time' and active order by code limit 1;
 recipe:='[{"title":"Strategy","role":"strategy","minutes":20,"instructions":"Review brief","deliverable":null},{"title":"Quality","role":"quality","minutes":10,"instructions":"Inspect the latest file","deliverable":"Fixture file"}]';
 update public.offers set included_deliverables=array['Fixture file'],intake_requirements='{}',production_workflow=recipe where code=v_code;
 insert into public.prospects(workspace_id,company_name,domain,segment,source,source_url,status) values(w,'Recipe fixture','recipe.example','ecommerce','manual','https://recipe.example','proposal_sent') returning id into pr;
 insert into public.clients(workspace_id,prospect_id,name,email) values(w,pr,'Recipe fixture','recipe@example.com') returning id into c;
 insert into public.deals(workspace_id,prospect_id,offer_code,amount_usd_cents,stage) values(w,pr,v_code,v_price,'proposal_sent') returning id into d;
 update public.offers set production_workflow='[]' where code=v_code;
 if (select service_scope_snapshot->'workflow' from public.deals where id=d) is distinct from recipe then raise exception 'recipe snapshot changed'; end if;
 insert into public.projects(workspace_id,client_id,deal_id,offer_code,revision_rounds_included) values(w,c,d,v_code,1) returning id into p;
 insert into public.project_intakes(project_id,brief,answers) values(p,'Fixture brief','[]');
 perform public.accept_project_intake(w,a,p,1);
 select id into st1 from public.project_service_steps where project_id=p and step_number=1;
 select id into st2 from public.project_service_steps where project_id=p and step_number=2;
 begin
  perform public.complete_project_service_step(w,a,st2,'Reviewed');
  raise exception 'expected dependency rejection';
 exception when others then if sqlerrm<>'previous_steps_required' then raise; end if; end;
 perform public.complete_project_service_step(w,a,st1,'Reviewed strategy');
 begin
  perform public.complete_project_service_step(w,a,st2,'Reviewed');
  raise exception 'expected file requirement';
 exception when others then if sqlerrm<>'required_file_missing' then raise; end if; end;
 perform public.stage_project_deliverable(w,a,p,'Fixture file',w::text||'/'||p::text||'/first.png','image/png',100);
 begin
  perform public.publish_project_deliverables(w,a,p);
  raise exception 'expected workflow gate';
 exception when others then if sqlerrm<>'production_workflow_incomplete' then raise; end if; end;
 perform public.complete_project_service_step(w,a,st2,'Reviewed first version');
 perform public.stage_project_deliverable(w,a,p,'Fixture file',w::text||'/'||p::text||'/second.png','image/png',100);
 begin
  perform public.publish_project_deliverables(w,a,p);
  raise exception 'expected outdated evidence gate';
 exception when others then if sqlerrm<>'production_evidence_outdated' then raise; end if; end;
 perform public.complete_project_service_step(w,a,st2,'Reviewed second version');
 perform public.publish_project_deliverables(w,a,p);
 if (select status from public.projects where id=p)<>'in_review' then raise exception 'release failed'; end if;
end $$;
select 'Service factory workflow regression checks passed' as result;

do $$
declare u uuid; balance_before bigint;
begin
 select c.user_id into strict u from public.customer_billing_contracts c where stripe_subscription_id='sub_customer_fixture';
 -- The initial full refund from migration 0039's fixture now removes 40 credits.
 if public.customer_credit_balance(u)<>40 then raise exception 'full refund credit reversal missing'; end if;
 perform public.apply_trinity_stripe_event('evt_customer_refund_old','charge.refunded',now(),jsonb_build_object('payment_intent','pi_customer_first','currency','usd','amount_refunded',5000));
 if public.customer_credit_balance(u)<>40 then raise exception 'old refund reversed credits twice'; end if;
 perform public.apply_trinity_stripe_event('evt_customer_refund_partial','charge.refunded',now(),jsonb_build_object('payment_intent','pi_customer_second','currency','usd','amount_refunded',4950));
 if public.customer_credit_balance(u)<>20 then raise exception 'proportional refund reversal failed'; end if;
 perform public.apply_trinity_stripe_event('evt_customer_refund_partial_repeat','charge.refunded',now(),jsonb_build_object('payment_intent','pi_customer_second','currency','usd','amount_refunded',4950));
 if public.customer_credit_balance(u)<>20 then raise exception 'duplicate cumulative refund reversed again'; end if;
end $$;
select 'Customer refund credit reversal regression checks passed' as result;

reset role;
grant select, insert, update, delete on public.studio_media_jobs, public.user_session_activity to service_role;
set role service_role;
do $$
declare
 u1 uuid := '00000000-0000-4000-8000-000000000021';
 u2 uuid := '00000000-0000-4000-8000-000000000022';
 sk text := repeat('a', 64);
begin
 if to_regclass('public.studio_media_jobs') is null or to_regclass('public.user_session_activity') is null then
  raise exception 'missing 0043/0044 hardening tables';
 end if;
 if has_function_privilege('authenticated', 'public.touch_user_session_activity(uuid,text,integer)', 'execute') then
  raise exception 'unsafe authenticated privilege on touch_user_session_activity';
 end if;
 if has_table_privilege('authenticated', 'public.user_session_activity', 'select') then
  raise exception 'unsafe authenticated privilege on user_session_activity';
 end if;
 if not public.touch_user_session_activity(u1, sk, 604800) then
  raise exception 'initial session activity touch failed';
 end if;
 if public.touch_user_session_activity(u2, sk, 604800) then
  raise exception 'cross-user session key hijack was not rejected';
 end if;
 if not public.touch_user_session_activity(u1, repeat('b', 64), 604800) then
  raise exception 'second valid session touch failed';
 end if;
 update public.user_session_activity set last_active_at = now() - interval '8 days' where session_key = repeat('b', 64);
 if public.touch_user_session_activity(u1, repeat('b', 64), 604800) then
  raise exception '8-day idle session was not expired';
 end if;
 if exists (select 1 from public.user_session_activity where session_key = repeat('b', 64)) then
  raise exception 'expired session row was not pruned';
 end if;
end $$;
select 'Media job ownership and 7-day idle session regression checks passed' as result;
