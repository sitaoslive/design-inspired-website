begin;
create or replace function public.claim_nexus_provider_poll()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare n record;
begin
 select x.id,x.graph_id,x.workspace_id,x.capability_id,x.provider_request_id,x.provider_model_id,g.execution_actor
 into n from public.nexus_task_nodes x join public.nexus_task_graphs g on g.id=x.graph_id and g.workspace_id=x.workspace_id
 join public.workspace_members m on m.workspace_id=g.workspace_id and m.user_id=g.execution_actor and m.role='owner'
 where g.status='waiting_provider' and x.status='waiting_provider' and x.provider_request_id is not null
 and (x.capability_id='ltx_video' or (x.capability_id='fal_image' and x.provider_model_id='fal-ai/flux/schnell') or (x.capability_id='apify_research' and x.provider_model_id='apify/google-search-scraper'))
 and coalesce(x.provider_observation->>'state','unknown') not in ('result_available','provider_failed')
 and x.provider_poll_due_at<=now() and (x.provider_checked_at is null or x.provider_checked_at<=now()-interval '2 minutes')
 order by x.provider_poll_due_at,x.id limit 1 for update of x skip locked;
 if not found then return null; end if;
 update public.nexus_task_nodes set provider_poll_due_at=now()+interval '5 minutes' where id=n.id;
 return jsonb_build_object('nodeId',n.id,'graphId',n.graph_id,'workspaceId',n.workspace_id,'actorId',n.execution_actor,'capability',n.capability_id,'requestId',n.provider_request_id,'modelId',n.provider_model_id);
end $$;
revoke all on function public.claim_nexus_provider_poll() from public,anon,authenticated;
grant execute on function public.claim_nexus_provider_poll() to service_role;

create or replace function public.record_nexus_provider_observation(p_workspace uuid,p_actor uuid,p_graph uuid,p_node uuid,p_request text,p_observation jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare g public.nexus_task_graphs%rowtype; n public.nexus_task_nodes%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into g from public.nexus_task_graphs where id=p_graph and workspace_id=p_workspace for update;
 if not found or g.status<>'waiting_provider' then return false; end if;
 select * into n from public.nexus_task_nodes where id=p_node and graph_id=p_graph and workspace_id=p_workspace for update;
 if not found or n.status<>'waiting_provider' or n.provider_request_id is distinct from p_request or p_request is null or n.capability_id not in ('ltx_video','fal_image','apify_research') then return false; end if;
 if jsonb_typeof(p_observation) is distinct from 'object' or coalesce(p_observation->>'state','') not in ('pending','result_available','provider_failed','unknown') then raise exception 'invalid_observation'; end if;
 if n.provider_observation->>'state' in ('result_available','provider_failed') then return false; end if;
 if n.capability_id='apify_research' and p_observation->>'state'='result_available' then
  if n.provider_model_id is distinct from 'apify/google-search-scraper' or coalesce(p_observation->>'researchSummary','') not like 'Untrusted search evidence (not verified leads): %' or length(p_observation->>'researchSummary')>6000 or p_observation->>'resultUrl' is distinct from ('https://console.apify.com/view/runs/'||p_request) then raise exception 'invalid_research_evidence'; end if;
 end if;
 update public.nexus_task_nodes set provider_observation=p_observation,provider_checked_at=now(),
 output_summary=case when n.capability_id='apify_research' and p_observation->>'state'='result_available' then p_observation->>'researchSummary' else output_summary end where id=n.id;
 return true;
end $$;
revoke all on function public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_nexus_provider_observation(uuid,uuid,uuid,uuid,text,jsonb) to service_role;
commit;
