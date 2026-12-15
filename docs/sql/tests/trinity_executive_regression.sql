\set ON_ERROR_STOP on
-- Run after fresh_install_regression.sql in the disposable CI database.
\ir ../migrations/20260101000045_durable_nexus_and_muse_decisions.sql
\ir ../migrations/20260101000046_trinity_executive_operations.sql
\ir ../migrations/20260101000047_trinity_decision_delegation.sql

do $$
declare
 w uuid:='00000000-0000-4000-8000-000000000023';
 other_w uuid:='00000000-0000-4000-8000-000000000024';
 a uuid:='00000000-0000-4000-8000-000000000021';
 other_a uuid:='00000000-0000-4000-8000-000000000022';
 d uuid; g uuid; r jsonb; initial_count int;
begin
 if has_function_privilege('authenticated','public.refresh_trinity_decisions(uuid,uuid)','execute')
 or has_function_privilege('authenticated','public.prepare_trinity_decision_graph(uuid,uuid,uuid)','execute')
 or has_function_privilege('authenticated','public.decide_trinity_recommendation(uuid,uuid,uuid,text,text)','execute')
 or has_function_privilege('authenticated','public.recover_expired_nexus_work(uuid,timestamptz,integer)','execute')
 then raise exception 'executive service-only privilege bypass'; end if;

 perform public.save_workspace_review_schedule(w,a,false,0);
 r:=public.run_trinity_executive_tick();
 if (r->>'processed')::int<>0 then raise exception 'disabled workspace monitored'; end if;
 perform public.save_workspace_review_schedule(w,a,true,0);
 r:=public.run_trinity_executive_tick();
 if (r->>'processed')::int<>1 or (r->>'failed')::int<>0 then raise exception 'worker failed: %',r; end if;
 select count(*) into initial_count from public.muse_decisions where workspace_id=w and owner_user_id=a;
 if initial_count=0 then raise exception 'no executive recommendations'; end if;
 perform public.refresh_trinity_decisions(w,a);
 if (select count(*) from public.muse_decisions where workspace_id=w and owner_user_id=a)<>initial_count then raise exception 'duplicate recommendations'; end if;
 if exists(select 1 from public.muse_decisions where workspace_id=other_w) then raise exception 'cross-workspace recommendation'; end if;
 begin
  perform public.refresh_trinity_decisions(w,other_a);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 select id into strict d from public.muse_decisions where workspace_id=w and owner_user_id=a and category='revenue' and status='proposed' limit 1;
 begin
  perform public.prepare_trinity_decision_graph(w,a,d);
  raise exception 'expected approval';
 exception when others then if sqlerrm<>'approved_decision_required' then raise; end if; end;
 if public.decide_trinity_recommendation(w,a,d,'approve','Fixture approval')<>'approved' then raise exception 'approval failed'; end if;
 update public.neokens_gateway_config set daily_limit_cents=1000000,weekly_limit_cents=1000000,monthly_limit_cents=1000000 where workspace_id=w;
 g:=public.prepare_trinity_decision_graph(w,a,d);
 if g is distinct from public.prepare_trinity_decision_graph(w,a,d) then raise exception 'duplicate delegated graph'; end if;
 if not exists(select 1 from public.nexus_task_graphs where id=g and workspace_id=w and status='awaiting_approval' and requires_approval) then raise exception 'delegation bypassed graph approval'; end if;
 if not exists(select 1 from public.budget_reservations where graph_id=g and status='reserved' and reserved_cents=5) then raise exception 'delegation budget not reserved'; end if;
 if (select count(*) from public.nexus_task_nodes where graph_id=g and status='awaiting_approval')<>2 then raise exception 'delegation steps missing'; end if;
 perform public.cancel_unstarted_nexus_graph(w,a,g);
 perform public.save_workspace_review_schedule(w,a,false,0);
end $$;
select 'TRINITY executive intelligence regression passed' as result;

\ir ../migrations/20260101000048_nexus_durable_worker.sql
\ir ../migrations/20260101000049_nexus_provider_polling.sql

do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; g uuid; n uuid; tok uuid; r jsonb; job jsonb;
 plan jsonb:='[{"stepOrder":1,"capabilityId":"deterministic_engine","assignedAgent":"trinity_ceo","tier":0,"requiresApproval":false,"estimatedCostCents":0,"description":"Fixture snapshot"},{"stepOrder":2,"capabilityId":"ltx_video","assignedAgent":"video_director","tier":3,"requiresApproval":true,"estimatedCostCents":10,"description":"Fixture render"}]';
begin
 if has_function_privilege('authenticated','public.claim_nexus_worker_step()','execute') or has_function_privilege('authenticated','public.claim_nexus_provider_poll()','execute') then raise exception 'worker exposed'; end if;
 r:=public.enqueue_nexus_execution(w,a,'Worker fixture',plan,'Fixture');
 g:=(r->>'graphId')::uuid;
 if r->>'status'<>'awaiting_approval' then raise exception 'approval bypass'; end if;
 if not public.enqueue_approved_nexus_graph(w,a,g) then raise exception 'enqueue failed'; end if;
 job:=public.claim_nexus_worker_step();
 if (job->>'graphId')::uuid is distinct from g or job->'step'->>'capabilityId'<>'deterministic_engine' then raise exception 'invalid first claim: %',job; end if;
 n:=(job->>'nodeId')::uuid; tok:=(job->>'token')::uuid;
 if public.claim_nexus_worker_step() is not null then raise exception 'duplicate claim'; end if;
 update public.nexus_task_nodes set status='completed',actual_cost_cents=0 where id=n;
 r:=public.advance_nexus_worker_step(g,tok);
 if r->>'status'<>'queued' then raise exception 'next step not queued'; end if;
 job:=public.claim_nexus_worker_step();
 if job->'step'->>'capabilityId'<>'ltx_video' then raise exception 'dependency not advanced'; end if;
 n:=(job->>'nodeId')::uuid;
 update public.nexus_task_graphs set lease_expires_at=now()-interval '1 minute' where id=g;
 if public.recover_nexus_worker_jobs()<>1 then raise exception 'expired lease not recovered'; end if;
 if not exists(select 1 from public.nexus_task_nodes where id=n and status='waiting_provider' and attempt_count=1) then raise exception 'ambiguous provider request replayed'; end if;
 if public.claim_nexus_worker_step() is not null then raise exception 'ambiguous request claimed'; end if;
 update public.nexus_task_nodes set provider_request_id='fixture-provider-request',provider_model_id='ltx_video' where id=n;
 job:=public.claim_nexus_provider_poll();
 if (job->>'nodeId')::uuid is distinct from n then raise exception 'provider poll not claimed'; end if;
 if public.claim_nexus_provider_poll() is not null then raise exception 'duplicate poll'; end if;
 if not public.record_nexus_provider_observation(w,a,g,n,'fixture-provider-request','{"state":"result_available","resultUrl":"https://example.com/fixture.mp4"}') then raise exception 'provider evidence not recorded'; end if;
 if not exists(select 1 from public.budget_reservations where graph_id=g and status='reserved') then raise exception 'unknown cost released'; end if;
end $$;
select 'NEXUS durable worker regression passed' as result;

\ir ../migrations/20260101000050_trinity_provider_health.sql
\ir ../migrations/20260101000051_trinity_outcome_measurement.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; d uuid;
begin
 if has_function_privilege('authenticated','public.record_trinity_model_health(uuid,text,text,boolean,text,integer)','execute') then raise exception 'provider health mutation exposed'; end if;
 perform public.record_trinity_model_health(w,'neokens','fixture-model',false,'429',10);
 perform public.record_trinity_model_health(w,'wokey','fixture-model',true,null,20);
 if not exists(select 1 from public.trinity_model_health where workspace_id=w and provider='neokens' and model_id='fixture-model' and consecutive_failures=1 and blocked_until>now()) then raise exception 'persistent circuit not opened'; end if;
 if not exists(select 1 from public.trinity_model_health where workspace_id=w and provider='wokey' and model_id='fixture-model' and consecutive_failures=0 and blocked_until is null) then raise exception 'provider identity mixed'; end if;
 select id into strict d from public.muse_decisions where workspace_id=w and owner_user_id=a and category='revenue' and status='approved' limit 1;
 perform public.decide_trinity_recommendation(w,a,d,'complete','Fixture completion');
 if not exists(select 1 from public.muse_decisions where id=d and outcome_metrics->>'causality'='not_established') then raise exception 'outcome measurement absent'; end if;
end $$;
select 'TRINITY provider health and outcome measurement regression passed' as result;

\ir ../migrations/20260101000054_trinity_ranked_memory.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; other_w uuid:='00000000-0000-4000-8000-000000000024'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; result jsonb;
begin
 if has_function_privilege('authenticated','public.retrieve_trinity_memory(uuid,uuid,text)','execute') then raise exception 'owner memory exposed'; end if;
 insert into public.company_brain_entries(workspace_id,category,title,content)
 values(w,'offer_insight','Zebrafixture offer','Zebrafixture marketing'),(other_w,'offer_insight','Zebrafixture private other workspace','Other tenant secret');
 result:=public.retrieve_trinity_memory(w,a,'Zebrafixture marketing');
 if not exists(select 1 from jsonb_array_elements(result->'brain') x where x->>'title'='Zebrafixture offer') then raise exception 'ranked memory missing'; end if;
 if result::text like '%Other tenant secret%' then raise exception 'cross-tenant memory'; end if;
 begin
  perform public.retrieve_trinity_memory(w,other_a,'Zebrafixture');
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
end $$;
select 'TRINITY ranked memory regression passed' as result;

\ir ../migrations/20260101000055_trinity_owner_growth.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; other_w uuid:='00000000-0000-4000-8000-000000000024'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022';
begin
 if has_function_privilege('authenticated','public.bind_trinity_hq(uuid,uuid)','execute') or has_table_privilege('authenticated','public.trinity_hq_binding','select') then raise exception 'HQ binding exposed'; end if;
 if not public.bind_trinity_hq(w,a) or not public.bind_trinity_hq(w,a) then raise exception 'HQ binding not idempotent'; end if;
 if (select count(*) from public.trinity_hq_binding where owner_user_id=a)<>1 then raise exception 'duplicate HQ binding'; end if;
 begin
  perform public.bind_trinity_hq(w,other_a);
  raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 if exists(select 1 from public.trinity_hq_binding where workspace_id=other_w) then raise exception 'HQ tenant leak'; end if;
end $$;
select 'TRINITY HQ isolation regression passed' as result;

\ir ../migrations/20260101000056_trinity_hq_offer_metrics.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; other_w uuid:='00000000-0000-4000-8000-000000000024'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; r jsonb; expected bigint;
begin
 if has_function_privilege('authenticated','public.get_trinity_hq_offer_metrics(uuid,uuid,text[])','execute') then raise exception 'HQ metrics exposed'; end if;
 r:=public.get_trinity_hq_offer_metrics(w,a,array['wow_reel','unused_test_pilot','wow_reel']);
 if jsonb_array_length(r)<>2 then raise exception 'offer metrics duplicate'; end if;
 select coalesce(sum(amount_usd_cents-refunded_usd_cents),0) into expected from public.payments where workspace_id=w and offer_code='wow_reel';
 if not exists(select 1 from jsonb_array_elements(r) x where x->>'code'='wow_reel' and (x->>'netCollectedCents')::bigint=expected) then raise exception 'incorrect offer net'; end if;
 if not exists(select 1 from jsonb_array_elements(r) x where x->>'code'='unused_test_pilot' and (x->>'paymentCount')::bigint=0) then raise exception 'invented pilot transactions'; end if;
 begin
  perform public.get_trinity_hq_offer_metrics(other_w,other_a,array['wow_reel']);
  raise exception 'expected hq_owner_required';
 exception when others then if sqlerrm<>'hq_owner_required' then raise; end if; end;
end $$;
select 'TRINITY HQ commercial metrics regression passed' as result;

\ir ../migrations/20260101000057_trinity_inbound_sales.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; other_w uuid:='00000000-0000-4000-8000-000000000024'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; req uuid:=gen_random_uuid(); i uuid;
begin
 if has_function_privilege('anon','public.capture_trinity_inquiry(uuid,uuid,text,text,text,text,jsonb)','execute') then raise exception 'inquiry authority exposed'; end if;
 i:=public.capture_trinity_inquiry(a,req,'Test Buyer','fixture@example.com','AI agents & automation','Need an agent for our store','{"utm_source":"fixture"}');
 if i is distinct from public.capture_trinity_inquiry(a,req,'Test Buyer','fixture@example.com','AI agents & automation','Need an agent for our store','{"utm_source":"fixture"}') then raise exception 'duplicate enquiry'; end if;
 if (select count(*) from public.trinity_inbound_sales where request_id=req and workspace_id=w)<>1 then raise exception 'inquiry missing'; end if;
 begin
 perform public.review_trinity_inquiry(other_w,other_a,i,'Wrong tenant');
 raise exception 'expected hq_owner_required';
 exception when others then if sqlerrm<>'hq_owner_required' then raise; end if; end;
 if not public.review_trinity_inquiry(w,a,i,'Prepare scoped proposal') then raise exception 'review failed'; end if;
 if public.review_trinity_inquiry(w,a,i,'Duplicate') then raise exception 'duplicate review'; end if;
end $$;
select 'TRINITY inbound sales regression passed' as result;

-- Disposable auth fixture omits email; match the production Supabase auth.users shape.
alter table auth.users add column if not exists email text;
\ir ../migrations/20260101000058_content_sprint_checkout.sql
\ir ../migrations/20260101000059_content_sprint_worker.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; buyer uuid:='00000000-0000-4000-8000-000000000022'; req uuid:=gen_random_uuid(); r jsonb; order_id uuid; job jsonb; tok uuid; obj jsonb; delivery jsonb;
begin
 if has_function_privilege('authenticated','public.prepare_trinity_sprint(uuid,uuid,uuid,jsonb,jsonb,boolean)','execute') or has_function_privilege('authenticated','public.apply_trinity_sprint_event(text,text,timestamptz,jsonb)','execute') or has_table_privilege('authenticated','public.trinity_sprint_orders','select') then raise exception 'sprint access exposed'; end if;
 update auth.users set email='sprint-fixture@example.com' where id=buyer;
 insert into public.offers(code,name,segment,price_usd_cents,billing,active,estimated_internal_cost_cents,stripe_price_id,included_deliverables,production_workflow)
 values('content_sprint_7','Fixture Sprint','any',2700,'one_time',true,100,'price_sprintfixture',array['Plan'],'[{"title":"Produce","role":"production","minutes":20,"instructions":"Prepare plan","deliverable":"Plan"}]');
 r:=public.prepare_trinity_sprint(a,buyer,req,'{"business":"Fixture"}','{"utm_source":"fixture"}',false);
 order_id:=(r->>'id')::uuid;
 if order_id is distinct from (public.prepare_trinity_sprint(a,buyer,req,'{"business":"Fixture"}','{"utm_source":"fixture"}',false)->>'id')::uuid then raise exception 'duplicate order'; end if;
 update public.trinity_sprint_orders set stripe_session_id='cs_test_sprintfixture' where id=order_id;
 obj:=jsonb_build_object('id','cs_test_sprintfixture','livemode',false,'mode','payment','payment_status','paid','currency','usd','amount_total',2700,'client_reference_id',buyer,'payment_intent','pi_sprintfixture','metadata',jsonb_build_object('trinity_sprint_order',order_id));
 begin
 perform public.apply_trinity_stripe_event('evt_sprint_bad','checkout.session.completed',now(),obj||'{"amount_total":1}');
 raise exception 'expected sprint_payment_mismatch';
 exception when others then if sqlerrm<>'sprint_payment_mismatch' then raise; end if; end;
 r:=public.apply_trinity_stripe_event('evt_sprint_paid','checkout.session.completed',now(),obj);
 if r->>'status'<>'sprint_paid' then raise exception 'sprint payment failed'; end if;
 if public.apply_trinity_stripe_event('evt_sprint_paid','checkout.session.completed',now(),obj)->>'status'<>'duplicate' then raise exception 'duplicate webhook'; end if;
 if exists(select 1 from public.payments where stripe_payment_intent_id='pi_sprintfixture') then raise exception 'test payment entered live ledger'; end if;
 update public.neokens_gateway_config set status='connected',daily_limit_cents=1000000,weekly_limit_cents=1000000,monthly_limit_cents=1000000 where workspace_id=w;
 insert into public.ai_model_registry(workspace_id,provider,model_id,display_name,designation,input_price_per_1m_cents,output_price_per_1m_cents,last_pricing_verified_at) values(w,'neokens','sprint-fixture','Sprint Fixture','preferred',100,200,now());
 job:=public.claim_trinity_sprint(a,'sprint-fixture',10);
 if (job->>'id')::uuid is distinct from order_id then raise exception 'paid sprint not claimed'; end if;
 tok:=(job->>'token')::uuid;
 if public.claim_trinity_sprint(a,'sprint-fixture',10) is not null then raise exception 'duplicate generation claim'; end if;
 select jsonb_build_object('positioning','Fixture','audienceInsight','Fixture','experiment','Fixture','days',jsonb_agg(jsonb_build_object('day',n,'format','Fixture','hook','Fixture','script','Fixture','caption','Fixture','visualDirection','Fixture','callToAction','Fixture','metric','Fixture') order by n)) into delivery from generate_series(1,7) n;
 if not public.finish_trinity_sprint(order_id,tok,delivery,100,200,15) then raise exception 'delivery not saved'; end if;
 if public.finish_trinity_sprint(order_id,tok,delivery,100,200,15) then raise exception 'duplicate delivery'; end if;
 if not exists(select 1 from public.trinity_sprint_orders where id=order_id and status='delivered' and result is not null) then raise exception 'delivery missing'; end if;
 perform public.apply_trinity_stripe_event('evt_sprint_refund','charge.refunded',now(),'{"payment_intent":"pi_sprintfixture","livemode":false,"currency":"usd","amount_refunded":2700}');
 if not exists(select 1 from public.trinity_sprint_orders where id=order_id and status='refunded' and refund_cents=2700) then raise exception 'refund not recorded'; end if;
end $$;
select 'TRINITY Content Sprint checkout and fulfillment regression passed' as result;

\ir ../migrations/20260101000060_trinity_social_publishing.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; p uuid; job jsonb; tok uuid;
begin
 if has_function_privilege('authenticated','public.claim_trinity_social(uuid)','execute') then raise exception 'social execution exposed'; end if;
 insert into public.trinity_social_posts(workspace_id,owner_id,channel,account_id,title,caption,asset_url,campaign,privacy,made_for_kids,synthetic_media,scheduled_for)
 values(w,a,'instagram','123456','Fixture','Fixture approved caption','https://media.example.com/approved/v1.mp4','fixture','public',false,true,now()) returning id into p;
 if public.claim_trinity_social(a) is not null then raise exception 'unapproved publication claimed'; end if;
 update public.trinity_social_posts set status='approved',approved_at=now() where id=p;
 job:=public.claim_trinity_social(a); tok:=(job->>'token')::uuid;
 if (job->>'id')::uuid is distinct from p or public.claim_trinity_social(a) is not null then raise exception 'duplicate social claim'; end if;
 if not public.finish_trinity_social(p,tok,'waiting','fixture-container',null,null) then raise exception 'container not persisted'; end if;
 update public.trinity_social_posts set next_poll_at=now() where id=p;
 job:=public.claim_trinity_social(a); tok:=(job->>'token')::uuid;
 if job->>'provider_container_id'<>'fixture-container' then raise exception 'container recovery missing'; end if;
 if not public.finish_trinity_social(p,tok,'posted','fixture-container','fixture-published',null) then raise exception 'publication not recorded'; end if;
 if public.finish_trinity_social(p,tok,'posted','fixture-container','fixture-published',null) then raise exception 'duplicate publish settlement'; end if;
end $$;
select 'TRINITY social publication state regression passed' as result;

\ir ../migrations/20260101000061_trinity_conversion_attribution.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; other_w uuid:='00000000-0000-4000-8000-000000000024'; i uuid; p uuid; r jsonb;
begin
 i:=public.capture_trinity_inquiry(a,gen_random_uuid(),'Attribution Buyer','fixture-sales@example.com','Branding & advertising','Need launch assets','{"utm_source":"fixture-sales","utm_campaign":"launch"}');
 p:=public.promote_trinity_inquiry(w,a,i,'Fixture company','trinityfixture.example','ecommerce','wow_reel','https://trinity.example/contact');
 if p is distinct from public.promote_trinity_inquiry(w,a,i,'Fixture company','trinityfixture.example','ecommerce','wow_reel','https://trinity.example/contact') then raise exception 'duplicate prospect'; end if;
 if not exists(select 1 from public.prospects where id=p and workspace_id=w and status='replied') then raise exception 'sales pipeline not connected'; end if;
 r:=public.get_trinity_campaign_metrics(w,a);
 if not exists(select 1 from jsonb_array_elements(r) x where x->>'source'='fixture-sales' and (x->>'inquiries')::int=1 and (x->>'paidOrders')::int=0) then raise exception 'campaign attribution incorrect'; end if;
 if exists(select 1 from jsonb_array_elements(r) x where x->>'source'='fixture' and (x->>'paidOrders')::int>0) then raise exception 'test transaction counted'; end if;
 begin
 perform public.get_trinity_campaign_metrics(other_w,other_a);
 raise exception 'expected hq_owner_required';
 exception when others then if sqlerrm<>'hq_owner_required' then raise; end if; end;
end $$;
select 'TRINITY inbound conversion and campaign attribution regression passed' as result;

\ir ../migrations/20260101000062_trinity_instagram_insights.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; job jsonb; tok uuid;
begin
 if has_table_privilege('authenticated','public.trinity_instagram_insights','select') or has_function_privilege('authenticated','public.claim_trinity_instagram_insights(uuid,text,boolean)','execute') then raise exception 'insights access exposed'; end if;
 job:=public.claim_trinity_instagram_insights(a,'123456',true); tok:=(job->>'token')::uuid;
 if (job->>'workspaceId')::uuid is distinct from w then raise exception 'wrong insights workspace'; end if;
 if public.claim_trinity_instagram_insights(a,'123456',true) is not null then raise exception 'duplicate insights claim'; end if;
 if not public.finish_trinity_instagram_insights(w,tok,'{"account_id":"123456","username":"fixture","followers_count":15,"media_count":9}',null,null,'insights_permission_required') then raise exception 'partial result lost'; end if;
 if public.finish_trinity_instagram_insights(w,tok,null,'[]',null,null) then raise exception 'duplicate settlement'; end if;
 if not exists(select 1 from public.trinity_instagram_insights where workspace_id=w and profile->>'followers_count'='15' and daily is null and insights_error='insights_permission_required') then raise exception 'missing evidence treated as zero'; end if;
 begin
 perform public.claim_trinity_instagram_insights(other_a,'123456',true);
 raise exception 'expected hq_owner_required';
 exception when others then if sqlerrm<>'hq_owner_required' then raise; end if; end;
end $$;
select 'TRINITY Instagram insights isolation and partial-read regression passed' as result;

\ir ../migrations/20260101000063_trinity_inference_budget.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; r jsonb; a uuid; before_count bigint;
begin
 if has_function_privilege('authenticated','public.reserve_trinity_inference(uuid,text,text,text,integer,integer)','execute') then raise exception 'inference authority exposed'; end if;
 r:=public.reserve_trinity_inference(w,'inference-fixture','neokens','sprint-fixture',12000,4096); a:=(r->>'attemptId')::uuid;
 if (r->>'reservedCents')::integer<1 then raise exception 'missing reservation'; end if;
 if public.finish_trinity_inference(w,a,'succeeded',100,200,1,'trinity_ceo','business_analysis','balanced')->>'settled'<>'true' then raise exception 'inference settlement failed'; end if;
 select count(*) into before_count from public.ai_execution_logs where request_id='inference-fixture';
 if before_count<>1 then raise exception 'inference accounting duplicated'; end if;
 r:=public.reserve_trinity_inference(w,'inference-uncertain','neokens','sprint-fixture',12000,4096); a:=(r->>'attemptId')::uuid;
 if public.finish_trinity_inference(w,a,'uncertain',null,null,1,'trinity_ceo','business_analysis','balanced')->>'settled'<>'false' then raise exception 'uncertain inference released'; end if;
 if not exists(select 1 from public.trinity_inference_attempts i join public.budget_reservations b on b.id=i.reservation_id where i.id=a and b.status='reserved') then raise exception 'uncertain hold lost'; end if;
end $$;
select 'TRINITY inference budget regression passed' as result;

\ir ../migrations/20260101000064_trinity_channel_sales.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; i uuid; job jsonb; tok uuid;
begin
 if has_function_privilege('anon','public.capture_trinity_channel_message(uuid,text,text,text,text,text,timestamptz,boolean)','execute') then raise exception 'webhook authority exposed'; end if;
 if not public.capture_trinity_channel_message(a,'whatsapp','123','456','fixture-msg','Need an ad',now(),false) then raise exception 'message capture failed'; end if;
 if public.capture_trinity_channel_message(a,'whatsapp','123','456','fixture-msg','Need an ad',now(),false) then raise exception 'duplicate message'; end if;
 select id into i from public.trinity_channel_inbox where external_id='fixture-msg';
 job:=public.claim_trinity_channel_draft(a,i); tok:=(job->>'token')::uuid;
 if not public.finish_trinity_channel_draft(w,i,tok,'Tell me about your business',null,'Qualify') then raise exception 'draft settlement failed'; end if;
 job:=public.claim_trinity_channel_reply(w,a,i,'Tell me about your business'); tok:=(job->>'token')::uuid;
 if not public.finish_trinity_channel_reply(w,i,tok,'fixture-reply') then raise exception 'reply settlement failed'; end if;
 perform public.capture_trinity_channel_message(a,'whatsapp','123','456','fixture-stop','STOP',now(),true);
 perform public.capture_trinity_channel_message(a,'whatsapp','123','456','fixture-later','Hello',now(),false);
 select id into i from public.trinity_channel_inbox where external_id='fixture-later';
 if public.claim_trinity_channel_draft(a,i) is not null then raise exception 'opt-out bypassed'; end if;
end $$;
select 'TRINITY channel inbox and opt-out regression passed' as result;

alter table auth.users add column if not exists email_confirmed_at timestamptz;
\ir ../migrations/20260101000065_trinity_agent_factory.sql
do $$
declare a uuid:='00000000-0000-4000-8000-000000000021'; buyer uuid:='00000000-0000-4000-8000-000000000022'; agent uuid; req uuid:=gen_random_uuid(); job jsonb; turn_id uuid;
begin
 update auth.users set email='sprint-fixture@example.com',email_confirmed_at=now() where id=buyer;
 agent:=public.provision_trinity_agent(a,'sprint-fixture@example.com','Fixture agent','{"business":"Fixture","objective":"sales","language":"en","tone":"Clear","approvedKnowledge":"A verified business fact for this customer"}',1,30);
 if not public.set_trinity_agent_state(a,agent,'active') then raise exception 'activation failed'; end if;
 begin
 perform public.claim_trinity_agent_turn(a,agent,req,'Other customer');
 raise exception 'expected agent_unavailable';
 exception when others then if sqlerrm<>'agent_unavailable' then raise; end if; end;
 job:=public.claim_trinity_agent_turn(buyer,agent,req,'Hello'); turn_id:=(job->>'turnId')::uuid;
 if job->>'state'<>'claimed' then raise exception 'turn claim failed'; end if;
 if public.claim_trinity_agent_turn(buyer,agent,req,'Hello')->>'state'<>'running' then raise exception 'duplicate turn'; end if;
 if not public.finish_trinity_agent_turn(buyer,turn_id,'Fixture answer') then raise exception 'answer settlement failed'; end if;
 if public.claim_trinity_agent_turn(buyer,agent,req,'Hello')->>'answer'<>'Fixture answer' then raise exception 'idempotent answer missing'; end if;
 begin
 perform public.claim_trinity_agent_turn(buyer,agent,gen_random_uuid(),'Another question');
 raise exception 'expected agent_allowance_exhausted';
 exception when others then if sqlerrm<>'agent_allowance_exhausted' then raise; end if; end;
 if not public.set_trinity_agent_state(a,agent,'paused') then raise exception 'pause failed'; end if;
end $$;
select 'TRINITY hosted agent isolation and allowance regression passed' as result;

\ir ../migrations/20260101000066_trinity_semantic_memory.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; i uuid; h text; v double precision[]:=array_fill(0.0625::double precision,array[256]); r jsonb;
begin
 insert into public.company_brain_entries(workspace_id,category,title,content) values(w,'playbook','Semantic fixture','Approved semantic content') returning id,md5(title||chr(10)||content) into i,h;
 if not public.save_trinity_memory_vector(w,a,i,h,v) then raise exception 'vector save failed'; end if;
 r:=public.match_trinity_memory(w,a,v);
 if not exists(select 1 from jsonb_array_elements(r) x where x->>'id'=i::text) then raise exception 'semantic recall missing'; end if;
 begin
 perform public.match_trinity_memory(w,other_a,v);
 raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 update public.company_brain_entries set content='Changed content' where id=i;
 if exists(select 1 from jsonb_array_elements(public.match_trinity_memory(w,a,v)) x where x->>'id'=i::text) then raise exception 'stale embedding returned'; end if;
end $$;
select 'TRINITY semantic memory isolation and stale-source regression passed' as result;

\ir ../migrations/20260101000067_trinity_content_autopilot.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; job jsonb; g jsonb; i uuid; t uuid;
begin
 job:=public.claim_trinity_content_plan(a); i:=(job->>'id')::uuid; t:=(job->>'token')::uuid;
 if public.claim_trinity_content_plan(a) is not null then raise exception 'duplicate daily plan'; end if;
 if not public.finish_trinity_content_plan(w,i,t,'{"visualPrompt":"Fixture vertical concept"}') then raise exception 'plan settlement failed'; end if;
 g:=public.request_trinity_content_render(w,a,i,25);
 if g->>'status'<>'awaiting_approval' then raise exception 'render bypassed approval'; end if;
 if public.request_trinity_content_render(w,a,i,25)->>'graphId'<>g->>'graphId' then raise exception 'duplicate render graph'; end if;
end $$;
select 'TRINITY daily content and render approval regression passed' as result;

\ir ../migrations/20260101000068_trinity_authorized_replies.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; r uuid; j jsonb;
begin
 if has_function_privilege('authenticated','public.claim_trinity_auto_reply(uuid,jsonb)','execute') then raise exception 'automatic reply authority exposed'; end if;
 r:=public.create_trinity_reply_rule(w,a,'whatsapp','123','What is included?','A personalized content plan.',7);
 perform public.capture_trinity_channel_message(a,'whatsapp','123','789','auto-fixture','What is included?',now(),false);
 if public.claim_trinity_auto_reply(a,'{"whatsapp":"999"}') is not null then raise exception 'wrong account'; end if;
 j:=public.claim_trinity_auto_reply(a,'{"whatsapp":"123"}');
 if j->>'approvedText' is distinct from 'A personalized content plan.' then raise exception 'approved reply missing'; end if;
 if public.claim_trinity_auto_reply(a,'{"whatsapp":"123"}') is not null then raise exception 'duplicate auto claim'; end if;
 if not public.finish_trinity_channel_reply(w,(j->>'id')::uuid,(j->>'token')::uuid,'auto-fixture-reply') then raise exception 'auto settlement'; end if;
 perform public.capture_trinity_channel_message(a,'whatsapp','123','789','auto-fixture-second','What is included?',now(),false);
 if public.claim_trinity_auto_reply(a,'{"whatsapp":"123"}') is not null then raise exception 'recipient daily cap bypassed'; end if;
 update public.trinity_reply_rules set enabled=false where id=r;
 perform public.capture_trinity_channel_message(a,'whatsapp','123','790','auto-fixture-disabled','What is included?',now(),false);
 if public.claim_trinity_auto_reply(a,'{"whatsapp":"123"}') is not null then raise exception 'disabled rule used'; end if;
end $$;
select 'TRINITY authorized automatic reply regression passed' as result;

\ir ../migrations/20260101000069_trinity_operational_health.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; h jsonb;
begin
 if not public.record_trinity_runtime_health(a,now(),'{"nexus":"completed","social":"attention"}') then raise exception 'heartbeat missing'; end if;
 perform public.record_trinity_runtime_health(a,now()-interval '1 minute','{"social":"completed"}');
 h:=public.get_trinity_operational_health(w,a);
 if not exists(select 1 from jsonb_array_elements(h->'workers') x where x->>'subsystem'='social' and x->>'state'='attention') then raise exception 'old heartbeat overwrote latest'; end if;
 if (h->>'uncertainAttempts')::int<1 then raise exception 'uncertain holds missing'; end if;
 begin
 perform public.get_trinity_operational_health(w,other_a);
 raise exception 'expected hq_owner_required';
 exception when others then if sqlerrm<>'hq_owner_required' then raise; end if; end;
end $$;
select 'TRINITY operational health regression passed' as result;

\ir ../migrations/20260101000070_trinity_inference_reconciliation.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; other_a uuid:='00000000-0000-4000-8000-000000000022'; i uuid; r uuid;
begin
 select id,reservation_id into i,r from public.trinity_inference_attempts where workspace_id=w and request_id='inference-uncertain';
 begin
 perform public.reconcile_trinity_inference(w,other_a,i,5,'Fixture provider statement');
 raise exception 'expected owner_required';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 if not public.reconcile_trinity_inference(w,a,i,5,'Fixture provider statement') then raise exception 'reconciliation failed'; end if;
 if public.reconcile_trinity_inference(w,a,i,5,'Fixture provider statement') then raise exception 'duplicate reconciliation'; end if;
 if not exists(select 1 from public.budget_reservations where id=r and status='reconciled' and actual_cents=5) then raise exception 'actual cost missing'; end if;
 if not exists(select 1 from public.ai_execution_logs where workspace_id=w and request_id='inference-uncertain' and actual_cost_usd_cents=5) then raise exception 'billing log missing'; end if;
end $$;
select 'TRINITY verified inference reconciliation regression passed' as result;

\ir ../migrations/20260101000071_apify_provider_recovery.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; g uuid; n uuid; job jsonb; r jsonb;
begin
 r:=public.enqueue_nexus_execution(w,a,'Research recovery fixture','[{"stepOrder":1,"capabilityId":"apify_research","assignedAgent":"research_director","tier":1,"requiresApproval":true,"estimatedCostCents":10,"description":"Approved research"}]'::jsonb,'Fixture');
 g:=(r->>'graphId')::uuid;
 perform public.enqueue_approved_nexus_graph(w,a,g);
 select id into n from public.nexus_task_nodes where graph_id=g;
 update public.nexus_task_graphs set status='waiting_provider' where id=g;
 update public.nexus_task_nodes set status='waiting_provider',provider_request_id='RunFixture123',provider_model_id='apify/google-search-scraper' where id=n;
 job:=public.claim_nexus_provider_poll();
 if job->>'nodeId' is distinct from n::text then raise exception 'research poll not connected'; end if;
 if not public.record_nexus_provider_observation(w,a,g,n,'RunFixture123','{"state":"result_available","resultUrl":"https://console.apify.com/view/runs/RunFixture123","researchSummary":"Untrusted search evidence (not verified leads): []"}') then raise exception 'research observation not saved'; end if;
 if not exists(select 1 from public.nexus_task_nodes where id=n and output_summary='Untrusted search evidence (not verified leads): []') then raise exception 'research evidence not wired'; end if;
 if not exists(select 1 from public.budget_reservations where graph_id=g and status='reserved') then raise exception 'research cost released before verification'; end if;
end $$;
select 'NEXUS Apify recovery regression passed' as result;

\ir ../migrations/20260101000072_trinity_content_publication_handoff.sql
do $$
declare w uuid:='00000000-0000-4000-8000-000000000023'; a uuid:='00000000-0000-4000-8000-000000000021'; p uuid; g uuid; r jsonb; draft uuid;
begin
 select id,graph_id into p,g from public.trinity_content_plans where workspace_id=w and graph_id is not null order by created_at desc limit 1;
 update public.trinity_content_plans set plan=plan||'{"hook":"Fixture hook","instagramCaption":"Fixture caption","youtubeTitle":"Fixture title","youtubeDescription":"Fixture description"}'::jsonb where id=p;
 begin
 perform public.prepare_trinity_content_publication(w,a,p,'instagram','fixture-account','https://example.com/approved/test.mp4','public',false,true,now());
 raise exception 'publication bypassed render verification';
 exception when others then if sqlerrm<>'render_requires_reconciliation' then raise; end if; end;
 update public.nexus_task_graphs set status='completed' where id=g;
 update public.nexus_task_nodes set status='completed',provider_reconciled_at=now(),provider_observation='{"state":"result_available","resultUrl":"https://example.com/render.mp4"}' where graph_id=g and capability_id='ltx_video';
 r:=public.prepare_trinity_content_publication(w,a,p,'instagram','fixture-account','https://example.com/approved/test.mp4','public',false,true,now());
 draft:=(r->>'id')::uuid;
 if r->>'created'<>'true' or r->>'status'<>'draft' then raise exception 'draft not created'; end if;
 r:=public.prepare_trinity_content_publication(w,a,p,'instagram','fixture-account','https://example.com/approved/test.mp4','public',false,true,now());
 if r->>'created'<>'false' or (r->>'id')::uuid is distinct from draft then raise exception 'duplicate content publication'; end if;
 if not exists(select 1 from public.trinity_social_posts where id=draft and status='draft' and approved_at is null and caption='Fixture caption') then raise exception 'publication bypassed review or lost caption'; end if;
end $$;
select 'TRINITY content publication handoff regression passed' as result;

\ir ../migrations/20260101000073_trinity_client_education.sql
do $$
declare a uuid:='00000000-0000-4000-8000-000000000021'; buyer uuid:='00000000-0000-4000-8000-000000000022'; agent uuid; r uuid; original text; proposed text:='Verified artwork prices and delivery policy for the fixture business.';
begin
 select id,profile->>'approvedKnowledge' into agent,original from public.trinity_hosted_agents where customer_id=buyer order by created_at desc limit 1;
 if not public.set_trinity_agent_state(a,agent,'active') then raise exception 'fixture activation'; end if;
 if has_table_privilege('authenticated','public.trinity_agent_knowledge_revisions','select') or has_function_privilege('authenticated','public.review_trinity_agent_knowledge(uuid,uuid,uuid,text)','execute') then raise exception 'client knowledge privilege exposed'; end if;
 begin
 perform public.submit_trinity_agent_knowledge(a,agent,1,proposed);
 raise exception 'expected agent_unavailable';
 exception when others then if sqlerrm<>'agent_unavailable' then raise; end if; end;
 r:=public.submit_trinity_agent_knowledge(buyer,agent,1,proposed);
 if public.submit_trinity_agent_knowledge(buyer,agent,1,proposed)<>r then raise exception 'duplicate submission'; end if;
 if (select profile->>'approvedKnowledge' from public.trinity_hosted_agents where id=agent) is distinct from original then raise exception 'unreviewed knowledge applied'; end if;
 begin
 perform public.review_trinity_agent_knowledge(buyer,agent,r,'approved');
 raise exception 'expected hq_owner_required';
 exception when others then if sqlerrm<>'hq_owner_required' then raise; end if; end;
 if not public.review_trinity_agent_knowledge(a,agent,r,'approved') then raise exception 'approval failed'; end if;
 if not exists(select 1 from public.trinity_hosted_agents where id=agent and profile->>'approvedKnowledge'=proposed and knowledge_version=2 and turn_limit=1) then raise exception 'approved knowledge not wired or quota changed'; end if;
 if public.review_trinity_agent_knowledge(a,agent,r,'approved') then raise exception 'duplicate approval'; end if;
 begin
 perform public.submit_trinity_agent_knowledge(buyer,agent,1,proposed);
 raise exception 'expected knowledge_version_conflict';
 exception when others then if sqlerrm<>'knowledge_version_conflict' then raise; end if; end;
 r:=public.submit_trinity_agent_knowledge(buyer,agent,2,'An alternative business brief to reject.');
 if not public.review_trinity_agent_knowledge(a,agent,r,'rejected') then raise exception 'rejection failed'; end if;
 if not exists(select 1 from public.trinity_hosted_agents where id=agent and profile->>'approvedKnowledge'=proposed and knowledge_version=2) then raise exception 'rejected knowledge changed agent'; end if;
end $$;
select 'TRINITY client education isolation and review regression passed' as result;

\ir ../migrations/20260101000074_trinity_client_catalogue.sql
do $$
declare a uuid:='00000000-0000-4000-8000-000000000021'; buyer uuid:='00000000-0000-4000-8000-000000000022'; agent uuid; r jsonb; i uuid;
begin
 select id into agent from public.trinity_hosted_agents where customer_id=buyer order by created_at desc limit 1;
 if has_table_privilege('authenticated','public.trinity_client_products','select') then raise exception 'client catalogue exposed'; end if;
 begin
 perform public.save_trinity_client_product(a,agent,'ART-1',0,'Fixture artwork','','USD',150000,1,'available');
 raise exception 'expected agent_unavailable';
 exception when others then if sqlerrm<>'agent_unavailable' then raise; end if; end;
 r:=public.save_trinity_client_product(buyer,agent,'ART-1',0,'Fixture artwork','Medium and dimensions','USD',150000,1,'available');
 i:=(r->>'id')::uuid;
 if r->>'revision'<>'1' then raise exception 'product not created'; end if;
 if (public.save_trinity_client_product(buyer,agent,'ART-1',0,'Fixture artwork','Medium and dimensions','USD',150000,1,'available')->>'id')::uuid<>i then raise exception 'duplicate product'; end if;
 r:=public.save_trinity_client_product(buyer,agent,'ART-1',1,'Fixture artwork','Medium and dimensions','USD',150000,0,'available');
 if r->>'revision'<>'2' then raise exception 'stock update missing'; end if;
 begin
 perform public.save_trinity_client_product(buyer,agent,'ART-1',1,'Fixture artwork','Medium and dimensions','USD',150000,1,'available');
 raise exception 'expected product_revision_conflict';
 exception when others then if sqlerrm<>'product_revision_conflict' then raise; end if; end;
 if not exists(select 1 from public.trinity_client_products where id=i and stock=0 and price_minor=150000 and customer_id=buyer) then raise exception 'catalogue facts incorrect'; end if;
 perform public.set_trinity_agent_state(a,agent,'paused');
 begin
 perform public.save_trinity_client_product(buyer,agent,'ART-2',0,'Fixture artwork','','USD',100,1,'draft');
 raise exception 'expected agent_unavailable';
 exception when others then if sqlerrm<>'agent_unavailable' then raise; end if; end;
end $$;
select 'TRINITY client catalogue isolation, revision and stock regression passed' as result;

\ir hq_extensions_regression.sql
