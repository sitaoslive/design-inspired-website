begin;
alter table public.trinity_n8n_budget_policies
 add column revision integer not null default 1 check(revision>0),
 add column reviewed_by uuid references auth.users(id) on delete restrict,
 add column review_evidence text check(length(review_evidence)<=1000);
-- Existing unreviewed policies must not authorize execution.
update public.trinity_n8n_budget_policies set enabled=false where reviewed_by is null;
alter table public.trinity_n8n_budget_policies add constraint n8n_policy_review_required
 check(not enabled or (reviewed_by is not null and review_evidence is not null and length(trim(review_evidence))>=10));
grant insert,update on public.trinity_n8n_budget_policies to service_role;

create or replace function public.save_trinity_n8n_policy(
 p_workspace uuid,p_actor uuid,p_kind text,p_revision integer,p_enabled boolean,
 p_max_cost integer,p_evidence text
) returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare current_revision integer; next_revision integer;
begin
 if not exists(select 1 from public.trinity_hq_binding where workspace_id=p_workspace and owner_user_id=p_actor)
 or not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner')
 then raise exception 'bound_owner_required'; end if;
 if p_kind is null or p_kind not in ('research.run','prospect.score','demo.generate','message.draft','payments.reconcile')
 or p_revision is null or p_revision<0 or p_enabled is null
 or p_max_cost is null or p_max_cost not between 1 and 1000000
 or length(trim(coalesce(p_evidence,''))) not between 10 and 1000
 then raise exception 'invalid_reviewed_policy'; end if;
 perform pg_advisory_xact_lock(hashtextextended('nexus:'||p_workspace::text,0));
 select revision into current_revision from public.trinity_n8n_budget_policies
 where workspace_id=p_workspace and kind=p_kind;
 if coalesce(current_revision,0)<>p_revision then raise exception 'policy_revision_conflict'; end if;
 next_revision:=p_revision+1;
 insert into public.trinity_n8n_budget_policies(workspace_id,kind,enabled,max_cost_cents,revision,reviewed_at,reviewed_by,review_evidence)
 values(p_workspace,p_kind,p_enabled,p_max_cost,next_revision,now(),p_actor,trim(p_evidence))
 on conflict(workspace_id,kind) do update set enabled=excluded.enabled,max_cost_cents=excluded.max_cost_cents,
 revision=excluded.revision,reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by,review_evidence=excluded.review_evidence;
 insert into public.events(workspace_id,actor,entity,type,payload)
 values(p_workspace,'user:'||p_actor::text,'n8n_policy','n8n.policy_reviewed',
 jsonb_build_object('kind',p_kind,'enabled',p_enabled,'max_cost_cents',p_max_cost,'revision',next_revision));
 return next_revision;
end $$;
revoke all on function public.save_trinity_n8n_policy(uuid,uuid,text,integer,boolean,integer,text) from public,anon,authenticated;
grant execute on function public.save_trinity_n8n_policy(uuid,uuid,text,integer,boolean,integer,text) to service_role;
commit;
