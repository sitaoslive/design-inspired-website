begin;
create table if not exists public.trinity_content_plans (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 plan_date date not null,
 state text not null default 'preparing' check(state in ('preparing','ready','review','render_requested')),
 claim_token uuid,
 claim_expires_at timestamptz,
 plan jsonb check(plan is null or (jsonb_typeof(plan)='object' and length(plan::text)<=16000)),
 graph_id uuid unique references public.nexus_task_graphs(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(workspace_id,plan_date)
);
alter table public.trinity_content_plans enable row level security;
revoke all on public.trinity_content_plans from public,anon,authenticated;
grant select,insert,update on public.trinity_content_plans to service_role;
create or replace function public.claim_trinity_content_plan(p_owner uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; r uuid; t uuid:=gen_random_uuid();
begin
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 update public.trinity_content_plans set state='review',claim_token=null where workspace_id=w and state='preparing' and claim_expires_at<now();
 insert into public.trinity_content_plans(workspace_id,plan_date,claim_token,claim_expires_at)
 values(w,(now() at time zone 'UTC')::date,t,now()+interval '5 minutes') on conflict(workspace_id,plan_date) do nothing returning id into r;
 if r is null then return null; end if;
 return jsonb_build_object('id',r,'workspaceId',w,'token',t);
end $$;
revoke all on function public.claim_trinity_content_plan(uuid) from public,anon,authenticated;
grant execute on function public.claim_trinity_content_plan(uuid) to service_role;
create or replace function public.finish_trinity_content_plan(p_workspace uuid,p_id uuid,p_token uuid,p_plan jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.trinity_content_plans set state=case when p_plan is null then 'review' else 'ready' end,plan=p_plan,claim_token=null,claim_expires_at=null
 where workspace_id=p_workspace and id=p_id and claim_token=p_token and state='preparing';
 return found;
end $$;
revoke all on function public.finish_trinity_content_plan(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finish_trinity_content_plan(uuid,uuid,uuid,jsonb) to service_role;
create or replace function public.request_trinity_content_render(p_workspace uuid,p_actor uuid,p_id uuid,p_max_cents integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_content_plans%rowtype; g jsonb;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 if p_max_cents is null or p_max_cents not between 1 and 10000 then raise exception 'invalid_render_budget'; end if;
 select * into r from public.trinity_content_plans where id=p_id and workspace_id=p_workspace for update;
 if not found then raise exception 'content_plan_unavailable'; end if;
 if r.graph_id is not null then return jsonb_build_object('graphId',r.graph_id,'status','already_requested'); end if;
 if r.state<>'ready' or coalesce(length(r.plan->>'visualPrompt'),0) not between 1 and 1800 then raise exception 'content_plan_not_ready'; end if;
 g:=public.enqueue_nexus_execution(p_workspace,p_actor,left(r.plan->>'visualPrompt',1800),
 jsonb_build_array(jsonb_build_object('stepOrder',1,'capabilityId','ltx_video','assignedAgent','video_director','tier',3,'requiresApproval',true,'estimatedCostCents',p_max_cents,'description','Render the exact reviewed 9:16 vertical concept. No publication.')),
 'Reviewed HQ content concept; video render only. Aspect ratio 9:16.');
 if g->>'status'<>'awaiting_approval' then raise exception 'approval_required'; end if;
 update public.trinity_content_plans set state='render_requested',graph_id=(g->>'graphId')::uuid where id=r.id;
 return g;
end $$;
revoke all on function public.request_trinity_content_render(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.request_trinity_content_render(uuid,uuid,uuid,integer) to service_role;
commit;
