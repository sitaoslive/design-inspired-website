-- Read-only runtime ACL regression. Run against the assigned HQ project.
do $$
declare t text;
begin
  foreach t in array array[
    'workspaces','workspace_members','nexus_task_graphs','nexus_task_nodes',
    'ai_model_registry','budget_reservations','trinity_hq_binding',
    'trinity_inbound_sales','trinity_sprint_orders','trinity_social_posts',
    'trinity_instagram_insights','trinity_inference_attempts','trinity_channel_inbox',
    'trinity_hosted_agents','trinity_memory_vectors','trinity_content_plans',
    'trinity_reply_rules','trinity_runtime_health','trinity_agent_knowledge_revisions',
    'trinity_client_products','trinity_n8n_budget_policies','trinity_n8n_budget_holds',
    'trinity_n8n_cost_settlements'
  ] loop
    if to_regclass('public.'||t) is null then raise exception 'missing table: %',t; end if;
    if not has_table_privilege('service_role','public.'||t,'select') then
      raise exception 'missing backend select: %',t;
    end if;
  end loop;
  if exists (
    select 1 from pg_tables where schemaname='public'
      and (not rowsecurity
        or has_table_privilege('anon',format('%I.%I',schemaname,tablename),'truncate')
        or has_table_privilege('authenticated',format('%I.%I',schemaname,tablename),'truncate'))
  ) then raise exception 'unsafe table permissions'; end if;
  if not has_table_privilege('service_role','public.v_daily_metrics','select')
    or has_table_privilege('anon','public.v_daily_metrics','select')
    or has_table_privilege('authenticated','public.v_daily_metrics','select')
  then raise exception 'unsafe metrics permissions'; end if;
  if not has_table_privilege('anon','public.plans','select') then
    raise exception 'public pricing unavailable';
  end if;
end $$;
select 'HQ runtime ACL assertions passed' as result;
