begin;
-- The baseline had RLS enabled but omitted service-role table ACLs used by
-- authenticated server handlers and SECURITY INVOKER RPCs. No browser grants.
grant select on public.workspaces, public.workspace_members, public.plans,
 public.nexus_capabilities to service_role;
grant select,insert,update on public.agent_tasks, public.ai_agent_assignments,
 public.ai_cache_metadata, public.ai_prompt_templates, public.brand_dna,
 public.budget_reservations, public.company_brain_entries, public.customer_projects,
 public.deliverables, public.nexus_task_graphs, public.nexus_task_nodes, public.offers,
 public.plan_selections, public.project_time_logs, public.qualification_scores,
 public.rate_limit_buckets, public.revision_requests, public.studio_assets,
 public.studio_goals, public.studio_jobs, public.video_production_bibles to service_role;
grant select,insert on public.ai_execution_logs, public.credit_ledger, public.events,
 public.funnel_events, public.model_usage_logs to service_role;
grant select,insert,update,delete on public.model_response_cache to service_role;
grant update on public.workspaces to service_role;
-- Workspace creation remains an operator-authorized operation, not a browser action.
commit;
