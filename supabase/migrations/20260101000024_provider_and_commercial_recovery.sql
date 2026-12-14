begin;
alter table public.nexus_task_nodes add column if not exists provider_request_id text;
alter table public.nexus_task_nodes add column if not exists provider_model_id text;
alter table public.nexus_task_nodes add column if not exists provider_observation jsonb;
alter table public.nexus_task_nodes add column if not exists provider_checked_at timestamptz;
-- Never infer an external completion from a handoff or replay a submission.
-- Keep unknown provider costs reserved until independently reconciled.
create or replace function public.record_nexus_provider_observation(p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_request text,p_observation jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' then return false; end if;
 select * into n from public.nexus_task_nodes where id=p_node and graph_id=p_graph and workspace_id=p_workspace for update;
 if not found or n.status<>'waiting_provider' or n.provider_request_id is distinct from p_request or p_request is null or n.capability_id not in ('ltx_video','fal_image') then return false; end if;
 if jsonb_typeof(p_observation) is distinct from 'object' or coalesce(p_observation->>'state','') not in ('pending','result_available','provider_failed','unknown') then raise exception 'invalid_observation'; end if;
 if n.provider_observation->>'state' in ('result_available','provider_failed') then return false; end if;
 update public.nexus_task_nodes set provider_observation=p_observation,provider_checked_at=now() where id=n.id;
 return true;
end $$;
revoke all on function public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb) to service_role;

-- Commercial assistant: prepare a bounded batch of drafts for existing,
-- qualified prospects with verified ready demos and published email channels.
-- No external request, automatic sending or invented demo is permitted.
create or replace function public.prepare_commercial_drafts(p_workspace uuid,p_actor uuid,p_limit integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r record; created_count integer:=0; allowed_count integer; existing_count integer;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_limit'; end if;
 perform pg_advisory_xact_lock(hashtextextended('commercial-drafts:'||p_workspace::text,0));
 select * into strict w from public.workspaces where id=p_workspace;
 select count(*) into existing_count from public.messages where workspace_id=p_workspace and status in ('draft','approved','sending');
 allowed_count:=greatest(0,least(p_limit,w.daily_demo_quota,w.daily_send_cap-existing_count));
 for r in
 select p.id as prospect_id,p.company_name,d.id as demo_id,c.id as channel_id
 from public.prospects p
 join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11
 join lateral(select id from public.demos where prospect_id=p.id and workspace_id=p.workspace_id and status='ready' and storage_path is not null and quality_score>=0.8 order by created_at desc limit 1)d on true
 join lateral(select id,value from public.contact_channels c where c.prospect_id=p.id and c.workspace_id=p.workspace_id and c.kind='email' and c.value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and c.source_url like 'https://%' and not exists(select 1 from public.suppression_list s where s.workspace_id=p_workspace and s.value in (lower(c.value),split_part(lower(c.value),'@',2))) order by c.created_at limit 1)c on true
 where p.workspace_id=p_workspace and p.status='demo_ready' and not exists(select 1 from public.messages m where m.workspace_id=p_workspace and m.prospect_id=p.id)
 order by q.total desc,p.created_at,p.id limit allowed_count for update of p skip locked
 loop
 insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,subject,body,status)
 values(p_workspace,r.prospect_id,r.channel_id,r.demo_id,gen_random_uuid(),0,'Creative concept for '||left(regexp_replace(r.company_name,'[[:cntrl:]]',' ','g'),120),'Hi, we prepared a speculative creative concept for your business. If you are interested, we would be happy to share the direction and discuss whether it fits your goals. No obligation.','draft');
 created_count:=created_count+1;
 end loop;
 insert into public.events(workspace_id,actor,entity,type,payload) values(p_workspace,'user:'||p_actor::text,'workspace','commercial.drafts_prepared',jsonb_build_object('created',created_count));
 return jsonb_build_object('created',created_count,'remainingQueueCapacity',greatest(0,w.daily_send_cap-existing_count-created_count));
end $$;
revoke all on function public.prepare_commercial_drafts(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.prepare_commercial_drafts(uuid,uuid,integer) to service_role;
revoke insert,update,delete on public.messages from public,anon,authenticated;
commit;
